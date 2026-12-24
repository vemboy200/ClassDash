// Notifications on a follower (77-follower-news.js), with two real servers: off
// unless turned on, the same words as the check's own, nothing twice, one
// notification after a time apart, and no numbers of a hidden grade.
// Made-up data only.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process');
const ok = (c, m, x = '') => { console.log(c ? 'PASS' : 'FAIL', m, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chunk = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const item = (id, cls = 'Made-up Chemistry') => ({ id, title: 'Made-up ' + id, class: cls, due_iso: new Date(Date.now() + 20 * 864e5).toISOString(), type: 'Assignment', platform: 'Canvas' });
const post = (id, text) => ({ id, class: 'Made-up Biology', author: 'Teacher A', text, sortTime: Date.now() });
const point = (percent, grade, at) => ({ at, percent, grade, est: false });
const score = (title, points) => ({ title, category: 'Tests', score: points, possible: 100, percent: points, date: '12/20/2026' });
const qGrades = (percent, grade, work = []) => ({ readAt: new Date().toISOString(), classes: [{ class: 'Made-up Physics', percent, grade, assignments: work }] });
const history = (...points) => ({ version: 1, series: { 'q:Made-up Physics': { class: 'Made-up Physics', source: 'q', points } } });

// No summary hour now, or it would list what's due among the news.
const otherHour = (new Date().getHours() + 12) % 24;
const settings = { language: 'en', email: 'student@school.test', canvasSsoEnabled: false, summaryHours: [otherHour], gradesProvider: 'q', gradesAddress: 'https://q.school.test' };
let items = [item('a')], posts = [post('p0', 'Old post')];
const master = T.makeProject({ 'settings.json': settings, 'last-collection.json': items, 'messages.json': posts, 'new.json': { assignments: [], announcements: [] },
  'grades.json': qGrades(91, 'A-'), 'grade-history.json': history(point(91, 'A-', '2026-12-01T00:00:00.000Z')) });
const follower = T.makeProject({ 'settings.json': { language: 'en', email: 'student@school.test', canvasSsoEnabled: false } });
const shown = path.join(T.tmpDir(), 'notifications.txt');

const servers = new Map();
process.on('exit', () => { for (const s of servers.values()) { try { s.kill('SIGKILL'); } catch {} } });
const act = (dir, action, arg = '') => JSON.parse(T.run(dir, '21-notifier-actions.js', [action, arg]).stdout.trim().split('\n').pop());
const answers = port => new Promise(resolve => { https.get({ host: '127.0.0.1', port, path: '/login', rejectUnauthorized: false }, res => { res.resume(); resolve(true); }).on('error', () => resolve(false)); });
async function start(dir, port) {
  servers.set(dir, cp.spawn('node', ['17-api.js', '--port', String(port)], { cwd: dir, stdio: 'ignore', env: { ...process.env, CLASSDASH_SECRETS_STORE: 'file', CLASSDASH_NOTIFY_TO: shown } }));
  for (let i = 0; i < 100; i++) { if (await answers(port)) return; await sleep(100); }
  throw new Error('server did not start');
}
const stop = dir => new Promise(resolve => { const s = servers.get(dir); s.once('exit', resolve); s.kill('SIGKILL'); servers.delete(dir); });
async function until(test, ms = 25000) { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return true; await sleep(100); } return false; }
const read = (dir, name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch { return ''; } };
const json = (dir, name) => { try { return JSON.parse(read(dir, name)); } catch { return null; } };
const write = (name, value) => fs.writeFileSync(path.join(master, name), JSON.stringify(value));
const said = () => { try { return fs.readFileSync(shown, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const state = () => (json(follower, 'sync-status.json') || {}).state;
const same = name => read(master, name) === read(follower, name);
/** What a check on the master writes, in its order. */
function check(newItems, newPosts = []) {
  items = [...items, ...newItems]; posts = [...newPosts, ...posts];
  write('new.json', { assignments: newItems.map(x => x.id), announcements: newPosts.map(x => x.id) });
  write('last-collection.json', items);
  write('messages.json', posts);
}
const arrived = () => until(() => same('last-collection.json') && same('messages.json') && same('grade-history.json') && same('grades.json'));
/** Everything worked out: arrived, and nothing left waiting to be said. */
const settled = async () => { const there = await arrived(); await sleep(400); return there && await until(() => !(json(follower, 'follower-news.json') || {}).pending); };

(async () => {
  const port = 22100 + Math.floor(Math.random() * 300);
  await Promise.all([start(master, port), start(follower, port + 1)]);
  const made = act(master, 'pairCode');
  ok(act(follower, 'syncPair', chunk({ url: `127.0.0.1:${port}`, code: made.code })).ok, 'paired');
  act(follower, 'syncFollow');
  ok(await until(() => state() === 'synced' && same('last-collection.json')), 'in sync');
  ok(act(follower, 'syncStatus').notify === false, 'off to begin with');

  check([item('b')]);
  await arrived(); await sleep(3500);
  ok(said().length === 0 && !read(follower, 'follower-news.json'), 'off: nothing is said, or kept');

  act(follower, 'config', chunk({ followerNotify: true }));
  ok(json(follower, 'settings.json').followerNotify === true && !json(master, 'settings.json').followerNotify, 'turned on here, not on the master');
  ok(act(follower, 'syncStatus').notify === true, 'and Settings → Sync says so');
  check([item('c')]);
  ok(await until(() => said().length === 1), 'on: new work is said', JSON.stringify(said()));
  await settled();
  ok(said().length === 1 && said()[0].title === 'School' && said()[0].subtitle === '1 new' && /^Made-up c — in \d+ days$/.test(said()[0].message), 'only what came since, in the check\'s own words', JSON.stringify(said()));

  check([], [post('p1', 'Quiz moved to Friday\nmore')]);
  ok(await until(() => said().length === 2) && said()[1].message === 'Teacher A: Quiz moved to Friday', 'a teacher\'s post', JSON.stringify(said()[1]));
  await settled();

  // An old thing that turned up only now: in the list, not marked new by the check.
  items = [...items, item('old')]; write('last-collection.json', items);
  await settled(); await sleep(2500);
  ok(said().length === 2, 'what the master didn\'t call new isn\'t news here', JSON.stringify(said().slice(2)));

  write('grades.json', qGrades(88, 'B+'));
  write('grade-history.json', history(point(91, 'A-', '2026-12-01T00:00:00.000Z'), point(88, 'B+', '2026-12-20T00:00:00.000Z')));
  ok(await until(() => said().length === 3) && said()[2].message === 'Made-up Physics: 91% → 88% (A- → B+)', 'a changed grade', JSON.stringify(said().slice(2)));
  await settled();

  // ---- a short drop, nothing new ----
  await stop(master);
  await until(() => state() === 'cutOff');
  await start(master, port);
  ok(await until(() => state() === 'synced', 40000), 'reconnected');
  await sleep(4000);
  ok(said().length === 3, 'reconnecting says nothing again', JSON.stringify(said().slice(3)));

  // ---- a day apart: work, a post and a grade ----
  await stop(master);
  await until(() => state() === 'cutOff');
  check([item('d')]); check([item('e'), item('f')], [post('p2', 'Lab on Monday')]); check([]);
  write('grades.json', qGrades(80, 'B-'));
  write('grade-history.json', history(point(91, 'A-', '2026-12-01T00:00:00.000Z'), point(88, 'B+', '2026-12-20T00:00:00.000Z'), point(84, 'B', '2026-12-21T00:00:00.000Z'), point(80, 'B-', '2026-12-22T00:00:00.000Z')));
  await start(master, port);
  ok(await until(() => said().length > 3, 40000), 'back after a day');
  await settled(); await sleep(2500);
  const back = said().slice(3);
  ok(back.length === 1 && /3 new/.test(back[0].subtitle) && /1 post/.test(back[0].subtitle) && back[0].message.includes('Made-up Physics: 88% → 80%'), 'one notification for all of it', JSON.stringify(back));

  // ---- the follower's server starting again ----
  await stop(follower);
  await start(follower, port + 1);
  await until(() => state() === 'synced', 40000); await sleep(4000);
  ok(said().length === 4, 'nor does starting again', JSON.stringify(said().slice(4)));

  // ---- Guess my grade on the master ----
  act(master, 'config', chunk({ gradeGame: true }));
  T.redraw(master);
  ok(await until(() => !!json(master, 'grade-game.json')), 'the game is on');
  write('grades.json', qGrades(70, 'C-', [score('Unit test', 41)]));
  write('grade-history.json', history(point(80, 'B-', '2026-12-22T00:00:00.000Z'), point(70, 'C-', '2026-12-23T00:00:00.000Z')));
  ok(await until(() => said().length === 5), 'a grade being guessed is still said', JSON.stringify(said().slice(4)));
  const hidden = said()[4] || { message: '7' };
  const words = require(path.join(follower, '18-language.js')); words.setLanguage('en');
  ok(hidden.message === words.t('ggAlert', 'Made-up Physics') && !/\d/.test(hidden.message), '...without its numbers', JSON.stringify(hidden));

  // ---- the page ----
  T.redraw(follower);
  const { JSDOM, VirtualConsole } = T.jsdom();
  const posted = [];
  const w = new JSDOM(read(follower, 'summary.html'), { runScripts: 'dangerously', url: 'http://classdash.localhost/summary.html', virtualConsole: new VirtualConsole(),
    beforeParse(win) { win.setTimeout = () => 0; win.setInterval = () => 0; win.webkit = { messageHandlers: { classdash: { postMessage: m => posted.push(m) } } }; } }).window;
  const pane = w.document.createElement('div');
  w.drawSyncFollowing(pane, act(follower, 'syncStatus'));
  const box = pane.querySelector('#sync-notify');
  ok(box && box.checked, 'the page\'s switch shows it\'s on');
  box.checked = false; box.onchange();
  const sent = posted.find(m => m.action === 'config');
  ok(sent && JSON.stringify(JSON.parse(Buffer.from(sent.arg, 'base64url'))) === '{"followerNotify":false}', '...and turns it off', JSON.stringify(sent));
  w.close();

  // ---- the words alone ----
  const { gradeAlert } = require(path.join(follower, '76-news-words.js'));
  const change = { class: 'Made-up Physics', from: point(80, 'B-', ''), to: point(90, 'A-', '') };
  ok(gradeAlert([change], null, 'drops').body === 'Made-up Physics', 'a master too old to say what\'s hidden: the class only, and no telling which way it went');
  ok(gradeAlert([change], new Set(), 'drops') === null && gradeAlert([change], new Set(['Made-up Physics']), 'drops') !== null, 'known not hidden: "drops" leaves a rise out; hidden: always said');
  ok(gradeAlert([change], null, 'off') === null, 'alerts off: off');
  ok(gradeAlert([change], new Set(), 'all', true).body === words.t('ggAlertPlain', 'Made-up Physics'), 'the game is on: no other class\'s numbers either');

  // ---- stopped following, and following again with the switch left on ----
  act(follower, 'syncStop', chunk({ restore: true }));
  ok(!read(follower, 'follower-news.json') && !(json(follower, 'last-collection.json') || []).length, 'stopped: what was seen is forgotten, and its own data is back');
  ok(act(follower, 'syncPair', chunk({ url: `127.0.0.1:${port}`, code: act(master, 'pairCode').code })).ok, 'paired again');
  act(follower, 'syncFollow');
  // Something changing there is also what makes it drop the connection from before.
  check([item('g')]);
  ok(await until(() => state() === 'synced' && same('last-collection.json')), 'following again');
  await sleep(3500);
  ok(said().length === 5 && !!read(follower, 'follower-news.json'), 'the first copy is where it starts, not news', JSON.stringify(said().slice(5)));

  // ---- off again ----
  act(follower, 'config', chunk({ followerNotify: false }));
  check([item('h')]);
  await arrived(); await sleep(3000);
  ok(said().length === 5 && !read(follower, 'follower-news.json'), 'turned off: quiet, and forgotten');
  process.exit();
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
