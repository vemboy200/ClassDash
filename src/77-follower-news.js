/**
 * Notifications on a computer that follows another (58-sync.js), off unless
 * turned on there (Settings → Sync, `followerNotify`): the other computer
 * notifies about its own checks already, so a pair would get everything twice.
 *
 * A follower doesn't check, so it can't go by what a check just found. It keeps
 * what it has seen (follower-news.json) and says what's in the master's copy that
 * wasn't there, in the same words and under the same settings (76-news-words.js;
 * the summary hours and grade alerts are shared settings).
 *
 * ── Never the same thing twice, and no burst after a day apart ──
 *
 * What's seen is only added to, so something that goes missing for a check and
 * comes back isn't news. Before the first copy of a connection, what's here
 * already is added too: this computer's own checks while it was cut off have said
 * those. And whatever that first copy brings is one notification, however many
 * kinds of news are in it.
 *
 * ── Hidden grades ──
 *
 * A grade being guessed on the master (70-grade-game.js) isn't hidden in the
 * copied files, so the master says which classes those are (`guessing` in its
 * manifest), and their numbers stay out of the alert. While the game is on there
 * (`playing`), so do every other class's. One that's too old to say
 * gets no numbers at all.
 *
 * Working it out loads the check's own code, so it runs in a process of its own
 * (`node 77-follower-news.js`) and the server goes on answering.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { PROJECT_ROOT } = require('./00-project-root.js');

const FILE = path.join(PROJECT_ROOT, 'follower-news.json');
const DIGEST_LOG = path.join(PROJECT_ROOT, 'notification-log.json');
const MAX_SEEN = 10000;
// The files of one check arrive together, but not always in one copy.
const SETTLE_MS = 2000;

const readJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, name), 'utf8')) || fallback; } catch { return fallback; } };
const isOn = () => require('./58-sync.js').isFollowing() && require('./19-settings.js').read().followerNotify === true;
const idOf = x => x.id || `${x.class}::${x.title}`;

function readSeen() {
  const saved = readJson('follower-news.json', null);
  if (!saved || !Array.isArray(saved.assignments) || !Array.isArray(saved.posts)) return null;
  return { classes: [], grades: {}, headsUps: [], pending: null, ...saved };
}

function writeSeen(seen) {
  const temp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(seen), { mode: 0o600 });
  fs.renameSync(temp, FILE);
}

/** Everything in this computer's copy right now that could be news. */
function current() {
  const items = readJson('last-collection.json', []), posts = readJson('messages.json', []);
  const series = readJson('grade-history.json', {}).series || {};
  return {
    items, posts,
    grades: Object.fromEntries(Object.entries(series).map(([key, s]) => [key, (s.points || [])[s.points.length - 1]]).filter(([, p]) => p)),
    headsUps: Object.keys(readJson('school-schedule.json', {}).notified || {}),
  };
}

/** Adds what's here to what's been seen. */
function addSeen(seen, now) {
  // The newest of the ids kept, and always the ones still here.
  const add = (old, ids) => [...new Set([...old.filter(id => !ids.includes(id)), ...ids])].slice(-Math.max(MAX_SEEN, ids.length));
  return {
    assignments: add(seen.assignments, now.items.map(idOf)),
    classes: add(seen.classes, [...new Set(now.items.map(x => x.class))]),
    posts: add(seen.posts, now.posts.map(x => x.id)),
    grades: { ...seen.grades, ...now.grades },
    headsUps: add(seen.headsUps, now.headsUps).slice(-200),
    pending: seen.pending || null,
  };
}

// ── In the server: noticing that something arrived ──

/** The files news comes from, as the master lists them. The date too: a check
 *  that found nothing new can still be the one at a summary hour. */
const NEWS_FILES = ['last-collection.json', 'messages.json', 'grade-history.json', 'school-schedule.json'];
const signature = files => JSON.stringify(NEWS_FILES.map(name => files[name] && [files[name].hash, files[name].mtimeMs]));

