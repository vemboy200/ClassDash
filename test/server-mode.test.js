// A server with no app (17-api.js --headless): pairing from the terminal
// (87-devices.js), what the sign-in page and Settings say there, and finding a
// browser on Linux.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const proj = T.makeProject({ 'settings.json': { language: 'en' } });
const cli = (...args) => { const r = T.run(proj, '87-devices.js', args); return { status: r.status, out: r.stdout + r.stderr }; };
const codeIn = out => (/Pairing code: ([A-Z2-9]{3}-[A-Z2-9]{3})/.exec(out) || [])[1];

async function start(args) {
  const port = 20400 + Math.floor(Math.random() * 100);
  const srv = cp.spawn('node', ['17-api.js', '--port', String(port), ...args], { cwd: proj, stdio: 'ignore' });
  process.on('exit', () => { try { srv.kill('SIGKILL'); } catch {} });
  const request = (method, urlPath, body, headers = {}) => new Promise(resolve => {
    const r = https.request({ host: '127.0.0.1', port, path: urlPath, method, rejectUnauthorized: false, headers: { 'Content-Type': 'application/json', ...headers } }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, body: text }));
    });
    r.on('error', e => resolve({ error: e.message }));
    r.end(body ? JSON.stringify(body) : undefined);
  });
  for (let i = 0; i < 100 && (await request('GET', '/login')).error; i++) await sleep(100);
  return { request, stop: () => new Promise(r => { srv.once('exit', r); srv.kill('SIGTERM'); }) };
}

