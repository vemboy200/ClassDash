/**
 * Home API: serves what's been collected over the local network, like an
 * ordinary web API.
 *
 * ── Why ──
 *
 * Right now the data lives in two places: JSON files and the
 * `summary.html` page. Only the script itself and a person's own eyes can
 * read them. The API opens them up for ANYTHING: a phone, a watch, a
 * second computer, someone else's program, a smart home setup.
 *
 * No collecting happens IN THIS FILE. It only reads files the main script
 * already collected, and sorts them with the same `sortIntoBuckets()`
 * function the summary page uses. The logic is deliberately not
 * duplicated: it would drift apart on the first edit, and "due soon" is
 * the single most important word in the whole thing.
 *
 * It's not read-only overall, though — HANDLERS above are, but
 * WRITE_HANDLERS below can hide/unhide an assignment, mark one not
 * urgent and back, change a display setting, or start a collection pass
 * (quick or full). Every one of those calls straight into
 * 21-notifier-actions.js's main() — the exact same dispatcher
 * 16-summary.swift's own bridge calls for a click on the actual page, not
 * a second implementation that could drift from it.
 *
 * ── Running it ──
 *
 *   node 17-api.js               this computer only (127.0.0.1:8734)
 *   node 17-api.js --network     visible to the whole home network
 *   node 17-api.js --port 9000   a different port
 *   node 17-api.js --headless    no app in front of it (a NAS): runs the
 *                                automatic checks without the app's reports
 *                                (see 52-check-schedule.js)
 *
 * First run generates api-cert.pem, api-key.pem and api-token.txt
 * next to this file (gitignored, unique to this install) and prints the
 * token and the certificate's fingerprint once. A client needs both: the
 * token as "Authorization: Bearer <token>" on every request, and the
 * fingerprint pinned instead of trusting a real CA — there isn't one for
 * a private home address, so the certificate is self-signed. Neither is
 * ever regenerated automatically; a client that already has them would
 * silently be locked out if they changed underneath it.
 *
 * ── READ THIS BEFORE USING "--network" ──
 *
 * By default the server listens on 127.0.0.1 — meaning "only me". No one
 * on the network can reach it, not even from the computer next door.
 *
 * The --network flag lifts that restriction, and then homework, teacher
 * announcements, and email-bearing links become reachable — encrypted and
 * token-gated, but reachable — by any device on the network, including a
 * school wifi if the laptop ever ends up there. That now includes
 * WRITE_HANDLERS below too: anyone with the token can hide an
 * assignment, change a display setting, or start a check — the same
 * things the token already lets them read out.
 *
 * That's why localhost is the default and not the other way around:
 * opening it wider should be a deliberate choice, and accidentally
 * broadcasting your own schedule to the whole class shouldn't happen on
 * its own.
 */

const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { PROJECT_ROOT } = require('./00-project-root.js');

const {
  sortIntoBuckets, readMutedIds, readHiddenIds, shownPosts,
} = require('./05-playwright-draft.js');
const { t, currentLanguage } = require('./18-language.js');
// The calendar-day counter lives in 08-page: no circular dependency,
// 17 already pulls in 05, and 05 pulls in 08. allKnownClasses is the
// same merged-across-Classroom/Canvas/Edpuzzle class list the settings
// panel's exclusions checklist uses — classRoster() below reuses it
// rather than re-reading classes.json/canvas-classes.json/
// edpuzzle-classes.json a second, possibly-inconsistent way.
const { daysUntil, allKnownClasses, knownClassStatus, classTeachers, classPlatforms, dashboardView, PAGE_SHELL } = require('./08-page.js');
const classLinks = require('./29-class-links.js');
const schoolCalendar = require('./33-school-calendar.js');
const schoolSchedule = require('./35-school-schedule.js');
const { readCollection, readScan, clearDeadScan, STALE_MS } = require('./28-live-state.js');
const { isClassStale } = require('./22-class-activity.js');
// Cert/token generation, the running-process pid file, and the auth
// check itself all live in their own leaf module — 21-notifier-actions.js
// needs the exact same logic (starting/stopping this server, rolling the
// token) without requiring this whole file. See 23-api-security.js's own
// comment for why generation specifically can't just happen lazily here.
const {
  ensureCert, certFingerprint, ensureToken, currentToken, isAuthorized, ensureAppKey,
  isToken, COOKIE_NAME, clientKind, givenToken, deviceFor, revokeDevice,
  looksLikePairingCode, redeemPairingCode, cleanName, setDevicePush,
  writePid, clearPid,
} = require('./23-api-security.js');
// The exact same dispatcher 16-summary.swift's bridge calls for a click
// on the page itself — hiding an assignment from here and hiding it from
// the actual window run through identical code, not two implementations
// that could drift. See the WRITE_HANDLERS comment below for the one
// case (apiLan) that's deliberately NOT reachable this way.
const notifierActions = require('./21-notifier-actions.js');
const { sendBody, streamWriter, isThisComputer } = require('./53-compress.js');
const signInLimit = require('./57-sign-in-limit.js');
const sync = require('./58-sync.js');
const syncFollow = require('./59-sync-follow.js');
const worksheets = require('./74-sync-worksheets.js');
const { splitPage, pageAsset } = require('./54-page-assets.js');
const virtualAssignments = require('./24-virtual-assignments.js');
const { checkStatus } = require('./25-check-status.js');
const { readUpdateStatus } = require('./26-update-check.js');
const discovery = require('./36-api-discovery.js');
const { revOf, dashDiff } = require('./56-dash-diff.js');

const STATE_FILE = path.join(PROJECT_ROOT, 'last-collection.json');
const STREAM_FILE = path.join(PROJECT_ROOT, 'messages.json');
const FRESH_FILE = path.join(PROJECT_ROOT, 'new.json');
const CERT_FILE = path.join(PROJECT_ROOT, 'api-cert.pem');
const DIAGNOSTICS_LOG_FILE = path.join(PROJECT_ROOT, 'diagnostics-received.txt');

// No app in front of this server (a NAS, a Linux computer), so a pairing code
// comes from the terminal (87-devices.js) and the sign-in page says so.
const NO_APP = require.main === module && process.argv.includes('--headless');
const DEFAULT_PORT = require('./19-settings.js').read().apiPort;

/** Reads a json file. Missing or broken — an empty list, not a crash. */
function readJson(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d) ? d : [];
  } catch {
    return [];
  }
}

/**
 * Prepares the response: the same buckets as on the summary page.
 *
 * Files are read on EVERY request, not once at startup. Collection runs
 * every ten minutes and rewrites them; a server that cached data at
 * startup would keep serving yesterday's and never admit it.
 */
function gather() {
  // Linked classes (Settings → Classes) take their linked name here, so
  // every handler below groups by it; items keep the real one as sourceClass.
  const links = classLinks.linkMap();
  const items = classLinks.linkItems(readJson(STATE_FILE), links);
  const announcements = classLinks.linkItems(readJson(STREAM_FILE), links);
  const now = new Date();

  const { burning, later, undated, deferred, overdue, gone, done } =
    sortIntoBuckets(items, now, readMutedIds(), readHiddenIds());

  // The last-collection timestamp comes from the file's own mtime, not
  // this process's clock: if the script has been silent for three days,
  // that needs to be visible from outside.
  const collectedAt = fs.existsSync(STATE_FILE)
    ? fs.statSync(STATE_FILE).mtime
    : null;

  return { items, announcements, burning, later, undated, deferred,
           overdue, gone, done, now, collectedAt };
}

/**
 * An assignment, outward-facing: no internal fields, plus days-until-due
 * and a `tags` array.
 *
 * hidden/muted/done/removed all used to mean "leave this out of the
 * response" (hidden and done outright, one via a filter on the way out,
 * the other by never entering a bucket at all) or "no way to tell from
 * outside" (muted was never exposed through the API at all). That's the
 * server deciding what a client is and isn't allowed to know about its
 * own data. Now everything goes out; `tags` is how a client tells them
 * apart instead — filter, display differently, or ignore, its call, not
 * this server's.
 */
// The class files are tiny, but every item of a response asks; two seconds
// is far shorter than a teacher changing and covers a whole response.
let teacherCache = { at: 0, map: new Map() };
function teacherOf(className) {
  if (Date.now() - teacherCache.at > 2000) {
    teacherCache = { at: Date.now(), map: classLinks.linkedTeachers(classTeachers()) };
  }
  return teacherCache.map.get(className) || null;
}

function toPublic(x, now) {
  const tags = [];
  if (x.hidden) tags.push('hidden');
  if (x.muted) tags.push('muted');
  if (x.done) tags.push('done');
  if (x.removed) tags.push('removed');
  return {
    id: x.id,
    title: x.title,
    class: x.class,
    // The platform's own name for the class; differs from `class` only
    // when the class is linked in Settings → Classes.
    sourceClass: x.sourceClass || x.class,
    // null when the platform didn't say.
    teacher: teacherOf(x.class),
    // Linked assignments (31-assignment-links.js): null, or how many parts
    // are done and each part.
    linked: x.parts
      ? { done: x.partsDone, total: x.partsTotal, parts: x.parts.map(p => ({ ...p })) }
      : null,
    // Work on another platform that looks like the same (73-link-suggestions.js):
    // null, or the other one's id, title, platform and link.
    linkSuggestion: x.suggestion || null,
    platform: x.platform || 'Google Classroom',
    type: x.type || null,
    link: x.link || null,
    due: x.due_at ? x.due_at.toISOString() : null,
    daysUntilDue: x.due_at ? daysUntil(now, x.due_at) : null,
    // The teacher set no due date, so it counts as due "by tomorrow": the
    // kind the page's "Not urgent" (POST /api/mute) is for.
    noDueDate: x.note === 'noDueDateNote',
    // note is stored as a key ("noDueDateNote"), given out as text.
    note: x.note ? t(x.note) : null,
    // Locked Canvas work: null, or why ('opens', 'module', 'closed' or
    // 'locked'), with when it opens or closed, and the module to finish.
    locked: x.locked
      ? { why: x.locked.why, at: x.locked.at ? x.locked.at.toISOString() : null, module: x.locked.module || null }
      : null,
    tags,
  };
}

/**
 * Every known class — merged across Classroom, Canvas and Edpuzzle via
 * allKnownClasses(), not just Classroom's own classes.json — with its
 * current due-soon/ahead/overdue counts.
 *
 * A class with nothing currently due only appears here if
 * `showEmptyClasses` is on — same setting, same meaning, as the "show
 * classes with nothing due" toggle in the settings panel: without it, a
 * class HA has never heard anything due for just isn't in this list at
 * all, exactly like it wouldn't be in the page's own class filter.
 * `hideInactiveClasses` narrows that further the same way it does
 * there too — a class that's never once had an assignment or
 * announcement recorded, at all, isn't "currently quiet", it's
 * genuinely nothing, and stays out even with showEmptyClasses on. An
 * excluded class is left out unconditionally either way: it isn't
 * being read at all, so a permanent zero next to it would misrepresent
 * "not tracked" as "currently quiet" — same carve-out the page's own
 * filter makes, see its own comment in 08-page.js.
 *
 * This is deliberately NOT a re-implementation of that filter's exact
 * counting (which folds in materials and removed/muted items too, for
 * a different purpose — how many CARDS show on the page). The three
 * counts here match exactly what a client would already get by asking
 * /api/due-soon, /api/ahead and /api/overdue and grouping by class —
 * this handle just saves it the trouble, and adds the classes those
 * three would never mention at all.
 *
 * Every entry also carries `status`: `"known"` (the platform still
 * lists this class) or `"orphaned"` (it doesn't anymore — a real class
 * transfer, or a class hidden on Classroom's own side with no way to
 * actually leave it — but old data for it is still around). Lets a
 * client filter these out itself instead of an orphaned class looking
 * identical to a real one.
 *
 * And `grade`: the class's grade, or null (see gradeByClass below).
 */
