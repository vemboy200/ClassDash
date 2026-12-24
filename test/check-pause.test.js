// Automatic checks stopped on purpose (71-check-pause.js): quiet hours and a
// pause, the one check afterwards, the API and the page. Never starts a real
// check: tick() gets a stand-in, and the server's automatic checks are off.
// A zone with daylight saving, whatever computer this runs on. Before any Date.
process.env.TZ = 'America/Los_Angeles';
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process');
const proj = T.makeProject({ 'settings.json': { language: 'en' } }); process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const P = require(path.join(proj, '71-check-pause.js'));
const S = require(path.join(proj, '52-check-schedule.js'));
const store = require(path.join(proj, '19-settings.js'));
const HOUR = 3600e3, MIN = 60e3;
const at = text => new Date(text).getTime();   // local time, no zone
const night = { quietHours: true, quietHoursStart: '23:00', quietHoursEnd: '06:00' };

// ---- quiet hours ----
const until = (settings, when) => { const s = P.state(settings, typeof when === 'number' ? when : at(when), null); return s.paused ? s.until : null; };
ok('off by default', store.read().quietHours === false && until(store.read(), '2026-01-15T02:00') === null);
ok('before midnight: until tomorrow morning', until(night, '2026-01-15T23:30') === at('2026-01-16T06:00'));
ok('after midnight: until this morning', until(night, '2026-01-16T00:00') === at('2026-01-16T06:00') && until(night, '2026-01-16T05:59') === at('2026-01-16T06:00'));
ok('they start on the minute and end on the minute', until(night, '2026-01-15T22:59:59') === null && until(night, '2026-01-15T23:00') !== null && until(night, '2026-01-16T06:00') === null);
ok('over the end of a year', until(night, '2026-12-31T23:30') === at('2027-01-01T06:00'));
const school = { quietHours: true, quietHoursStart: '08:00', quietHoursEnd: '15:00' };
ok('hours inside one day', until(school, '2026-01-15T12:00') === at('2026-01-15T15:00') && until(school, '2026-01-15T16:00') === null && until(school, '2026-01-15T03:00') === null);
ok('the same time twice is no hours, not the whole day', until({ ...night, quietHoursEnd: '23:00' }, '2026-01-15T23:30') === null);
ok('a broken time (settings.json by hand) never stops checking', until({ ...night, quietHoursEnd: '6am' }, '2026-01-15T23:30') === null);

// ---- daylight saving: 2026-03-08 loses 2:00-3:00, 2026-11-01 has 1:00-2:00 twice ----
ok('spring: still ends at 6:00 by the clock', until(night, '2026-03-07T23:30') === at('2026-03-08T06:00'));
ok('...a night of 6 hours', at('2026-03-08T06:00') - at('2026-03-07T23:00') === 6 * HOUR);
ok('fall: still ends at 6:00 by the clock', until(night, '2026-10-31T23:30') === at('2026-11-01T06:00'));
ok('...a night of 8 hours', at('2026-11-01T06:00') - at('2026-10-31T23:00') === 8 * HOUR);
ok('an end the change skips (2:30) comes at 3:30', until({ ...night, quietHoursEnd: '02:30' }, '2026-03-07T23:30') === at('2026-03-08T03:30'));
{
  // Minute by minute through the night with 1:00-2:00 twice.
  const s = { ...night, quietHoursEnd: '01:30' };
  let ends = 0, was = true;
  for (let t = at('2026-10-31T23:00'); t < at('2026-11-01T12:00'); t += MIN) { const q = until(s, t) !== null; if (was && !q) ends++; was = q; }
  ok('an end that happens twice (1:30) ends them once', ends === 1, String(ends));
}