function watchNews({ log = () => {} } = {}) {
  let timer = null, child = null, waiting = null, lastSignature = null, starting = false;
  const nothing = () => ({ assignments: [], classes: [], posts: [], grades: {}, headsUps: [], pending: null });

  const keepWaiting = () => { const seen = readSeen(); if (seen) writeSeen({ ...seen, pending: waiting }); };
  const start = () => {
    if (child) { timer = setTimeout(start, SETTLE_MS); return; }
    waiting = null;
    child = spawn(process.execPath, [__filename], { cwd: __dirname, stdio: 'ignore', windowsHide: true });
    const over = why => { if (!child) return; child = null; if (why) log(`sync: news not announced: ${why}`); if (waiting) keepWaiting(); };
    child.on('exit', code => over(code ? `ended with ${code}` : ''));
    child.on('error', e => over(e.message));
  };

  return {
    /** Before a copy is put in place. `first`: the first of this connection. */
    async before(first) {
      if (!isOn()) { clearTimeout(timer); waiting = null; lastSignature = null; fs.rmSync(FILE, { force: true }); return; }
      while (child) await new Promise(resolve => setTimeout(resolve, 100));
      const seen = readSeen();
      // Nothing seen yet, and a connection just made: the copy about to arrive is
      // where it starts from (a computer that just began following, with this
      // left on from before, would call everything there news).
      starting = !seen && first;
      if (starting) return;
      // Something that arrived and hasn't been said yet mustn't count as seen.
      if (seen && (!first || seen.pending)) return;
      writeSeen(addSeen(seen || nothing(), current()));
    },
    /** After it. `theirs` is the master's manifest. */
    after(first, theirs) {
      if (!isOn()) return;
      const now = signature(theirs.files);
      if (starting) { starting = false; lastSignature = now; writeSeen(addSeen(nothing(), current())); return; }
      const seen = readSeen();
      if (!seen) return;
      if (now === lastSignature && !first && !seen.pending) return;
      const changed = now !== lastSignature;
      lastSignature = now;
      if (!changed && !waiting && !seen.pending) return;
      const was = waiting || seen.pending;
      const guessing = Array.isArray(theirs.guessing) ? theirs.guessing : null;
      waiting = {
        first: first || !!(was && was.first),
        // Hidden at any moment since: hidden. Unknown once: unknown.
        playing: theirs.playing === true || !!(was && was.playing),
        guessing: was ? (was.guessing && guessing ? [...new Set([...was.guessing, ...guessing])] : null) : guessing,
      };
      if (!child) keepWaiting();
      clearTimeout(timer);
      timer = setTimeout(start, SETTLE_MS);
    },
  };
}

// ── In its own process: what to say ──

/** Works out the notifications for what arrived: {screen: [{title, subtitle, body}],
 *  phones: [{kind, title, subtitle, body}], digestHour}. */
