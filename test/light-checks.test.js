// Settings → Checking: light checks (one or two classes at a time), the
// browser window only for Edpuzzle, and showing the browser. Whole checks,
// with a made-up browser that counts its open tabs and who has the profile.
// Nothing here goes near a real site: the browser, the classes, Edpuzzle and
// the internet check are all stand-ins.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { ok, eq, sleep, until } = T;

const NAMES = ['Made-up Art', 'Made-up Biology', 'Made-up Chemistry', 'Made-up Drama', 'Made-up English', 'Made-up French', 'Made-up Geography', 'Made-up History'];
const SETTINGS = { language: 'en', email: 'student@school.test', canvas: '', classroomEnabled: true, edpuzzleEnabled: true, browserPath: '/made/up/browser', summaryHours: [] };
const proj = T.makeProject({ 'settings.json': SETTINGS });
const at = name => path.join(proj, name);

// Loaded before the check (node -r). PLAN says what this run's browser does.
fs.writeFileSync(at('stand-ins.cjs'), `
const fs = require('fs'), path = require('path'), Module = require('module');
const PLAN = JSON.parse(process.env.PLAN);
const at = name => path.join(${JSON.stringify(proj)}, name);
const LOCK = at('browser-profile/SingletonLock');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs = 0, launches = 0;
const say = (what, more) => fs.appendFileSync(at('events.jsonl'), JSON.stringify({ what, tabs, ...more }) + '\\n');
const locked = () => { try { fs.readlinkSync(LOCK); return true; } catch { return false; } };
const chromium = { launchPersistentContext: async (dir, options) => {
  const n = ++launches;
  say('launch', { n, headless: options.headless, args: options.args, profileInUse: locked() });
  if ((PLAN.failLaunch || []).includes(n)) throw new Error('made-up launch failure');
  fs.mkdirSync(at('browser-profile'), { recursive: true });
  try { fs.unlinkSync(LOCK); } catch {}
  fs.symlinkSync('made-up-host-' + process.pid, LOCK);
  const pages = new Set();
  return {
    newPage: async () => {
      tabs++; say('open', { n });
      const page = { close: async () => { if (pages.delete(page)) { tabs--; say('close', { n }); } }, goto: async () => {}, context: () => ({ request: null }) };
      pages.add(page);
      return page;
    },
    // Told to close, and gone only a while after: the lock says when.
    close: async () => { for (const p of [...pages]) await p.close(); say('closing', { n }); setTimeout(() => { try { fs.unlinkSync(LOCK); } catch {} say('gone', { n }); }, PLAN.exitMs || 0); },
  };
} };
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'playwright' ? { chromium } : load.call(this, name, ...rest); };
require(at('60-network-check.js')).online = async () => true;
const cr = require(at('services/classroom/15-classroom.js'));
const classes = ${JSON.stringify(NAMES)}.map((name, i) => ({ id: 'c' + i, name }));
Object.assign(cr, {
  measureNetwork: async () => 1, resolveClasses: async () => classes, classesNeedingTeacher: () => [], readInstructions: async (page, items) => items,
  scrapeClassChecked: async (page, cls) => {
    say('reading', { cls: cls.name });
    await sleep(cls.name === PLAN.hang ? 1e8 : PLAN.classMs || 60);
    if (cls.name === PLAN.fail) throw new Error('made-up class failure');
    return [{ class: cls.name, id: 'new-' + cls.id, type: 'Assignment', title: 'New from ' + cls.name, due: null }];
  },
});
require(at('services/classroom/16-classroom-calls.js')).readClassroom = async () => { throw new Error('made-up: no data calls'); };
require(at('services/classroom/12-feed.js')).collectFeed = async () => [];
Object.assign(require(at('services/classroom/44-classroom-grades.js')), { classesDue: () => [], save: () => {} });
require(at('services/edpuzzle/11-edpuzzle.js')).collectEdpuzzle = async () => {
  say('reading', { cls: 'Edpuzzle' });
  await sleep(60);
  return { items: [{ platform: 'Edpuzzle', class: 'Made-up Art', id: 'edpuzzle-new', type: 'Assignment', title: 'New video', due: null }], classrooms: ['Made-up Art'] };
};
const live = require(at('28-live-state.js')), setProgress = live.setProgress;
live.setProgress = (done, total) => { say('progress', { done, total }); setProgress(done, total); };
`);