// ---- a pause ----
const now0 = at('2026-01-15T12:00');
for (const [what, end] of [['no end', undefined], ['an empty end', ''], ['words', 'tonight'], ['a date with no time', '2026-01-16'], ['an impossible date', '2026-13-45T10:00'], ['one in the past', '2026-01-15T11:00'], ['zero minutes', '0'], ['negative minutes', '-5']]) {
  const r = P.pause(end, now0);
  ok(`a pause with ${what} is refused`, r.ok === false && !!r.why && !fs.existsSync(P.PAUSE_FILE), JSON.stringify(r));
}
ok('minutes', P.pause('90', now0).until === now0 + 90 * MIN && P.pausedUntil(now0) === now0 + 90 * MIN);
ok('an ISO time with a zone', P.pause('2026-01-15T22:00:00Z', now0).until === Date.parse('2026-01-15T22:00:00Z'));
ok('...as Home Assistant prints one', P.pause('2026-01-15 14:30:00.123456-08:00', now0).until === at('2026-01-15T14:30:00.123'));
ok('...and without a zone, this computer\'s', P.pause('2026-01-15T14:30', now0).until === at('2026-01-15T14:30'));
const long = P.pause('99999', now0);
ok('longer than a day is cut to a day, and says so', long.ok && long.capped && long.until === now0 + 24 * HOUR);
ok('over by itself when it ends', P.pausedUntil(now0 + 24 * HOUR - 1) !== null && P.pausedUntil(now0 + 24 * HOUR) === null);
fs.writeFileSync(P.PAUSE_FILE, JSON.stringify({ until: now0 + 9 * 24 * HOUR }));
ok('a file edited to last for days isn\'t believed', P.pausedUntil(now0) === null);
fs.writeFileSync(P.PAUSE_FILE, '{broken');
ok('a broken file is no pause', P.pausedUntil(now0) === null);
fs.unlinkSync(P.PAUSE_FILE);

// ---- both at once ----
{
  const t = at('2026-01-15T23:30');
  const inside = P.state(night, t, at('2026-01-16T02:00'));
  ok('a pause ending inside quiet hours goes on to their end', inside.reason === 'pause' && inside.until === at('2026-01-16T06:00') && inside.pausedUntil === at('2026-01-16T02:00'), JSON.stringify(inside));
  ok('...also one started before them', P.state(night, at('2026-01-15T20:00'), at('2026-01-16T01:00')).until === at('2026-01-16T06:00'));
  ok('a pause outlasting them goes on to its own', P.state(night, t, at('2026-01-16T09:00')).until === at('2026-01-16T09:00'));
  ok('the next change is the nearer edge', P.nextChange(night, t, at('2026-01-16T02:00')) === at('2026-01-16T02:00') && P.nextChange(night, at('2026-01-15T12:00'), null) === at('2026-01-15T23:00'));
}