(async () => {
  let r = cli('pair');
  ok('a code is made with no server running, and it says there is none', r.status === 0 && codeIn(r.out) && /isn't running/.test(r.out), r.out);
  ok('no devices yet', /No paired devices/.test(cli().out));

  let s = await start(['--headless']);
  const security = () => JSON.parse(cp.execFileSync('node', ['-e', 'console.log(JSON.stringify(require("./23-api-security.js").headlessServer()))'], { cwd: proj, encoding: 'utf8' }));
  ok('the pid file says it has no app', JSON.stringify(security()) === '{"network":false}', JSON.stringify(security()));
  let page = (await s.request('GET', '/login')).body;
  ok('the sign-in page says to use the terminal, not the app', /npm run pair/.test(page) && !/Pair a Device/.test(page));
  page = (await s.request('POST', '/login', { token: 'wrong' })).body;
  ok('...and so does a wrong code', /new one with npm run pair/.test(page) && !/Settings → API/.test(page));

  r = cli('pair');
  ok('with it running, no warning', codeIn(r.out) && !/isn't running/.test(r.out), r.out);
  const pair = (code, name) => s.request('POST', '/api/pair', { code, name });
  const first = JSON.parse((await pair(codeIn(r.out), 'Old phone')).body);
  const auth = { Authorization: 'Bearer ' + first.key };
  ok('the code pairs a device', (await s.request('GET', '/api/status', null, auth)).status === 200);
  const none = await pair(codeIn(r.out), 'x');
  ok('...once, and the answer says where to get another', none.status === 410 && /npm run pair on the server/.test(none.body), none.body);
  ok('a paired device still can\'t make a code', (await s.request('POST', '/api/action', { action: 'pairCode' }, auth)).status === 403);

  const second = JSON.parse((await pair(codeIn(cli('pair').out), 'old PHONE')).body);
  r = cli('list');
  ok('the list has names and ids, never a key', r.out.includes(first.id) && r.out.includes(second.id) && !r.out.includes(first.key), r.out);
  r = cli('remove', 'Old', 'phone');
  ok('two with one name: neither is removed, their ids are shown', r.status === 1 && r.out.includes(first.id) && r.out.includes(second.id) && cli().out.includes(first.id), r.out);
  ok('removed by id', cli('remove', first.id).status === 0 && (await s.request('GET', '/api/status', null, auth)).status === 401);
  ok('removed by name', cli('remove', 'Old', 'phone').status === 0 && /No paired devices/.test(cli().out));
  ok('one that isn\'t there, none given, or an unknown command fails', cli('remove', 'nope').status === 1 && cli('remove').status === 1 && cli('what').status === 1);

  const api = () => {
    T.redraw(proj);
    const html = fs.readFileSync(path.join(proj, 'summary.html'), 'utf8');
    return { hidden: /id="api-pair-button"[^>]* hidden>/.test(html), says: /<code>npm run pair<\/code>/.test(html), lan: /data-bool-key="apiLan"[^>]* checked/.test(html) };
  };
  ok('Settings → API: the terminal instead of a button that can\'t work', JSON.stringify(api()) === '{"hidden":true,"says":true,"lan":false}', JSON.stringify(api()));
  const signIns = () => { const html = fs.readFileSync(path.join(proj, 'summary.html'), 'utf8'); return [/<code>npm run login -- google<\/code>/.test(html), /setupSignIn\(this, 'google'\)/.test(html)].join(); };
  ok('Settings → Sign-ins: the command, not a button only the app has', signIns() === 'true,false', signIns());
  await s.stop();

  s = await start([]);
  page = (await s.request('GET', '/login')).body;
  ok('with the app, everything says what it did', security() === null && /Pair a Device/.test(page) && !/npm run pair/.test(page) && JSON.stringify(api()) === '{"hidden":false,"says":false,"lan":false}', JSON.stringify(api()));
  await s.stop();

  T.redraw(proj);
  ok('...and the button with the app', signIns() === 'false,true', signIns());

  // ---- a browser on Linux ----
  const B = require(path.join(proj, '20-browser.js'));
  const has = (...files) => p => files.includes(p);
  const chrome = '/opt/google/chrome/chrome', brave = '/usr/bin/brave-browser', screen = { DISPLAY: ':0' };
  ok('Brave is found, but Chrome goes first, and only on Linux', B.linuxBrave('linux', has(brave)) === brave && B.linuxBrave('linux', has(brave, chrome)) === null && B.linuxBrave('linux', has()) === null && B.linuxBrave('darwin', has(brave)) === null);
  ok('Brave is found where Arch\'s package puts it', B.linuxBrave('linux', has('/opt/brave-bin/brave')) === '/opt/brave-bin/brave');
  const why = (set, files, env) => B.cantOpenWindow(set, 'linux', has(...files), env);
  ok('no browser, a wrong path and no screen are each said', /No browser found/.test(why({}, [], screen)) && /no browser at \/x/.test(why({ browserPath: '/x' }, [brave], screen)) && /no screen/.test(why({}, [brave], {})));
  ok('nothing missing, nothing said', why({}, [brave], screen) === null && why({}, [chrome], { WAYLAND_DISPLAY: 'w' }) === null && B.cantOpenWindow({}, 'darwin', has(), {}) === null);

  // ---- the sign-in window on Linux: an ordinary browser, not a controlled one ----
  const dir = T.tmpDir('classdash-window-');
  const fake = path.join(dir, 'browser'), profile = path.join(dir, 'profile'), saw = path.join(dir, 'args');
  fs.mkdirSync(profile);
  const browser = body => fs.writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > "${saw}"\n${body}\n`, { mode: 0o755 });
  const open = (options = {}) => B.plainWindow(profile, ['https://a.test/'], { browserPath: fake }, options).then(() => 'closed', e => e.message);
  browser('sleep 0.5');
  ok('waits for the window to be closed', await open({ quickly: 200 }) === 'closed');
  const args = fs.readFileSync(saw, 'utf8');
  ok('...on ClassDash\'s profile, with the cookie store checks use, and nothing that controls it', args.includes(`--user-data-dir=${profile}`) && args.includes('--password-store=basic') && args.includes('https://a.test/') && !/automation|remote-debugging|no-sandbox/.test(args), args);
  browser('echo "[1:1:FATAL:zygote] made-up reason" >&2; exit 1');
  ok('one that never opened says why', /closed right away: .*made-up reason/.test(await open()));
  browser(`ln -s "host-$$" "${profile}/SingletonLock"; trap 'rm -f "${profile}/SingletonLock"; exit 0' TERM; while :; do sleep 0.1; done`);
  const from = Date.now();
  ok('Done closes it, however soon', await open({ finished: () => Date.now() - from > 900 }) === 'closed' && !fs.existsSync(path.join(profile, 'SingletonLock')));
})().catch(e => { console.log('FAIL', e.stack); process.exitCode = 1; });
