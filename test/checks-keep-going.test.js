// A whole check against a made-up Canvas on this computer: things that used to
// stop it, or make new work go by without a word.
const T = require('./helpers');
const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const DAY = 864e5, day = n => new Date(Date.now() + n * DAY).toISOString();
const todo = { workflow_state: 'unsubmitted' };
const work = (id, name, due_at, extra = {}) => ({ id, name, html_url: 'x', due_at, created_at: day(-1), submission: todo, ...extra });

let courses = [], assignments = {}, asked = [];
const server = http.createServer((req, res) => {
  asked.push(req.url);
  const u = new URL(req.url, 'http://x'), page = Number(u.searchParams.get('page') || 1), size = Number(u.searchParams.get('per_page') || 10);
  const send = list => {
    // Like Canvas: a page at a time, the next one's address in the Link header.
    // Its host is Canvas's own name for itself, which may not be the one asked.
    const rest = `<http://elsewhere.school.test${u.pathname}?page=1&per_page=${size}>; rel="first"`;
    if (list.length > page * size) res.setHeader('Link', `<http://elsewhere.school.test${u.pathname}?page=${page + 1}&per_page=${size}>; rel="next",${rest}`);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(list.slice((page - 1) * size, page * size)));
  };
  if (u.pathname === '/api/v1/courses') return send(courses);
  const m = u.pathname.match(/courses\/(\d+)\/assignments$/);
  send(m ? assignments[m[1]] || [] : []);
});

const project = (settings = {}, files = {}) => {
  const dir = T.makeProject({ 'settings.json': { language: 'en', email: '', canvas: `http://127.0.0.1:${server.address().port}`, canvasToken: 'MADEUP~1', classroomEnabled: false, edpuzzleEnabled: false, summaryHours: [], ...settings }, ...files });
  const notes = path.join(dir, 'notes.txt');
  const json = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return {
    dir, json, titles: () => json('last-collection.json').map(x => x.title),
    check: () => new Promise(done => {
      fs.rmSync(notes, { force: true });
      asked = [];
      const c = cp.spawn(process.execPath, [path.join(dir, '05-playwright-draft.js')], { cwd: dir, env: { ...process.env, CLASSDASH_NOTIFY_TO: notes, CLASSDASH_GRADES_STORE: 'file' } });
      let out = '';
      c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
      c.on('close', code => done({ code, out, said: fs.existsSync(notes) ? fs.readFileSync(notes, 'utf8') : '' }));
    }),
  };
};

const locked = async () => {
  courses = [{ id: 1, name: 'Made-up History', workflow_state: 'available' }];
  assignments = { 1: [work(1, 'Essay', day(3))] };
  const p = project();
  await p.check();
  assignments[1].push(work(2, 'Unit 2 reflection', null, { locked_for_user: true, lock_info: { context_module: { name: 'Unit 2' } } }), work(3, 'New worksheet', day(1)));
  const r = await p.check();
  ok('locked work with no due date doesn\'t end the check', r.code === 0 && !/TypeError/.test(r.out), r.out.slice(-600));
  ok('...and new work is still announced and remembered', /New worksheet/.test(r.said) && p.titles().includes('New worksheet'), r.said);
};

const long = async () => {
  courses = [{ id: 1, name: 'Made-up History', workflow_state: 'available' }];
  assignments = { 1: [...Array(230)].map((_, i) => work(i + 1, `Work ${i + 1}`, day(i < 205 ? i - 210 : i - 204), { submission: i < 205 ? { workflow_state: 'graded', submitted_at: day(-200), score: 1 } : todo })) };
  const p = project();
  const r = await p.check();
  ok('a course with 230 assignments is read to the end', p.titles().length === 25 && p.titles().includes('Work 230'), `${p.titles().length} ${r.out.slice(-300)}`);
  ok('...and the Grades center has them all', p.json('canvas-grades.json').classes[0].assignments.length === 230);
  ok('...one page at a time', asked.filter(u => /courses\/1\/assignments\b/.test(u)).length === 3, asked.join('\n'));
};