function news(seen, now, at = new Date()) {
  const core = require('./05-playwright-draft.js');
  const words = require('./76-news-words.js');
  const { t } = require('./18-language.js');
  const s = require('./19-settings.js').read();
  const { first, guessing, playing } = seen.pending;

  // The master marks what its last check found new, leaving out old things that
  // only turned up now (a quiet class coming back). While connected no check is
  // missed, so that's what counts; after a time apart, whatever wasn't seen.
  const marks = readJson('new.json', {});
  const marked = (list, id) => first || (Array.isArray(list) && list.includes(id));
  const seenItems = new Set(seen.assignments), seenPosts = new Set(seen.posts);
  const freshIds = new Set(now.items.map(idOf).filter(id => !seenItems.has(id) && marked(marks.assignments, id)));
  const { burning, later, undated } = core.sortIntoBuckets(now.items, at, core.readMutedIds(), core.readHiddenIds());
  const newlyOpenedClasses = !seen.assignments.length ? [] : [...new Set(now.items.map(x => x.class))]
    .filter(c => !seen.classes.includes(c) && now.items.every(x => x.class !== c || !seenItems.has(idOf(x))) &&
      now.items.some(x => x.class === c && freshIds.has(idOf(x))));
  const notableNew = [...burning, ...later, ...undated].filter(x => freshIds.has(idOf(x)) && !newlyOpenedClasses.includes(x.class));
  const posts = core.shownPosts(now.posts, s.classroomEnabled !== false);
  const freshAnnouncements = !seen.posts.length && !seen.assignments.length ? [] : core.newAnnouncementsOf(posts, posts.filter(x => seenPosts.has(x.id)), at).filter(x => !seenPosts.has(x.id) && marked(marks.announcements, x.id));

  // The summary, once per summary hour, in the same log as this computer's own
  // checks keep, so the two can't both show it.
  const hour = at.getHours();
  const today = new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const digest = s.summaryHours.includes(hour) && (readJson('notification-log.json', {}).digests || {})[hour] !== today;
  const popup = words.newsPopup({ notableNew, newlyOpenedClasses, freshAnnouncements, burning: digest ? burning : [], now: at, wording: core.newWorkWording });

  // From the last grade seen here to the one there is now, whatever was between.
  const history = require('./45-grade-history.js');
  const grades = require('./services/q/40-grades.js');
  const series = history.readHistory().series;
  const points = key => ((series[key] || {}).points || []).length;
  const changes = [];
  for (const c of grades.gradesView(s, { raw: true }).classes) {
    if (c.superseded) continue;
    const key = history.keyOf(c), from = seen.grades[key], to = now.grades[key];
    // One point is where a graph starts: a new semester's (86-past-grades.js).
    // Nor is Classroom's own overall grade taking over from points added up a change.
    if (from && to && points(key) > 1 && !!from.overall === !!to.overall && !history.same(from, to)) changes.push({ class: c.class, source: c.source, from, to });
  }
  // Hidden on the master, or in a game of this computer's own.
  const hidden = guessing && new Set([...guessing, ...grades.gradesView(s).classes.filter(c => c.guessing).map(c => c.class)]);
  const grade = words.gradeAlert(changes, hidden, s.gradeAlerts, playing || s.gradeGame);

  const schedule = require('./35-school-schedule.js');
  const arrived = new Set(now.headsUps.filter(key => !seen.headsUps.includes(key)));
  const headsUps = schedule.headsUps(at).filter(h => !h.dismissed && arrived.has(`${h.kind}:${h.date}`)).map(h => require('./08-page.js').headsUpText(h));

  let screen = [
    ...(popup ? [{ subtitle: popup.subtitle, body: popup.body }] : []),
    ...(grade ? [{ subtitle: grade.title, body: grade.body }] : []),
    ...headsUps.map(text => ({ subtitle: t('headsUpTitle'), body: text })),
  ];
  if (first && screen.length > 1) screen = [{ subtitle: [...new Set(screen.map(x => x.subtitle))].join(', '), body: screen.map(x => x.body).join('\n') }];
  return {
    screen: screen.map(x => ({ title: t('schoolLabel'), ...x })),
    // By kind, since a phone can have one of them turned off.
    phones: [
      ...(popup ? [{ kind: popup.kind, title: popup.phone.title, subtitle: popup.phone.subtitle, body: popup.body }] : []),
      ...(grade ? [{ kind: 'grades', title: grade.title, subtitle: '', body: grade.body }] : []),
    ],
    digest: digest ? { hour, today } : null,
  };
}

async function announce() {
  const seen = isOn() ? readSeen() : null;
  if (!seen || !seen.pending) return;
  const now = current();
  const { screen, phones, digest } = news(seen, now);
  // Kept before it's shown: said twice is what this mustn't do.
  writeSeen({ ...addSeen(seen, now), pending: null });
  if (digest) {
    const log = readJson('notification-log.json', {});
    fs.writeFileSync(DIGEST_LOG, JSON.stringify({ ...log, digests: { ...log.digests, [digest.hour]: digest.today } }, null, 2));
  }
  const { notify } = require('./05-playwright-draft.js');
  for (const n of screen) notify(n.title, n.subtitle, n.body);
  await Promise.all(phones.map(({ kind, ...words }) => require('./68-push.js').send(kind, words)));
}

module.exports = { FILE, SETTLE_MS, watchNews, news, addSeen, current };
if (require.main === module) announce().catch(e => { console.error(e); process.exitCode = 1; });
