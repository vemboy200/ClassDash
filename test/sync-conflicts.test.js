// What's done on a follower while cut off, when the master changed too
// (75-sync-conflicts.js), with two real servers: the same thing changed on both
// stays the master's and the follower is told, everything else goes through.
// Made-up data only.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process');
const ok = (c, m, x = '') => { console.log(c ? 'PASS' : 'FAIL', m, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chunk = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const item = id => ({ id, title: 'Made-up ' + id, class: 'Made-up Chemistry', due_iso: new Date(Date.now() + 2 * 864e5).toISOString(), type: 'Assignment', platform: 'Canvas' });

const settings = { language: 'en', email: 'student@school.test', classroomEnabled: false, canvasSsoEnabled: false, exclusions: [], staleMonths: 3, summaryHours: [8] };
const reminder = (id, title) => ({ id: 'v-' + id.repeat(16), title, class: null, due: null, createdAt: '2026-12-01T00:00:00.000Z', done: false, doneAt: null, hidden: false });
const bells = { 1: { regular: { start: '08:00', end: '08:50' } }, 2: { regular: { start: '09:00', end: '09:50' } } };
const master = T.makeProject({
  'settings.json': settings,
  'last-collection.json': ['a', 'b', 'c', 'd'].map(item),
  'virtual-assignments.json': [reminder('1', 'Both edited'), reminder('2', 'Only here'), reminder('3', 'Deleted there'), reminder('4', 'Same on both')],
  'assignment-links.json': [{ items: ['a', 'b'] }],
  'school-schedule.json': { type: 'daily', classes: [{ class: 'Made-up Chemistry', period: 1, days: 'all' }], bells, flips: [] },
  'school-calendar.json': { pdf: { importedAt: '2026-08-01T00:00:00.000Z', file: 'made-up.pdf', pages: [], selected: [], meanings: { H: 'noSchool', M: 'ignore' }, days: {}, marks: {}, legend: [] }, overrides: { '2027-01-05': 'noSchool' } },
});
const follower = T.makeProject({ 'settings.json': settings });
const servers = new Map();
process.on('exit', () => { for (const s of servers.values()) { try { s.kill('SIGKILL'); } catch {} } });
const act = (dir, action, arg = '') => JSON.parse(T.run(dir, '21-notifier-actions.js', [action, arg]).stdout.trim().split('\n').pop());
const answers = port => new Promise(resolve => { https.get({ host: '127.0.0.1', port, path: '/login', rejectUnauthorized: false }, res => { res.resume(); resolve(true); }).on('error', () => resolve(false)); });
async function start(dir, port) {
  servers.set(dir, cp.spawn('node', ['17-api.js', '--port', String(port)], { cwd: dir, stdio: 'ignore' }));
  for (let i = 0; i < 100; i++) { if (await answers(port)) return; await sleep(100); }
  throw new Error('server did not start');
}
const stop = dir => new Promise(resolve => { const s = servers.get(dir); s.once('exit', resolve); s.kill('SIGKILL'); servers.delete(dir); });
async function until(test, ms = 25000) { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return true; await sleep(100); } return false; }
const read = (dir, name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch { return ''; } };
const json = (dir, name) => { try { return JSON.parse(read(dir, name)); } catch { return null; } };
const one = (dir, id) => (json(dir, 'virtual-assignments.json') || []).find(v => v.id === 'v-' + id.repeat(16));
const state = () => (act(follower, 'syncStatus').status || {}).state;
const waiting = () => (json(follower, 'sync-queue.json') || []).length;

(async () => {
  const port = 21700 + Math.floor(Math.random() * 300);
  await start(master, port);
  await start(follower, port + 1);
  const made = act(master, 'pairCode');
  ok(act(follower, 'syncPair', chunk({ url: `127.0.0.1:${port}`, code: made.code })).ok, 'paired');
  act(follower, 'syncFollow');
  ok(await until(() => state() === 'synced' && one(follower, '1')), 'in sync');
  await stop(master);
  ok(await until(() => state() === 'cutOff'), 'cut off');

  // ---- apart: the follower ----
  const id = n => 'v-' + n.repeat(16);
  act(follower, 'virtualEdit', chunk({ id: id('1'), title: 'Edited here', class: null, due: null }));
  act(follower, 'virtualDone', id('1'));
  act(follower, 'virtualEdit', chunk({ id: id('2'), title: 'Only here, edited', class: null, due: null }));
  act(follower, 'virtualDone', id('2'));
  act(follower, 'virtualDone', id('3'));
  act(follower, 'virtualDone', id('4'));
  const created = act(follower, 'virtualCreate', chunk({ title: 'Made here', class: null, due: null })).entry.id;
  act(follower, 'hide', 'c');
  act(follower, 'deleteAssignment', 'd');
  act(follower, 'unlinkAssignment', 'a');
  act(follower, 'config', chunk({ exclusions: ['Made-up Here'], staleMonths: 5, summaryHours: [7] }));
  const sched = { classes: [{ class: 'Made-up Chemistry', period: 1, days: 'all' }, { class: 'Made-up Art', period: 3, days: 'all' }], bells: { 1: { regular: { start: '08:05', end: '08:50' } }, 2: { regular: { start: '09:05', end: '09:50' } } } };
  act(follower, 'saveSchedule', chunk(sched));
  act(follower, 'saveCalendar', chunk({ overrides: { '2027-01-05': 'minimumDay', '2027-01-06': 'noSchool' }, meanings: { H: 'noSchool', M: 'minimumDay' } }));
  ok(waiting() === 13, 'all of it waits', String(waiting()));

  // ---- apart: the master ----
  act(master, 'virtualEdit', chunk({ id: id('1'), title: 'Edited there', class: null, due: null }));
  act(master, 'virtualDelete', id('3'));
  act(master, 'virtualDone', id('4'));
  act(master, 'quiet', 'c');
  act(master, 'linkAssignments', 'a,c');
  act(master, 'config', chunk({ exclusions: ['Made-up There'], summaryHours: [7] }));
  act(master, 'saveSchedule', chunk({ bells: { 1: { regular: { start: '08:10', end: '08:50' } }, 2: bells[2], 4: { regular: { start: '11:00', end: '11:50' } } } }));
  act(master, 'saveCalendar', chunk({ overrides: { '2027-01-05': 'normal', '2027-02-01': 'noSchool' } }));

  // ---- and back ----
  await start(master, port);
  ok(await until(() => waiting() === 0, 40000), 'back together, nothing waits');
  ok(one(master, '1').title === 'Edited there' && !one(master, '1').done, 'a reminder edited on both keeps the master\'s, the follower\'s next step on it included', JSON.stringify(one(master, '1')));
  ok(one(master, '2').title === 'Only here, edited' && one(master, '2').done, 'one edited only on the follower has both its changes', JSON.stringify(one(master, '2')));
  ok(!one(master, '3'), 'one deleted there stays deleted');
  ok((json(master, 'virtual-assignments.json') || []).some(v => v.id === created), 'one made on the follower is there');
  ok(/^c$/m.test(read(master, 'скрытые.txt')) && /^c$/m.test(read(master, 'не-срочно.txt')), 'hidden here and not urgent there: both');
  ok(/^d$/m.test(read(master, 'deleted-assignments.txt')), 'deleted here, untouched there: deleted');
  ok(json(master, 'assignment-links.json')[0].items.length === 3, 'a link added to there isn\'t undone');
  const s = json(master, 'settings.json');
  ok(s.exclusions.join() === 'Made-up There' && s.staleMonths === 5, 'of the settings saved together, only the one changed on both stays the master\'s', JSON.stringify([s.exclusions, s.staleMonths]));
  const sch = json(master, 'school-schedule.json');
  ok(sch.bells[1].regular.start === '08:10' && sch.bells[2].regular.start === '09:05' && sch.bells[4], 'bell times: the one changed on both is the master\'s, the follower\'s other one goes in, and the master\'s new one is still there', JSON.stringify(sch.bells));
  ok(sch.classes.some(c => c.class === 'Made-up Art'), '...and so does the class');
  const cal = json(master, 'school-calendar.json');
  ok(cal.overrides['2027-01-05'] === 'normal' && cal.overrides['2027-01-06'] === 'noSchool' && cal.overrides['2027-02-01'] === 'noSchool' && cal.pdf.meanings.M === 'minimumDay', 'calendar days the same way', JSON.stringify([cal.overrides, cal.pdf.meanings]));
  ok(await until(() => one(follower, '1').title === 'Edited there'), 'and the follower has the master\'s version again');

  // ---- the person is told ----
  const { readRefused, describeRefused } = require(path.join(follower, '75-sync-conflicts.js'));
  require(path.join(follower, '18-language.js')).setLanguage('en');
  const told = readRefused().map(describeRefused);
  const expected = ['“Both edited”: reminder edited', '“Edited here”: reminder marked done', '“Deleted there”: reminder marked done', '“Made-up a”: unlinked', 'Setting “Skip classes”', 'Schedule', 'School calendar: Jan 5'];
  ok(JSON.stringify(told) === JSON.stringify(expected), 'exactly what wasn\'t applied is written down, not what both did alike', JSON.stringify(told));
  T.redraw(follower);
  const html = read(follower, 'summary.html');
  ok(/id="not-applied-banner"/.test(html) && html.includes('“Both edited”: reminder edited') && html.includes('and 3 more'), 'and the dashboard says so');
  T.redraw(master);
  ok(!/id="not-applied-banner"/.test(read(master, 'summary.html')), '...only on the follower');
  act(follower, 'dismissNotApplied');
  T.redraw(follower);
  ok(!/id="not-applied-banner"/.test(read(follower, 'summary.html')), 'until it\'s closed');

  // ---- delivered, but the answer was lost ----
  const { settle } = require(path.join(follower, '75-sync-conflicts.js'));
  const there = [{ ...reminder('5', 'Made here') }];
  const ask = { readFile: async () => JSON.stringify(there), readSettings: async () => ({ staleMonths: 5 }) };
  const now = { title: 'Made here', class: null, due: null, done: false, hidden: false };
  let r = await settle({ action: 'virtualCreate', arg: chunk({ id: id('5'), title: 'Made here' }), touched: { was: null, now, title: 'Made here' } }, ask);
  ok(r.arg === null && !r.refused.length, 'something that had got there after all isn\'t done twice, or called a conflict');
  r = await settle({ action: 'virtualDone', arg: id('5') }, ask);
  ok(r.arg === id('5') && !r.refused.length, 'one written down by an older version just goes through');
  r = await settle({ action: 'config', arg: '', touched: { parts: { newerSetting: [1, 2] } } }, ask);
  ok(r.arg === chunk({ newerSetting: 2 }), 'a setting an older master doesn\'t list is still sent');
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