function classRoster(d) {
  const countByClass = (list) => {
    const counts = new Map();
    for (const x of list) counts.set(x.class, (counts.get(x.class) || 0) + 1);
    return counts;
  };
  const dueSoonByClass = countByClass(d.burning);
  const aheadByClass = countByClass(d.later);
  const overdueByClass = countByClass(d.overdue.filter(x => !x.hidden));

  const present = new Set([
    ...dueSoonByClass.keys(), ...aheadByClass.keys(), ...overdueByClass.keys(),
  ]);
  // "known" — this platform's own current listing still has the class.
  // "orphaned" — it doesn't anymore (a real class transfer, or hiding a
  // class on Classroom's own side with no way to actually leave it),
  // but old data for it is still sitting in last-collection.json. A
  // client can't otherwise tell one from the other: both just look like
  // an ordinary class in this list. Caught live — exactly this
  // ambiguity is what flooded a Home Assistant integration with an
  // entity for a class the student had genuinely moved on from.
  const links = classLinks.readLinks();
  const map = classLinks.linkMap(links);
  const classStatus = classLinks.linkedStatus(knownClassStatus(), map);
  const statusFor = (name) => classStatus.get(name) || 'known';
  // The platform its real classes are on: one string, as on assignments;
  // a list when a link (or a name two platforms share) spans more than one;
  // null when nothing says.
  const platformsByClass = classPlatforms();
  const platformOf = (members) => {
    const all = [...new Set(members.flatMap(m => platformsByClass.get(m) || []))];
    return all.length > 1 ? all : all[0] || null;
  };
  // Each class's grade (40-grades.js gradesView, so the same classes the
  // Grades list shows): the one it goes by, Q's first, then Canvas's, then
  // Classroom's (ranked there). A Q class only lands on a class here once
  // it's linked to it in Settings → Classes.
  const gradeView = require('./services/q/40-grades.js').gradesView();
  const gradeByClass = new Map();
  for (const c of gradeView.classes) {
    if (c.superseded || gradeByClass.has(c.class)) continue;
    gradeByClass.set(c.class, {
      source: c.source, letter: c.grade || null, percent: c.percent ?? null,
      estimate: c.estimate ? c.estimate.percent : null, term: c.term || null,
      checkedAt: { q: gradeView.checkedAt, canvas: gradeView.canvasCheckedAt, classroom: gradeView.classroomCheckedAt }[c.source] || null,
    });
  }
  const entry = (name, counts) => ({
    name,
    dueSoon: counts ? dueSoonByClass.get(name) || 0 : 0,
    ahead: counts ? aheadByClass.get(name) || 0 : 0,
    overdue: counts ? overdueByClass.get(name) || 0 : 0,
    status: statusFor(name),
    teacher: teacherOf(name),
    // The real platform classes behind this one: a link's members, or itself.
    classes: classLinks.membersOf(name, links),
    platform: platformOf(classLinks.membersOf(name, links)),
    grade: gradeByClass.get(name) || null,
  });
  const roster = [...present].map(name => entry(name, true));
  // A linked Q class is always here, nothing due or not: its grade is the
  // point of linking it.
  for (const c of gradeView.classes) {
    if (c.source !== 'q' || !c.sourceClass || present.has(c.class)) continue;
    roster.push(entry(c.class, false));
    present.add(c.class);
  }

  const settings = require('./19-settings.js').read();
  if (settings.showEmptyClasses) {
    // The applied value, not the file: an exclusion saved a moment ago only
    // takes effect at the next collection, and the page's own fill-in
    // (which this mirrors) reads it the same way.
    const excluded = new Set(require('./19-settings.js').appliedFetchSettings(settings).exclusions);
    const hideInactive = settings.hideInactiveClasses;
    // d.items/d.announcements are the FULL history (straight off
    // last-collection.json/messages.json), not the page's own
    // display-bucketed allItems — a stricter, more literal "has this
    // class ever had anything at all" than that comment even asks for.
    const everHadClasswork = hideInactive ? new Set(d.items.map(x => x.class)) : null;
    const everHadAnnouncement = hideInactive ? new Set(d.announcements.map(p => p.class)) : null;
    // Same carve-out as the page's own filter (see filtersPanel's own
    // comment in 08-page.js): skipStaleClasses means "skip it", not
    // "keep listing it with a permanent zero" — separate from
    // hideInactiveClasses, since a stale class usually DID have real
    // history once, it's just gone quiet since. Same isClassStale() the
    // fetch-skip decision itself uses, so this list and what's actually
    // being fetched can never disagree.
    const skipStale = settings.skipStaleClasses;

    // Checked by real name (exclusions and staleness are per platform
    // class), listed by linked name, once — same as the page's filter.
    for (const name of allKnownClasses()) {
      const shown = classLinks.linkedName(name, map);
      if (present.has(shown) || excluded.has(name)) continue;
      if (hideInactive && !everHadClasswork.has(shown) && !everHadAnnouncement.has(shown)) continue;
      if (skipStale && isClassStale(name)) continue;
      roster.push(entry(shown, false));
      present.add(shown);
    }
  }

  return roster.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

function calendarView(now) {
  const cal = schoolCalendar.readCalendar();
  const today = schoolCalendar.dayInfo(now, cal);
  return {
    available: schoolCalendar.hasCalendar(cal),
    today: { ...today, schoolDay: schoolCalendar.isSchoolDay(now, cal) },
    nextSchoolDay: schoolCalendar.dayKey(schoolCalendar.nextSchoolDay(now, cal)),
    upcoming: schoolCalendar.upcoming(now, 14, cal),
    // The feed's events that are just events (Settings → Calendar), next 14 days.
    events: schoolCalendar.upcomingEvents(now, 14, cal),
  };
}

/** GET /api/schedule: the class schedule (Settings → Schedule) for today and
 *  the next school day, and its heads-ups. `day` is A or B (with odd/even,
 *  A is odd), `label` is how the page says it. Each day's `bellSchedule`
 *  ({ id, name, why, times }) is the bell schedule it runs on, with `name`
 *  always filled in; `blocks` is the day's classes and breaks with times,
 *  in order (see 35-school-schedule.js dayView). Both are new fields; the
 *  rest is as it was. */
function scheduleApiView(now) {
  const view = schoolSchedule.scheduleView(now);
  const label = day => (!day ? null : view.type === 'oddEven' ? t(day === 'A' ? 'scheduleOdd' : 'scheduleEven') : day);
  const bellName = b => b.name || t(b.id === 'minimum' ? 'bellMinimum' : 'bellRegular');
  const day = v => ({ ...v, label: label(v.day), bellSchedule: { ...v.bellSchedule, name: bellName(v.bellSchedule) } });
  return {
    type: view.type,
    today: day(view.today),
    nextSchoolDay: day(view.next),
    headsUps: view.headsUps.map(h => ({ ...h, label: label(h.day) })),
  };
}

/** /api/grades/detail: each class's history (45-grade-history.js keeps a
 *  point per change) and its assignments, without teachers' comments or
 *  unknown columns, so a phone gets what it draws and no more. */
function gradeDetail() {
  const s = require('./19-settings.js').read();
  const view = require('./services/q/40-grades.js').gradesView(s, { assignments: true });
  const history = require('./45-grade-history.js').historyByClass(view);
  const num = x => typeof x === 'number' && isFinite(x) ? x : null;
  const game = s.gradeGame ? require('./70-grade-game.js').phoneInfo(s) : null;
  return {
    // Guess my grade (70-grade-game.js): the buttons' words, in the
    // computer's language, so the phone draws the same game. Only while on.
    ...(game ? { game } : {}),
    classes: (view.classes || []).filter(c => !c.superseded).map(c => ({
      class: c.class,
      source: c.source,
      // A class with a grade being guessed: no history, since its newest
      // point is the class's grade with the hidden score in it.
      ...(c.guessing ? { guessing: true } : {}),
      history: c.guessing ? [] : (history[c.class] || []).map(p => ({ at: p.at, percent: num(p.percent), grade: p.grade || null, ...(p.est ? { est: true } : {}) })),
      assignments: (c.assignments || []).map(a => ({
        title: a.title || null,
        due: a.due || null,
        score: num(a.score),
        possible: num(a.possible),
        percent: num(a.percent),
        scoreText: a.scoreText || null,
        category: a.category || null,
        missing: !!a.missing,
        late: !!a.late,
        excused: !!a.excused,
        // The class's low/mean/high (and quartiles) where Canvas shares
        // them, drawn under the assignment; only aggregates.
        ...(a.stats ? { stats: a.stats } : {}),
        // Being guessed: its key for the gradeGame action and the questions
        // so far, as words. Guessed: how close the guess was.
        ...(a.guessing && game ? { guessing: { key: a.guessing.key, questions: a.guessing.questions.map(q => game.line(q)) } } : {}),
        ...(a.guessed && game && a.guessed.guess !== null ? { guessed: game.past(a.guessed) } : {}),
        // A finished one, guessed or just shown: its key, for someone
        // else's round (friend: true on the gradeGame action).
        ...(a.guessed && game ? { guessedKey: a.guessed.key } : {}),
      })),
    })),
  };
}

const HANDLERS = {
  '/api/status': (d) => ({
    collectedAt: d.collectedAt ? d.collectedAt.toISOString() : null,
    minutesAgo: d.collectedAt ? Math.round((d.now - d.collectedAt) / 60000) : null,
    // allKnownClasses().length, not readJson(CLASSES_FILE).length: the
    // old count was Classroom-only, same gap /api/classes itself had.
    // Deliberately NOT classRoster(d).length — that count depends on
    // showEmptyClasses, and this field means "how many classes does
    // ClassDash know about, full stop", not "...that currently have
    // something due", which would make an existing client's total
    // silently shrink and grow with a setting it doesn't know about.
    classes: classLinks.linkedClassNames(allKnownClasses()).length,
    total: d.items.length,
    dueSoon: d.burning.length,
    // Still the actionable count, not the raw bucket size: a hidden
    // overdue item was dismissed on purpose, so it shouldn't move a
    // number a client might badge/notify on. /api/overdue the LIST,
    // right below, is a different question — "what's actually there,
    // tagged" — and answers it without this filter.
    overdue: d.overdue.filter(x => !x.hidden).length,
    ahead: d.later.length,
    announcements: d.announcements.length,
    removed: d.gone.length,
    done: d.done.length,
    language: currentLanguage(),
    // Also here so the once-a-minute heartbeat event carries it: a run that
    // died sends no last word, and a push-only client would otherwise keep
    // believing it's running.
    collecting: readCollection(PROJECT_ROOT).running,
    // Whether automatic checks are stopped on purpose (quiet hours or a
    // pause), why and until when: {paused, reason, until, pausedUntil}, see
    // state() in 71-check-pause.js. So data growing old overnight isn't
    // taken for a fault.
    automaticChecks: require('./71-check-pause.js').publicState(),
    // Listening for Classroom saying something changed (settings.classroomPush):
    // {state, why, since, lastChange}, null when it's off. See readState() in
    // services/classroom/17-classroom-push.js.
    classroomPush: (() => {
      const s = require('./services/classroom/17-classroom-push.js').readState();
      const iso = ms => (ms ? new Date(ms).toISOString() : null);
      return s && { state: s.state, why: s.why || null, since: iso(s.since), lastChange: iso(s.lastChange) };
    })(),
    // Whether a Full check reads anything a Quick check doesn't: Edpuzzle is
    // all it adds, so with Edpuzzle off the page hides its Full check button
    // (08-page.js, data-quick-only) and a client can too.
    fullCheck: require('./19-settings.js').read().edpuzzleEnabled !== false,
    // Whether today is a school day, by the school calendar (Settings →
    // Calendar). Without one saved, null: not known, rather than a guess.
    schoolToday: schoolCalendar.hasCalendar() ? schoolCalendar.isSchoolDay(d.now) : null,
    // Today's A/B (or odd/even) label, null when the schedule doesn't rotate
    // or it isn't a school day.
    scheduleToday: scheduleApiView(d.now).today.label,
    // Whether the AI can read an announcement for homework (the AI scan
    // button beside one, POST /api/action aiScan), as on the page.
    aiScan: (() => {
      const provider = require('./19-settings.js').read().aiProvider;
      try { return !!provider && provider !== 'none' && require('./37-ai.js').scanAllowed(provider); } catch { return false; }
    })(),
  }),

  // The school calendar: today, the next school day, and the no-school and
  // minimum days in the next two weeks. See 33-school-calendar.js.
  '/api/calendar': (d) => calendarView(d.now),
  '/api/schedule': (d) => scheduleApiView(d.now),
  // Grades (Settings → Grades): the current grade per class, as of the last
  // time Q was read (at most hourly), and whether the last try worked. See
  // gradesView in 40-grades.js.
  '/api/grades': () => require('./services/q/40-grades.js').gradesView(),
  // Each class's grade over time and its graded work, for a client that
  // draws them (the iPhone app's Grades cards). Only the classes the Grades
  // list shows (none superseded), so /api/grades stays one line per class.
  '/api/grades/detail': () => gradeDetail(),

  // The check that's running right now, if any: {running, done, total,
  // percent, updatedAt} — see readCollection() in 28-live-state.js.
  '/api/collection': () => readCollection(PROJECT_ROOT),

  '/api/due-soon': (d) => d.burning.map(x => toPublic(x, d.now)),
  '/api/ahead': (d) => d.later.map(x => toPublic(x, d.now)),
  // No longer filters hidden ones out — tagged instead (see toPublic's
  // own comment). A client that wants the old behavior filters on
  // tags.includes('hidden') itself; one that doesn't now actually gets
  // to see what it's asking for.
  '/api/overdue': (d) => d.overdue.map(x => toPublic(x, d.now)),
  // Assignments with no due date marked "Not urgent" (POST /api/mute): out
  // of due soon, in their own list, tagged "muted". /api/unmute brings one back.
  '/api/not-urgent': (d) => d.deferred.map(x => toPublic(x, d.now)),

  // Turned-in work, its own handle — same reasoning as /api/removed
  // just below: it's not "what needs doing", so it doesn't belong mixed
  // into /api/assignments, but it's real data and deserves a real
  // handle instead of just vanishing.
  '/api/done': (d) => d.done.map(x => toPublic(x, d.now)),

  '/api/assignments': (d) => [...d.burning, ...d.later, ...d.overdue]
    .map(x => toPublic(x, d.now)),

  // With what the page's card has besides the text: whether the last check
  // brought it (fresh), its attachments (a saved photo as an address on this
  // server, the rest as web links, the same ones dashboardView keeps), and
  // what the last AI scan of it did, without the AI's raw answer. scanning:
  // the AI is reading it right now, whoever started that.
  '/api/announcements': (d) => {
    const fresh = new Set((() => { try { return JSON.parse(fs.readFileSync(FRESH_FILE, 'utf8')).announcements || []; } catch { return []; } })());
    const scanned = (() => { try { return require('./38-announcement-scan.js').readState().scanned || {}; } catch { return {}; } })();
    const reading = readScan(PROJECT_ROOT);
    const { PHOTO_PATH } = require('./services/classroom/39-announcement-photos.js');
    const web = u => /^https?:\/\//i.test(String(u || ''));
    const attachment = a => {
      const photo = a.photo && PHOTO_PATH.test(a.photo) ? '/' + a.photo : null;
      if (!photo && !web(a.link)) return null;
      return { kind: a.kind || (photo ? 'image' : 'file'), title: a.title || null, link: web(a.link) ? a.link : null, photo };
    };
    const scan = r => r ? {
      at: r.at || null, kept: r.kept || 0, error: r.error || null,
      steps: (Array.isArray(r.steps) ? r.steps : []).map(st => ({ title: st.title, due: st.due || null, outcome: st.outcome || null, match: st.match || null })),
    } : null;
    return d.announcements.map(p => ({
      id: p.id,
      class: p.class,
      sourceClass: p.sourceClass || p.class,
      platform: p.platform === 'Canvas' ? 'Canvas' : 'Classroom',
      author: p.author || null,
      date: p.date || null,
      title: p.title || null,
      text: p.text || null,
      link: p.link || null,
      fresh: fresh.has(p.id),
      attachments: (Array.isArray(p.attachments) ? p.attachments : []).filter(Boolean).map(attachment).filter(Boolean),
      scan: scan(scanned[p.id]),
      scanning: reading.includes(String(p.id)),
    }));
  },

  // Removed by the teacher — its own handle, not part of the general
  // list: these aren't about what needs doing, they're about what happened.
  '/api/removed': (d) => d.gone.map(x => ({
    ...toPublic(x, d.now),
    removedAt: x.removedAt || null,
  })),

  '/api/classes': (d) => classRoster(d),

  // Per-platform "did the last check actually work?" — ok/problem/
  // unknown, see 25-check-status.js's own header comment for the full
  // reasoning. Its own handle, not folded into /api/status: that one's
  // shape is depended on by existing clients (the counts an integration
  // might already be polling), and this is a genuinely different kind
  // of question — not "what's due", but "is the pipeline itself healthy
  // right now" — so it gets a handle of its own instead of risking a
  // shape change on the one that's already relied on.
  '/api/check-status': () => checkStatus(),

  // Whatever 16-summary.swift's own update check last found — see
  // 26-update-check.js and CONTRIBUTING.md's "Update check" section
  // for the full mechanism. `null` fields mean no check has completed
  // yet (a fresh install, or the app hasn't been launched since
  // updating from a version without this feature) rather than the
  // handle erroring — same "no signal isn't an error" reasoning
  // classLastActivity() already uses in 22-class-activity.js.
  //
  // `status`, `downloadedVersion` and `progress` are computed on read by
  // readUpdateStatus() itself, not stored fields — see computeStatus()
  // in 26-update-check.js for the one place that logic lives, so a
  // client can watch a single word (unknown/error/downloading/ready/
  // available/up_to_date) instead of reconstructing it from three
  // booleans and an error field itself.
  '/api/update-status': () => readUpdateStatus() || {
    currentVersion: null, latestVersion: null, url: null,
    checkedAt: null, updateAvailable: false,
    status: 'unknown', downloadedVersion: null, progress: null,
  },

  // Virtual assignments — reminders the user typed in themselves, not
  // read from any platform. See 24-virtual-assignments.js's own header
  // comment for what these are. bucketed() already returns the shared
  // item shape (due_at as a Date, hidden/done flags) toPublic() expects,
  // so this is a straight reuse, not a second rendering path — a done
  // one comes back tagged "done", a hidden one tagged "hidden", exactly
  // like a real assignment's would.
  '/api/virtual': (d) => {
    const { treatUndatedAsUrgent } = require('./19-settings.js').read();
    const { burning, later, overdue, undated, done } =
      virtualAssignments.bucketed(d.now, treatUndatedAsUrgent);
    // Linked like every other list here, so a reminder made before its
    // class was linked comes back under the link's name too.
    // rawDue: the due date as set, null for none. `due` can be a stand-in
    // ("tomorrow", treatUndatedAsUrgent), which an edit mustn't save back.
    return classLinks.linkItems([...overdue, ...burning, ...later, ...undated, ...done])
      .map(x => ({ ...toPublic(x, d.now), rawDue: x.rawDue || null }));
  },
};

/** Reads and parses a POST body as JSON. Capped well above anything a
 *  real write handle here needs (an id, a settings object) — a client
 *  that's careless or hostile shouldn't be able to hold a connection
 *  open streaming megabytes at a handle that only ever reads a few
 *  hundred bytes. An empty body resolves to {}: /api/reload and
 *  /api/check don't need one at all. */
function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('invalid JSON body: ' + e.message));
      }
    });
    req.on('error', reject);
  });
}