const OLD = [
  ...NAMES.map((name, i) => ({ class: name, id: 'old-c' + i, type: 'Assignment', title: 'Old from ' + name, due: null })),
  { platform: 'Edpuzzle', class: 'Made-up Art', id: 'edpuzzle-old', type: 'Assignment', title: 'Old video', due: null },
];
const readJson = name => JSON.parse(fs.readFileSync(at(name), 'utf8'));
const start = (settings, plan, args) => {
  T.writeFiles(proj, { 'settings.json': { ...SETTINGS, ...settings }, 'last-collection.json': OLD, 'check-status.json': {} });
  for (const f of ['events.jsonl', 'browser-profile/SingletonLock', 'browser-launch.json']) fs.rmSync(at(f), { force: true });
  const child = cp.spawn(process.execPath, ['-r', './stand-ins.cjs', '05-playwright-draft.js', ...args],
    { cwd: proj, env: { ...process.env, PLAN: JSON.stringify(plan), CLASSDASH_NOTIFY_TO: at('notified.jsonl') } });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
  const ended = new Promise(resolve => child.on('exit', code => { clearTimeout(timer); resolve({ code, out }); }));
  return { child, ended };
};
const events = () => fs.readFileSync(at('events.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const check = async (settings, plan = {}, args = ['--full']) => {
  const { code, out } = await start(settings, plan, args).ended;
  const ev = events();
  const progress = ev.filter(e => e.what === 'progress' && e.total);
  return { code, out, ev, launches: ev.filter(e => e.what === 'launch'), most: Math.max(...ev.map(e => e.tabs)), left: ev[ev.length - 1].tabs, progress,
    last: progress[progress.length - 1], onlyUp: progress.every((p, i) => !i || p.done >= progress[i - 1].done),
    memory: readJson('last-collection.json').map(x => x.id), status: readJson('check-status.json') };
};
const everyClass = r => NAMES.every((n, i) => r.memory.includes('new-c' + i));

(async () => {
  // ── The settings left alone: as it always was ──
  let r = await check({});
  ok(r.code === 0 && everyClass(r) && r.memory.includes('edpuzzle-new'), 'defaults: a full check reads everything', r.out.slice(-800));
  ok(r.launches.length === 1 && r.launches[0].headless === false && r.launches[0].args[0] === '--window-position=-3000,-3000', 'defaults: one browser, in a window off the screen', JSON.stringify(r.launches));
  ok(r.most >= NAMES.length, 'defaults: every class at once', r.most);
  r = await check({}, {}, []);
  ok(r.launches.length === 1 && r.launches[0].headless === true && r.launches[0].args.length === 0, 'defaults: a quick check has no window', JSON.stringify(r.launches));

  // ── Light checks ──
  for (const limit of [2, 1]) {
    r = await check({ lightChecks: limit }, { fail: 'Made-up Drama' });
    ok(r.code === 0 && r.most === limit, `light, ${limit}: ${limit} at a time at most, Edpuzzle included`, r.most);
    ok(r.left === 0, `light, ${limit}: every tab is closed`, r.left);
    ok(NAMES.every((n, i) => r.memory.includes((n === 'Made-up Drama' ? 'old-c' : 'new-c') + i)), `light, ${limit}: one class failing keeps what it had, the rest are read`, r.memory.join());
    ok(r.status.classroom.status === 'problem' && r.status.edpuzzle.status === 'ok', `light, ${limit}: ...and only that is a problem`, JSON.stringify(r.status));
    ok(r.last.done === 9 && r.last.total === 9 && r.onlyUp, `light, ${limit}: the progress bar goes up to all of it`, JSON.stringify(r.progress.map(p => [p.done, p.total])));
  }

  // ── The time limit, with a check that's longer than it ──
  r = await check({ lightChecks: 1, passLimitMs: 1500 }, { classMs: 400 }, []);
  ok(r.code === 0 && everyClass(r), 'a light check going on past the limit, with classes finishing, isn\'t cut off', r.out.slice(-500));
  r = await check({ lightChecks: 1, passLimitMs: 1500 }, { hang: 'Made-up Chemistry' }, []);
  ok(r.code === 1 && /Nothing has finished for 2 s/.test(r.out), 'one that hangs still is', r.code + r.out.slice(-300));
  ok(!fs.existsSync(at('.collection-lock')), '...and lets the next one start');
  r = await check({ passLimitMs: 1500 }, { hang: 'Made-up Chemistry' }, []);
  ok(r.code === 1 && /Pass has been running longer than 2 s/.test(r.out), 'an ordinary check keeps its plain limit', r.out.slice(-300));

  // ── Stop, halfway through a light check ──
  const stopped = start({ lightChecks: 1 }, { classMs: 500 }, []);
  await until(() => fs.existsSync(at('events.jsonl')) && events().filter(e => e.what === 'reading').length >= 3, 20000);
  const said = JSON.parse(cp.spawnSync(process.execPath, ['21-notifier-actions.js', 'stopCheck'], { cwd: proj, encoding: 'utf8' }).stdout.trim().split('\n').pop());
  await stopped.ended;
  await sleep(600);
  ok(said.stopped === true && !fs.existsSync(at('.collection-lock')), 'Stop ends it', JSON.stringify(said));
  ok(events().filter(e => e.what === 'reading').length <= 4 && readJson('live/check-run.json').running === false, '...with no more classes read after it');

  // ── The window only for Edpuzzle ──
  r = await check({ edpuzzleOwnWindow: true }, { exitMs: 700 });
  eq(r.launches.map(l => l.headless), [true, false], 'own window: a hidden browser first, then a window');
  ok(r.launches.every(l => !l.profileInUse), 'own window: never two browsers on the profile, even one slow to exit', JSON.stringify(r.launches));
  const nOf = cls => r.ev.findIndex(e => e.what === 'reading' && e.cls === cls), second = r.ev.findIndex(e => e.what === 'launch' && e.n === 2);
  ok(NAMES.every(n => nOf(n) < second) && nOf('Edpuzzle') > second, 'own window: every class in the first, Edpuzzle in the second');
  ok(r.code === 0 && everyClass(r) && r.memory.includes('edpuzzle-new') && r.last.done === 9 && r.last.total === 9 && r.onlyUp, 'own window: all of it is read, and counted', JSON.stringify(r.last));
  r = await check({ edpuzzleOwnWindow: true }, {}, []);
  ok(r.launches.length === 1 && r.launches[0].headless, 'own window: a quick check is one hidden browser, as before');

  r = await check({ edpuzzleOwnWindow: true }, { failLaunch: [2] });
  ok(r.code === 0 && everyClass(r), 'the window not opening: what was read is kept', r.out.slice(-500));
  ok(r.memory.includes('edpuzzle-old') && !r.memory.includes('edpuzzle-new'), '...Edpuzzle has what it had', r.memory.join());
  ok(r.status.classroom.status === 'ok' && r.status.edpuzzle.status === 'problem' && /made-up launch failure/.test(r.status.edpuzzle.detail), '...and is the only problem', JSON.stringify(r.status));
  ok(r.last.done === 9 && r.last.total === 9, '...with the bar finished', JSON.stringify(r.last));
  r = await check({ edpuzzleOwnWindow: true }, { failLaunch: [1] });
  ok(r.launches.length === 1 && r.code === 0 && r.memory.includes('edpuzzle-old') && r.status.edpuzzle.status === 'problem', 'the first browser not starting isn\'t tried again as a window', JSON.stringify(r.launches));
  r = await check({ edpuzzleOwnWindow: true, classroomEnabled: false });
  ok(r.launches.length === 1 && !r.launches[0].headless && r.memory.includes('edpuzzle-new'), 'Edpuzzle alone: one window, nothing to split', JSON.stringify(r.launches));
  r = await check({ edpuzzleOwnWindow: true, lightChecks: 1 });
  ok(r.most === 1 && r.launches.length === 2 && everyClass(r) && r.memory.includes('edpuzzle-new'), 'with light checks too: one tab at a time through both', r.most);

  // ── Showing the browser ──
  r = await check({ showCheckBrowser: true }, {}, []);
  ok(r.launches.length === 1 && r.launches[0].headless === false && r.launches[0].args[0] === '--window-position=40,40', 'shown: a quick check has a window, on the screen', JSON.stringify(r.launches));
  r = await check({ showCheckBrowser: true, edpuzzleOwnWindow: true });
  ok(r.launches.length === 1 && r.launches[0].args[0] === '--window-position=40,40' && r.memory.includes('edpuzzle-new'), 'shown: one window for the whole of a full check', JSON.stringify(r.launches));

  // ── The parts ──
  const light = require(at('75-light-checks.js'));
  eq([0, 1, 2, '2', 7, null, 'x'].map(n => light.readersAtOnce({ lightChecks: n })), [0, 1, 2, 2, 0, 0, 0], 'anything but 1 or 2 in the file is no limit');
  const turn = light.turns(1);
  const all = await Promise.allSettled([turn(async () => { throw new Error('x'); }), turn(async () => 'after')]);
  ok(all[0].status === 'rejected' && all[1].value === 'after', 'one that throws gives its turn back');
  let closed = 0;
  const mine = light.ownTabs(async () => ({ close: async () => { closed++; } }));
  await mine.openPage(); await mine.openPage(); await mine.closeAll();
  ok(closed === 2 && await mine.openPage().then(() => false, () => true), 'tabs a service leaves open are closed, and it can\'t open more');
  const { waitUntilClosed } = require(at('20-browser.js'));
  fs.rmSync(at('browser-profile/SingletonLock'), { force: true });
  fs.mkdirSync(at('browser-profile'), { recursive: true });
  fs.symlinkSync('made-up-host-' + process.pid, at('browser-profile/SingletonLock'));
  ok(await waitUntilClosed(at('browser-profile'), 300).then(() => false, e => /still closing/.test(e.message)), 'a browser that never exits: no second one');

  // ── The settings ──
  const S = require(at('19-settings.js'));
  ok(S.DEFAULTS.lightChecks === 0 && S.DEFAULTS.edpuzzleOwnWindow === false && S.DEFAULTS.showCheckBrowser === false, 'all three are off by default');
  ok(S.validate('lightChecks', '2').value === 2 && !S.validate('lightChecks', '3').ok && !S.validate('lightChecks', '').ok, 'light checks: 0, 1 or 2');
  T.writeFiles(proj, { 'settings.json': { ...SETTINGS, lightChecks: 2, showCheckBrowser: true } });
  for (const [language, words] of [['en', /Two classes at a time/], ['ru', /По два класса/]]) {
    S.write('language', language);
    T.redraw(proj);
    const { JSDOM } = T.jsdom();
    const d = new JSDOM(fs.readFileSync(at('summary.html'), 'utf8')).window.document;
    const section = d.querySelector('[data-section="fetching"]');
    const pick = section.querySelector('select[data-key="lightChecks"]');
    ok(pick && pick.value === '2' && words.test(pick.selectedOptions[0].textContent), `${language}: Settings → Checking has light checks, as saved`);
    ok(!section.querySelector('[data-bool-key="edpuzzleOwnWindow"]').checked && section.querySelector('[data-bool-key="showCheckBrowser"]').checked, `${language}: ...and the two switches`);
    ok(!/settings(LightChecks|EdpuzzleOwnWindow|ShowCheckBrowser)/.test(section.textContent), `${language}: ...with their words`);
  }
  const shared = require(at('58-sync.js')).SHARED_SETTINGS;
  ok(['lightChecks', 'edpuzzleOwnWindow', 'showCheckBrowser'].every(k => shared.includes(k)), 'a follower sees and changes them for the computer that checks');
  T.done();
})().catch(e => { console.log('FAIL crashed', e.stack); process.exit(1); });