// ---- the schedule, minute by minute, with a stand-in check that takes a minute ----
const runs = [];
const collected = t => { fs.writeFileSync('last-collection.json', '[]'); fs.utimesSync('last-collection.json', new Date(t), new Date(t)); };
const stamp = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function minuteByMinute(from, to, each = () => {}) {
  runs.length = 0;
  for (let t = at(from); t <= at(to); t += MIN) {
    each(t);
    S.tick({ headless: true, log: () => {}, now: t, start: () => { runs.push(stamp(t)); collected(t + MIN); } });
  }
  return runs.join(' ');
}
const fresh = (settings) => { for (const f of [P.PAUSE_FILE, P.OWED_FILE]) fs.rmSync(f, { force: true }); fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', freshCheckAwakeMinutes: 300, ...settings })); };

fresh(night); collected(at('2026-01-15T22:00'));
let got = minuteByMinute('2026-01-15T22:30', '2026-01-16T06:20');
ok('nothing overnight, one check when they end', got === '06:00', got);
fresh(night); collected(at('2026-01-15T22:00'));
got = minuteByMinute('2026-01-15T22:30', '2026-01-16T10:59', t => { if (t === at('2026-01-16T04:00')) collected(t); });
ok('somebody checked at 4:00: still one at 6:00, not at 9:00, and no second one', got === '06:00', got);
fresh(night); collected(at('2026-01-15T22:00'));
got = minuteByMinute('2026-01-15T22:30', '2026-01-16T10:00', t => { if (t === at('2026-01-16T05:58')) collected(t); });
ok('...checked at 5:58: that was the one', got === '', got);
fresh(night); collected(at('2026-10-31T22:00'));
got = minuteByMinute('2026-10-31T22:30', '2026-11-01T06:30');
ok('one on the night the clocks go back', got === '06:00', got);
fresh(night); collected(at('2026-03-07T22:00'));
got = minuteByMinute('2026-03-07T22:30', '2026-03-08T06:30');
ok('...and the night they go forward', got === '06:00', got);

fresh({}); collected(at('2026-01-15T11:50')); P.pause('60', now0);
got = minuteByMinute('2026-01-15T12:00', '2026-01-15T14:00');
ok('a pause: nothing until it ends, then one, before the interval is up', got === '13:00', got);
ok('...and its files are gone', !fs.existsSync(P.PAUSE_FILE) && !P.isOwed());
fresh({}); collected(at('2026-01-15T11:50')); P.pause('60', now0);
got = minuteByMinute('2026-01-15T13:30', '2026-01-15T14:00');
ok('it ended while the server was off: one check when it\'s back', got === '13:30', got);
fresh(night); collected(at('2026-01-15T22:55')); P.pause('2026-01-16T02:00', at('2026-01-15T22:58'));
got = minuteByMinute('2026-01-15T22:58', '2026-01-16T07:00');
ok('both at once: one check, when the last of them ends', got === '06:00', got);
fresh({}); collected(at('2026-01-15T11:30')); P.pause('300', now0);
got = minuteByMinute('2026-01-15T12:00', '2026-01-15T13:00', t => { if (t === at('2026-01-15T12:20')) ok('resuming ends it', P.resume(t) === true && P.pausedUntil(t) === null); });
ok('...with one check at the next tick', got === '12:20', got);
fresh({}); collected(at('2026-01-15T11:55'));
got = minuteByMinute('2026-01-15T12:00', '2026-01-15T13:00', t => { if ((t / MIN) % 2) P.resume(t); else P.pause('60', t); });
ok('an automation pausing and resuming every minute can\'t check more than every 10', got.split(' ').length <= 5, got);
fresh({}); collected(at('2026-01-15T11:50'));
ok('resuming with no pause owes nothing', P.resume(now0) === false && !P.isOwed());
fresh({ freshCheckAwakeMinutes: 0 }); collected(at('2026-01-15T08:00')); P.pause('30', now0);
got = minuteByMinute('2026-01-15T12:00', '2026-01-15T13:00');
ok('automatic checks turned off: the end of a pause doesn\'t start one', got === '', got);
{
  const base = { settings: { freshCheckAwakeMinutes: 60 }, headless: false, minutes: 30, running: false, owed: true };
  ok('an owed check still waits for the charger, the app and a check that\'s running', S.decide({ ...base, host: { asleep: false, onBattery: true } }).why === 'on battery'
    && S.decide({ ...base, host: null }).why === 'no app reporting' && S.decide({ ...base, host: { asleep: false, onBattery: false }, running: true }).why === 'a check is running');
  ok('...and is a full one with the screen off', S.decide({ ...base, settings: { freshCheckAsleepMinutes: 60 }, host: { asleep: true, onBattery: false } }).kind === 'full');
}

// ---- a computer following another ----
{
  const sync = require(path.join(proj, '58-sync.js'));
  ok('the hours are shared with the computer that checks', ['quietHours', 'quietHoursStart', 'quietHoursEnd'].every(k => sync.SHARED_SETTINGS.includes(k)));
  ok('a pause is made there, and copied back', sync.RUNS_ON_MASTER.has('pauseChecks') && sync.RUNS_ON_MASTER.has('resumeChecks') && sync.isCopied('check-pause.json') && !sync.isCopied('check-owed.json'));
  fresh({}); P.pause('60', now0); P.setOwed(true);
  const f = P.follow({}, now0 + 2 * HOUR, false);
  ok('the follower owes no check, and leaves the copied file alone', !f.owed && !P.isOwed() && fs.existsSync(P.PAUSE_FILE));
}

// ---- the settings ----
fresh({});
ok('a time is saved as HH:MM', store.validate('quietHoursStart', '7:05').value === '07:05');
ok('...and only a time', ['', '24:00', '7', '07:60', 'late'].every(v => store.validate('quietHoursStart', v).ok === false));

// ---- a real server, and the page ----
(async () => {
  const port = 20100 + Math.floor(Math.random() * 300);
  let srv = null;
  const stop = async () => { if (!srv) return; const gone = new Promise(r => srv.on('exit', r)); srv.kill('SIGTERM'); await gone; srv = null; };
  process.on('exit', () => { try { if (srv) srv.kill('SIGKILL'); } catch {} });
  let token = '';
  const call = (method, urlPath, body) => new Promise(resolve => {
    const r = https.request({ host: '127.0.0.1', port, path: urlPath, method, rejectUnauthorized: false, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, body: json }); });
    });
    r.on('error', () => resolve({ status: 0 })); r.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const start = async () => {
    srv = cp.spawn('node', ['17-api.js', '--port', String(port)], { cwd: proj, stdio: ['ignore', fs.openSync('server-log.txt', 'a'), fs.openSync('server-log.txt', 'a')] });
    for (let i = 0; i < 80; i++) { await sleep(150); token = T.apiKey() || ''; if (token && (await call('GET', '/api/status')).status === 200) return; }
    throw new Error('the server did not start');
  };
  const listen = urlPath => {
    const events = [];
    https.get({ host: '127.0.0.1', port, path: urlPath, rejectUnauthorized: false, headers: { Authorization: `Bearer ${token}` } }, res => {
      let buffer = ''; res.setEncoding('utf8');
      res.on('data', c => { buffer += c; let end; while ((end = buffer.indexOf('\n\n')) !== -1) { const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const name = /^event: (.*)$/m.exec(block), data = /^data: (.*)$/m.exec(block); if (name && data) events.push({ name: name[1], data: JSON.parse(data[1]) }); } });
      res.on('error', () => {});
    }).on('error', () => {});
    return events;
  };
  const wait = async (test, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = test(); if (v) return v; await sleep(50); } return null; };

  // Made while no hours are set: this part runs by the real clock.
  fresh({ freshCheckAwakeMinutes: 60 }); collected(Date.now());
  await start();
  const idle = (await call('GET', '/api/status')).body.automaticChecks;
  ok('/api/status: not paused', JSON.stringify(idle) === JSON.stringify({ paused: false, reason: null, until: null, pausedUntil: null }), JSON.stringify(idle));
  for (const body of [undefined, {}, { minutes: null }, { minutes: 'soon' }, { minutes: -5 }, { minutes: 0 }, { minutes: true }, { until: 'tomorrow' }, { until: 1234 }, { until: '2020-01-01T00:00:00Z' }, { minutes: 5, until: '2099-01-01T00:00:00Z' }, []]) {
    const r = await call('POST', '/api/checks/pause', body);
    if (r.status !== 400 || !r.body.error) ok(`refused: ${JSON.stringify(body)}`, false, JSON.stringify(r));
  }
  ok('a pause with no proper end is a 400, and pauses nothing', (await call('GET', '/api/status')).body.automaticChecks.paused === false);
  ok('GET doesn\'t pause', (await call('GET', '/api/checks/pause')).status === 405);
  const key = token; token = 'wrong';
  ok('nor does a wrong key', (await call('POST', '/api/checks/pause', { minutes: 5 })).status === 401);
  token = key;

  const program = listen('/api/stream'), page = listen('/api/stream?view=dashboard'), phone = listen('/api/stream?view=changes');
  await wait(() => program.length && page.length && phone.length);
  const paused = await call('POST', '/api/checks/pause', { minutes: '480' });
  const a = paused.body.automaticChecks;
  ok('paused, minutes as text too', paused.status === 200 && paused.body.ok && a.paused && a.reason === 'pause' && a.until === a.pausedUntil && Math.abs(Date.parse(a.until) - Date.now() - 480 * MIN) < 5000, JSON.stringify(paused));
  ok('a program hears', !!await wait(() => program.some(e => e.name === 'update' && e.data.status.automaticChecks.paused)));
  ok('an open page hears, with Resume', !!await wait(() => page.some(e => e.data.values && e.data.values.pieces && /paused until[\s\S]*resumeChecks/.test(e.data.values.pieces.updated || ''))));
  ok('the phone hears', !!await wait(() => phone.some(e => e.name === 'changed')));
  ok('more than a day is cut, and the answer says so', (r => r.body.capped === true && Date.parse(r.body.automaticChecks.until) - Date.now() <= 24 * HOUR)(await call('POST', '/api/checks/pause', { minutes: 5000 })));

  await stop(); await start();
  ok('still paused after a restart', (await call('GET', '/api/status')).body.automaticChecks.paused === true);
  const resumed = await call('POST', '/api/checks/resume');
  ok('resumed, with no body', resumed.status === 200 && resumed.body.resumed === true && resumed.body.automaticChecks.paused === false && P.isOwed(), JSON.stringify(resumed));
  ok('resuming again is fine', (r => r.status === 200 && r.body.resumed === false)(await call('POST', '/api/checks/resume')));

  // One that ends by itself, restarted so the schedule's first look sees it.
  await stop();
  P.pause(new Date(Date.now() + 9000).toISOString());
  await start();
  const later = listen('/api/stream'), laterPage = listen('/api/stream?view=dashboard');
  ok('(it was still on)', !!await wait(() => later.length && later[0].data.status.automaticChecks.paused), JSON.stringify(later[0] && later[0].data.status.automaticChecks));
  const ended = await wait(() => later.find(e => e.name === 'update' && !e.data.status.automaticChecks.paused), 15000);
  ok('when it ends by itself, a program hears without asking', !!ended);
  ok('...and so does the page', !!await wait(() => laterPage.some(e => e.data.values && e.data.values.pieces && e.data.values.pieces.updated && !/checks-paused/.test(e.data.values.pieces.updated))));
  ok('the server\'s log says so, with no errors', (log => /automatic checks: back on/.test(log) && !/failed|unexpected/.test(log))(fs.readFileSync('server-log.txt', 'utf8')), fs.readFileSync('server-log.txt', 'utf8'));
  await stop();

  // The page, opened with a stand-in for the app's bridge.
  const { JSDOM, VirtualConsole } = T.jsdom();
  const open = async () => {
    T.redraw(proj);
    const posted = [];
    const dom = await JSDOM.fromFile(path.join(proj, 'summary.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole(), beforeParse(w) {
      w.Element.prototype.scrollIntoView = function () {};
      w.webkit = { messageHandlers: { classdash: { postMessage: m => posted.push(m) } } };
    } });
    await sleep(300);
    return { w: dom.window, d: dom.window.document, posted };
  };
  fresh({ freshCheckAwakeMinutes: 60 });
  let { w, d, posted } = await open();
  ok('not paused: the sidebar says nothing', !d.querySelector('.nav-updated .checks-paused'));
  const buttons = d.querySelectorAll('.check-status-panel .checks-pause button');
  ok('the status panel and Settings → Checking offer a pause', buttons.length === 4 && d.querySelectorAll('[data-section="fetching"] .checks-pause button').length === 4);
  buttons[2].click();
  const sent = posted.find(m => m.action === 'pauseChecks');
  ok('8 h asks for 480 minutes', !!sent && sent.arg === '480', JSON.stringify(sent));
  w.classdashBridgeResult(sent.id, { ok: false, why: 'disk full' });
  ok('a failure is shown', /disk full/.test(d.querySelector('.check-status-panel .checks-paused-result').textContent));
  ok('the hours are time fields, as saved', d.querySelector('[data-key="quietHoursStart"]').type === 'time' && w.collectSettings().quietHoursStart === '23:00' && w.collectSettings().quietHours === false && !w.settingsDirty());
  w.close();
  P.pause('60');
  ({ w, d, posted } = await open());
  ok('paused: the sidebar says until when', /^Automatic checks paused until \d/.test(d.querySelector('.nav-updated .checks-paused').textContent), d.querySelector('.nav-updated').textContent);
  d.querySelector('.nav-updated .checks-paused button').click();
  ok('...and Resume resumes', posted.some(m => m.action === 'resumeChecks'));
  ok('...with no pause buttons beside it', !d.querySelector('.checks-pause'));
  w.close();
  // Quiet hours around right now, whatever time that is.
  const clock = ms => stamp(Date.now() + ms);
  fresh({ freshCheckAwakeMinutes: 60, quietHours: true, quietHoursStart: clock(-2 * HOUR), quietHoursEnd: clock(2 * HOUR) });
  ({ w, d } = await open());
  ok('quiet hours say so, without Resume', /^Quiet hours: /.test(d.querySelector('.nav-updated .checks-paused').textContent) && !d.querySelector('.nav-updated button'));
  w.close();
  fresh({ freshCheckAwakeMinutes: 0, quietHours: true, quietHoursStart: clock(-2 * HOUR), quietHoursEnd: clock(2 * HOUR) });
  ({ w, d } = await open());
  ok('with no automatic checks there\'s nothing to say or pause', !d.querySelector('.checks-paused') && !d.querySelector('.checks-pause'));
  w.close();
  console.log('check-pause: done');
  process.exit();
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