const quiet = async () => {
  const names = ['Awake', 'Asleep', 'Moved on', 'Graded late'];
  courses = names.map((name, i) => ({ id: i + 1, name, workflow_state: 'available' }));
  const old = { created_at: day(-150), submission: { workflow_state: 'graded', submitted_at: day(-140), graded_at: day(-139) } };
  assignments = {
    1: [work(1, 'Essay', day(3))],
    2: [work(2, 'Old', day(-140), old)],
    3: [work(3, 'Old', day(-140), old), work(4, 'Never done', day(-130), { created_at: day(-150) }), work(5, 'Made in summer', day(5), { created_at: day(-150) })],
    4: [work(6, 'Final', day(-140), { ...old, submission: { ...old.submission, graded_at: day(-1) } })],
  };
  const p = project({ skipStaleClasses: true, staleMonths: 3 }, { 'class-activity.json': { Awake: Date.now(), Asleep: Date.now() - 100 * DAY, 'Moved on': Date.now() - 100 * DAY, 'Graded late': Date.now() - 100 * DAY }, 'last-collection.json': [{ platform: 'Canvas', class: 'Awake', id: 'canvas-1', type: 'Assignment', title: 'Essay', due_iso: day(3), due: null }] });
  const r = await p.check();
  ok('a skipped Canvas course with work due comes back, however old the assignment', p.titles().includes('Made in summer') && /Made in summer/.test(r.said), `${p.titles()} ${r.said}`);
  ok('...what it had all along isn\'t news', !/Never done/.test(r.said), r.said);
  ok('one with a new grade is read too', p.json('canvas-grades.json').classes.some(c => c.class === 'Graded late' && c.assignments));
  ok('one with nothing new stays skipped, after one request', /skipping stale courses: Asleep\n/.test(r.out) && asked.filter(u => /courses\/2\//.test(u)).length === 1, asked.join('\n'));
  ok('one brought back is asked for its assignments once', asked.filter(u => /courses\/3\/assignments\b/.test(u)).length === 1);
};

const signedOut = async () => {
  courses = [{ id: 1, name: 'Made-up History', workflow_state: 'available' }];
  assignments = { 1: [work(1, 'Essay', day(3))] };
  const p = project({ classroomEnabled: true, email: 'student@school.test' });
  // Classroom answers from a file instead of a browser.
  const index = path.join(p.dir, 'services', 'classroom', 'index.js');
  fs.renameSync(index, index.replace('index.js', 'real-index.js'));
  fs.writeFileSync(index, `module.exports = { ...require('./real-index.js'), browserNeeded: () => false, async read(b) {
    const list = JSON.parse(require('fs').readFileSync(${JSON.stringify(path.join(p.dir, 'classroom.json'))}, 'utf8'));
    b.started(list.map(c => ({ id: c.id, name: c.name }))); for (const c of list) b.done(c);
    return { items: [], sources: list }; } };`);
  const classroom = c => fs.writeFileSync(path.join(p.dir, 'classroom.json'), JSON.stringify([{ id: 'b', name: 'Made-up Biology', items: [], announcements: [], ...c }]));
  const lab = { class: 'Made-up Biology', id: '9', type: 'Assignment', title: 'Lab', due: null };
  classroom({ ok: true, items: [lab] });
  await p.check();
  classroom({ ok: false, error: 'cookies expired, need to sign in again' });
  assignments[1].push(work(2, 'New essay', day(1)));
  const r = await p.check();
  ok('signed out of Google: new Canvas work is still announced', r.code === 0 && /New essay/.test(r.said), r.said + r.out.slice(-400));
  ok('...and Classroom\'s work is kept', p.titles().includes('Lab') && !p.json('last-collection.json').find(x => x.id === '9').removed);
  const again = await p.check();
  ok('...once', !/New essay/.test(again.said), again.said);
};

server.listen(0, '127.0.0.1', async () => {
  try { for (const part of [locked, long, quiet, signedOut]) await part(); } catch (e) { ok('ran to the end', false, e.stack); }
  server.close();
});
