// Classroom's Classwork and announcements read through its own web app's
// data calls (services/classroom/16-classroom-calls.js): the answers turned
// into the page readers' items and posts, the batched requests and paging,
// and the Classroom service falling back to a class's pages when the calls
// don't work for it, and opening no tab for a class they read.
// The answers here are made up, shaped like real ones seen on 2026-12-09.
const T = require('./helpers');
const path = require('path');
const proj = T.makeProject({ 'settings.json': { language: 'en', email: 'student@school.test' } }); process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

const calls = require(path.join(proj, 'services/classroom/16-classroom-calls.js'));

// ---- made-up answers, slot for slot like the real ones ----
const COURSE = '123456789012';
const CLASS = { id: Buffer.from(COURSE).toString('base64'), name: 'Made-up Biology' };
const POSTED = Date.parse('2026-11-03T16:00:00Z');
const stream = (id, title, text) => {
  const s = new Array(28).fill(null);
  s[0] = [id, [Number(COURSE)]]; s[1] = POSTED; s[2] = POSTED; s[3] = POSTED; s[5] = title; s[8] = 2; s[9] = [2];
  if (text) { s[27] = [[null, null, null, null, null, null, [null, text]]]; }
  return s;
};
const block = (dueMs, hasTime) => [dueMs, POSTED, hasTime, 100, false, null, [1]];
const assignment = (id, title, due, hasTime, text) => [2, [stream(id, title, text), due == null ? null : block(due, hasTime)]];
const question = (id, title) => [5, null, null, [stream(id, title), block(null, false)]];
const material = (id, title) => [7, null, null, null, null, [stream(id, title, 'Read chapter 3.')]];
const record = (state, grade = null) => { const r = new Array(33).fill(null); r[5] = state; r[8] = grade; return r; };

const DUE = new Date(2026, 11, 10, 23, 59).getTime();   // local time, Dec 10, 11:59 PM
const DATE_ONLY = new Date(2026, 11, 12, 0, 0).getTime();
const now = new Date(2026, 11, 9, 15, 0);
const answer = {
  rows: [
    assignment(9001, 'Cell diagram', DUE, true, 'Label every part.\nUse colour.'),
    assignment(9002, 'Lab report', DATE_ONLY, false),
    assignment(9003, 'Paper worksheet', null),
    question(9004, 'Exit ticket'),
    material(9005, 'Chapter 3 slides'),
  ],
  submissions: { 9001: record(2), 9002: record(4), 9003: record(4, 18), 9004: record(5) },
};
const items = calls.itemsFromAnswer(answer, CLASS, { authuser: 'student@school.test', now });
const byId = Object.fromEntries(items.map(x => [x.id, x]));

ok('every row becomes an item', items.length === 5, items.length);
ok('turned in reads as Completed', byId[9001].type === 'Completed Assignment', byId[9001].type);
ok('assigned reads as plain Assignment', byId[9002].type === 'Assignment', byId[9002].type);
ok('graded without anything turned in (paper work) reads as Completed, like the page', byId[9003].type === 'Completed Assignment', byId[9003].type);
ok('unsubmitted is not completed', byId[9004].type === 'Question', byId[9004].type);
ok('materials stay Material', byId[9005].type === 'Material', byId[9005].type);
ok('due with a time, in the page\'s wording (narrow space before PM)', byId[9001].due === 'Due Dec 10, 11:59 PM', JSON.stringify(byId[9001].due));
ok('due without a time is just the date', byId[9002].due === 'Due Dec 12', byId[9002].due);
ok('no due date: Posted instead', byId[9003].due === null && byId[9003].posted === 'Posted Nov 3', `${byId[9003].due} / ${byId[9003].posted}`);
ok('a due date in another year says the year', calls.itemsFromAnswer({ rows: [assignment(1, 'Old', new Date(2025, 4, 2, 8, 5).getTime(), true)], submissions: {} }, CLASS, { now })[0].due === 'Due May 2, 2025, 8:05 AM');
ok('the collector reads the due text back to the same moment', require(path.join(proj, '05-playwright-draft.js')).parseDue(byId[9001].due, now).at.getTime() === DUE);
ok('instructions come with the item, no opening it', byId[9001].description === 'Label every part.\nUse colour.' && !!byId[9001].descriptionAt);
ok('no instructions: null, still marked as read', byId[9002].description === null && !!byId[9002].descriptionAt);
ok('the link is the page reader\'s link', byId[9001].link === `https://classroom.google.com/c/${CLASS.id}/a/${Buffer.from('9001').toString('base64')}/details?authuser=student%40school.test`, byId[9001].link);
ok('the class is the class\'s name', items.every(x => x.class === 'Made-up Biology'));
ok('the course number comes from the class id', calls.courseNumber(CLASS.id) === COURSE && calls.courseNumber('not base64 of a number') === null);

