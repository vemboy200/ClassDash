// Canvas token renewal (services/canvas/20-token-renew.js) against a fake
// Canvas that behaves like a real school's did on 2026-12-06: a token can make
// a token, the expiry is required and capped at 30 days, and a token can
// delete one by id. Isolated project; secrets in a plain file (helpers.js).
const T = require('./helpers');
const path = require('path'), fs = require('fs'), http = require('http');
const PROJ = T.makeProject();
process.chdir(PROJ);
const { ok, eq } = T;

const DAY = 864e5;
const HAND_MADE = 'HANDMADE~aaaa';
let nextId = 100;
let refuse = null;        // a status to refuse token creation with
let wrongUser = false;    // new tokens answer as someone else
let clock = 0;            // how far ahead the fake Canvas's clock is, matching a test's `now`
const tokens = new Map([[HAND_MADE, { id: 1, user: 7 }]]);
const seen = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    seen.push(`${req.method} ${req.url}`);
    const send = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    const auth = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const me = tokens.get(auth);
    if (!me) return send(401, { errors: [{ message: 'Invalid access token.' }] });
    if (req.method === 'GET' && req.url === '/api/v1/users/self') return send(200, { id: me.user, name: 'Test Student' });
    if (req.method === 'GET' && req.url.startsWith('/api/v1/users/self/tokens')) return send(404, { errors: [{ message: 'The specified resource does not exist.' }] });
    if (req.method === 'POST' && req.url === '/api/v1/users/self/tokens') {
      if (refuse) return send(refuse, { status: 'unauthorized', errors: [{ message: 'user not authorized to perform that action' }] });
      const form = new URLSearchParams(body);
      const exp = form.get('token[expires_at]');
      if (!exp) return send(400, [{ message: 'Expiration date is required' }]);
      if (Date.parse(exp) - (Date.now() + clock) > 30 * DAY) return send(400, [{ message: 'Expiration date cannot be more than 30 days in the future' }]);
      const id = nextId++;
      const value = `NEW${id}~${'x'.repeat(64)}`;
      tokens.set(value, { id, user: wrongUser ? 8 : me.user, purpose: form.get('token[purpose]') });
      return send(200, { id, visible_token: value, expires_at: exp, workflow_state: 'active', purpose: form.get('token[purpose]') });
    }
    const del = /^\/api\/v1\/users\/self\/tokens\/(\d+)$/.exec(req.url);
    if (req.method === 'DELETE' && del) {
      for (const [v, t] of tokens) if (t.id === Number(del[1])) { tokens.delete(v); return send(200, { id: t.id }); }
      return send(404, {});
    }
    send(404, {});
  });
});

