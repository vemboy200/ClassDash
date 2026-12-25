// Canvas announcements, in whole checks against a made-up Canvas on this
// computer, with Classroom off: what's kept, what's news, what comes out.
const T = require('./helpers');
const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const DAY = 864e5, day = n => new Date(Date.now() + n * DAY).toISOString();
const post = (id, title, posted_at, extra = {}) => ({ id, title, message: `<p>About ${title}</p>`, posted_at, html_url: `https://canvas.school.test/courses/1/discussion_topics/${id}`, author: { display_name: 'Made-up Teacher' }, attachments: [], ...extra });

let courses = [], posts = {}, asked = [], refuse = new Set();
const server = http.createServer((req, res) => {
  asked.push({ method: req.method, url: req.url });
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname === '/api/v1/courses') return res.end(JSON.stringify(courses));
  if (u.pathname === '/api/v1/announcements') {
    const id = u.searchParams.get('context_codes[]').replace('course_', '');
    if (refuse.has(id)) { res.statusCode = 403; return res.end('{}'); }
    // Canvas's own window: nothing before start_date, or after end_date.
    const from = Date.parse(u.searchParams.get('start_date')), to = Date.parse(u.searchParams.get('end_date')) + DAY;
    return res.end(JSON.stringify((posts[id] || []).filter(p => { const at = Date.parse(p.posted_at); return at >= from && at < to; })));
  }
  res.end('[]');
});
const project = (settings = {}, files = {}) => {
  const dir = T.makeProject({ 'settings.json': { language: 'en', email: '', canvas: `http://127.0.0.1:${server.address().port}`, canvasToken: 'MADEUP~1', classroomEnabled: false, edpuzzleEnabled: false, summaryHours: [], ...settings }, ...files });
  const notes = path.join(dir, 'notes.txt');
  const json = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return {
    dir, json, saved: () => json('messages.json'), fresh: () => json('new.json').announcements,
    run: (...args) => new Promise(done => {
      fs.rmSync(notes, { force: true });
      asked = [];
      const c = cp.spawn(process.execPath, [path.join(dir, '05-playwright-draft.js'), ...args], { cwd: dir, env: { ...process.env, CLASSDASH_NOTIFY_TO: notes, CLASSDASH_GRADES_STORE: 'file' } });
      let out = '';
      c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
      c.on('close', code => done({ code, out, said: fs.existsSync(notes) ? fs.readFileSync(notes, 'utf8') : '' }));
    }),
  };
};
const HISTORY = { id: 1, name: 'Made-up History', workflow_state: 'available' };

const news = async () => {
  courses = [HISTORY, { id: 2, name: 'Made-up Art', workflow_state: 'available' }];
  posts = {}; refuse = new Set(['2']);
  const p = project();
  let r = await p.run();
  ok('no announcements, and a course that refuses them: the check is fine', r.code === 0 && p.saved().length === 0 && p.json('check-status.json').canvas.state !== 'problem', r.out.slice(-400));
  ok('only ever looks', asked.length > 0 && asked.every(a => a.method === 'GET'));

  posts = { 1: [post(1, 'Old welcome', day(-60)), post(2, 'Quiz moved', day(-0.01)), post(9, 'Next week', day(0.5))] };
  r = await p.run();
  ok('the first one a school ever posts is announced', /Quiz moved|announcement/i.test(r.said), r.said + r.out.slice(-300));
  ok('...an old one there all along is kept, without a badge', p.saved().length === 2 && p.fresh().join() === 'canvas-post-2', JSON.stringify([p.saved().map(x => x.id), p.fresh()]));
  ok('one that isn\'t posted yet waits', !p.saved().some(x => x.id === 'canvas-post-9'));
  ok('newest first, saying where it\'s from', p.saved()[0].id === 'canvas-post-2' && p.saved().every(x => x.platform === 'Canvas' && x.class === HISTORY.name && x.author === 'Made-up Teacher'));
  ok('the title is the text\'s first line', p.saved()[0].text === 'Quiz moved\nAbout Quiz moved', p.saved()[0].text);

  r = await p.run();
  ok('announced once', !/Quiz moved/.test(r.said) && p.fresh().length === 0, r.said);
  refuse = new Set(['1', '2']);
  r = await p.run();
  ok('a look that fails loses nothing', r.code === 0 && p.saved().length === 2);
  refuse = new Set();

  await p.run('--redraw');
  const html = fs.readFileSync(path.join(p.dir, 'summary.html'), 'utf8');
  ok('on the page with Classroom off, opening in Canvas', html.includes('About Quiz moved') && /open in Canvas/.test(html));
  const out = cp.execFileSync(process.execPath, ['-e', 'const a=require("./17-api.js");const g=a.gather();process.stdout.write("@@"+JSON.stringify({list:a.HANDLERS["/api/announcements"](g)})+"@@")'], { cwd: p.dir, encoding: 'utf8' });
  const { list } = JSON.parse(out.split('@@')[1]);
  ok('the API says it\'s Canvas\'s', list.length === 2 && list.every(x => x.platform === 'Canvas') && list[0].link.includes('/discussion_topics/2'), out.slice(0, 300));

  fs.writeFileSync(path.join(p.dir, 'settings.json'), JSON.stringify({ ...p.json('settings.json'), exclusions: [HISTORY.name] }));
  await p.run();
  ok('an excluded class\'s are dropped, and stay out', p.saved().length === 0, JSON.stringify(p.saved().map(x => x.id)));
};