// A row whose slots moved: the whole class is refused, not half-read.
const moved = assignment(9010, 'Moved', DUE, true); moved[1][0][5] = 12345;
let threw = null;
try { calls.itemsFromAnswer({ rows: [assignment(9011, 'Fine', DUE, true), moved], submissions: {} }, CLASS, { now }); } catch (e) { threw = e.message; }
ok('an answer that doesn\'t look as expected throws', /1 of 2 items/.test(threw || ''), threw);
threw = null;
try { calls.itemsFromAnswer({ error: 'Classroom refused pONvgf (error [3])' }, CLASS, { now }); } catch (e) { threw = e.message; }
ok('a refused call throws with the reason', /refused/.test(threw || ''), threw);

// ---- announcements ----
const TEACHER = '1029384756';
const post = (id, at, text, attIds = []) => {
  const s = new Array(28).fill(null);
  s[0] = [id, [Number(COURSE)]]; s[1] = at - 3600000; s[2] = at; s[4] = [TEACHER]; s[5] = ''; s[8] = 2; s[10] = at;
  s[27] = [[null, null, null, null, attIds.length ? attIds.map(a => [null, [[id, [COURSE]], a]]) : null, null, ['edu.rt', text]]];
  return [3, null, [s]];
};
const TODAY = new Date(2026, 11, 9, 10, 30).getTime();
const LAST_WEEK = new Date(2026, 11, 2, 8, 0).getTime();
const drive = (title, mime, fileId) => [title, null, fileId, 2, mime, `https://lh3.googleusercontent.com/drive-storage/x${fileId}=s220`, `https://drive.google.com/file/d/${fileId}/view?usp=drive_web`];
const postsAnswer = {
  rows: [post(7001, LAST_WEEK, '  Quiz moved to Friday.  \n\n Study chapter 4. '), post(7002, TODAY, '', ['a1', 'a2', 'a3']), post(7003, LAST_WEEK - 1, 'Old one', ['a4'])],
  attachments: {
    7002: [drive('Field trip form', 'application/pdf', 'PDFID000000000000000000000000001'),
           drive('Board photo', 'image/jpeg', 'IMGID000000000000000000000000001'),
           ['Sign up', null, 'https://forms.gle/abc', 4, null, 'https://classroom.google.com/webthumbnail?url=x', 'https://forms.gle/abc']],
  },
};
const remembered = new Map([['post-7003', [{ kind: 'doc', title: 'Kept from before', link: 'https://docs.google.com/document/d/K/edit', fileId: 'K' }]]]);
const posts = calls.postsFromAnswer(postsAnswer, CLASS, { authuser: 'student@school.test', people: { [TEACHER]: 'Made-up Teacher' }, remembered, now });
const byPost = Object.fromEntries(posts.map(p => [p.id, p]));
ok('every announcement becomes a post, newest first', posts.map(p => p.id).join() === 'post-7002,post-7001,post-7003', posts.map(p => p.id).join());
ok('a post is shaped like the feed reader\'s', Object.keys(byPost['post-7001']).sort().join() === 'attachments,author,class,date,id,link,platform,sortTime,text,title,type', Object.keys(byPost['post-7001']).sort().join());
ok('the author is the poster\'s name', posts.every(p => p.author === 'Made-up Teacher'));
ok('text lines trimmed, blank ones dropped; the title is the first line', byPost['post-7001'].text === 'Quiz moved to Friday.\nStudy chapter 4.' && byPost['post-7001'].title === 'Quiz moved to Friday.', JSON.stringify(byPost['post-7001'].text));
ok('a post that\'s only attachments is titled by its first one', byPost['post-7002'].title === 'Field trip form' && byPost['post-7002'].text === '');
ok('today\'s post says the time, an older one the date, like the page', byPost['post-7002'].date === '10:30\u202fAM' && byPost['post-7001'].date === 'Dec 2', `${byPost['post-7002'].date} / ${byPost['post-7001'].date}`);
ok('sortTime is the exact posting time', byPost['post-7002'].sortTime === TODAY);
const [pdf, photo, form] = byPost['post-7002'].attachments;
ok('a Drive PDF', pdf.kind === 'pdf' && pdf.fileId === 'PDFID000000000000000000000000001' && /drive\.google\.com\/file\/d\/PDFID/.test(pdf.link) && pdf.preview === null, JSON.stringify(pdf));
ok('a Drive image keeps its preview for the photo download', photo.kind === 'image' && /drive-storage/.test(photo.preview), JSON.stringify(photo));
ok('a link is a link, with no file id', form.kind === 'link' && form.link === 'https://forms.gle/abc' && form.fileId === null, JSON.stringify(form));
ok('attachments not asked for again come from memory', byPost['post-7003'].attachments.length === 1 && byPost['post-7003'].attachments[0].title === 'Kept from before');
ok('the link is the class\'s main page', byPost['post-7001'].link === `https://classroom.google.com/c/${CLASS.id}?authuser=student%40school.test`);
ok('Drive types: Docs, Word, Slides, Sheets, video, form', [
  ['application/vnd.google-apps.kix', 'doc'], ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'doc'],
  ['application/vnd.google-apps.punch', 'slides'], ['application/vnd.google-apps.ritz', 'sheet'], ['video/mp4', 'video'], ['application/zip', 'file'],
].every(([mime, kind]) => calls.attachmentOf(drive('x', mime, 'F')).kind === kind) &&
  calls.attachmentOf(['v', null, 'abc', 3, null, 'https://i.ytimg.com/vi/abc/default.jpg', 'https://www.youtube.com/watch?v=abc']).kind === 'video' &&
  calls.attachmentOf(['f', null, null, 7, null, 'https://lh3.googleusercontent.com/x', 'https://docs.google.com/forms/d/F/viewform']).kind === 'form');
