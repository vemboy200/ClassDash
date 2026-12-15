// A class skipped as stale comes back when it posts something again
// (22-class-activity.js wakeIfActive, 16-classroom-calls.js publishedIn,
// services/classroom/index.js), and only what it posted lately is news.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const DAY = 864e5, NOW = Date.now();
const id = n => Buffer.from(String(n)).toString('base64');
const CLUB = { id: id(111), name: 'Made-up Club' }, OLD = { id: id(222), name: 'Made-up Old Class' },
  EXCLUDED = { id: id(333), name: 'Made-up Excluded' }, BIO = { id: id(444), name: 'Made-up Biology' };
const longAgo = NOW - 200 * DAY;
const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'student@school.test', skipStaleClasses: true, staleMonths: 3, exclusions: [EXCLUDED.name] },
  'classes.json': [BIO, CLUB, OLD, EXCLUDED],
  'class-activity.json': { [BIO.name]: NOW, [CLUB.name]: longAgo, [OLD.name]: longAgo, [EXCLUDED.name]: longAgo },
});
process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

const activity = require(path.join(proj, '22-class-activity.js'));
const calls = require(path.join(proj, 'services/classroom/16-classroom-calls.js'));
const cr = require(path.join(proj, 'services/classroom/15-classroom.js'));
const grades = require(path.join(proj, 'services/classroom/44-classroom-grades.js'));
const { newAnnouncementsOf } = require(path.join(proj, '05-playwright-draft.js'));
const saved = () => JSON.parse(fs.readFileSync('class-activity.json', 'utf8'));

// Rows shaped like the real ones (see classroom-calls.test.js).
const slots = (course, itemId, at, title) => {
  const s = new Array(28).fill(null);
  s[0] = [itemId, [course]]; s[1] = at - 3600000; s[2] = at; s[4] = ['1029384756']; s[5] = title; s[10] = at;
  return s;
};
const post = (course, itemId, at) => [3, null, [slots(course, itemId, at, '')]];
const material = (course, itemId, at) => [7, null, null, null, null, [slots(course, itemId, at, 'Slides')]];
const server = {
  111: [post(111, 1, NOW - 3600000), post(111, 2, NOW - 40 * DAY), material(111, 3, NOW - 7200000), material(111, 4, NOW - 190 * DAY)],
  222: [post(222, 5, NOW - 250 * DAY)],
  333: [post(333, 6, NOW)],
};
const sent = [];
global.window = { WIZ_global_data: { SNlM0e: 'xsrf', FdrFJe: 'sid', cfb2h: 'build' } };
let refuse = false;
global.fetch = async (url, init) => {
  const freq = JSON.parse(init.body.get('f.req'))[0];
  sent.push(freq.map(c => c[0]));
  const lines = freq.map((c, i) => {
    const q = JSON.parse(c[1])[2][0];
    const rows = (server[q[1][0][0]] || []).filter(r => q[2].includes(r[0]));
    return JSON.stringify([['wrb.fr', c[0], refuse ? null : JSON.stringify(['hrsi.qr', [false], rows]), null, null, refuse ? [3] : null, String(i + 1)]]);
  });
  return { status: 200, text: async () => ")]}'\n\n" + lines.join('\n') };
};
const page = { goto: async () => {}, close: async () => {}, evaluate: async (fn, arg) => fn(arg), context: () => ({ request: null }) };

(async () => {
  cr.measureNetwork = async () => 1;
  cr.resolveClasses = async () => cr.classesFromMemory().filter(c => !cr.EXCLUSIONS.includes(c.name) && !activity.isClassStale(c.name));
  cr.classesNeedingTeacher = () => [];
  cr.saveClassroomTeachers = () => {};
  grades.classesDue = () => [];
  grades.save = () => {};
  let readNames = [];
  calls.readClassroom = async (p, classes) => {
    readNames = classes.map(c => c.name);
    return { classwork: new Map(classes.map(c => [c.id, []])), announcements: new Map(classes.map(c => [c.id, []])) };
  };
  const service = require(path.join(proj, 'services/classroom/index.js'));
  const read = () => service.read({ settings: { classTimeoutMs: 1000, emptyTimeoutMs: 1000 }, openPage: async () => page, browserFailed: null, previous: [], log: () => {} });

  // Refused: the check goes on without them, still skipped.
  refuse = true;
  await read();
  ok('the look failing leaves the class skipped and the rest read', readNames.join() === BIO.name && activity.isClassStale(CLUB.name), readNames.join());

  refuse = false; sent.length = 0;
  await read();
  ok('the class that posted is read again, in the same check', readNames.join() === [BIO.name, CLUB.name].join(), readNames.join());
  ok('one request per skipped class, none for an excluded one', sent.length === 2 && sent.every(r => r.join() === 'pONvgf,pONvgf'), JSON.stringify(sent));
  ok('no longer stale, its activity is when it posted', !activity.isClassStale(CLUB.name) && saved()[CLUB.name] === NOW - 3600000, saved()[CLUB.name]);
  ok('a class with nothing new stays skipped', activity.isClassStale(OLD.name) && saved()[OLD.name] === longAgo);

  // Its history isn't news, what it just posted is.
  const c = CLUB.name;
  const posts = newAnnouncementsOf([{ id: 'post-1', class: c, sortTime: NOW }, { id: 'post-2', class: c, sortTime: NOW - 40 * DAY }], []).map(x => x.id);
  ok('only the recent announcement is new', posts.join() === 'post-1', posts.join());
  ok('only the recent material is new', activity.isNews({ class: c, id: '3' }) && !activity.isNews({ class: c, id: '4' }));
  ok('other classes\' items are news as always', activity.isNews({ class: BIO.name, id: '99' }));

  sent.length = 0;
  await read();
  ok('once back, it isn\'t looked up again', sent.length === 1 && readNames.includes(CLUB.name), JSON.stringify(sent));

  server[222] = [[7, 'moved']];
  ok('an answer that doesn\'t look right is left out', !(await calls.publishedIn(page, [OLD])).has(OLD.id));
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('FAIL crashed', e.stack); process.exit(1); });