/** Turns a plain settings object into the same base64url-encoded-JSON
 *  shape 08-page.js's own toBase64Url() builds client-side for the
 *  settings panel's save button. applyBatch() (19-settings.js) only
 *  understands that one shape — reusing it here, rather than writing a
 *  second whitelist/validation path just for the API, means the two
 *  can't quietly drift apart the next time either one changes. */
function toConfigChunk(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_');
}

// On a computer following another (58-sync.js) the master does it, and main()
// answers later: the status has to wait for what it said, or the iPhone app is
// told no about something that worked.
const answered = (result, statusOf) => (result && typeof result.then === 'function'
  ? result.then(r => ({ status: statusOf(r), body: r }))
  : { status: statusOf(result), body: result });

/**
 * Write handles. Everything in HANDLERS above only reads; every one of
 * these changes something, and every one of them is the exact same code
 * a click on the actual page runs — see notifierActions above.
 *
 * POST only, enforced in start() below: a GET that changes something is
 * the kind of thing that fires by accident (a browser prefetch, a link
 * preview, a stray bookmark), so none of these are reachable that way.
 *
 * /api/hide and /api/unhide both encodeURIComponent the id before
 * handing it to 'hide'/'unhide' — matches what 08-page.js's own hide
 * link does before that same id reaches скрытые.txt, so an id hidden
 * from here and one hidden from the actual window end up stored
 * identically. /api/mute and /api/unmute deliberately DON'T encode —
 * the page's own "not urgent" link doesn't either (see 08-page.js), so
 * this matches THAT convention instead.
 */