threw = null;
try { calls.postsFromAnswer(postsAnswer, CLASS, { people: {}, now }); } catch (e) { threw = e.message; }
ok('a post whose author has no name throws (the Stream page is read instead)', /author/.test(threw || ''), threw);
threw = null;
const movedPost = post(7010, TODAY, 'x'); movedPost[2][0][4] = 'not an id';
try { calls.postsFromAnswer({ rows: [movedPost], attachments: {} }, CLASS, { people: { [TEACHER]: 'T' }, now }); } catch (e) { threw = e.message; }
ok('an announcement that doesn\'t look as expected throws', /1 of 1 announcements/.test(threw || ''), threw);

// Older posts the calls bring in are history, not news.
const { newAnnouncementsOf } = require(path.join(proj, '05-playwright-draft.js'));
const day = 24 * 3600 * 1000;
const memoryPosts = [{ id: 'post-1', class: 'Bio', sortTime: TODAY - 1 * day }, { id: 'post-2', class: 'Bio', sortTime: TODAY - 5 * day }];
const fresh = newAnnouncementsOf([
  { id: 'post-1', class: 'Bio', sortTime: TODAY - 1 * day },     // seen
  { id: 'post-3', class: 'Bio', sortTime: TODAY },               // really new
  { id: 'post-4', class: 'Bio', sortTime: TODAY - 30 * day },    // old, never shown by the page
  { id: 'post-5', class: 'Bio', sortTime: TODAY - 2 * day },     // within the margin of a dateless page post
  { id: 'post-6', class: 'History', sortTime: TODAY - 30 * day }, // a new class: old
  { id: 'post-7', class: 'History', sortTime: TODAY - 6 * day },  // ...and this week's
  { id: 'post-8', class: 'Bio', platform: 'Canvas', sortTime: TODAY - 6 * day }, // the same name on Canvas is a new class
], memoryPosts, TODAY).map(x => x.id).join();
ok('new: unseen and not older than the class\'s newest remembered post (two days\' margin); in a new class, only the last week\'s', fresh === 'post-3,post-5,post-7,post-8', fresh);