const classroomToo = async () => {
  courses = [HISTORY]; refuse = new Set();
  posts = { 1: [post(1, 'From Canvas', day(-1))] };
  const theirs = { platform: 'Classroom', id: 'post-1', class: HISTORY.name, text: 'From Classroom', date: 'Sep 1', sortTime: Date.now() - 1000 };
  const p = project({}, { 'messages.json': [theirs, { ...theirs, id: 'post-0', platform: undefined }] });
  const r = await p.run();
  ok('turning Classroom off drops its posts, not Canvas\'s', p.saved().map(x => x.id).join() === 'canvas-post-1', JSON.stringify(p.saved().map(x => x.id)));
  ok('a newer Classroom post in a class of the same name doesn\'t hide Canvas\'s', p.fresh().join() === 'canvas-post-1', r.said);
};

const quiet = async () => {
  courses = ['Awake', 'Asleep', 'Posted'].map((name, i) => ({ id: i + 1, name, workflow_state: 'available' }));
  posts = { 1: [post(1, 'Long ago', day(-80))], 2: [post(2, 'Longer ago', day(-150))], 3: [post(3, 'We are back', day(-1)), post(4, 'Before that', day(-150))] };
  const past = Date.now() - 100 * DAY, awake = Date.now() - 85 * DAY;
  const p = project({ skipStaleClasses: true, staleMonths: 3 }, { 'class-activity.json': { Awake: awake, Asleep: past, Posted: past }, 'messages.json': [] });
  const r = await p.run();
  const activity = p.json('class-activity.json');
  ok('a skipped course that posts comes back, and only that post is news', /We are back|announcement/i.test(r.said) && p.fresh().join() === 'canvas-post-3', r.said + p.fresh());
  ok('...asked for its announcements once', asked.filter(a => /context_codes\[\]=course_3\b/.test(a.url)).length === 1);
  ok('one that hasn\'t stays skipped', /skipping stale courses: Asleep\n/.test(r.out) && activity.Asleep === past);
  ok('an old post doesn\'t make its course look active today', Math.abs(activity.Awake - (Date.now() - 80 * DAY)) < 60000, new Date(activity.Awake).toISOString());
};

const shapes = () => {
  const dir = T.makeProject({ 'settings.json': { language: 'en', canvas: 'https://canvas.school.test' } });
  const { postsFrom } = require(path.join(dir, 'services/canvas/10-canvas.js'));
  const now = new Date(2026, 9, 5, 15, 0), at = (...a) => new Date(...a).toISOString();
  const [a] = postsFrom([post(1, 'Trip', at(2026, 9, 5, 8, 5), {
    message: '<p>Read <a class="instructure_file_link" title="Form.pdf" href="https://canvas.school.test/courses/1/files/7?wrap=1&amp;x=2">the form</a>, <a href="/courses/1/pages/map">the map</a> &amp; <a href="https://museum.test/">museum</a>.</p>' +
      '<p><img src="https://canvas.school.test/courses/1/files/8/preview" alt="bus.png"><img class="equation_image" src="/equation_images/x"></p><a href="javascript:alert(1)">no</a><a href="#top">up</a><a href="mailto:x@school.test">mail</a>',
    attachments: [{ display_name: 'Slip.docx', filename: 'slip.docx', 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', url: 'https://canvas.school.test/files/6/download' }],
  })], { id: 1, name: 'C' }, now);
  ok('files, links and pictures as attachments, and nothing that isn\'t a web address',
    a.attachments.map(x => `${x.kind}:${x.title}`).join() === 'doc:Slip.docx,pdf:the form,link:the map,link:museum,image:bus.png', JSON.stringify(a.attachments));
  ok('addresses whole and unescaped', a.attachments[1].link.endsWith('?wrap=1&x=2') && a.attachments[2].link === 'https://canvas.school.test/courses/1/pages/map');
  ok('today\'s says the time', /^8:05\sAM$/.test(a.date), a.date);
  const dates = postsFrom([post(2, 'T', at(2026, 8, 1, 9)), post(3, 'T', at(2025, 11, 9, 9)), post(4, 'T', null)], { id: 1, name: 'C' }, now).map(x => x.date).join('|');
  ok('older ones the day, last year\'s the year, one never posted not at all', dates === 'Sep 1|Dec 9, 2025', dates);
  const [b, c] = postsFrom([post(5, 'Only a title', at(2026, 9, 4), { message: null, author: null }), post(6, 'Hi', at(2026, 9, 3), { message: '<p>Hi all</p>' })], { id: 1, name: 'C' }, now);
  ok('no text: the title alone; a text that starts with it isn\'t doubled', b.text === 'Only a title' && b.author === null && c.text === 'Hi all', JSON.stringify([b.text, c.text]));
};

server.listen(0, '127.0.0.1', async () => {
  try { shapes(); for (const part of [news, classroomToo, quiet]) await part(); } catch (e) { ok('ran to the end', false, e.stack); }
  server.close();
});
