// Notifications on a paired phone (68-push.js, /api/push) and the push relay
// (relay/push-relay.js), against stand-ins: a made-up relay for the computer's
// side, and a made-up Apple for the relay's. Nothing leaves this computer.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), http = require('http'), http2 = require('http2'), crypto = require('crypto'), cp = require('child_process');
const proj = T.makeProject({ 'settings.json': { language: 'en' } }); process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const action = (name, arg = '') => JSON.parse(cp.spawnSync('node', ['21-notifier-actions.js', name, arg], { cwd: proj, encoding: 'utf8' }).stdout.trim().split('\n').pop());
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));

(async () => {
  // ---- sealing ----
  const push = require(path.join(proj, '68-push.js'));
  const key = crypto.randomBytes(32).toString('base64');
  const sealed = push.seal({ t: 'School', b: 'Essay — tomorrow' }, key);
  ok('a sealed box opens with its key', push.open(sealed, key).b === 'Essay — tomorrow');
  ok('...nonce + ciphertext + 16-byte tag (CryptoKit\'s combined layout)', Buffer.from(sealed, 'base64').length === 12 + Buffer.byteLength(JSON.stringify({ t: 'School', b: 'Essay — tomorrow' })) + 16);
  ok('...and not with another key', (() => { try { push.open(sealed, crypto.randomBytes(32).toString('base64')); return false; } catch { return true; } })());
  ok('...and the words aren\'t in it', !Buffer.from(sealed, 'base64').toString('utf8').includes('Essay'));
  const goodToken = 'ab'.repeat(32);
  ok('a registration: kinds default to all three', JSON.stringify(push.cleanRegistration({ token: goodToken, key }).kinds) === '["new","due","grades"]');
  ok('...unknown kinds are dropped', JSON.stringify(push.cleanRegistration({ token: goodToken, key, kinds: ['grades', 'spam'] }).kinds) === '["grades"]');
  ok('...a token that isn\'t hex is refused', !!push.cleanRegistration({ token: 'nope', key }).error);
  ok('...so is a key that isn\'t 32 bytes', !!push.cleanRegistration({ token: goodToken, key: 'c2hvcnQ=' }).error);

  // ---- /api/push on a real server ----
  const port = 19700 + Math.floor(Math.random() * 100);
  const srv = cp.spawn('node', ['17-api.js', '--port', String(port)], { cwd: proj, stdio: 'ignore' });
  process.on('exit', () => { try { srv.kill('SIGKILL'); } catch {} });
  let token = ''; for (let i = 0; i < 60 && !token; i++) { await sleep(150); token = T.apiKey(); }
  const request = (method, urlPath, { headers = {}, body } = {}) => new Promise(resolve => {
    const r = https.request({ host: '127.0.0.1', port, path: urlPath, method, rejectUnauthorized: false, headers }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json }); });
    });
    r.on('error', e => resolve({ error: e.message }));
    if (body) r.write(typeof body === 'string' ? body : JSON.stringify(body));
    r.end();
  });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { up = !(await request('OPTIONS', '/')).error; if (!up) await sleep(100); }
  ok('server is listening', up);
  const made = action('pairCode');
  const paired = await request('POST', '/api/pair', { headers: { 'Content-Type': 'application/json' }, body: { code: made.code, name: 'ClassDash on iPhone' } });
  const phone = { Authorization: 'Bearer ' + (paired.json && paired.json.key), 'Content-Type': 'application/json' };
  ok('a phone is paired', paired.status === 200 && !!paired.json.key, JSON.stringify(paired));

  let r = await request('GET', '/api/push', { headers: phone });
  ok('notifications start off', r.status === 200 && r.json.on === false);
  r = await request('GET', '/api/push', { headers: { Authorization: 'Bearer ' + token } });
  ok('the access key has no notifications to turn on (only a paired device does)', r.status === 403);
  r = await request('POST', '/api/push', { headers: phone, body: { token: 'zz', key } });
  ok('a bad token is refused', r.status === 400);
  r = await request('POST', '/api/push', { headers: phone, body: { token: goodToken.toUpperCase(), key, sandbox: true, kinds: ['new', 'due'] } });
  ok('turned on, with the kinds it asked for', r.status === 200 && r.json.on === true && JSON.stringify(r.json.kinds) === '["new","due"]', JSON.stringify(r));
  r = await request('GET', '/api/push', { headers: phone });
  ok('...and GET says so', r.json.on === true && r.json.kinds.length === 2);
  const listed = action('devices').devices;
  ok('Settings → API\'s list shows notifications on, without the token or key', listed[0].notifications === true && !JSON.stringify(listed).includes(goodToken) && !JSON.stringify(listed).includes(key), JSON.stringify(listed));
  ok('device-keys.json keeps the token in lower case', JSON.parse(fs.readFileSync('device-keys.json', 'utf8'))[0].push.token === goodToken);

  // ---- sending, to a made-up relay ----
  const got = [];
  let relayAnswer = 200;
  const relay = http.createServer((req, res) => {
    let text = ''; req.on('data', c => { text += c; });
    req.on('end', () => { got.push({ url: req.url, body: JSON.parse(text) }); res.writeHead(relayAnswer).end('{}'); });
  });
  const relayPort = await listen(relay);
  // In a child process, the way a check sends, waited for without blocking
  // this one (which is the made-up relay).
  const sendAsync = kind => new Promise(resolve => {
    const child = cp.spawn('node', ['-e', `require('./68-push.js').send(${JSON.stringify(kind)}, {title:'School', subtitle:'1 new', body:'Essay — tomorrow'}).then(n => console.log(n))`],
      { cwd: proj, env: { ...process.env, CLASSDASH_PUSH_RELAY: `http://127.0.0.1:${relayPort}/v1/push` } });
    let out = ''; child.stdout.on('data', c => { out += c; }); child.on('exit', () => resolve(Number(out.trim())));
  });
  let n = await sendAsync('new');
  ok('a "new" notification goes to the phone that wants it', n === 1 && got.length === 1 && got[0].url === '/v1/push', JSON.stringify({ n, got }));
  ok('...with its token and sandbox as registered', got[0].body.token === goodToken && got[0].body.sandbox === true);
  const opened = push.open(got[0].body.data, key);
  ok('...sealed: it opens with the phone\'s key, words and kind inside', opened.k === 'new' && opened.t === 'School' && opened.s === '1 new' && opened.b === 'Essay — tomorrow', JSON.stringify(opened));
  n = await sendAsync('grades');
  ok('a kind the phone turned off isn\'t sent', n === 0 && got.length === 1);
  relayAnswer = 410;
  n = await sendAsync('due');
  ok('Apple no longer knowing the token: not counted as sent…', n === 0 && got.length === 2);
  r = await request('GET', '/api/push', { headers: phone });
  ok('...and the phone\'s notifications are forgotten', r.json.on === false);
  relay.close();

  // ---- turning it off ----
  await request('POST', '/api/push', { headers: phone, body: { token: goodToken, key } });
  r = await request('POST', '/api/push', { headers: phone, body: { off: true } });
  ok('the phone turns them off', r.status === 200 && r.json.on === false && !('push' in JSON.parse(fs.readFileSync('device-keys.json', 'utf8'))[0]));
  await request('POST', '/api/push', { headers: phone, body: { token: goodToken, key } });
  action('revokeDevice', listed[0].id);
  ok('removing the device removes its notifications with it', !fs.readFileSync('device-keys.json', 'utf8').includes(goodToken));

  // ---- the relay, to a made-up Apple ----
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const keyFile = path.join(proj, 'AuthKey_TEST.p8');
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const { generate } = require(path.join(__dirname, '..', 'node_modules', 'selfsigned'));
  const cert = await generate([{ name: 'commonName', value: '127.0.0.1' }], { keySize: 2048 });
  const apple = [];
  const appleServer = http2.createSecureServer({ key: cert.private, cert: cert.cert });
  // A connection that went dead on the way: the first push to this token
  // never hears back, like one a router dropped without saying.
  const silent = '5e'.repeat(32);
  let connections = 0, silenced = false;
  appleServer.on('session', () => { connections++; });
  appleServer.on('stream', (stream, h) => {
    if (h[':path'].endsWith(silent) && !silenced) { silenced = true; stream.on('error', () => {}); return; }
    let text = ''; stream.on('data', c => { text += c; });
    stream.on('end', () => {
      const [head, claims, sig] = String(h.authorization || '').replace('bearer ', '').split('.');
      const signed = head && crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig || '', 'base64url'));
      apple.push({ path: h[':path'], topic: h['apns-topic'], type: h['apns-push-type'], signed, head: JSON.parse(Buffer.from(head, 'base64url')), claims: JSON.parse(Buffer.from(claims, 'base64url')), body: JSON.parse(text) });
      const gone = h[':path'].endsWith('dead'.repeat(16));
      stream.respond({ ':status': gone ? 410 : 200 });
      stream.end(gone ? JSON.stringify({ reason: 'Unregistered' }) : '');
    });
  });
  const applePort = await listen(appleServer);
  const relayPort2 = 20800 + Math.floor(Math.random() * 100);
  const relayProc = cp.spawn('node', [path.join(__dirname, '..', 'relay', 'push-relay.js')], {
    stdio: 'ignore',
    env: { ...process.env, PORT: String(relayPort2), STATS_FILE: path.join(proj, 'relay-stats.json'), APNS_KEY_FILE: keyFile, APNS_KEY_ID: 'KEY123', APNS_TEAM_ID: 'TEAM456', APNS_ORIGIN: `https://127.0.0.1:${applePort}`, APNS_TIMEOUT_MS: '800', NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  });
  process.on('exit', () => { try { relayProc.kill('SIGKILL'); } catch {} });
  const toRelay = (body, method = 'POST', p = '/v1/push', extra = {}) => new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port: relayPort2, path: p, method, headers: { 'content-type': 'application/json', ...extra } }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json }); });
    });
    req.on('error', e => resolve({ error: e.message }));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  up = false;
  for (let i = 0; i < 60 && !up; i++) { up = (await toRelay(undefined, 'GET', '/health')).status === 200; if (!up) await sleep(100); }
  ok('the relay starts', up);
  r = await toRelay({ token: goodToken, data: sealed });
  ok('the relay passes a push on to Apple', r.status === 200 && apple.length === 1, JSON.stringify(r));
  const a = apple[0] || {};
  ok('...to the phone\'s token, for the app, as an alert', a.path === `/3/device/${goodToken}` && a.topic === 'com.clottie.classdash' && a.type === 'alert');
  ok('...signed with the key (ES256), with its key ID and team', a.signed === true && a.head.alg === 'ES256' && a.head.kid === 'KEY123' && a.claims.iss === 'TEAM456');
  ok('...the sealed box as it came, for the extension to open (mutable-content)', a.body && a.body.e === sealed && a.body.aps['mutable-content'] === 1);
  ok('...and nothing readable but the fallback words', !JSON.stringify(a.body).includes('Essay'));
  r = await toRelay({ token: 'dead'.repeat(16), data: sealed });
  ok('Apple saying the token is gone: the relay says 410', r.status === 410);
  r = await toRelay({ token: 'nothex', data: sealed });
  ok('a bad token never reaches Apple', r.status === 400 && apple.length === 2);
  r = await toRelay({ token: goodToken, data: 'A'.repeat(3001) });
  ok('a box too big for Apple is refused', r.status === 413);
  let last = 0;
  for (let i = 0; i < 30; i++) last = (await toRelay({ token: 'cd'.repeat(32), data: sealed })).status;
  ok('30 an hour to one phone…', last === 200);
  r = await toRelay({ token: 'cd'.repeat(32), data: sealed });
  ok('...and the 31st is refused', r.status === 429);
  r = await toRelay({ token: goodToken, data: sealed });
  ok('...without stopping another phone', r.status === 200);

  // ---- the counts ----
  r = await toRelay(undefined, 'GET', '/stats');
  const day = new Date().toISOString().slice(0, 10);
  ok('/stats counts what went through, by outcome', r.status === 200 && r.json.total.sent === 32 && r.json.total.gone === 1 && r.json.total.refused === 2 && r.json.total.limited === 1, JSON.stringify(r.json && r.json.total));
  ok('...per day too, with today\'s on its own', r.json.days[day].sent === 32 && r.json.today.sent === 32);
  ok('...the bytes sent and which service', r.json.total.bytes === 32 * Buffer.byteLength(sealed) && r.json.total.production === 32 && !r.json.total.sandbox, JSON.stringify(r.json.total));
  ok('...and how many different phones today (2: one got 31)', r.json.today.phones === 2, JSON.stringify(r.json.today));
  ok('...and nothing about which phones', !JSON.stringify(r.json).includes(goodToken) && !JSON.stringify(r.json).includes('cd'.repeat(32)));
  r = await toRelay(undefined, 'GET', '/stats', { 'cf-connecting-ip': '203.0.113.9' });
  ok('...but not through the tunnel (only from home)', r.status === 404);
  // A school's Wi-Fi: hundreds of laptops behind one address, all at the same bell.
  let refused = 0;
  for (let i = 0; i < 400; i++) {
    const s = await toRelay({ token: i.toString(16).padStart(64, 'e'), data: sealed }, 'POST', '/v1/push', { 'cf-connecting-ip': '198.51.100.7' });
    if (s.status !== 200) refused++;
  }
  ok('400 phones behind one school address all get through', refused === 0, `${refused} refused`);
  const before = connections;
  r = await toRelay({ token: silent, data: sealed });
  ok('Apple not answering: the relay drops that connection and tries again on a new one', r.status === 200 && connections === before + 1, `${JSON.stringify(r)}, ${connections - before} new`);
  relayProc.kill('SIGTERM');
  for (let i = 0; i < 40 && !fs.existsSync(path.join(proj, 'relay-stats.json')); i++) await sleep(50);
  let saved = null; try { saved = JSON.parse(fs.readFileSync(path.join(proj, 'relay-stats.json'), 'utf8')); } catch {}
  ok('stopping it saves the counts, so a restart keeps them', saved && saved.total.sent === 433, JSON.stringify(saved && saved.total));

  relayProc.kill('SIGKILL');
  appleServer.close();
  srv.kill('SIGKILL');
  process.exit();
})();