const fresh = () => {
  for (const k of Object.keys(require.cache)) if (k.startsWith(PROJ) && !k.includes('node_modules')) delete require.cache[k];
  return { renew: require(path.join(PROJ, 'services/canvas/20-token-renew.js')), settings: require(path.join(PROJ, '19-settings.js')) };
};
const state = () => { try { return JSON.parse(fs.readFileSync(path.join(PROJ, 'canvas-token.json'), 'utf8')); } catch { return {}; } };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${server.address().port}`;
  fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', canvas: SITE, canvasToken: HAND_MADE }));

  // ── Off by default: nothing is asked ──
  {
    const { renew, settings } = fresh();
    eq(settings.read().canvasTokenRenew, false, 'off by default');
    seen.length = 0;
    eq(await renew.renewIfDue(settings.read()), null, 'off: nothing to do');
    eq(seen, [], 'off: Canvas isn\'t asked anything');
    ok(settings.validate('canvasTokenRenew', true).ok, 'the setting saves');
    ok(settings.write('canvasTokenRenew', true).ok, 'turned on');
  }

  // ── A hand-made token, expiry unknown: replaced at once, left to run out ──
  let first;
  {
    const { renew, settings } = fresh();
    const s = settings.read();
    seen.length = 0;
    const r = await renew.renewIfDue(s);
    eq(r && r.renewed, true, 'hand-made token renewed straight away');
    first = settings.read().canvasToken;
    ok(first.startsWith('NEW') && first !== HAND_MADE, 'the new token is the saved one');
    eq(s.canvasToken, first, 'the check\'s settings carry the new token, so markApplied records it');
    ok(!JSON.parse(fs.readFileSync('settings.json', 'utf8')).canvasToken, 'the token isn\'t in settings.json');
    ok(seen.filter(x => x.startsWith('POST')).length === 2, '120 days refused, then the school\'s own limit asked for');
    const left = Date.parse(r.expiresAt) - Date.now();
    ok(left > 29.9 * DAY && left <= 30 * DAY, 'the new token lasts just under 30 days');
    ok(!seen.some(x => x.startsWith('DELETE')), 'the hand-made token isn\'t deleted (its id isn\'t known)');
    ok(tokens.has(HAND_MADE), '...and still works until it runs out');
    eq(tokens.get(first).purpose, 'ClassDash (renews itself)', 'named so it\'s recognisable in Canvas');
    const st = state();
    eq(Object.keys(st.token).sort(), ['expiresAt', 'fingerprint', 'id', 'madeAt'], 'record kept: id, expiry, fingerprint');
    ok(!fs.readFileSync('canvas-token.json', 'utf8').includes(first), 'the record never has the token in it');
  }

  // ── Not due yet: nothing; due: renewed, and the old one deleted ──
  let second;
  {
    const { renew, settings } = fresh();
    seen.length = 0;
    eq(await renew.renewIfDue(settings.read()), null, 'freshly made: not due');
    eq(seen, [], 'not due: Canvas isn\'t asked');
    clock = 24 * DAY;
    const r = await renew.renewIfDue(settings.read(), { now: Date.now() + clock });
    clock = 0;
    eq(r && r.renewed, true, 'within a week of the end: renewed');
    second = settings.read().canvasToken;
    ok(second !== first, 'a new one again');
    ok(!tokens.has(first), 'the one ClassDash made before is deleted');
    ok(seen.some(x => /^DELETE \/api\/v1\/users\/self\/tokens\/\d+$/.test(x)), 'with a DELETE by its id');
  }

  // ── A school that refuses: said, the token kept, tried again a day later ──
  {
    const { renew, settings } = fresh();
    fs.writeFileSync('canvas-token.json', '{}'); // forget the record: due at once
    refuse = 403;
    const before = settings.read().canvasToken;
    const r = await renew.renewIfDue(settings.read());
    eq(r && r.renewed, false, 'refused: not renewed');
    ok(/403/.test(r.why) && /not authorized/.test(r.why), 'the reason has Canvas\'s answer: ' + r.why);
    eq(settings.read().canvasToken, before, 'the working token is kept');
    seen.length = 0;
    eq(await renew.renewIfDue(settings.read()), null, 'not asked again right away');
    eq(seen, [], '...not a single request');
    refuse = null;
    clock = 25 * 3600e3;
    const later = await renew.renewIfDue(settings.read(), { now: Date.now() + clock });
    clock = 0;
    eq(later && later.renewed, true, 'tried again a day later, and it worked');
  }

  // ── A new token that answers as someone else: deleted, the old one kept ──
  {
    const { renew, settings } = fresh();
    fs.writeFileSync('canvas-token.json', '{}');
    wrongUser = true;
    const before = settings.read().canvasToken;
    const count = tokens.size;
    const r = await renew.renewIfDue(settings.read());
    eq(r && r.renewed, false, 'someone else\'s token is refused');
    eq(settings.read().canvasToken, before, 'the old token stays saved');
    eq(tokens.size, count, 'the wrong new token was deleted again');
    wrongUser = false;
  }

  // ── A plain http address that isn't this computer: never sent ──
  {
    const { renew } = fresh();
    seen.length = 0;
    eq(await renew.renewIfDue({ canvasTokenRenew: true, canvas: 'http://canvas.example.com', canvasToken: 'X' }), null, 'no plain http');
    eq(seen, [], 'nothing sent');
  }

  server.close();
  T.done();
})().catch(e => { console.error(e); process.exit(1); });