const WRITE_HANDLERS = {
  // Assignment links: {ids: [a, b]} links b to a (a leads); {id} undoes the
  // link that assignment is in. Same rules as the page, same-class included.
  '/api/link': (body) => {
    if (!body || !Array.isArray(body.ids) || body.ids.length !== 2 ||
        body.ids.some(id => typeof id !== 'string' || !id || id.includes(','))) {
      return { status: 400, body: { error: 'expected a JSON body: {"ids": ["...", "..."]}' } };
    }
    return answered(notifierActions.main('linkAssignments', body.ids.join(',')), r => (r.ok ? 200 : 409));
  },
  '/api/unlink': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return answered(notifierActions.main('unlinkAssignment', body.id), r => (r.ok ? 200 : 404));
  },
  '/api/hide': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('hide', encodeURIComponent(body.id)) };
  },
  '/api/unhide': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('unhide', encodeURIComponent(body.id)) };
  },
  // Closed work deleted for good, like the page's "Delete for good": only
  // closed Canvas work, which can't be turned in any more. No undo.
  '/api/delete': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    const d = gather();
    const x = [d.overdue, d.burning, d.later, d.items].map(l => (l || []).find(i => i.id === body.id)).find(Boolean);
    if (!x) return { status: 404, body: { error: 'no assignment with that id' } };
    if (!x.locked || x.locked.why !== 'closed') {
      return { status: 409, body: { error: 'Only closed work can be deleted: it can still be turned in. Hide it instead.' } };
    }
    return { status: 200, body: notifierActions.main('deleteAssignment', encodeURIComponent(body.id)) };
  },
  '/api/mute': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('quiet', body.id) };
  },
  '/api/unmute': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('unquiet', body.id) };
  },
  '/api/settings': (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { status: 400, body: { error: 'expected a JSON object of settings' } };
    }
    // NOT reachable through here, on purpose. Changing apiLan stops and
    // restarts THIS SAME PROCESS — safe from the
    // settings panel, where a separate, short-lived CLI process does
    // the stopping while the long-running app just redraws once it's
    // back. Unsafe from inside this server's own request handler: it
    // would be asked to signal itself mid-response. Traced through
    // stopApiServer()'s wait loop to confirm — it polls its OWN pid
    // with process.kill(pid, 0), which trivially keeps succeeding
    // because the process answering that check is the same one still
    // synchronously running this very request, so it can never observe
    // itself as gone. It stalls out the full 2-second deadline and then
    // SIGKILLs itself, before this response could ever go out.
    if ('apiLan' in body) {
      return {
        status: 400,
        body: { error: 'apiLan can\'t be changed through the API — use the settings panel in the app' },
      };
    }
    // Ticking an AI provider's box says the person read that company's age
    // rule and agrees to send it class text: theirs to say, on the panel,
    // not something a client on the network can say for them.
    if ('aiAgreed' in body) {
      return {
        status: 400,
        body: { error: 'aiAgreed can\'t be changed through the API — tick the box in the settings panel in the app' },
      };
    }
    const result = notifierActions.main('config', toConfigChunk(body));
    return { status: result.ok ? 200 : 400, body: result };
  },
  // Same two-tier fetch the app itself offers: reload is the quick pass
  // (Classroom + Canvas, ~17s), check is the full one (~1 minute,
  // Edpuzzle included). Both just START the pass and answer right away
  // — neither waits for it to finish. /api/status's collectedAt and
  // minutesAgo are how a client finds out when it actually has.
  '/api/reload': () => ({ status: 200, body: notifierActions.main('reload', '') }),
  '/api/check': () => ({ status: 200, body: notifierActions.main('check', '') }),
  // Ends whichever of the above is currently running — the same
  // stopCheck the page's own Stop button uses (see 08-page.js and
  // 21-notifier-actions.js's own header comment on it for the mechanics
  // and the Windows caveat). `stopped` in the response says whether
  // there actually was one to stop; either way this answers right away,
  // not once it's actually confirmed over — /api/collection or
  // /api/status's collecting is how a client finds out when it really
  // has (see 28-live-state.js's readCollection).
  '/api/stop': () => ({ status: 200, body: notifierActions.main('stopCheck', '') }),

  // Automatic checks off until a given moment, and back on
  // (71-check-pause.js). Checks someone starts still run. The answer's
  // automaticChecks is the same as /api/status's.
  '/api/checks/pause': async (body) => {
    const given = body && typeof body === 'object' ? ['until', 'minutes'].filter(k => body[k] !== undefined && body[k] !== null) : [];
    const end = given.length === 1 ? body[given[0]] : null;
    // Numbers as text are fine: that's how Home Assistant's templates send them.
    const fits = given[0] === 'minutes' ? (typeof end === 'number' || /^\s*\d+(\.\d+)?\s*$/.test(end)) : typeof end === 'string' && /-/.test(end);
    if (given.length !== 1 || !fits) {
      return { status: 400, body: { error: 'expected a JSON body with an end: {"minutes": 480} or {"until": "2026-01-31T06:30:00-08:00"}' } };
    }
    const result = await notifierActions.main('pauseChecks', String(end));
    return result.ok ? { status: 200, body: result } : { status: 400, body: { error: result.why || result.error } };
  },
  '/api/checks/resume': async () => {
    const result = await notifierActions.main('resumeChecks', '');
    return { status: result.ok ? 200 : 400, body: result.ok ? result : { error: result.why || result.error } };
  },

  // Virtual assignments — write side. Same dispatcher
  // (notifierActions.main) the page's own Reminders section uses, so
  // creating/completing/hiding/deleting one through the API and doing
  // the same thing by hand on the page are the exact same code path.
  '/api/virtual/create': (body) => {
    if (!body || typeof body.title !== 'string' || !body.title.trim()) {
      return { status: 400, body: { error: 'expected a JSON body: {"title": "...", "class": "...", "due": "..."}  — class and due are both optional' } };
    }
    if (body.requestId !== undefined && !virtualAssignments.isRequestId(body.requestId)) {
      return { status: 400, body: { error: 'requestId is 8 to 64 letters, digits or dashes' } };
    }
    // toConfigChunk — same base64url-JSON encoding /api/settings uses,
    // just carrying {title, class, due} instead of a settings batch.
    return answered(notifierActions.main('virtualCreate', toConfigChunk({
      title: body.title, class: body.class || null, due: body.due || null, requestId: body.requestId,
    })), r => (r.ok ? 200 : 400));
  },
  '/api/virtual/edit': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "...", "title": "...", "class": "...", "due": "..."}' } };
    }
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return { status: 400, body: { error: 'title is required' } };
    }
    return answered(notifierActions.main('virtualEdit', toConfigChunk({
      id: body.id, title: body.title, class: body.class || null, due: body.due || null,
    })), r => (r.ok ? 200 : 400));
  },
  '/api/virtual/done': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('virtualDone', body.id) };
  },
  '/api/virtual/undone': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('virtualUndone', body.id) };
  },
  '/api/virtual/hide': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('virtualHide', body.id) };
  },
  '/api/virtual/unhide': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('virtualUnhide', body.id) };
  },
  // The one genuinely irreversible write handle in this whole API —
  // every other one here (hide, mute, this same file's own done/hide)
  // has an undo. This doesn't, on purpose: it mirrors remove() in
  // 24-virtual-assignments.js exactly, which is a real deletion, not a
  // flag — see that file's own comment on why "deleted" is an action
  // and not a third state alongside done/hidden.
  '/api/virtual/delete': (body) => {
    if (!body || typeof body.id !== 'string' || !body.id) {
      return { status: 400, body: { error: 'expected a JSON body: {"id": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('virtualDelete', body.id) };
  },

  // Same dismissUpdate the page's own banner dismiss button calls —
  // see 21-notifier-actions.js and 26-update-check.js. version is
  // whatever GET /api/update-status's latestVersion said; sending
  // anything else just means that value doesn't match a future check's
  // latestVersion, so it never actually suppresses anything.
  '/api/update-status/dismiss': (body) => {
    if (!body || typeof body.version !== 'string' || !body.version) {
      return { status: 400, body: { error: 'expected a JSON body: {"version": "..."}' } };
    }
    return { status: 200, body: notifierActions.main('dismissUpdate', body.version) };
  },

  // Starts downloading the latest release's .dmg in the background —
  // no body needed, there's only ever one release to download. Answers
  // right away; poll GET /api/update-status for downloading/
  // readyToInstall to see progress, same as /api/reload and /api/check
  // already work for a real collection pass. Deliberately download-
  // only, not install — see 26-update-check.js's own header comment
  // and CONTRIBUTING.md's "Update check" section for why actually
  // installing an update is never reachable through the API at all:
  // it replaces this app's own running binary and relaunches it, and
  // stays gated behind a native confirmation on the machine itself.
  '/api/update-status/download': () => ({
    status: 200, body: notifierActions.main('downloadUpdate', ''),
  }),

  // The receiving side of 27-diagnostics-forward.js — a development
  // aid, not something an ordinary client ever calls. Gets NO special
  // auth treatment of its own: it's an entry in WRITE_HANDLERS like any
  // other, so it goes through the exact same isAuthorized() check as
  // every other route above, before dispatch even reaches here. A
  // remote install only reaches this at all once someone has
  // deliberately pointed diagnosticsForwardUrl/diagnosticsForwardToken
  // at this computer — never reachable by anything that doesn't already
  // have this server's own bearer token.
  //
  // Appends rather than overwrites, and caps the file the same way
  // 21-notifier-actions.js's own notifier-log.txt does — a log that
  // grows forever is as much a liability as one that vanishes.
  '/api/diagnostics/logs': (body) => {
    if (!body || typeof body.line !== 'string') {
      return {
        status: 400,
        body: { error: 'expected a JSON body: {"source": "...", "level": "...", "line": "..."}' },
      };
    }
    const source = typeof body.source === 'string' && body.source ? body.source : 'unknown';
    const level = typeof body.level === 'string' && body.level ? body.level : 'log';
    const at = typeof body.at === 'string' && body.at ? body.at : new Date().toISOString();
    try {
      if (fs.existsSync(DIAGNOSTICS_LOG_FILE) &&
          fs.statSync(DIAGNOSTICS_LOG_FILE).size > 2 * 1024 * 1024) {
        fs.writeFileSync(DIAGNOSTICS_LOG_FILE, '');
      }
      fs.appendFileSync(DIAGNOSTICS_LOG_FILE, `${at}  [${source}] ${level}: ${body.line}\n`);
    } catch (e) {
      return { status: 500, body: { error: e.message } };
    }
    return { status: 200, body: { ok: true } };
  },
};

/** Root: a list of handles, so no one has to dig through the source for addresses. */
function index() {
  return {
    what: 'School digest home API',
    handles: [...Object.keys(HANDLERS), '/api/stream'],
    writes: Object.keys(WRITE_HANDLERS),
    note: 'The handles above are read-only. Everything under "writes" ' +
      'changes something and needs POST with a JSON body and ' +
      '"Content-Type: application/json" — see CONTRIBUTING.md. Every ' +
      'request, either way, needs "Authorization: Bearer <token>" — ' +
      'the access key is in the app, Settings → Home API → Copy.',
  };
}

/** Everything every handle returns, bundled into one object — what
 *  /api/stream pushes. One combined shape rather than one stream per
 *  handle: a client that wants push doesn't get to pick and choose,
 *  it gets the whole picture each time, same as loading the page does. */
function snapshot() {
  const d = gather();
  const out = {};
  for (const [name, handler] of Object.entries(HANDLERS)) {
    out[name.replace(/^\/api\//, '')] = handler(d);
  }
  return out;
}

// ── The dashboard's data ──
//
// What a served page draws its cards from: GET /api/dashboard for all of it, and
// on a stream opened with ?view=dashboard, a `dash` event with only what changed.
// That stream doesn't get `update` (the whole snapshot, again, for every change):
// programs like Home Assistant keep that, and it's nothing to pay for on mobile.
const PAGE_SHELL_FILE = path.join(PROJECT_ROOT, PAGE_SHELL);
let lastDash = null;
const DASH_PUSH_DELAY_MS = 80;

/** The page's current shell hash, so an open page knows when to reload. */
function shellHash() {
  try {
    const m = /var SHELL_HASH = "([0-9a-f]*)"/.exec(fs.readFileSync(PAGE_SHELL_FILE, 'utf8'));
    return m ? m[1] : null;
  } catch { return null; }
}

function currentDash() {
  const d = gather();
  const marks = (() => { try { return JSON.parse(fs.readFileSync(FRESH_FILE, 'utf8')); } catch { return {}; } })();
  const settings = require('./19-settings.js').read();
  const view = JSON.parse(JSON.stringify(dashboardView({
    ...d,
    announcements: shownPosts(d.announcements, settings.classroomEnabled !== false),
    freshIds: new Set(marks.assignments || []),
    freshAnnouncements: new Set(marks.announcements || []),
    updatedAt: d.collectedAt || d.now,
  })));
  return { rev: revOf(view), shell: shellHash(), view };
}

/** Tells every open page what changed since last time, if anything did. */
function syncDash() {
  const now = currentDash();
  const before = lastDash;
  lastDash = now;
  if (!before || (before.rev === now.rev && before.shell === now.shell)) return now;
  const event = before.rev === now.rev
    ? { rev: now.rev, shell: now.shell }
    : { from: before.rev, rev: now.rev, shell: now.shell, ...dashDiff(before.view, now.view) };
  const payload = `event: dash\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) if (client.dashboard) client.write(payload);
  return now;
}

// ── Push, for /api/stream ──
//
// Watches the files that can actually change what a client sees, rather
// than something telling this process directly — there's no coupling
// between the two beyond files, same as everywhere else in this
// project, and it means the API doesn't care whether the collector is
// running right now, was launched five minutes ago, or isn't running at
// all yet.
//
// virtual-assignments.json belongs in this list for the exact same
// reason the other two do: it's real data /api/virtual (and therefore
// snapshot()) reads straight off. Missing until a real Home Assistant
// integration report traced it: marking a virtual reminder done,
// editing one, or hiding one FROM CLASSDASH'S OWN PAGE never pushed to
// a connected client at all — only a real collection pass or an
// integration reconnect happened to trigger a broadcast afterward, by
// coincidence, not because anything watched this file.
//
// A change made THROUGH one of the API's own /api/virtual/* write
// handles was never actually affected by this gap, but not because of
// anything here — those handles' own HTTP response already carries the
// fresh entry straight back (see WRITE_HANDLERS above, result.entry), so
// a caller acting on its own response never needed the SSE push to
// begin with. redraw() (called after every one of those writes) only
// ever regenerates summary.html; it doesn't touch STATE_FILE/STREAM_FILE
// either, so it was never what made that path work.
//
// fs.watch fires more than once for a single write on some platforms
// (temp-file-then-rename is a common pattern that trips it), so this
// debounces before actually reacting. And a collection pass that changed
// NOTHING still rewrites both files (a fresh timestamp, same content) —
// so what actually decides whether to push is a plain equality check
// against the last snapshot sent, not "a file changed at all".
let sseClients = [];
let lastBroadcast = null;

// ── Followers, for sync (58-sync.js) ──
//
// Another ClassDash copying this one's data listens here. It's told only that
// something changed; it then asks what, and fetches just that.
let syncClients = [];
let lastSyncVersion = null;
const SYNC_PUSH_DELAY_MS = 200;

// ── Who's connected ──
//
// Everything holding a stream open: other ClassDash computers following this one,
// pages open in a browser, and programs like Home Assistant. Not the app's own
// window: it's what's showing the number. A device that vanished without saying
// goodbye stays counted until a ping to it fails.
function clientCounts() {
  const browsers = sseClients.filter(c => c.dashboard && !c.isApp);
  const programs = sseClients.filter(c => !c.dashboard);
  return {
    followers: syncClients.length,
    browsers: browsers.length,
    programs: programs.length,
    list: [
      ...syncClients.map(c => ({ kind: 'follower', ...c.clientInfo })),
      ...browsers.map(c => ({ kind: 'browser', ...c.clientInfo })),
      ...programs.map(c => ({ kind: 'program', ...c.clientInfo })),
    ],
  };
}

/** What to call whoever's opening a stream: the name it paired under, or what it
 *  says it is. Null for a program that doesn't say, which the page calls a program.
 *  Home Assistant says so in its User-Agent. */
function clientInfo(req, browser) {
  const device = deviceFor(givenToken(req));
  const agent = String(req.headers['user-agent'] || '');
  const name = device ? device.name
    : /HomeAssistant/i.test(agent) ? 'Home Assistant'
    : browser ? deviceNameFromAgent(agent)
    : null;
  return { name, since: Date.now() };
}

/** Tells every open page the new numbers. */
function clientsChanged() {
  const payload = `event: clients\ndata: ${JSON.stringify(clientCounts())}\n\n`;
  for (const client of sseClients) if (client.dashboard) client.write(payload);
}

function tellFollowers() {
  if (!syncClients.length) return;
  let version;
  try { version = sync.manifest().version; } catch (e) { return console.error('sync: could not list the files:', e.message); }
  if (version === lastSyncVersion) return;
  lastSyncVersion = version;
  for (const follower of syncClients) follower.write(`event: changed\ndata: ${JSON.stringify({ version })}\n\n`);
}

function pushDash() {
  tellChanged();
  if (!sseClients.some(c => c.dashboard)) return;
  try { syncDash(); } catch (e) { console.error('dashboard failed, not sending it:', e.message); }
}

/** The snapshot, and the same with what drifts on its own taken out (see below). */
function comparableSnapshot() {
  let data;
  try {
    data = snapshot();
  } catch (e) {
    console.error('snapshot failed, not broadcasting:', e.message);
    return null;
  }
  // collectedAt/minutesAgo drift on their own, every single collection
  // pass, even one that fetched nothing new — the file still gets
  // rewritten with a fresh mtime. Comparing the raw snapshot against
  // that would mean this never actually stays quiet, so the comparison
  // is done with them zeroed out. The real values still go out in what's
  // actually sent, so a client still knows how fresh this is.
  //
  // The collection's own heartbeat (updatedAt) is left out for the same
  // reason, and matters more: it advances every four seconds for as long as
  // a check runs. What a client hears about is the state changing — running,
  // done, total, percent — not the clock ticking.
  const comparable = JSON.stringify({
    ...data,
    status: { ...data.status, collectedAt: null, minutesAgo: null },
    collection: { ...data.collection, updatedAt: null },
  });
  return { data, comparable };
}

/** Programs get the whole snapshot, a moment after the files settle. */
function broadcastIfChanged() {
  if (!sseClients.some(c => !c.dashboard && !c.changes)) { lastBroadcast = null; return; }
  const now = comparableSnapshot();
  if (!now || now.comparable === lastBroadcast) return;
  lastBroadcast = now.comparable;
  const payload = JSON.stringify(now.data);
  for (const client of sseClients) if (!client.dashboard && !client.changes) client.write(`event: update\ndata: ${payload}\n\n`);
}

/** The phone is only told that something changed, so it hears as soon as a page
 *  does (pushDash's timing) and fetches what it shows. */
let lastChanged = null;
/** What the phone is told about: everything but how far a check is, which it
 *  doesn't show. Each step of one made it read all its lists again. */
function comparableForPhone() {
  const now = comparableSnapshot();
  if (!now) return null;
  const all = JSON.parse(now.comparable);
  return JSON.stringify({ ...all, collection: { running: !!(all.collection && all.collection.running) } });
}
function tellChanged() {
  if (!sseClients.some(c => c.changes)) { lastChanged = null; return; }
  const now = comparableForPhone();
  if (!now || now === lastChanged) return;
  lastChanged = now;
  for (const client of sseClients) if (client.changes) client.write('event: changed\ndata: {}\n\n');
}

function watchForChanges() {
  let timer = null;
  let dashTimer = null;
  let syncTimer = null;
  let scanTimer = null;
  const pushDashSoon = () => {
    clearTimeout(dashTimer);
    dashTimer = setTimeout(pushDash, DASH_PUSH_DELAY_MS);
  };
  const soonTellFollowers = () => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(tellFollowers, SYNC_PUSH_DELAY_MS);
  };
  const debounced = () => {
    soonTellFollowers();
    // An AI scan whose process died writes nothing more, so nothing would wake
    // this to say it's over: looked at again once its stamp has gone stale.
    // Every heartbeat puts that off.
    clearTimeout(scanTimer);
    if (readScan(PROJECT_ROOT).length) scanTimer = setTimeout(debounced, STALE_MS + 500);
    clearTimeout(timer);
    timer = setTimeout(broadcastIfChanged, 400);
    // A page is waiting on this right after a click, and is told only what
    // changed, so it hears sooner than a program getting the whole snapshot.
    clearTimeout(dashTimer);
    dashTimer = setTimeout(pushDash, DASH_PUSH_DELAY_MS);
  };
  // Watching the files, not the directory: none of these are guaranteed
  // to exist yet on a fresh install (no collection has run, no virtual
  // reminder ever created), and fs.watch throws immediately on a path
  // that isn't there. Falls back to polling every 5s until the file
  // shows up, then switches to the real watch.
  // The live/ folder is watched, not check-run.json itself: that file is
  // replaced by renaming a temp file over it (see 28-live-state.js), which
  // ends a watch on the file. A change in the folder just wakes the same
  // debounced comparison as the others, and only a real difference pushes.
  // The lists of hidden, muted and linked cards are watched too, so a change
  // shows without waiting for the redraw that follows it. Through the folder:
  // these only exist once something's been hidden, and that first time counts.
  // (The Mac reports a Cyrillic name in another Unicode form, hence normalize.)
  // The collected data too, for the same reason: a follower's copy of a file
  // arrives by rename, which would end a watch on the file itself.
  const CARD_FILES = new Set(['не-срочно.txt', 'скрытые.txt', 'deleted-assignments.txt', 'assignment-links.json', 'not-same-work.json', 'last-collection.json', 'messages.json', 'virtual-assignments.json', 'check-status.json', 'check-pause.json'].map(name => name.normalize('NFC')));
  try {
    fs.watch(PROJECT_ROOT, (kind, name) => {
      if (!name || CARD_FILES.has(String(name).normalize('NFC'))) debounced();
      if (!name || sync.isWatched(name) || name === 'settings.json') soonTellFollowers();
      // The sidebar's sync line and the offer on the dashboard are page pieces.
      if (name === 'sync-status.json' || name === 'sync-proposal.json' || name === 'sync-queue.json' || name === 'sync-refused.json') pushDashSoon();
    }).on('error', e => console.error('could not keep watching the project folder:', e.message));
  } catch (e) {
    console.error('could not watch the project folder:', e.message);
  }
  for (const file of [STATE_FILE, STREAM_FILE, virtualAssignments.FILE, path.join(PROJECT_ROOT, 'live')]) {
    const tryWatch = () => {
      if (!fs.existsSync(file)) { setTimeout(tryWatch, 5000); return; }
      try {
        // A watch can break later (the file replaced, the folder removed);
        // it's closed and set up again rather than left to take the
        // server down.
        const watcher = fs.watch(file, debounced);
        watcher.on('error', (e) => {
          console.error(`watch on ${file} broke (${e.message}), watching it again`);
          try { watcher.close(); } catch {}
          setTimeout(tryWatch, 5000);
        });
      } catch (e) {
        console.error(`could not watch ${file}, push disabled for it:`, e.message);
      }
    };
    tryWatch();
  }
}

// ── Heartbeat, separate from broadcastIfChanged() above ──
//
// broadcastIfChanged() only pushes when something actually differs — on
// purpose, so the common case (checked, found nothing new) doesn't push
// every ten minutes. Correct for the data itself, but it leaves a
// push-only client (see CONTRIBUTING.md's Home API section — that's the
// whole design of the Home Assistant integration this was built for) no
// way to tell "still checking, genuinely nothing new" apart from
// "stopped running an hour ago". Both look identical to a client that
// only ever hears about real changes.
//
// A heartbeat closes that gap without giving push-only up. Its own
// event name, its own timer, sent regardless of whether a collection
// pass changed anything — a client tells it apart from a real update by
// the SSE event name alone (`event: heartbeat` vs `event: update`), and
// treats it as a freshness signal, not new data. Carries only
// /api/status — the counts and timestamps, not a repeat of everything
// the real update event already sends.
const HEARTBEAT_INTERVAL_MS = 60000; // 1 minute

// A tiny "still here" every 20 seconds, so a page watching the stream can
// tell a server that's gone quiet (a weak connection that hangs instead of
// dropping) from one that's fine, without waiting for the minute-long
// heartbeat. No data worth computing; clients that don't know the event
// (ha-classdash reads only update and heartbeat) skip it.
const PING_INTERVAL_MS = 20000;
function sendPing() {
  for (const client of sseClients) client.write('event: ping\ndata: {}\n\n');
}

// Oftener for a follower, so it notices quickly when this computer is gone: it
// decides what's the master's job and what's its own by that.
const SYNC_PING_INTERVAL_MS = 5000;
let lastWorksheets = null;
function sendSyncPing() {
  for (const follower of syncClients) follower.write('event: ping\ndata: {}\n\n');
  // The workspace is folders of its own, which the watch on the project folder
  // doesn't see into: looked at here instead, while there's someone to tell.
  if (!syncClients.length) return;
  let now;
  try { now = worksheets.version(); } catch { return; }
  if (now !== lastWorksheets) { lastWorksheets = now; tellFollowers(); }
}

function sendHeartbeat() {
  // Pages have the 20-second ping, and get told what changed by `dash`.
  if (!sseClients.some(c => !c.dashboard)) return; // no one listening — nothing to compute
  let status;
  try {
    status = HANDLERS['/api/status'](gather());
  } catch (e) {
    console.error('heartbeat: could not gather status, skipping this one:', e.message);
    return;
  }
  const payload = JSON.stringify(status);
  for (const client of sseClients) if (!client.dashboard && !client.changes) client.write(`event: heartbeat\ndata: ${payload}\n\n`);
}

// ── The page itself ──
//
// The server also hands out the summary page, the same summary.html every
// check writes, so a browser (or the app, or another device) can show
// ClassDash from this address instead of opening the file from disk. It's
// still built at the end of each check, not here: this only serves it.
//
// The page loads a few things next to it by relative address: the live/
// scripts it polls (28-live-state.js), the AI's answer as it's written
// (chat-live/answer.js) and announcement photos. Only those, by exact
// pattern, so no other file in the project folder can be read this way
// (settings.json, the token, the certificate's key).
const PAGE_FILE = path.join(PROJECT_ROOT, 'summary.html');
// The page's own addresses, one for each of its pages (routeForPage in
// 08-page.js). A browser asking for one gets the page, which opens there.
function isPageRoute(urlPath) {
  return /^\/(dashboard|workspace|grades|settings(\/services)?(\/[a-z0-9-]+)?)$/.test(urlPath);
}
const PAGE_FILES = [
  { pattern: /^\/live\/(page-version|check-run|study-timer)\.js$/, type: 'text/javascript; charset=utf-8' },
  { pattern: /^\/chat-live\/answer\.js$/, type: 'text/javascript; charset=utf-8' },
  { pattern: /^\/announcement-photos\/[a-f0-9]+\.jpg$/, type: 'image/jpeg' },
  { pattern: /^\/announcement-photos\/[a-f0-9]+\.png$/, type: 'image/png' },
  { pattern: /^\/announcement-photos\/[a-f0-9]+\.webp$/, type: 'image/webp' },
  { pattern: /^\/announcement-photos\/[a-f0-9]+\.gif$/, type: 'image/gif' },
];

// The workspace's files, under /ws/: the same ones, and only those, that the
// app serves from its own classdash-ws:// address (WorkspaceSchemeHandler
// in 16-summary.swift, the classdash-ws protocol in electron/main.js). A
// page served from here is https://, and WebKit won't load a frame from the
// app's own address inside it (insecure content), so the workspace comes
// from here too. Every path in it is relative, so nothing in it changes.
const PDFJS_DIR = path.join(PROJECT_ROOT, 'node_modules', 'pdfjs-dist', 'legacy', 'build');
function workspaceFile(urlPath) {
  const fixed = {
    '/ws/workspace.html': [path.join(PROJECT_ROOT, 'workspace.html'), 'text/html; charset=utf-8'],
    '/ws/workspace-pdf.html': [path.join(PROJECT_ROOT, 'workspace-pdf.html'), 'text/html; charset=utf-8'],
    '/ws/pdf-lib.min.js': [path.join(__dirname, 'pdf-lib.min.js'), 'text/javascript; charset=utf-8'],
    '/ws/pdfjs/pdf.min.mjs': [path.join(PDFJS_DIR, 'pdf.min.mjs'), 'text/javascript; charset=utf-8'],
    '/ws/pdfjs/pdf.worker.min.mjs': [path.join(PDFJS_DIR, 'pdf.worker.min.mjs'), 'text/javascript; charset=utf-8'],
  }[urlPath];
  if (fixed) return { file: fixed[0], type: fixed[1] };
  const m = /^\/ws\/doc\/([0-9a-f]{16})\/(source\.pdf|meta\.json|ink\.json)$/.exec(urlPath);
  if (!m) return null;
  return { file: path.join(PROJECT_ROOT, 'workspace', m[1], m[2]), type: m[2] === 'source.pdf' ? 'application/pdf' : 'application/json' };
}

/** Sends one of the page's files, or false when urlPath isn't one. A file
 *  that isn't there (yet) is a 404, which is how the page's live polling
 *  already reads a missing file. */
function sendPageFile(urlPath, req, res, kind) {
  const asset = pageAsset(urlPath);
  if (asset) {
    // Named after what's in it, so it never changes under the same address.
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('Content-Type', asset.type);
    sendBody(req, res, 200, asset.body);
    return true;
  }
  const isPage = urlPath === '/' || (isPageRoute(urlPath) && wantsHtml(req));
  const ws = workspaceFile(urlPath);
  const match = isPage ? { type: 'text/html; charset=utf-8' } : ws || PAGE_FILES.find(f => f.pattern.test(urlPath));
  if (!match) return false;
  // The page without its data, which comes from /api/dashboard. The whole one
  // stands in until the first redraw has written this.
  const file = isPage ? (fs.existsSync(PAGE_SHELL_FILE) ? PAGE_SHELL_FILE : PAGE_FILE) : ws ? ws.file : path.join(PROJECT_ROOT, urlPath);
  fs.readFile(file, (err, data) => {
    // Never kept: the live files change under the same address. The page is
    // kept, but asked about every time: most of the time it hasn't changed.
    res.setHeader('Cache-Control', isPage && !err ? 'no-cache' : 'no-store');
    if (err) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.writeHead(404).end('not found');
    }
    res.setHeader('Content-Type', match.type);
    // A paired device doesn't get the access key: the page has it in
    // Settings → API, and a device that could copy it would keep access
    // after being removed. It's taken out here, as the page is sent, and
    // the page is told why its key field is empty.
    // Written for being opened from disk, where it's relative to the file.
    if (isPage) data = Buffer.from(data.toString('utf8').split('<img src="announcement-photos/').join('<img src="/announcement-photos/'), 'utf8');
    if (isPage && kind === 'device') data = pageForDevice(data);
    if (isPage && !isThisComputer(req) && !/[?&]whole=1(&|$)/.test(req.url || '')) data = splitPage(data);
    if (match.type === 'application/pdf') return res.writeHead(200).end(data);
    if (isPage) {
      const tag = `"${crypto.createHash('sha1').update(data).digest('hex').slice(0, 20)}"`;
      res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) return res.writeHead(304).end();
    }
    sendBody(req, res, 200, data);
  });
  return true;
}

/** The page with the access key taken out, for a paired device. */
function pageForDevice(data) {
  let html = data.toString('utf8');
  const key = currentToken();
  if (key) html = html.split(key).join('');
  return Buffer.from(html.replace('</head>', '<script>window.classdashPairedDevice = true;</script>\n</head>'), 'utf8');
}

/** Whether a request is a browser asking for a page, as opposed to a
 *  program asking the API. "/" answers both: the page for a browser, the
 *  list of handles (as it always has) for everything else. */
function wantsHtml(req) {
  return /text\/html/.test(req.headers['accept'] || '') && !(req.headers['authorization'] || '');
}

/** The sign-in page a browser gets before it has the cookie. It only ever
 *  asks for the key, but it's ClassDash's own page, so it looks like one:
 *  the same pixel-stepped frames, colours and hard shadows as the
 *  dashboard (PIXEL_THEME and pixelSprite from 08-page.js), and the app
 *  icon with its stepped corners (the Windows one, electron/build/
 *  icon-source.png), drawn at a whole 2:1 so it stays crisp. */
const APP_ICON_B64 = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'icons', 'app-icon.png')).toString('base64'); } catch { return ''; }
})();

function loginPage(wrong, next, wrongWord = NO_APP ? 'loginWrongServer' : 'loginWrong') {
  const { PIXEL_THEME, pixelSprite } = require('./08-page.js');
  const theme = (th, shadow, text) => `
    --bg: ${th.bg}; --card: ${th.card}; --text: ${text}; --dim: ${th.dim}; --hot: ${th.hot}; --new: ${th.new}; --shadow: ${shadow};
    --frame-card: ${pixelSprite('large', th.ink, th.card)};
    --frame-field: ${pixelSprite('medium', th.ink, th.bg)};
    --frame-field-focus: ${pixelSprite('medium', th.new, th.bg)};
    --frame-button: ${pixelSprite('medium', th.ink, th.new)};`;
  const icon = APP_ICON_B64 ? `data:image/png;base64,${APP_ICON_B64}` : '';
  return `<!doctype html>
<html lang="${currentLanguage()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${t('loginTitle')}</title>
${icon ? `<link rel="icon" type="image/png" href="${icon}">` : ''}
<style>
  :root {${theme(PIXEL_THEME.light, '#101018', '#1a1c1e')}
  }
  @media (prefers-color-scheme: dark) {
    :root {${theme(PIXEL_THEME.dark, '#000', '#e8eaed')}
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px;
    background: var(--bg); color: var(--text);
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .frame { border-style: solid; border-radius: 0; background: transparent; border-image-repeat: stretch; }
  .card {
    width: 100%; max-width: 380px; padding: 28px 24px 24px;
    border-width: 10px; border-image: var(--frame-card) 10 fill / 10px stretch;
    filter: drop-shadow(3px 3px 0 var(--shadow));
  }
  .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .brand img { width: 64px; height: 64px; image-rendering: pixelated; }
  h1 { margin: 0; font-size: 22px; line-height: 1.2; }
  .brand span { display: block; color: var(--dim); font-size: 13px; }
  p { margin: 0 0 16px; color: var(--dim); }
  label { display: block; font-weight: 600; margin-bottom: 6px; }
  input {
    width: 100%; font: inherit; color: var(--text); padding: 8px 10px; margin-bottom: 16px; outline: none;
    border-width: 8px; border-image: var(--frame-field) 8 fill / 8px stretch;
  }
  input:focus { border-image-source: var(--frame-field-focus); }
  button {
    font: inherit; font-weight: 600; color: var(--card); padding: 6px 18px; cursor: pointer;
    border-width: 8px; border-image: var(--frame-button) 8 fill / 8px stretch;
    filter: drop-shadow(2px 2px 0 var(--shadow)); transition: none;
  }
  button:hover { transform: translateY(-1px); filter: drop-shadow(2px 3px 0 var(--shadow)); }
  button:active { transform: translateY(2px); filter: drop-shadow(2px 0 0 var(--shadow)); }
  .wrong { color: var(--hot); }
  code {
    display: block; margin: 0 0 16px; padding: 4px 8px; font: 600 15px/1.5 ui-monospace, Menlo, Consolas, monospace; user-select: all;
    border-width: 8px; border-image: var(--frame-field) 8 fill / 8px stretch;
  }
</style>
</head>
<body>
<main class="card frame">
  <div class="brand">
    ${icon ? `<img src="${icon}" alt="" width="64" height="64">` : ''}
    <div><h1>ClassDash</h1><span>${t('loginButton')}</span></div>
  </div>
  <p>${t(NO_APP ? 'loginExplainServer' : 'loginExplain')}</p>${NO_APP ? `
  <code class="frame">npm run pair</code>` : ''}
  ${wrong ? `<p class="wrong">${t(wrongWord)}</p>` : ''}
  <form method="post" action="/login${next ? `?next=${encodeURIComponent(next)}` : ''}">
    <label for="token">${t('loginToken')}</label>
    <input class="frame" id="token" name="token" type="password" autocomplete="current-password" autofocus required>
    <button class="frame" type="submit">${t('loginButton')}</button>
  </form>
</main>
</body>
</html>`;
}

/** "Safari on iPhone", "Chrome on Windows": a name for a browser that
 *  signs in with a pairing code, from its User-Agent. Edge and Opera say
 *  Chrome and Safari too, and Chrome says Safari, so the order matters. */
function deviceNameFromAgent(agent) {
  const ua = String(agent || '');
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : 'A browser';
  const system = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'Chromebook'
    : /Windows/.test(ua) ? 'Windows'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  return system ? `${browser} on ${system}` : browser;
}

/** POST /api/pair {code, name}: how a program (another ClassDash, Home
 *  Assistant, a script) trades a pairing code for a key of its own. The
 *  one route that needs no key, since getting one is what it's for. The
 *  answer carries the certificate's fingerprint, so the client can check
 *  it against the certificate it was just shown and pin it. */
function handlePair(req, res, respond) {
  const wait = signInLimit.waitSeconds(req);
  if (wait) {
    res.setHeader('Retry-After', String(wait));
    return respond(429, { error: 'too many wrong tries, wait a minute' });
  }
  readJsonBody(req)
    .then((body) => {
      // A computer that follows another can't be followed itself: changes would
      // have to pass through it, and stop whenever it's away.
      if (body.follower === true && sync.isFollowing()) {
        return respond(409, { error: 'this computer follows another one, so it can\'t be followed' });
      }
      const paired = redeemPairingCode(typeof body.code === 'string' ? body.code : '', typeof body.name === 'string' ? body.name : '', { follower: body.follower === true });
      if (!paired.key) {
        signInLimit.noteWrong(req);
        return respond(paired.error === 'wrong' ? 401 : 410, { error: paired.error === 'wrong' ? 'wrong pairing code' : 'no pairing code is waiting, or it expired — make a new one ' + (NO_APP ? 'with npm run pair on the server' : 'in Settings → API') });
      }
      signInLimit.noteRight(req);
      respond(200, {
        key: paired.key, id: paired.id, name: paired.name, fingerprint: certFingerprint(),
        // Another ClassDash saves this to recognize this server later (58-sync.js).
        ...(body.follower === true ? { cert: fs.readFileSync(CERT_FILE, 'utf8') } : {}),
      });
    })
    .catch((e) => respond(400, { error: e.message }));
}

/** Reads a sign-in form (application/x-www-form-urlencoded, or JSON) and
 *  answers the token in it. */
function readLoginToken(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4096) { reject(new Error('body too large')); req.destroy(); }
    });
    req.on('end', () => {
      if (/application\/json/.test(req.headers['content-type'] || '')) {
        try { resolve(String(JSON.parse(raw).token || '')); } catch { resolve(''); }
      } else {
        resolve(new URLSearchParams(raw).get('token') || '');
      }
    });
    req.on('error', reject);
  });
}

/** POST /login: a right token sets the cookie and goes to the page; a wrong
 *  one shows the form again. The cookie lasts a year; rolling the token in
 *  Settings → Home API signs every browser out. */
/** Where to go after signing in: only ever one of the page's own addresses, so
 *  a link can't use the sign-in page to send someone somewhere else. */
function loginNext(req) {
  const next = new URL(req.url || '/', 'https://classdash.invalid').searchParams.get('next') || '';
  return isPageRoute(next) ? next : '';
}

/** Shows the form again after a wrong try. A browser is sent to an address of
 *  its own for that: a page that answers a form can't be reloaded or gone back
 *  to ("Confirm Form Resubmission"). A program gets the status it asked for. */
function loginAgain(req, res, status, word) {
  const next = loginNext(req);
  if (/\btext\/html\b/.test(req.headers.accept || '')) {
    res.setHeader('Location', `/login?wrong=1${next ? `&next=${encodeURIComponent(next)}` : ''}`);
    return res.writeHead(303).end();
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.writeHead(status).end(loginPage(true, next, word));
}

function handleLogin(req, res) {
  // Refused before looking at what was typed, so the tries a pairing code has
  // left aren't used up by someone who's already been told to wait.
  const wait = signInLimit.waitSeconds(req);
  if (wait) {
    req.resume();
    res.setHeader('Retry-After', String(wait));
    return loginAgain(req, res, 429, 'loginTooMany');
  }
  readLoginToken(req).then((token) => {
    token = token.trim();
    // A pairing code instead of the key: this browser becomes a paired
    // device with a key of its own, named after what it says it is.
    if (!isToken(token) && looksLikePairingCode(token)) {
      const paired = redeemPairingCode(token, deviceNameFromAgent(req.headers['user-agent']));
      if (paired.key) token = paired.key;
    }
    if (!isToken(token) && !deviceFor(token)) {
      signInLimit.noteWrong(req);
      return loginAgain(req, res, 401);
    }
    signInLimit.noteRight(req);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict`);
    res.setHeader('Location', loginNext(req) || '/');
    res.writeHead(303).end();
  }).catch(() => res.writeHead(400).end());
}

// ── Page actions, for a page shown without the app ──
//
// In the app, the page's buttons go across its native bridge to
// 21-notifier-actions.js's main(). A page shown from this server in a
// plain browser has no bridge, so it sends the same {action, arg} here
// instead, and gets back the same result the bridge would have given it.
//
// Not every action, though. These stay with the app:
//   - ensureApi, restartApi and stopApi start and stop THIS process, and a settings
//     save that turns LAN access on or off does too (see '/api/settings' above for why that can't run from in here).
//   - rollApiToken would sign out the very page that asked, mid-request.
//   - copyAccessKey puts the key on THIS computer's clipboard: no use to a
//     browser elsewhere, and a paired device mustn't get near the key.
//   - pairCode, pairCancel and revokeDevice give out and take away access:
//     a browser or device with a key could otherwise make itself a key
//     that outlives its own, or cut off the others.
//   - the sync ones replace this computer's data with another's, and hand out
//     where it goes.
//   - importCalendarPdf and workspaceImport take a path to a file on this
//     computer, which the app's own file picker chose. From a browser they'd
//     read whatever path they were given.
const APP_ONLY_ACTIONS = new Set(['ensureApi', 'restartApi', 'stopApi', 'rollApiToken', 'copyAccessKey', 'pairCode', 'pairCancel', 'revokeDevice', 'importCalendarPdf', 'workspaceImport', 'syncPair', 'syncFollow', 'syncBeMaster', 'syncCancel', 'syncAccept', 'syncDecline', 'syncStop', 'syncSetRemote']);

/** Whether a settings save (the page's base64url-JSON chunk) would change
 *  where the server listens. */
function changesApi(chunk) {
  let given;
  try {
    given = JSON.parse(Buffer.from(String(chunk), 'base64url').toString('utf8'));
  } catch {
    return false; // not a chunk at all — main() refuses it the usual way
  }
  if (!given || typeof given !== 'object') return false;
  const now = require('./19-settings.js').read();
  return 'apiLan' in given && given.apiLan !== now.apiLan;
}

function handleAction(req, respond) {
  readJsonBody(req)
    .then(async (body) => {
      const action = typeof body.action === 'string' ? body.action : '';
      const arg = typeof body.arg === 'string' ? body.arg : '';
      if (!action) return respond(400, { error: 'expected {"action": "...", "arg": "..."}' });
      if (APP_ONLY_ACTIONS.has(action) || (action === 'config' && changesApi(arg))) {
        return respond(403, { ok: false, action, why: 'appOnly', error: 'this one only works in the ClassDash app' });
      }
      respond(200, await notifierActions.main(action, arg));
    })
    .catch((e) => respond(400, { error: e.message }));
}

// Started from the settings panel, this runs for days with its output going
// to api-log.txt (see startApiServer() in 21-notifier-actions.js): every line
// gets a timestamp, and an error nothing else caught is written down and the
// server carries on. It used to die silently instead — Home Assistant lost
// it for a day, with nothing anywhere to say why.
function keepRunningThroughErrors() {
  // Written straight out, replacing (not wrapping) the time-of-day stamp
  // 05-playwright-draft.js puts on every line when loaded: a log that spans
  // days needs the date.
  const util = require('util');
  for (const [name, stream] of [['log', process.stdout], ['warn', process.stderr], ['error', process.stderr]]) {
    console[name] = (...args) => stream.write(`${new Date().toISOString()} ${util.format(...args)}\n`);
  }
  process.on('uncaughtException', (e) => {
    console.error('unexpected error, still running:', e && e.stack || e);
  });
  process.on('unhandledRejection', (e) => {
    console.error('unexpected rejection, still running:', e && e.stack || e);
  });
}

function start() {
  keepRunningThroughErrors();
  const args = process.argv;
  const onNetwork = args.includes('--network');
  const headless = args.includes('--headless');
  const portIndex = args.indexOf('--port');
  const port = portIndex !== -1 && args[portIndex + 1]
    ? Number(args[portIndex + 1]) : DEFAULT_PORT;
  const host = onNetwork ? '0.0.0.0' : '127.0.0.1';
  let announcement = null;

  // Idempotent — 21-notifier-actions.js already generates these before
  // ever spawning this process, but `node 17-api.js` run by hand
  // (still fully supported, see the file's own top comment) needs this
  // to happen somewhere, and there's no harm calling it twice.
  try {
    ensureCert();
    ensureToken();
    ensureAppKey();
  } catch (e) {
    console.error('Could not generate a TLS certificate (is openssl on PATH?):', e.message);
    process.exit(1);
  }

  const server = https.createServer({
    cert: fs.readFileSync(CERT_FILE),
    key: require('./23-api-security.js').tlsKey(),
  }, (req, res) => {
    // Strip "?whatever": an address with a query string should still work.
    //
    // And DECODE IT. Handles are named in Latin now, but this used to
    // matter a lot back when they were Russian: over the network the
    // address arrives percent-encoded. Without decodeURIComponent no
    // handle would ever match — confirmed on a live server right after
    // writing this. The same trap that bit the id in the old
    // "not-urgent.txt" file.
    const raw = (req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';
    let urlPath = raw;
    try { urlPath = decodeURIComponent(raw); } catch { /* broken encoding — look up as-is */ }

    // Allow reading this from pages in a browser: without it, a page of
    // your own on your phone would run into the cross-origin block.
    res.setHeader('Access-Control-Allow-Origin', '*');

    const respond = (status, body) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      sendBody(req, res, status, JSON.stringify(body, null, 2));
    };

    // A browser's own CORS preflight for a POST write handle — answered
    // BEFORE the token check, not after. A preflight OPTIONS deliberately
    // never carries the Authorization header (that's the whole point of
    // it — the browser is asking permission before it sends anything real),
    // so checking it here would fail every single preflight and the real
    // POST behind it would never even get sent.
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.writeHead(204).end();
      return;
    }

    // EVERY route needs the token, root included — this API only exists
    // to read out (and now write) personal data, so there's no handle
    // worth leaving open just for discoverability.
    // Signing in is the one thing that can't need the token: it's how a
    // browser gets it.
    if (urlPath === '/login' && req.method === 'POST') return handleLogin(req, res);
    // Signing out (Settings → Sign out, in a browser): the cookie is cleared
    // and the browser goes back to signing in. POST only, so a link or a
    // prefetch can't do it.
    if (urlPath === '/api/pair' && req.method === 'POST') return handlePair(req, res, respond);
    // What the network announcement says anyway, for when that can't be seen.
    // No key, so it's only this: a client can ask before it has paired.
    if (urlPath === '/api/sync/role' && req.method === 'GET') return respond(200, { role: sync.role() });
    if (urlPath === '/logout' && req.method === 'POST') {
      // A paired browser signing out is done with its key, so the key goes
      // too, rather than staying in Settings → API with nothing using it.
      const device = deviceFor(givenToken(req));
      if (device) revokeDevice(device.id);
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
      res.setHeader('Location', '/login');
      return res.writeHead(303).end();
    }
    if (urlPath === '/login' && req.method === 'GET') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const wrong = new URL(req.url, 'https://classdash.invalid').searchParams.has('wrong');
      return res.writeHead(200).end(loginPage(wrong, loginNext(req), wrong && signInLimit.waitSeconds(req) ? 'loginTooMany' : undefined));
    }

    if (!isAuthorized(req)) {
      // A browser asking for the page goes to sign in instead of getting
      // JSON it can't do anything with, whatever address it opened. Only a
      // real page is remembered for afterwards, and /api stays an API's answer.
      if (req.method === 'GET' && !/^\/api(\/|$)/.test(urlPath) && wantsHtml(req)) {
        res.setHeader('Location', isPageRoute(urlPath) ? `/login?next=${encodeURIComponent(urlPath)}` : '/login');
        return res.writeHead(303).end();
      }
      return respond(401, { error: 'missing or wrong bearer token' });
    }

    // A follower stopping, or choosing not to follow after all: its key goes,
    // rather than staying in Settings → API with nothing using it.
    if (urlPath === '/api/sync/leave' && req.method === 'POST') {
      const device = deviceFor(givenToken(req));
      if (!device) return respond(403, { error: 'only a paired computer can leave' });
      revokeDevice(device.id);
      return respond(200, { ok: true });
    }

    // The workspace's PDFs, for a computer following this one and nothing else
    // holding a key: they're both ways, so it can also write (74-sync-worksheets.js).
    if (urlPath === worksheets.ROUTE || urlPath.startsWith(worksheets.ROUTE + '/')) {
      const device = deviceFor(givenToken(req));
      if (!device || !device.follower) return respond(403, { error: 'only a computer following this one' });
      return worksheets.serve(req, res, respond).catch(e => { if (!res.headersSent) respond(500, { error: e.message }); });
    }

    // The computer that was just paired asks this one to follow it instead. Only
    // an offer: nothing happens until someone says yes here (58-sync.js).
    if (urlPath === '/api/sync/propose' && req.method === 'POST') {
      const device = deviceFor(givenToken(req));
      if (!device) return respond(403, { error: 'only a paired computer can ask' });
      return readJsonBody(req).then(body => {
        const urls = (Array.isArray(body.urls) ? body.urls : []).map(u => sync.cleanUrl(u)).filter(Boolean).slice(0, 8);
        if (!urls.length || typeof body.code !== 'string') return respond(400, { error: 'expected {urls, code}' });
        if (sync.isFollowing()) return respond(409, { error: 'this computer already follows another one' });
        sync.writeProposal({ name: cleanName(body.name), urls, code: body.code, deviceId: device.id, at: Date.now() });
        respond(200, { ok: true });
      }).catch(e => respond(400, { error: e.message }));
    }

    // A paired phone turning its notifications on or off (68-push.js). GET
    // says whether they're on here, and for which kinds.
    if (urlPath === '/api/push') {
      const device = deviceFor(givenToken(req));
      if (!device) return respond(403, { error: 'only a paired device has notifications' });
      if (req.method === 'GET') return respond(200, { on: !!device.push, kinds: device.push ? device.push.kinds : [] });
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return respond(405, { error: 'GET or POST' });
      }
      return readJsonBody(req).then(body => {
        const push = require('./68-push.js');
        if (body.off === true) {
          setDevicePush(device.id, null);
          return respond(200, { on: false, kinds: [] });
        }
        const reg = push.cleanRegistration(body);
        if (reg.error) return respond(400, { error: reg.error });
        setDevicePush(device.id, reg);
        respond(200, { on: true, kinds: reg.kinds });
      }).catch(e => respond(400, { error: e.message }));
    }

    // A paired iPhone's Live Activity (69-live-activity.js): its push
    // tokens and settings. GET says what this computer has.
    if (urlPath === '/api/live') {
      const device = deviceFor(givenToken(req));
      if (!device) return respond(403, { error: 'only a paired device has a Live Activity' });
      const live = require('./69-live-activity.js');
      if (req.method === 'GET') return respond(200, live.view(device.live || null));
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return respond(405, { error: 'GET or POST' });
      }
      return readJsonBody(req).then(body => {
        const answer = live.register(device.id, body);
        if (answer.error) return respond(400, { error: answer.error });
        respond(200, answer);
      }).catch(e => respond(400, { error: e.message }));
    }

    if (urlPath === '/api/action') {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return respond(405, { error: 'this handle changes something — POST only' });
      }
      return handleAction(req, respond);
    }

    const writeHandler = WRITE_HANDLERS[urlPath];
    if (writeHandler) {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return respond(405, { error: 'this handle changes something — POST only' });
      }
      readJsonBody(req)
        .then(async (body) => {
          const result = await writeHandler(body);
          respond(result.status, await result.body);
        })
        .catch((e) => respond(400, { error: e.message }));
      return;
    }

    // Everything past here only reads — reject anything but GET the same
    // way the write handles above reject anything but POST, rather than
    // silently treating a POST to a read handle as if it meant something.
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return respond(405, { error: 'this handle only reads — GET only' });
    }

    if (urlPath === '/api' || (urlPath === '/' && !wantsHtml(req))) return respond(200, index());
    if (sendPageFile(urlPath, req, res, clientKind(req))) return;

    if (urlPath === '/api/dashboard') {
      try {
        const { rev, shell, view } = syncDash();
        return respond(200, { rev, shell, view });
      } catch (e) {
        console.error(`error on ${urlPath}: ${e.message}`);
        return respond(500, { error: e.message });
      }
    }

    if (urlPath === '/api/clients') return respond(200, clientCounts());
    if (urlPath === '/api/sync/hello') return respond(200, sync.facts());
    if (urlPath === '/api/sync/manifest') {
      try { return respond(200, sync.manifest()); } catch (e) { return respond(500, { error: e.message }); }
    }
    if (urlPath === '/api/sync/file') {
      const name = new URL(req.url, 'https://classdash.invalid').searchParams.get('name') || '';
      if (!sync.isCopied(name)) return respond(404, { error: 'not a copied file' });
      return fs.readFile(path.join(PROJECT_ROOT, name), (err, data) => {
        if (err) return respond(404, { error: 'not here' });
        res.setHeader('Content-Type', 'application/octet-stream');
        sendBody(req, res, 200, data);
      });
    }
    if (urlPath === '/api/sync/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('event: ping\ndata: {}\n\n');
      res.clientInfo = clientInfo(req, false);
      syncClients.push(res);
      clientsChanged();
      const drop = () => {
        if (!syncClients.includes(res)) return;
        syncClients = syncClients.filter(c => c !== res);
        clientsChanged();
      };
      req.on('close', drop);
      res.on('error', drop);
      return;
    }

    if (urlPath === '/api/stream') {
      const client = streamWriter(req, res);
      client.dashboard = /[?&]view=dashboard(&|$)/.test(req.url || '');
      // The phone app: told only that something changed, then it reads what it
      // shows. The whole snapshot on every change is a lot to pay for on mobile.
      client.changes = /[?&]view=changes(&|$)/.test(req.url || '');
      client.isApp = clientKind(req) === 'app';
      client.clientInfo = clientInfo(req, client.dashboard);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      // Sends the current state immediately, THEN only again on change —
      // a client that just connected shouldn't have to wait for the next
      // collection pass to find out anything at all.
      try {
        if (client.dashboard) {
          const { rev, shell } = syncDash();
          client.write(`event: dash\ndata: ${JSON.stringify({ rev, shell })}\n\n`);
        } else if (client.changes) {
          // Where things stand now, so the first `changed` means a real change.
          if (lastChanged === null) lastChanged = comparableForPhone();
          client.write('event: hello\ndata: {}\n\n');
        } else {
          client.write(`event: update\ndata: ${JSON.stringify(snapshot())}\n\n`);
        }
      } catch (e) {
        console.error('stream: could not build the first update:', e.message);
      }
      sseClients.push(client);
      clientsChanged();
      const drop = () => {
        if (!sseClients.includes(client)) return;
        sseClients = sseClients.filter(c => c !== client);
        client.close();
        clientsChanged();
      };
      req.on('close', drop);
      res.on('error', drop);
      return;
    }

    // One assignment with the teacher's instructions, for the phone app's
    // tap: kept out of the lists, where every sync would carry them all.
    if (urlPath === '/api/assignment') {
      const id = new URL(req.url, 'https://classdash.invalid').searchParams.get('id') || '';
      try {
        const one = oneAssignment(gather(), id);
        return one ? respond(200, one) : respond(404, { error: 'no assignment with that id' });
      } catch (e) {
        console.error(`error on ${urlPath}: ${e.message}`);
        return respond(500, { error: e.message });
      }
    }

    const handler = HANDLERS[urlPath];
    if (!handler) {
      return respond(404, {
        error: 'no such handle',
        handles: Object.keys(HANDLERS),
        writes: Object.keys(WRITE_HANDLERS),
      });
    }

    try {
      respond(200, handler(gather()));
    } catch (e) {
      // One handle crashing shouldn't take the server down: it runs for
      // hours at a time, and an error might come from a broken file that
      // the next collection will overwrite anyway.
      console.error(`error on ${urlPath}: ${e.message}`);
      respond(500, { error: e.message });
    }
  });
  // An idle connection stays open a minute (Node's default is 5 seconds), so
  // the phone's next sync after a change reuses it instead of a fresh TLS
  // handshake, which is most of the wait through a tunnel.
  server.keepAliveTimeout = 60000;

  // ── http:// typed by mistake ──
  //
  // One port, both. Every https connection opens with a TLS handshake,
  // whose first byte is 0x16; anything else is plain http, which gets a
  // redirect to the same address over https instead of a browser error
  // ("the connection was reset") that doesn't say what's wrong. Nothing is
  // served over plain http, only the redirect, so the key never goes over
  // the network unencrypted from here. The host is kept to the characters a
  // host name or address can have.
  const redirect = require('http').createServer((req, res) => {
    const host = String(req.headers.host || '').split(':')[0].replace(/[^A-Za-z0-9.\-]/g, '') || '127.0.0.1';
    res.writeHead(301, { Location: `https://${host}:${port}${req.url && req.url.startsWith('/') ? req.url : '/'}`, Connection: 'close' });
    res.end();
  });
  const front = require('net').createServer(socket => {
    socket.on('error', () => {});
    socket.once('data', first => {
      socket.pause();
      socket.unshift(first);
      (first[0] === 0x16 ? server : redirect).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
  });

  // A port already in use is usually a forgotten previous run. Print one
  // clear line instead of a twenty-line stack: whoever sees it should
  // know exactly what to do.
  front.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`Port ${port} is in use — probably already running.`);
      console.error(`See who: lsof -i :${port}`);
      console.error(`Kill the old one: pkill -f 17-api.js`);
      console.error(`Or pick another port: node 17-api.js --port ${port + 1}`);
      process.exit(1);
    }
    throw e;
  });

  front.listen(port, host, () => {
    // Written AFTER listen succeeds, not before — a pid file for a
    // process that then immediately died on EADDRINUSE (see the error
    // handler above) would tell 21-notifier-actions.js this server is
    // running when the real one never even started.
    writePid({ headless, network: onNetwork });
    console.log(`Home API listening on https://${host}:${port}`);
    // Printed only to a real terminal: started from the settings panel the
    // output goes to api-log.txt, and the access key has no business in a log.
    console.log(process.stdout.isTTY
      ? `Bearer token (needed on every request): ${currentToken()}`
      : headless ? 'To pair a device: npm run pair, in ClassDash\'s folder' : 'Bearer token: Settings → Home API → Copy');
    console.log(`Certificate fingerprint (pin this, don't trust it blind): ${certFingerprint()}`);
    if (onNetwork) {
      const addresses = Object.values(os.networkInterfaces()).flat()
        .filter(iface => iface && iface.family === 'IPv4' && !iface.internal)
        .map(iface => iface.address);
      console.log(`VISIBLE TO THE WHOLE NETWORK. Addresses: ${addresses.join(', ') || 'none found'}`);
      console.log('Encrypted and token-gated, but still only open this to a network you trust.');
      // So Home Assistant finds it on its own (see 36-api-discovery.js).
      announcement = discovery.advertise({ port, fingerprint: certFingerprint(), role: sync.role, log: line => console.log(line) });
    } else {
      console.log('This computer only. For the home network: --network');
    }
    console.log(`Handles: ${Object.keys(HANDLERS).join(' ')} /api/stream`);
    console.log(`Writes (POST): ${Object.keys(WRITE_HANDLERS).join(' ')}`);
    // An AI scan the last run of this server was doing ended with it. Not a
    // follower's: that's a copy of the master's, whose pid means nothing here.
    if (!sync.isFollowing()) clearDeadScan(PROJECT_ROOT);
    watchForChanges();
    // The page is drawn by the code on disk, and that may have changed since
    // it was last drawn (an update, a restart after one): drawn again once
    // now, in the background, so its look (the page's own CSS, which only a
    // redraw writes) matches the pieces this server sends. Otherwise it kept
    // the old look until the next check, and with checks off, for good.
    notifierActions.redrawCards();
    // settings.json only readable by this account (19-settings.js lockDown),
    // for a file an older version left readable by everyone.
    require('./19-settings.js').lockDown();
    // The Canvas token and AI keys out of settings.json, for a file an older
    // version wrote them into (16-secrets.js).
    require('./19-settings.js').moveSecrets();
    // .unref() — this timer alone shouldn't be what keeps the process
    // alive; the HTTPS server already does that on its own.
    setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS).unref();
    setInterval(sendPing, PING_INTERVAL_MS).unref();
    setInterval(sendSyncPing, SYNC_PING_INTERVAL_MS).unref();
    // Paired iPhones' Live Activity: started before the first class, moved
    // on at each bell (69-live-activity.js).
    require('./69-live-activity.js').startTicking();
    // Following another computer, if this one's been set to (58-sync.js).
    syncFollow.startFollowing({
      applied: () => { notifierActions.redrawCards(); pushDash(); broadcastIfChanged(); },
      busy: () => sync.isCheckingHere(),
      log: line => console.log(line),
    });
    // The automatic fresh checks: the server's job, not the app's.
    require('./52-check-schedule.js').startSchedule({
      headless,
      start: kind => notifierActions.main(kind === 'full' ? 'check' : 'quickCheck', ''),
      changed: () => { notifierActions.redrawCards(); pushDash(); broadcastIfChanged(); },
      log: line => console.log(line),
    });
    // And one whenever Google Classroom says something changed, when it's on.
    require('./services/classroom/17-classroom-push.js').startListening({
      headless,
      start: () => notifierActions.main('quickCheck', ''),
      log: line => console.log(line),
    });
  });

  // The settings-panel toggle stops this process with SIGTERM (see
  // stopApiServer() in 21-notifier-actions.js) — without a handler, the
  // default behavior still exits, but skips this and leaves the pid file
  // behind, which would make isServerRunning() think a dead process is
  // still the API right up until something happens to check its pid and
  // find it gone. Cleaning up here means that never has a chance to lie.
  // The network announcement says goodbye first, so Home Assistant doesn't
  // keep a server that's gone.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      clearPid();
      if (!announcement) process.exit(0);
      announcement.stop(() => process.exit(0));
    });
  }
}

/**
 * One assignment by id, as toPublic gives it plus `instructions`: the
 * teacher's text (Canvas's description, Classroom's from readInstructions in
 * 05-playwright-draft.js), or null when none was saved. null when no
 * assignment has that id. Looks in the sorted lists first, where a due date
 * has been read. Shared with the AI's get_assignment (47-ai-tools.js).
 */
function oneAssignment(d, id) {
  id = String(id || '');
  if (!id) return null;
  const x = [d.burning, d.later, d.undated, d.deferred, d.overdue, d.done, d.gone, d.items]
    .map(l => (l || []).find(i => i.id === id)).find(Boolean);
  if (!x) return null;
  const text = typeof x.description === 'string' ? x.description.trim() : '';
  return { ...toPublic(x, d.now), instructions: text || null };
}

module.exports = { HANDLERS, WRITE_HANDLERS, gather, toPublic, snapshot, loginPage, oneAssignment };
if (require.main === module) {
  notifierActions.setInServer(true);
  start();
}