// ---- the requests themselves: fetchInPage against a fake batchexecute ----
const sent = [];
function fakeServer(handlers) {
  global.window = { WIZ_global_data: { SNlM0e: 'xsrf', FdrFJe: 'sid', cfb2h: 'build' } };
  global.fetch = async (url, init) => {
    const freq = JSON.parse(init.body.get('f.req'))[0];
    sent.push({ url, rpcs: freq.map(c => c[0]), at: init.body.get('at'), args: freq.map(c => JSON.parse(c[1])) });
    const lines = freq.map((c, i) => {
      const result = handlers[c[0]](JSON.parse(c[1]));
      return JSON.stringify([['wrb.fr', c[0], result === undefined ? null : JSON.stringify(result), null, null, result === undefined ? [3] : null, freq.length > 1 ? String(i + 1) : 'generic']]);
    });
    return { status: 200, text: async () => ")]}'\n\n" + lines.map(l => `${l.length}\n${l}`).join('\n') };
  };
}
(async () => {
  // Two pages of items, then the submissions in one batched request.
  fakeServer({
    pONvgf: a => a[0][1] == null
      ? ['hrsi.qr', [true, ['next-page']], [answer.rows[0], answer.rows[1]]]
      : ['hrsi.qr', [false], [answer.rows[4]]],
    Zj93ge: a => ['hrq.sub', [false], [answer.submissions[a[2][1][0][0]]]],
  });
  const got = await calls.fetchInPage({ courses: [COURSE], account: 2, masks: { read: calls.READ_MASKS, submission: calls.SUBMISSION_MASK }, pageSize: 100, maxPages: 10 });
  const r = got.results && got.results[COURSE];
  ok('every page of a class is read', r && r.rows.length === 3, JSON.stringify(got).slice(0, 200));
  ok('the second page asks with the first one\'s token', sent[1] && sent[1].args[0][0][1] === 'next-page');
  ok('all the submissions go in one request', sent.length === 3 && sent[2].rpcs.join() === 'Zj93ge,Zj93ge');
  ok('materials have no submission to ask for', sent[2].args.every(a => [9001, 9002].includes(a[2][1][0][0])));
  ok('each submission lands with its own item', r && r.submissions['9001'][5] === 2 && r.submissions['9002'][5] === 4);
  ok('the request carries the page\'s session token and account', sent[0].at === 'xsrf' && sent[0].url.startsWith('/u/2/_/ClassroomUi/data/batchexecute?') && /f\.sid=sid/.test(sent[0].url));
  ok('only read calls are ever sent', sent.every(s => s.rpcs.every(id => ['pONvgf', 'Zj93ge'].includes(id))));

  // A refused call is that class's error, the next class still reads.
  sent.length = 0;
  fakeServer({ pONvgf: a => (String(a[2][0][1][0][0]) === '111' ? undefined : ['hrsi.qr', [false], [answer.rows[4]]]), Zj93ge: () => ['hrq.sub', [false]] });
  const two = await calls.fetchInPage({ courses: ['111', '222'], account: 0, masks: { read: calls.READ_MASKS, submission: calls.SUBMISSION_MASK }, pageSize: 100, maxPages: 10 });
  ok('a refused class gets an error', /refused pONvgf/.test(two.results['111'].error || ''), JSON.stringify(two.results['111']));
  ok('...and the next class still reads', two.results['222'].rows.length === 1);
  // Announcements: one listing, attachments only for posts not already known (one call each, one request), then names.
  sent.length = 0;
  fakeServer({
    pONvgf: a => (a[2][0][2].join() === '3' ? ['hrsi.qr', [false], postsAnswer.rows] : ['hrsi.qr', [false], [answer.rows[4]]]),
    Zj93ge: () => ['hrq.sub', [false]],
    t51ITc: a => (a[1].length === 1 ? [null, (postsAnswer.attachments[a[1][0][0]] || []).map(e => [e, null, [a[1][0], 'att'], [1, 1]])] : undefined),
    UG41I: a => ['hrq.usr', [], a[2][0][1].map(p => [[p[1][0]], 'Made-up Teacher', 'teacher@school.test'])],
  });
  const withPosts = await calls.fetchInPage({ courses: [COURSE], account: 0, masks: { read: calls.READ_MASKS, submission: calls.SUBMISSION_MASK, attachment: calls.ATTACHMENT_MASK, person: calls.PERSON_MASK },
    pageSize: 100, maxPages: 10, posts: { pageSize: 100, known: { 7003: 1 } } });
  const pr = withPosts.results[COURSE].posts;
  ok('announcements are listed with kind 3 only', sent.some(x => x.rpcs[0] === 'pONvgf' && x.args[0][2][0][2].join() === '3') && pr.rows.length === 3);
  ok('attachments asked for only where not known, one item per call, all in one request',
    sent.filter(x => x.rpcs.includes('t51ITc')).length === 1 && sent.find(x => x.rpcs.includes('t51ITc')).rpcs.join() === 't51ITc' &&
    Object.keys(pr.attachments).join() === '7002' && pr.attachments[7002].length === 3, JSON.stringify(Object.keys(pr.attachments)));
  ok('everyone who posted, named in one call', withPosts.people[TEACHER] === 'Made-up Teacher' && sent.filter(x => x.rpcs[0] === 'UG41I').length === 1);
  ok('...and only read calls, still', sent.every(x => x.rpcs.every(id => ['pONvgf', 'Zj93ge', 't51ITc', 'UG41I'].includes(id))));
  const asPosts = calls.postsFromAnswer(pr, CLASS, { people: withPosts.people, now });
  ok('the fetched answer turns into posts', asPosts.length === 3 && asPosts[0].attachments.length === 3);

  // The announcements failing leave the classwork read.
  sent.length = 0;
  fakeServer({ pONvgf: a => (a[2][0][2].join() === '3' ? undefined : ['hrsi.qr', [false], [answer.rows[4]]]), Zj93ge: () => ['hrq.sub', [false]], UG41I: () => ['hrq.usr', [], []] });
  const half = await calls.fetchInPage({ courses: [COURSE], account: 0, masks: { read: calls.READ_MASKS, submission: calls.SUBMISSION_MASK, attachment: [], person: [] }, pageSize: 100, maxPages: 10, posts: { pageSize: 100, known: {} } });
  ok('refused announcements are their own error; the classwork still read', /refused/.test(half.results[COURSE].posts.error || '') && half.results[COURSE].rows.length === 1, JSON.stringify(half.results[COURSE]).slice(0, 200));

  global.window = { WIZ_global_data: {} };
  ok('no session tokens on the page: an error, nothing sent', (await calls.fetchInPage({ courses: ['1'], account: 0, masks: {}, pageSize: 1, maxPages: 1 })).error === 'no session tokens on the page');

  // ---- the service: calls first, a class's page only where they failed ----
  const cr = require(path.join(proj, 'services/classroom/15-classroom.js'));
  const feed = require(path.join(proj, 'services/classroom/12-feed.js'));
  const grades = require(path.join(proj, 'services/classroom/44-classroom-grades.js'));
  const OTHER = { id: Buffer.from('222').toString('base64'), name: 'Made-up History' };
  cr.measureNetwork = async () => 1;
  cr.resolveClasses = async () => [CLASS, OTHER];
  cr.classesNeedingTeacher = () => [];
  grades.classesDue = () => [];
  grades.save = () => {};
  feed.collectFeed = async () => [];
  const scraped = [];
  cr.scrapeClassChecked = async (page, cls) => { scraped.push(cls.name); return [{ class: cls.name, id: '77', type: 'Assignment', title: 'From the page' }]; };
  cr.readInstructions = async (page, list) => list;
  const fed = [];
  feed.collectFeed = async (page, cls) => { fed.push(cls.name); return []; };
  // Biology read through the calls (both parts), History's calls failed.
  calls.readClassroom = async () => ({ classwork: new Map([[CLASS.id, items]]), announcements: new Map([[CLASS.id, posts]]) });
  let opened = 0;
  const fakePage = { goto: async () => {}, close: async () => {}, evaluate: async () => {}, context: () => ({ request: null }) };
  const service = require(path.join(proj, 'services/classroom/index.js'));
  const lines = [];
  const result = await service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => { opened++; return fakePage; }, browserFailed: null, previous: [], log: l => lines.push(l) });
  ok('a class the calls read isn\'t loaded as a page', !scraped.includes('Made-up Biology'), scraped.join());
  ok('a class they didn\'t read is read from its page, like before', scraped.join() === 'Made-up History', scraped.join());
  ok('both classes\' items come back', result.items.length === 6 && result.status.ok, `${result.items.length} ${JSON.stringify(result.status)}`);
  ok('the log says how many went through the calls', lines.some(l => /Classwork through Classroom's data calls: 1 of 2 classes/.test(l)) && lines.some(l => /Announcements through Classroom's data calls: 1 of 2/.test(l)), lines.join(' | '));
  ok('a class the calls read has its announcements, no Stream page', !fed.includes('Made-up Biology') && result.announcements.length === 3, `${fed} ${result.announcements.length}`);
  ok('one the calls didn\'t read gets its Stream page', fed.join() === 'Made-up History', fed.join());
  ok('no tab for a class the calls fully read: the class list tab and History\'s only', opened === 2, opened);

  // Teachers due for Biology: then it gets a tab, for that alone.
  opened = 0;
  cr.classesNeedingTeacher = cl => cl.filter(c => c.name === 'Made-up Biology');
  cr.readClassroomTeachers = async () => 'Made-up Teacher';
  cr.saveClassroomTeachers = () => {};
  await service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => { opened++; return fakePage; }, browserFailed: null, previous: [], log: () => {} });
  ok('a class whose teachers are due opens a tab for them', opened === 3, opened);
  cr.classesNeedingTeacher = () => [];

  calls.readClassroom = async () => { throw new Error('no session tokens on the page'); };
  scraped.length = 0; fed.length = 0;
  await service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => fakePage, browserFailed: null, previous: [], log: () => {} });
  ok('the calls failing outright: every class is read from its page', scraped.sort().join() === 'Made-up Biology,Made-up History', scraped.join());
  ok('...and every class\'s Stream page', fed.sort().join() === 'Made-up Biology,Made-up History', fed.join());
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('FAIL crashed', e.stack); process.exit(1); });
