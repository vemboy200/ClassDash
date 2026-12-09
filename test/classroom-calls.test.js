// Classroom's Classwork read through its own web app's data calls
// (services/classroom/16-classroom-calls.js): the answers turned into the
// page reader's items, the batched requests and paging, and the Classroom
// service falling back to a class's page when the calls don't work for it.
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
  calls.readClasswork = async (page, classes) => new Map([[CLASS.id, items]]);   // History's calls failed
  const fakePage = { goto: async () => {}, close: async () => {}, evaluate: async () => {} };
  const service = require(path.join(proj, 'services/classroom/index.js'));
  const lines = [];
  const result = await service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => fakePage, browserFailed: null, previous: [], log: l => lines.push(l) });
  ok('a class the calls read isn\'t loaded as a page', !scraped.includes('Made-up Biology'), scraped.join());
  ok('a class they didn\'t read is read from its page, like before', scraped.join() === 'Made-up History', scraped.join());
  ok('both classes\' items come back', result.items.length === 6 && result.status.ok, `${result.items.length} ${JSON.stringify(result.status)}`);
  ok('the log says how many went through the calls', lines.some(l => /data calls: 1 of 2 classes/.test(l)), lines.join(' | '));

  calls.readClasswork = async () => { throw new Error('no session tokens on the page'); };
  scraped.length = 0;
  await service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => fakePage, browserFailed: null, previous: [], log: () => {} });
  ok('the calls failing outright: every class is read from its page', scraped.sort().join() === 'Made-up Biology,Made-up History', scraped.join());
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('FAIL crashed', e.stack); process.exit(1); });
