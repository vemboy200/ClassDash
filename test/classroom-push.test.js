// Hearing from Classroom that something changed (services/classroom/17-classroom-push.js).
// Never touches Google or a browser: the channel is a made-up server on this
// computer, and the sign-in a made-up one.
const T = require('./helpers');
const { ok, eq } = T;
const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const course = n => Buffer.from(String(n)).toString('base64');
const CLASSES = [{ id: course(111111111111), name: 'Chemistry' }, { id: course(222222222222), name: 'History' }, { id: course(333333333333), name: 'Skipped' }];
const ON = { language: 'en', classroomPush: true, exclusions: ['Skipped'], freshCheckAwakeMinutes: 0, freshCheckAsleepMinutes: 0 };
const proj = T.makeProject({ 'settings.json': ON, 'classes.json': CLASSES }); process.chdir(proj);
const P = require(path.join(proj, 'services/classroom/17-classroom-push.js'));
const S = require(path.join(proj, '19-settings.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await sleep(10); } return false; };
const watch = (n, about) => [String(n), JSON.stringify([[[n, [about]]]])];
const SECRET = 'made-up-cookie-value';
const sign = () => ({
  key: 'k', body: '[]', contentType: 'application/json+protobuf', authuser: '0', suffix: '', channelType: null,
  cookies: [{ name: 'SAPISID', value: SECRET }, { name: 'SID', value: 'old' }],
  watches: [watch(1, 'pu.900000000000'), watch(2, 'pc.111111111111'), watch(3, 'pc.222222222222'), watch(4, 'pc.333333333333'), watch(5, 'pc.444444444444'), watch(6, 'pm.111111111111')],
});
// The shapes seen on the real channel, 2026-12-10 to 12-21.
const FIRST = n => [[[[String(n), [['tokentokentoken1']]]]]];
const ROUTINE = [[[['1', [null, null, ['tokentokentoken2']]], ['2', [null, null, ['tokentokentoken2']]]]]];
const CHANGE = n => [[[[String(n), [null, [[[null, 'YmxvYg==', 'a', 'b', ['c', null, 'd'], [[[null, 'e']]], 1, 2]]]]]]]];
const CLASSWORK = n => [[[[String(n), [null, [[[null, null, 'a', 'b', ['c'], [[[null, 'e']]], 1, 2]]]]]]]];
const OVER = [[null, [1]]];

// ---- reading what's sent ----
eq(P.readMessage(CHANGE(4)).changed, ['4'], 'a change names its watch');
eq(P.readMessage(CLASSWORK(3)).changed, ['3'], 'and so does the second message classwork sends');
eq([FIRST(2), ROUTINE, [[null, null, ['id']]], ['noop'], OVER, null, {}, [], [[]], [[['x']]]].map(m => P.readMessage(m).changed.length), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'nothing else is a change');
ok(P.readMessage(OVER).over && !P.readMessage(ROUTINE).over && !P.readMessage([[null, null, ['id']]]).over, '[[null,[1]]] is the end of a channel');
ok(P.readMessage(['noop']).noop && !P.readMessage(ROUTINE).noop, 'a noop is told apart from a routine message');
const cut = P.chunksOf('5\nhello3\nab');
eq([cut.chunks, cut.rest], [['hello'], '3\nab'], 'a piece cut in the middle waits for the rest');
const at = 1766500000;
eq(P.authorization([{ name: 'SAPISID', value: 'v' }], '', at * 1000), `SAPISIDHASH ${at}_${crypto.createHash('sha1').update(`${at} v https://classroom.google.com`).digest('hex')}`, 'the header Google wants');
const bodies = [new URLSearchParams({ count: '2', 'req0___data__': watch(1, 'pu.9')[1], 'req1___data__': watch(2, 'pc.8')[1] }), new URLSearchParams({ 'req0___data__': watch(2, 'pc.8')[1] })].map(String);
eq(P.watchesIn(bodies).size, 2, 'a page that opens its channel twice gives each watch once');
eq(P.watchesFor(sign().watches, P.classesToHear(S.read())).map(t => P.aboutWatch(t).id), ['900000000000', '111111111111', '222222222222'], 'listens for you and your classes, not skipped or archived ones');

// ---- when to listen ----
const want = extra => { const w = P.wanted({ settings: { classroomPush: true }, host: { asleep: false, onBattery: false }, headless: false, heldBack: null, quiet: { paused: false }, ...extra }); return w.on ? 'on' : w.why; };
eq([want({}), want({ settings: {} }), want({ settings: { classroomPush: true, classroomEnabled: false } }), want({ heldBack: 'follows' }), want({ quiet: { paused: true } }), want({ host: null }), want({ host: null, headless: true }), want({ host: { onBattery: true } }), want({ host: { onBattery: true }, settings: { classroomPush: true, freshCheckOnlyWhenCharging: false } })],
  ['on', 'off', 'off', 'off', 'paused', 'app', 'on', 'battery', 'on'], 'the same things that hold automatic checks back');

(async () => {
  // ---- the channel, against a made-up server ----
  const seen = { choose: [], open: [], polls: [] };
  let script = [], refuse = null;
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      if (refuse && refuse(u)) { res.writeHead(401); return res.end('no'); }
      if (u.pathname.endsWith('chooseServer')) { seen.choose.push(req.headers); res.setHeader('Set-Cookie', 'SID=new; Path=/'); return res.end('["gs1"]'); }
      if (req.method === 'POST') { seen.open.push({ headers: req.headers, form: new URLSearchParams(body), q: u.searchParams }); const t = '[[0,["c","sid1","",8,12]]]'; return res.end(`${t.length}\n${t}`); }
      seen.polls.push(u.searchParams);
      const step = script.shift();
      if (!step) return; // hangs, like a quiet channel
      let id = 10 * seen.polls.length;
      for (const [i, p] of step.entries()) {
        const text = JSON.stringify([[++id, p]]), all = `${text.length}\n${text}`;
        // In two pieces, so a message cut anywhere is put back together.
        setTimeout(() => { res.write(all.slice(0, 5)); setTimeout(() => { res.write(all.slice(5)); if (i === step.length - 1 && script.length) res.end(); }, 5); }, i * 30);
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const host = `http://127.0.0.1:${server.address().port}`;
  const listen = async (s, extra = {}) => { const heard = [], ac = new AbortController(); const r = await P.listen(s, { watches: ['w1', 'w2'], signal: ac.signal, host, changed: n => heard.push(...n), ...extra(ac) }); return { r, heard }; };
  script = [[FIRST(1), FIRST(2), ROUTINE], [CHANGE(2), ['noop'], CLASSWORK(3), OVER]];
  const s1 = sign();
  let r = await listen(s1, () => ({}));
  eq([r.r, r.heard], ['over', ['2', '3']], 'hears the changes, and that the channel is over');
  eq([seen.open[0].form.get('count'), seen.open[0].form.get('req1___data__'), seen.open[0].q.get('gsessionid')], ['2', 'w2', 'gs1'], 'opened with its watches');
  ok(/^SAPISIDHASH \d+_[0-9a-f]{40}$/.test(seen.open[0].headers.authorization) && seen.open[0].headers.cookie.includes('SID=new'), 'signed in, with the cookie the server just replaced');
  eq(seen.polls.map(q => q.get('AID')), ['0', '13'], 'each request says how far it has read');
  refuse = u => u.pathname.endsWith('chooseServer');
  eq((await listen(sign(), () => ({}))).r, 'auth', 'a sign-in that isn\'t accepted');
  refuse = null;
  P.TIMES.idle = 150;
  script = [[['noop'], ['noop'], ['noop'], ['noop'], ['noop'], ['noop'], ['noop'], ['noop']]];
  let t0 = Date.now();
  eq((await listen(sign(), () => ({}))).r, 'over', 'a channel with nothing but noops is dead');
  ok(Date.now() - t0 < 1000, 'and noops don\'t keep it going');
  P.TIMES.idle = 90000;
  script = [];
  eq((await listen(sign(), ac => ({ opened: () => setTimeout(() => ac.abort(), 50) }))).r, 'stopped', 'stops when told to');
  server.closeAllConnections(); server.close();
  eq((await listen(sign(), () => ({}))).r.slice(0, 7), 'failed:', 'no server is a failure, not a crash');

  // ---- from messages to checks ----
  const times = { ...P.TIMES, settle: 30, between: 300 };
  let started = [], isBusy = false; const said = [];
  const c = P.checkStarter({ start: k => started.push([k, Date.now()]), busy: () => isBusy, log: l => said.push(l), times });
  t0 = Date.now();
  const draft = setInterval(() => c.heard(), 10); // a teacher writing a draft
  await sleep(450); clearInterval(draft); c.heard(); const lastMessage = Date.now();
  await sleep(500);
  ok(started[0][1] - t0 < 150, 'the first message starts a check almost at once');
  ok(started.length >= 2 && started.length <= 4 && started.every((s, i) => !i || s[1] - started[i - 1][1] >= 290), 'a draft\'s dozens of messages are a few checks, apart');
  ok(started[started.length - 1][1] >= lastMessage && started.every(s => s[0] === 'quick'), 'with one after the last message, all quick');
  started = []; isBusy = true; await sleep(300); c.heard(); await sleep(120);
  eq(started.length, 0, 'waits for a check that\'s running');
  isBusy = false; await until(() => started.length);
  eq(started.length, 1, 'and then runs its own');
  ok(said.every(l => /something changed/.test(l)), 'the log says why');
  said.length = started.length = 0; await sleep(310); c.soon(); await until(() => started.length);
  ok(said.length === 1 && !/something changed/.test(said[0]) && /missed/.test(said[0]), 'and doesn\'t say Classroom did when it\'s only catching up');
  said.length = started.length = 0; await sleep(310); c.soon(); c.heard(); await until(() => started.length);
  ok(/something changed/.test(said[0]) && started.length === 1, 'unless it did meanwhile');

  // ---- all of it together ----
  const hostState = extra => fs.writeFileSync('host-state.json', JSON.stringify({ at: Date.now(), asleep: false, onBattery: false, ...extra }));
  hostState(); fs.writeFileSync('last-collection.json', '[]');
  const lines = [], opens = []; let copies = 0, copyAnswer = () => ({ sign: { ...sign(), n: ++copies } }); started = [];
  const fast = { ...P.TIMES, look: 40, refresh: 60, reopen: 10, settle: 20, between: 50, gap: 100, retry: [40, 80, 5000] };
  let internet = true, asked = 0;
  const stop = P.startListening({
    reach: async () => { asked++; return internet; },
    start: k => started.push(k), log: l => lines.push(l), times: fast, copySign: async () => copyAnswer(),
    open: (s, o) => new Promise(resolve => { opens.push({ s, o, end: resolve }); o.signal.addEventListener('abort', () => resolve('stopped')); setTimeout(() => { o.opened(); o.alive(); }, 5); }),
  });
  await until(() => (P.readState() || {}).state === 'listening');
  eq(P.readState().state, 'listening', 'it says it\'s listening');
  eq(opens[0].o.watches.length, 3, 'to you and the two classes');
  await sleep(100); eq(started.length, 0, 'no catching up right after a check');
  opens[0].o.changed(['2']); await until(() => started.length);
  eq(started, ['quick'], 'a change runs a quick check');
  ok(P.readState().lastChange > 0, 'and is noted');
  await until(() => copies === 2);
  eq([copies, opens.length], [2, 1], 'the next sign-in is copied while the channel is still open');
  opens[0].end('over'); await until(() => opens.length === 2);
  eq([opens[1].s.n, copies], [2, 2], 'and used for the next one');
  eq(P.readState().state, 'listening', 'which Settings doesn\'t notice');
  // Away for a while, with the last check long ago.
  const old = new Date(Date.now() - 3600e3); fs.utimesSync('last-collection.json', old, old); started = [];
  S.write('quietHours', true); S.write('quietHoursStart', '00:00'); S.write('quietHoursEnd', '23:59');
  await until(() => P.readState().state === 'waiting');
  eq(P.readState().why, 'paused', 'quiet hours stop it');
  await sleep(200); eq(started.length, 0, 'nothing runs in them');
  S.write('quietHours', false); await until(() => started.length);
  eq(started, ['quick'], 'one check for what was missed');
  // The internet goes away, for longer than any wait between tries.
  await until(() => P.readState().state === 'listening');
  internet = false; const openings = opens.length; asked = 0;
  opens[opens.length - 1].end('failed: terminated');
  await until(() => P.readState().state === 'waiting');
  eq(P.readState().why, 'internet', 'says when there\'s no internet');
  const then = copies; await sleep(500);
  ok(asked > 5 && copies === then && opens.length === openings, 'asks for it again and again, without opening a browser');
  internet = true; t0 = Date.now();
  await until(() => P.readState().state === 'listening');
  ok(Date.now() - t0 < 300, `and listens again right after it's back (${Date.now() - t0} ms)`);
  // A sign-in Google refuses.
  copyAnswer = () => { copies++; return { signedOut: true }; }; copies = 0;
  const open = opens[opens.length - 1]; await until(() => copies > 0); open.end('auth');
  await until(() => P.readState().state === 'signedOut');
  eq(P.readState().state, 'signedOut', 'says when it needs a sign-in');
  await sleep(400); ok(copies < 8, `and doesn't open a browser over and over (${copies})`);
  S.write('classroomPush', false); await until(() => !fs.existsSync('live/classroom-push.json'));
  ok(P.readState() === null && !fs.existsSync('live/classroom-push.json'), 'switched off, it\'s gone');
  stop();
  const files = fs.readdirSync('live').map(f => fs.readFileSync(path.join('live', f), 'utf8')).join('');
  ok(![files, lines.join('\n')].some(t => t.includes(SECRET) || /Chemistry|History/.test(t)), 'no sign-in in a file or a log, and no class names');

  // ---- the browser profile ----
  t0 = Date.now(); await P.askForProfile(); ok(Date.now() - t0 < 100, 'a check doesn\'t wait when nothing has the profile');
  const holder = cp.spawn(process.execPath, ['-e', `const fs=require('fs');fs.writeFileSync('classroom-push.lock',String(process.pid));setInterval(()=>{if(fs.existsSync('classroom-push.stop')){fs.rmSync('classroom-push.lock');process.exit()}},20)`], { cwd: proj });
  await until(() => P.capturing());
  t0 = Date.now(); ok(await P.askForProfile(), 'a check asks for the profile');
  ok(!P.capturing() && Date.now() - t0 < 2000 && !fs.existsSync('classroom-push.stop'), 'and gets it');
  holder.kill();
  fs.writeFileSync('classroom-push.lock', String(process.pid)); fs.utimesSync('classroom-push.lock', old, old);
  ok(!P.capturing(), 'one left behind isn\'t waited for, even if something has its process id');
  fs.writeFileSync('.collection-lock', String(process.pid)); fs.rmSync('classroom-push.lock');
  const during = await P.captureApart({ classId: CLASSES[0].id, account: 0 });
  eq([during, fs.existsSync('classroom-push.lock')], [{ busy: true }, false], 'a sign-in isn\'t copied during a check');
  fs.rmSync('.collection-lock');

  // ---- settings and the page ----
  ok(S.DEFAULTS.classroomPush === false && S.validate('classroomPush', true).ok, 'off by default');
  ok(require(path.join(proj, '58-sync.js')).SHARED_SETTINGS.includes('classroomPush'), 'a follower changes it for the computer that checks');
  S.write('classroomPush', true);
  fs.writeFileSync('live/classroom-push.json', JSON.stringify({ state: 'listening', why: null, since: Date.now(), lastChange: Date.now() }));
  const page = require(path.join(proj, '08-page.js'));
  T.redraw(proj);
  const html = fs.readFileSync('summary.html', 'utf8');
  const { JSDOM } = T.jsdom();
  ok(!!new JSDOM(html).window.document.querySelector('[data-section="svc-classroom"] [data-bool-key="classroomPush"]'), 'the switch is on Classroom\'s own page');
  ok(/data-bool-key="classroomPush" checked/.test(html) && /Listening · last change at \d/.test(html), 'the switch in Settings, with how it\'s going');
  const status = require(path.join(proj, '17-api.js')).HANDLERS['/api/status'];
  const answer = status(require(path.join(proj, '17-api.js')).gather());
  ok(answer.classroomPush && answer.classroomPush.state === 'listening' && /T/.test(answer.classroomPush.since), 'and in /api/status');
  T.done();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
