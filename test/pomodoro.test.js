// The workspace's focus timer (76-pomodoro.js): the time worked out from
// when a stretch ends (through a sleep, a reload, a clock set back), what
// comes after what, focused time per assignment, one timer for two
// processes changing it at once, and its panel in the desk.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), cp = require('child_process');
const { JSDOM, VirtualConsole } = T.jsdom();
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIN = 60000;

const due = new Date(Date.now() + 2 * 86400000).toISOString();
const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'a@b', canvas: '' },
  'last-collection.json': [{ id: 'made-up-1', title: 'Cell worksheet', class: 'Made-up Biology', due_at: due, link: 'https://example.test/1', status: 'assigned' }],
});
process.chdir(proj);
const P = require(path.join(proj, '76-pomodoro.js'));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const act = given => JSON.parse(T.run(proj, '21-notifier-actions.js', ['studyTimer', b64(given)]).stdout.trim().split('\n').pop());
const TIMER = path.join(proj, 'workspace', 'timer.json');

(async () => {
  // ── the time ──
  const t0 = Date.parse('2026-10-12T15:00:00Z');
  let s = P.fresh();
  ok('25 minutes of focus, a 5 minute break, 15 after four, no sound', s.left === 25 * MIN && s.lengths.short === 5 && s.lengths.long === 15 && s.lengths.every === 4 && s.sound === false);
  P.apply(s, { op: 'start' }, t0);
  ok('running is only the moment it ends', s.running && s.endsAt === t0 + 25 * MIN);
  P.apply(s, { op: 'pause' }, t0 + 10 * MIN);
  ok('a pause keeps what was left', !s.running && s.left === 15 * MIN && !('endsAt' in s));
  P.apply(s, { op: 'start' }, t0 + 60 * MIN);
  ok('...and goes on from there, however long it was', s.endsAt === t0 + 75 * MIN);
  ok('not over a millisecond early', P.apply(s, { op: 'state' }, t0 + 75 * MIN - 1).justEnded === false && s.running);
  // Asleep for hours: the first look settles it, as of when it ended.
  const r = P.apply(s, { op: 'state' }, t0 + 400 * MIN);
  ok('slept through the end: over, when it really ended, with the break waiting for Start', r.justEnded && !s.running && s.phase === 'short' && s.left === 5 * MIN && s.ended.phase === 'focus' && s.ended.at === t0 + 75 * MIN, JSON.stringify(s));
  ok('only the first look ends it', P.apply(s, { op: 'state' }, t0 + 401 * MIN).justEnded === false && s.round === 1);

  s = P.fresh();
  P.apply(s, { op: 'start' }, t0);
  P.apply(s, { op: 'skip' }, t0 + 26 * MIN);
  ok('Skip pressed as the focus ended skips nothing else: the break is still there', s.phase === 'short' && s.round === 1);

  s = P.fresh();
  const order = [];
  let now = t0;
  for (let i = 0; i < 9; i++) { order.push(s.phase); P.apply(s, { op: 'start' }, now); now = s.endsAt; P.apply(s, { op: 'state' }, now); }
  ok('a long break after four focuses, then from the start', order.join() === 'focus,short,focus,short,focus,short,focus,long,focus', order.join());
  s = P.fresh();
  for (let i = 0; i < 8; i++) P.apply(s, { op: 'skip' }, t0);
  ok('skipped focuses don\'t count towards the long break', s.phase === 'focus' && s.round === 0);

  // ── lengths ──
  s = P.fresh();
  P.apply(s, { op: 'lengths', lengths: { focus: 50 } }, t0);
  ok('a new length shows at once, the others stay', s.left === 50 * MIN && s.lengths.short === 5);
  P.apply(s, { op: 'lengths', lengths: { focus: 0, short: 'x', every: 99 } }, t0);
  ok('lengths that make no sense are refused', s.lengths.focus === 50 && s.lengths.short === 5 && s.lengths.every === 4);
  P.apply(s, { op: 'start' }, t0);
  P.apply(s, { op: 'lengths', lengths: { focus: 10 } }, t0 + MIN);
  ok('a focus under way keeps its end', s.endsAt === t0 + 50 * MIN && s.lengths.focus === 10);

  // ── focused time ──
  s = P.fresh();
  P.apply(s, { op: 'assign', id: 'a', title: 'Essay' }, t0);
  P.apply(s, { op: 'start' }, t0);
  P.apply(s, { op: 'pause' }, t0 + 10 * MIN);
  P.apply(s, { op: 'start' }, t0 + 30 * MIN);
  P.apply(s, { op: 'assign', id: 'b', title: 'Lab' }, t0 + 35 * MIN);
  P.apply(s, { op: 'state' }, t0 + 500 * MIN);
  ok('focused time goes to the assignment it was spent on, pauses and sleep left out', s.totals.a.ms === 15 * MIN && s.totals.b.ms === 10 * MIN, JSON.stringify(s.totals));
  P.apply(s, { op: 'start' }, t0 + 500 * MIN);
  P.apply(s, { op: 'state' }, t0 + 600 * MIN);
  ok('a break isn\'t focus', s.totals.b.ms === 10 * MIN);
  P.apply(s, { op: 'start' }, t0);
  P.apply(s, { op: 'pause' }, t0 - 60 * MIN);
  ok('a clock set back takes nothing away, and leaves at most a whole focus', s.totals.b.ms === 10 * MIN && s.left === 25 * MIN);
  P.apply(s, { op: 'forget', id: 'b' }, t0);
  ok('an assignment\'s time can be cleared', !s.totals.b && s.totals.a);
  P.apply(s, { op: 'assign', id: '__proto__', title: 'x' }, t0);
  P.apply(s, { op: 'start' }, t0); P.apply(s, { op: 'pause' }, t0 + MIN);
  ok('an odd id breaks nothing', ({}).title === undefined);

  // ── the file ──
  ok('the action starts it', act({ op: 'start' }).timer.running);
  const saved = JSON.parse(fs.readFileSync(TIMER, 'utf8'));
  ok('...and a new process finds it running, with the same end', act({ op: 'state' }).timer.endsAt === saved.endsAt);
  ok('...telling the open windows with a number and nothing else', /^window\.classdashStudyTimer = "\d+-\d+";\n$/.test(fs.readFileSync(path.join(proj, 'live', 'study-timer.js'), 'utf8')));
  const stamp = fs.statSync(path.join(proj, 'live', 'study-timer.js')).mtimeMs;
  act({ op: 'state' });
  ok('...and only looking doesn\'t', fs.statSync(path.join(proj, 'live', 'study-timer.js')).mtimeMs === stamp);
  ok('the assignments to pick from are the ones not done', JSON.stringify(act({ op: 'assignments' }).assignments) === '[{"id":"made-up-1","title":"Cell worksheet","class":"Made-up Biology"}]', JSON.stringify(act({ op: 'assignments' })));
  act({ op: 'assign', id: 'x', title: 'Secret title' });
  ok('titles never go in the log', !fs.readFileSync(path.join(proj, 'notifier-log.txt'), 'utf8').includes(b64({ op: 'assign', id: 'x', title: 'Secret title' })));
  ok('nonsense is refused', act('x').ok === false && act({ op: 'explode' }).ok === false);

  // Two windows at once: every change is kept.
  fs.rmSync(TIMER);
  const many = Array.from({ length: 6 }, (_, i) => new Promise(done => {
    const code = `const P=require('./76-pomodoro.js');for(let i=0;i<10;i++)P.change({op:'assign',id:'p${i}-'+i,title:'t'},1e6+i*2),P.change({op:'start'},1e6),P.change({op:'pause'},1e6+1000*(i+1)*${i + 1});`;
    cp.spawn(process.execPath, ['-e', code], { cwd: proj, stdio: 'inherit' }).on('close', done);
  }));
  const codes = await Promise.all(many);
  ok('six processes at once: no lost file, no lock left', codes.every(c => c === 0) && JSON.parse(fs.readFileSync(TIMER, 'utf8')).version === 1 && !fs.existsSync(TIMER + '.lock'), codes.join());
  fs.writeFileSync(TIMER, '{broken');
  ok('a file that can\'t be read is an error, not a fresh start', act({ op: 'start' }).ok === false && fs.readFileSync(TIMER, 'utf8') === '{broken');
  fs.rmSync(TIMER);

  // ── in the desk ──
  const D = require(path.join(proj, '50-desk.js'));
  const errors = [], posted = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message)));
  let clock = 0;
  const dom = new JSDOM(D.pageHtml(), { url: 'https://app.test/workspace.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      const real = w.Date.now;
      w.Date.now = () => real() + clock;
      const parent = { postMessage(m) {
        posted.push(m);
        if (m.type !== 'action' || m.id === 'flush') return;
        const reply = result => { const e = new w.Event('message'); Object.assign(e, { data: { cd: 'ws', type: 'result', id: m.id, result } }); Object.defineProperty(e, 'source', { value: parent }); w.dispatchEvent(e); };
        const given = m.action === 'studyTimer' ? JSON.parse(Buffer.from(m.arg, 'base64url')) : null;
        const result = !given ? { ok: true } : given.op === 'assignments' ? P.act(m.arg) : P.change(given, Date.now() + clock);
        setTimeout(() => reply(result), 0);
      } };
      Object.defineProperty(w, 'parent', { value: parent });
    } });
  await sleep(300);
  const w = dom.window, d = w.document;
  const btn = d.querySelector('.pt-btn');
  ok('a Timer button in the top bar, no notice', btn && btn.textContent === 'Timer' && d.querySelector('.pt-notice').hidden);
  btn.click();
  await sleep(300);
  const pop = d.querySelector('.pt-pop');
  ok('it opens the timer, Start ready for the keyboard', pop && pop.querySelector('.pt-time').textContent === '25:00' && d.activeElement === pop.querySelector('.pt-go') && d.activeElement.textContent === 'Start');
  const select = pop.querySelector('select');
  ok('...with the assignments', [...select.options].map(o => o.text).join() === 'No assignment,Cell worksheet · Made-up Biology', [...select.options].map(o => o.text).join());
  select.value = 'made-up-1'; select.dispatchEvent(new w.Event('change'));
  await sleep(50);
  pop.querySelector('.pt-go').click();
  await sleep(50);
  ok('running: Pause, and the button says so', pop.querySelector('.pt-go').textContent === 'Pause' && /^Focus 2[45]:/.test(btn.textContent) && btn.classList.contains('on'), btn.textContent);
  clock = 20 * MIN;
  await sleep(1100);
  ok('twenty minutes later without a tick between: the right time, and the time focused so far', /^Focus 0[45]:/.test(btn.textContent) && /20 min/.test(pop.querySelector('.pt-total').textContent), btn.textContent + ' ' + pop.querySelector('.pt-total').textContent);
  // Another window pauses it.
  P.change({ op: 'pause' }, Date.now() + clock);
  const e = new w.Event('message'); Object.assign(e, { data: { cd: 'ws', type: 'timer' } }); Object.defineProperty(e, 'source', { value: w.parent }); w.dispatchEvent(e);
  await sleep(100);
  ok('paused in another window: paused here', pop.querySelector('.pt-go').textContent === 'Continue');
  pop.querySelector('.pt-go').click();
  await sleep(50);
  clock = 90 * MIN;
  await sleep(1200);
  const notice = d.querySelector('.pt-notice');
  ok('over: a quiet notice with the break ready, no sound made', !notice.hidden && /Focus time is over/.test(notice.textContent) && notice.querySelector('.pt-next').textContent === 'Start break' && notice.getAttribute('role') === 'status' && errors.length === 0, errors.join());
  notice.querySelector('.pt-x').click();
  await sleep(50);
  ok('...and it can be put away', notice.hidden && P.change({ op: 'state' }).timer.ended === null);
  pop.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok('Escape shuts the timer, not the workspace, and goes back to its button', !d.querySelector('.pt-pop') && !posted.some(m => m.type === 'close') && d.activeElement === btn);
  dom.window.close();

  // The main page passes the news on, once per change.
  const page = fs.readFileSync(path.join(proj, '08-page.js'), 'utf8');
  const start = page.indexOf('var studyTimerSeen = null;');
  const src = page.slice(start, page.indexOf('// Reads chat-live/answer.js', start));
  const sent = [], win = { classdashStudyTimer: '1-1' }, panel = { hidden: false };
  const check = new Function('document', 'loadLiveFile', 'window', 'toWorkspace', src + 'return checkStudyTimer;')({ getElementById: () => panel }, (n, cb) => cb(true), win, m => sent.push(m.type));
  check(); check(); win.classdashStudyTimer = '2-1'; check(); panel.hidden = true; win.classdashStudyTimer = '3-1'; check();
  ok('the main page tells an open workspace, once per change', sent.join() === 'timer,timer', sent.join());

  const { DICTIONARIES } = require(path.join(proj, '18-language.js'));
  ok('every word in English and Russian', P.STRING_KEYS.every(k => DICTIONARIES.en[k] && DICTIONARIES.ru[k]));
})();
