/**
 * Homework in announcements: some teachers post homework as a class
 * announcement instead of an assignment, so it never shows up as due.
 * This reads announcements with the AI picked in Settings → AI (37-ai.js)
 * and turns the homework it finds into reminders (24-virtual-assignments.js).
 *
 * ── The steps, per announcement ──
 *
 *   1. AI: the model gets the announcement's text, its class name and the
 *      day it was posted, and answers with the work it asks
 *      for: a short title and a due date (it works out "Friday" from the
 *      posting day). With Skip classwork on (aiSkipClasswork), it's also
 *      told to leave out work done in class. One announcement per request: Apple's on-device model
 *      only reads a little at a time.
 *   2. Plain logic from here on. The reminder's class is the announcement's
 *      own class (as shown, so class links count); the due date has to be
 *      a real date near the posting day. With none in the announcement,
 *      it's the night before the class next meets (Settings → Schedule),
 *      or there's none.
 *   3. Conflict check: dropped if the same work is already there, an
 *      assignment or reminder in the same class with a similar title.
 *   4. AI again, for the same work worded differently: each draft that's
 *      left is compared with that class's list one title at a time ("are
 *      these the same work?"); a yes drops it.
 *   5. Kept: a reminder marked as from that announcement, linking to it.
 *
 * ── Which announcements ──
 *
 * Automatically (--new, started after each check by 05-playwright-draft.js
 * when AI is on): only announcements that arrived after AI was turned on,
 * each once. The ones already there when it was turned on are recorded as
 * known (seedKnown, from the config action), so a backlog isn't sent off
 * in one go. A forced scan (the AI button beside an announcement; the
 * aiScan action) reads the ones picked, scanned before or not.
 *
 * ── What's kept ──
 *
 * ai-scan.json: { known: [ids], scanned: { id: { at, found, kept, error?,
 * answer?, thinking?, steps: [{ title, due, dueFrom?, outcome, match? }] } } }:
 * what the model answered (and its reasoning, if it sent any) and what
 * became of each item, for the announcement card's fold-out. outcome is
 * kept, notInText, sameTitle or sameWork (match is the one already on the
 * list), or notAdded. Nothing of the announcement's own text: that's in
 * messages.json already. One
 * scan at a time (ai-scan.lock): one started meanwhile by another process just
 * stops. Within one process (the server, which every page and phone asks) it
 * waits its turn, and one for an announcement already being read joins that
 * scan and gets its answer. What's being read is in live/ai-scan
 * (28-live-state.js), so every open page and the phone show it on the card.
 */
const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const live = require('./28-live-state.js');

const STATE_FILE = path.join(PROJECT_ROOT, 'ai-scan.json');
const LOCK_FILE = path.join(PROJECT_ROOT, 'ai-scan.lock');
const STREAM_FILE = path.join(PROJECT_ROOT, 'messages.json');

const SYSTEM = [
  'You read one announcement a teacher posted to a class and list the work it asks students to do, hand in or bring by a date: homework, reading, a worksheet, studying for a test or quiz, a project step.',
  'Answer with JSON only, no other text: {"items": [{"title": "...", "when": "...", "due": "YYYY-MM-DD"}]}.',
  'title: a short to-do, under 80 characters, in the language of the announcement.',
  'when: the words in the announcement that say when it is due, copied exactly ("Friday", "tomorrow", "by Oct 12"), or null.',
  'due: that date, worked out from the day it was posted using the list of days given. Use null when it gives no date.',
  'An empty list when it asks for nothing: news, a grade posted, a reminder of an event with nothing to prepare, a greeting.',
  'Never invent work that is not in the announcement.',
].join('\n');

// Settings → AI → "Skip classwork": some teachers post the day's classwork
// as an announcement too, and it isn't wrong to list it, but it's done in
// class, so a reminder for it is noise for someone who only wants homework.
const SKIP_CLASSWORK = 'Leave out classwork: anything the announcement says or suggests is done in class (classwork, an in-class activity or assignment, work done during the lesson), unless it says to finish or hand it in outside class. List only work for outside class.';

function systemFor(settings) {
  return settings && settings.aiSkipClasswork ? `${SYSTEM}\n${SKIP_CLASSWORK}` : SYSTEM;
}

// The same work worded differently ("Lab goggles" and "bring your safety
// glasses"): plain logic can't tell, and a small model asked to skip
// what's on a whole list doesn't either (Apple's skipped the wrong ones).
// Asked about one pair at a time, it answered right every time.
const SAME_SYSTEM = 'A student has a to-do list. Say whether two to-dos are the same piece of work, worded differently. Different chapters, pages or numbers are different work. Answer only "yes" or "no".';
const MAX_COMPARE = 10;

// What the model said, kept with the scan so the page can show it (the
// card's AI fold-out): its answer, and its reasoning when it sends one.
const MAX_ANSWER = 2000;
const MAX_THINKING = 4000;

const MAX_ITEMS = 5;
const MAX_TEXT = 4000;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function readState() {
  const s = readJson(STATE_FILE, {});
  return { known: Array.isArray(s.known) ? s.known : [], scanned: s.scanned && typeof s.scanned === 'object' ? s.scanned : {} };
}

function writeState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function announcements() {
  const list = readJson(STREAM_FILE, []);
  return Array.isArray(list) ? list.filter(a => a && a.id && (a.text || a.title)) : [];
}

/**
 * Records every announcement there now as known, so the automatic scan
 * only reads ones that come after. Called when AI is turned on.
 */
function seedKnown() {
  const state = readState();
  const known = new Set(state.known);
  for (const a of announcements()) known.add(a.id);
  state.known = [...known];
  writeState(state);
  return state.known.length;
}

const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const postedAt = a => new Date(a.sortTime || Date.parse(a.date) || Date.now());

// The two weeks after the posting day, weekday by weekday: small models
// get "Thursday" wrong when they have to count, and right when they can look.
function promptFor(a, className) {
  const posted = postedAt(a);
  const weekday = d => d.toLocaleDateString('en-US', { weekday: 'long' });
  const days = [];
  for (let i = 1; i <= 14; i++) {
    const d = new Date(posted.getFullYear(), posted.getMonth(), posted.getDate() + i);
    days.push(`${weekday(d)} ${dayKey(d)}`);
  }
  const text = [a.title, a.text].filter(Boolean).join('\n').slice(0, MAX_TEXT);
  return `Class: ${className}\nPosted: ${weekday(posted)} ${dayKey(posted)}\nThe days after: ${days.join(', ')}\nAnnouncement:\n${text}`;
}

/**
 * What a draft gets compared with: the same class's work, due nearest the
 * draft's due day (or the posting day) first, undated ones after, at most
 * MAX_COMPARE.
 */
function compareList(draft, others, posted) {
  const around = (draft.due && !isNaN(draft.due) ? draft.due : posted).getTime();
  const dated = o => o.due && !isNaN(o.due);
  const mine = others.filter(o => o.class === draft.class && o.title);
  return [...mine.filter(dated).sort((x, y) => Math.abs(x.due - around) - Math.abs(y.due - around)), ...mine.filter(o => !dated(o))].slice(0, MAX_COMPARE);
}

/**
 * The item on the list the model says is the same work as the draft, or
 * null. A failed or unclear answer counts as no: at worst a duplicate,
 * never homework left out.
 */
async function sameWork(draft, others, posted, complete) {
  for (const o of compareList(draft, others, posted)) {
    const clean = t => String(t).replace(/\s+/g, ' ').slice(0, 120);
    const answer = await complete({ system: SAME_SYSTEM, prompt: `New: ${clean(draft.title)}\nOn the list: ${clean(o.title)}`, maxTokens: 5 });
    if (answer.ok && /^\W*yes\b/i.test(answer.text)) return o;
  }
  return null;
}

/**
 * What the model answered, as checked items: [{ title, due: Date|null }].
 * Tolerates a ```json fence or words around the JSON; anything unusable
 * is left out rather than guessed at. A due date has to be a real date
 * from a week before the posting day to four months after it (a wrong
 * year, say, becomes no due date). Due at the end of that day.
 */
function parseItems(text, posted) {
  // {"items": [...]} as asked, or just the list (Apple's model sometimes
  // answers that way), whichever comes first.
  const t = String(text || '');
  const brace = t.indexOf('{'), bracket = t.indexOf('[');
  const asList = bracket !== -1 && (brace === -1 || bracket < brace);
  const start = asList ? bracket : brace;
  const end = asList ? t.lastIndexOf(']') : t.lastIndexOf('}');
  if (start === -1 || end < start) return null;
  let json;
  try { json = JSON.parse(t.slice(start, end + 1)); } catch { return null; }
  const items = Array.isArray(json) ? json : json && Array.isArray(json.items) ? json.items : null;
  if (!items) return null;
  const out = [];
  for (const it of items.slice(0, MAX_ITEMS)) {
    const title = String((it && it.title) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!title) continue;
    // The words first (worked out here, the same way every time), the
    // model's own date only when they can't be read.
    let due = resolveWhen(it && it.when, posted);
    const m = String((it && it.due) || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!due && m) due = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59);
    if (due) {
      const days = (due - posted) / 864e5;
      if (isNaN(due) || days < -7 || days > 122 || (m && !resolveWhen(it && it.when, posted) && due.getDate() !== Number(m[3]))) due = null;
    }
    out.push({ title, due });
  }
  return out;
}

/**
 * No date in the announcement: due the night before the class next meets
 * (Settings → Schedule), at 23:59, looking up to three weeks past the
 * posting day. null without a schedule, or when the class isn't in it.
 * The class matches by its shown name (class links) or its own.
 */
function nextMeetingDue(names, posted, deps = {}) {
  const schedule = deps.schedule || require('./35-school-schedule.js');
  const sched = deps.sched || schedule.readSchedule();
  if (!sched || sched.type === 'none' || !(sched.classes || []).some(c => names.includes(c.class))) return null;
  const cal = deps.cal || require('./33-school-calendar.js').readCalendar();
  for (let i = 1; i <= 21; i++) {
    const day = new Date(posted.getFullYear(), posted.getMonth(), posted.getDate() + i);
    if (schedule.classesOn(day, sched, cal).some(c => names.includes(c.class))) {
      return new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 23, 59);
    }
  }
  return null;
}

/**
 * Whether a found item is about something the announcement actually says:
 * at least one real word of its title (not "study", "finish" and the like,
 * which fit any homework) appears in the text. Small models sometimes
 * invent work for an announcement that asks for none; this drops that.
 */
const GENERIC = new Set(['study', 'finish', 'complete', 'do', 'bring', 'read', 'review', 'work', 'homework', 'hw', 'assignment', 'turn', 'submit', 'prepare', 'practice', 'test', 'quiz', 'class', 'pages', 'page', 'due']);
function grounded(title, text) {
  const inText = words(text);
  for (const w of words(title)) if (!GENERIC.has(w) && w.length > 2 && inText.has(w)) return true;
  // Titles made only of those words ("Study for the quiz"): fine when the
  // announcement says them too.
  const own = [...words(title)];
  return own.length > 0 && own.every(w => inText.has(w));
}

const WEEKDAYS = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

/**
 * The date in words like "Friday", "tomorrow", "next Wednesday", "Oct 12"
 * or "10/12", from the day the announcement was posted, due at the end of
 * that day; null when there's no date in them. A weekday is the first one
 * after the posting day ("next Wednesday" too: posted on a Friday, that's
 * five days later, not twelve). A month and day before the posting day is
 * next year's.
 */
function resolveWhen(when, posted) {
  const w = String(when || '').toLowerCase();
  if (!w) return null;
  const at = (y, mo, d) => new Date(y, mo, d, 23, 59);
  const p = posted;
  if (/\b(today|tonight)\b/.test(w)) return at(p.getFullYear(), p.getMonth(), p.getDate());
  if (/\btomorrow\b/.test(w)) return at(p.getFullYear(), p.getMonth(), p.getDate() + 1);
  let m = w.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return at(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dated = (mo, d) => {
    if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
    let x = at(p.getFullYear(), mo, d);
    if (x.getDate() !== d) return null;
    if ((x - p) / 864e5 < -7) x = at(p.getFullYear() + 1, mo, d);
    return x;
  };
  m = w.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (m && MONTHS[m[1].slice(0, m[1] === 'sept' ? 4 : 3)] !== undefined) return dated(MONTHS[m[1].slice(0, m[1] === 'sept' ? 4 : 3)], Number(m[2]));
  m = w.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b/);
  if (m && MONTHS[m[2].slice(0, 3)] !== undefined) return dated(MONTHS[m[2].slice(0, 3)], Number(m[1]));
  m = w.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (m) return dated(Number(m[1]) - 1, Number(m[2]));
  for (const word of w.split(/[^a-z]+/)) {
    if (WEEKDAYS[word] === undefined) continue;
    const ahead = ((WEEKDAYS[word] - p.getDay()) + 7) % 7 || 7;
    return at(p.getFullYear(), p.getMonth(), p.getDate() + ahead);
  }
  return null;
}

// ── conflicts ──

const STOP = new Set(['the', 'and', 'for', 'with', 'your', 'you', 'our', 'due', 'are', 'from', 'this', 'that', 'into', 'on', 'of', 'to', 'a', 'an', 'in']);
const words = s => new Set(String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !STOP.has(w)));

/** Whether two titles name the same work: one inside the other, or most words shared. */
function similar(a, b) {
  const x = String(a || '').toLowerCase().trim(), y = String(b || '').toLowerCase().trim();
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const A = words(x), B = words(y);
  if (!A.size || !B.size) return false;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size) >= 0.6;
}

/** Everything already there to compare with: assignments and reminders, by class as shown. */
function existing() {
  const out = [];
  try {
    const g = require('./17-api.js').gather();
    for (const key of ['burning', 'later', 'undated', 'deferred', 'overdue', 'done']) {
      for (const x of g[key] || []) out.push({ class: x.class, title: x.title, due: x.due_at instanceof Date ? x.due_at : (x.due_iso ? new Date(x.due_iso) : null) });
    }
  } catch { /* nothing to compare with is still a scan */ }
  for (const v of require('./24-virtual-assignments.js').readAll()) {
    out.push({ class: v.class, title: v.title, due: v.due ? new Date(v.due) : null });
  }
  return out;
}

/**
 * The reason a draft is already there, or null. A similar title only: two
 * different pieces of work can be due the same day.
 */
function conflict(draft, others) {
  for (const o of others) {
    if (!o.class || o.class !== draft.class) continue;
    if (similar(o.title, draft.title)) return 'same title';
  }
  return null;
}

// ── the scan ──

function takeLock() {
  try {
    const pid = Number(fs.readFileSync(LOCK_FILE, 'utf8'));
    if (pid && pid !== process.pid) { try { process.kill(pid, 0); return false; } catch { /* stale */ } }
    fs.unlinkSync(LOCK_FILE);
  } catch { /* none */ }
  // wx: fails if another process made it since, so two can't both have it.
  try { fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' }); } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
  return true;
}
const dropLock = () => { try { fs.unlinkSync(LOCK_FILE); } catch {} };

/** Announcements the automatic scan would read: neither known nor scanned. */
// The automatic scan's limits, should "new" ever be wrong again (a forced
// scan once wrote the state file before anything was recorded as known,
// and the next check read the whole backlog, 98 announcements, one model
// call after another): only posts from the last week, where homework can
// still be due, and at most ten a run (the rest wait for the next check).
const NEW_MAX_AGE_DAYS = 7;
const NEW_MAX_PER_RUN = 10;

function isNew(a, state, known, now = Date.now()) {
  return !known.has(a.id) && !state.scanned[a.id] && (now - postedAt(a)) / 864e5 <= NEW_MAX_AGE_DAYS;
}

function pendingNew(now = Date.now()) {
  if (!fs.existsSync(STATE_FILE)) return [];
  const state = readState();
  const known = new Set(state.known);
  return announcements().filter(a => isNew(a, state, known, now)).map(a => a.id);
}

/**
 * Scans announcements. { ids } scans those (forced, scanned before or
 * not); { newOnly: true } scans the ones neither known nor scanned.
 * Resolves { ok, scanned, kept: [{title, class, due}], dropped, failed, why? }.
 * `deps.complete` stands in for 37-ai.js's in tests.
 */
/**
 * How much memory is free for a model to use, in GB, or null when it can't be
 * told. On a Mac that's free + inactive + speculative + purgeable pages
 * (vm_stat): macOS keeps "free" itself near zero on purpose, so os.freemem()
 * alone would say there's never room. Elsewhere, os.freemem() (on Linux that's
 * MemAvailable).
 */
function freeMemoryGb() {
  const os = require('os');
  if (process.platform !== 'darwin') return os.freemem() / 1073741824;
  try {
    const text = require('child_process').execFileSync('vm_stat', { encoding: 'utf8', timeout: 5000 });
    const page = Number((text.match(/page size of (\d+) bytes/) || [])[1]) || 16384;
    const pages = name => Number((text.match(new RegExp(`Pages ${name}:\\s+(\\d+)`)) || [])[1]) || 0;
    return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * page / 1073741824;
  } catch {
    return null;
  }
}

/** Whether macOS itself says memory is tight (warning or critical), or false
 *  when it can't be told or it isn't a Mac. */
function memoryTight() {
  if (process.platform !== 'darwin') return false;
  try {
    const level = Number(require('child_process').execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8', timeout: 5000 }));
    return level > 1;
  } catch {
    return false;
  }
}

/**
 * Whether the AUTOMATIC scan may ask a local model right now, or why not. A
 * model running on this computer takes its memory and processor, and with
 * other apps open it can make the whole computer crawl (it did, on a 16GB Mac
 * with LM Studio, bad enough to need a forced shutdown). So, for a local
 * provider only:
 *
 *   aiScanOnlyIdle    only while the display is asleep (the app's own
 *                     report, host-state.json): nobody's using the computer.
 *                     No recent report counts as not asleep.
 *   aiScanMinFreeGb   only with at least this much memory free, and never
 *                     while macOS says memory is tight. 0 turns this off.
 *
 * Asked before each announcement, so someone coming back, or memory running
 * low, stops the scan between two; the rest stay new for a later check. A
 * scan someone starts themselves (the button by an announcement) isn't held.
 * `deps` stands in for the computer in tests.
 */
function mayScanNow(settings, deps = {}, { memory = true } = {}) {
  const provider = require('./37-ai.js').PROVIDERS[settings.aiProvider];
  if (!provider || !provider.local) return { ok: true };
  if (settings.aiScanOnlyIdle !== false) {
    const host = deps.host !== undefined ? deps.host : require('./52-check-schedule.js').readHostState();
    if (!host || !host.asleep) return { ok: false, why: 'waiting for the screen to be off' };
  }
  // Once the scan's own copy of the model is loaded (scanCopy), the memory it
  // takes is the model's own: asking again would stop the scan on itself.
  if (!memory) return { ok: true };
  // Missing (settings from before this existed) is the usual 4 GB, not "don't check".
  const minGb = settings.aiScanMinFreeGb === undefined ? 4 : Number(settings.aiScanMinFreeGb);
  if (minGb > 0) {
    if ((deps.tight || memoryTight)()) return { ok: false, why: 'memory is tight' };
    const free = (deps.freeGb || freeMemoryGb)();
    if (free !== null && free < minGb) return { ok: false, why: `only ${free.toFixed(1)} GB of memory free, ${minGb} GB needed` };
  }
  return { ok: true };
}

// ── LM Studio: a small copy of the model, just for the scan ──
//
// LM Studio loads a model for the API with its own defaults, which for some
// models is their whole context: Nemotron 3 Nano 4B came in at 226,816 tokens
// with room for 4 conversations at once, 4.8GB, on a 16GB Mac. The scan needs
// a few thousand tokens and one conversation. So it loads a copy of its own
// with its own name, through LM Studio's own command line (lms, which comes
// with it): 8,192 tokens, one at a time, unloaded by LM Studio itself 5
// minutes after its last use. That came in at 2.1GB. The person's chats keep
// using the model by its usual name, with whatever context they set.
const SCAN_COPY = 'classdash-scan';
const SCAN_COPY_CONTEXT = 8192;
const SCAN_COPY_TTL_S = 300;

/** Runs LM Studio's command line: its stdout, or throws. */
function lms(args) {
  const os = require('os');
  const bin = path.join(os.homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms');
  return new Promise((resolve, reject) => {
    require('child_process').execFile(bin, args, { timeout: 180000, windowsHide: true }, (e, stdout, stderr) => {
      if (e) reject(new Error(String(stderr || e.message).trim().split('\n').pop() || 'lms failed'));
      else resolve(String(stdout));
    });
  });
}

/**
 * The settings to scan with: for LM Studio on this computer with a model
 * picked, the same settings pointed at the scan's own copy, loaded first if it
 * isn't. { settings } or { why } when it couldn't be loaded (the scan then
 * doesn't run, rather than loading the model with its full context).
 * Anything else: unchanged. `deps.lms` stands in for LM Studio's command line
 * in tests.
 */
async function scanCopy(settings, deps = {}) {
  const model = String(settings.aiModel || '').trim();
  if (settings.aiProvider !== 'lmstudio' || !model || model === SCAN_COPY) return { settings };
  const url = require('./37-ai.js').configFrom(settings).url;
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(url)) return { settings };
  const run = deps.lms || lms;
  const pointed = { ...settings, aiModel: SCAN_COPY };
  try {
    const loaded = JSON.parse((await run(['ps', '--json'])) || '[]');
    const copy = loaded.find(m => m.identifier === SCAN_COPY);
    if (copy && copy.modelKey === model) return { settings: pointed };
    // A copy of a model picked before: out, so the new one can take its name.
    if (copy) await run(['unload', SCAN_COPY]);
    await run(['load', model, '--context-length', String(SCAN_COPY_CONTEXT), '--parallel', '1',
      '--identifier', SCAN_COPY, '--ttl', String(SCAN_COPY_TTL_S), '-y']);
    return { settings: pointed };
  } catch (e) {
    return { why: `couldn't load a small copy of the model in LM Studio (${e.message})` };
  }
}

// The scans this process is doing or has waiting, oldest first.
const inFlight = [];

function scan(what = {}, deps = {}) {
  const ids = what.ids ? what.ids.map(String) : null;
  const same = ids && inFlight.find(f => f.ids && ids.every(id => f.ids.includes(id)));
  if (same) return same.promise;
  // Each scan reads the state file at its start and writes all of it back, so
  // two side by side would lose one's record.
  const ahead = inFlight.length ? inFlight[inFlight.length - 1].promise : null;
  const job = { ids };
  inFlight.push(job);
  job.promise = (async () => {
    try {
      if (ahead) await ahead.catch(() => { /* whoever asked for it hears */ });
      return await runScan(what, deps);
    } finally {
      inFlight.splice(inFlight.indexOf(job), 1);
    }
  })();
  return job.promise;
}

async function runScan({ ids, newOnly } = {}, deps = {}) {
  const settings = deps.settings || require('./19-settings.js').read();
  if (!settings.aiProvider || settings.aiProvider === 'none') return { ok: false, why: 'AI is off' };
  // Picked before it became chats only (Claude Code): not used here.
  if (!require('./37-ai.js').scanAllowed(settings.aiProvider)) return { ok: false, why: 'that AI is for chats only' };
  // AI turned on before this existed, so nothing was recorded as known:
  // what's here is the backlog, and only what comes after is new.
  // Before any scan writes the state file, forced ones included: otherwise
  // the file exists with only the forced ones in it, and the next check
  // takes everything else for new.
  if (!fs.existsSync(STATE_FILE)) {
    seedKnown();
    if (newOnly) return { ok: true, scanned: 0, kept: [], dropped: 0, failed: 0 };
  }
  if (!takeLock()) {
    const reading = live.readScan(PROJECT_ROOT);
    const same = !!ids && ids.every(id => reading.includes(String(id)));
    return { ok: false, busy: true, why: same ? 'this announcement is already being read' : 'a scan is already running' };
  }
  try {
    // The settings the model is asked with: LM Studio's are pointed at the
    // scan's own small copy once it's loaded (scanCopy), before the first ask.
    let asking = null;
    const complete = deps.complete || ((ask) => require('./37-ai.js').complete(ask, asking || settings));
    const linkedName = require('./29-class-links.js').linkedName;
    const virtual = require('./24-virtual-assignments.js');
    const state = readState();
    const known = new Set(state.known);
    const all = announcements();
    const wanted = ids ? new Set(ids) : null;
    const todo = wanted ? all.filter(a => wanted.has(a.id)) : newOnly ? all.filter(a => isNew(a, state, known, deps.now || Date.now())).sort((x, y) => postedAt(y) - postedAt(x)).slice(0, NEW_MAX_PER_RUN) : [];

    const result = { ok: true, scanned: 0, kept: [], dropped: 0, failed: 0 };
    const others = existing();
    // Picked ones all count as being read until each is done; the automatic
    // scan says one at a time, since it may stop before the rest.
    if (!newOnly) live.setScan(PROJECT_ROOT, todo.map(a => a.id));
    for (const [i, a] of todo.entries()) {
      // The automatic scan steps aside between announcements (mayScanNow);
      // memory only counts until its own copy of the model is in.
      if (newOnly) {
        const may = mayScanNow(settings, deps, { memory: !asking });
        if (!may.ok) { result.held = may.why; break; }
        live.setScan(PROJECT_ROOT, [a.id]);
      }
      if (!asking) {
        const copy = await scanCopy(settings, deps);
        if (!copy.settings) { result.held = copy.why; result.why = copy.why; break; }
        asking = copy.settings;
      }
      const className = linkedName(a.class);
      const answer = await complete({ system: systemFor(settings), prompt: promptFor(a, className), maxTokens: 600 });
      const record = { at: new Date().toISOString(), found: 0, kept: 0, steps: [] };
      if (answer.ok) record.answer = answer.text.slice(0, MAX_ANSWER);
      if (answer.ok && answer.thinking) record.thinking = String(answer.thinking).slice(0, MAX_THINKING);
      const items = answer.ok ? parseItems(answer.text, postedAt(a)) : null;
      if (!items) {
        record.error = answer.ok ? 'the answer wasn\'t understood' : answer.why;
        result.failed++;
        result.why = record.error;
      } else {
        const text = [a.title, a.text].filter(Boolean).join(' ');
        record.found = items.length;
        for (const it of items) {
          const step = { title: it.title, due: it.due ? it.due.toISOString() : null };
          record.steps.push(step);
          if (!grounded(it.title, text)) { step.outcome = 'notInText'; result.dropped++; continue; }
          const draft = { title: it.title, class: className, due: it.due || nextMeetingDue([className, a.class], postedAt(a), deps) };
          step.due = draft.due ? draft.due.toISOString() : null;
          if (!it.due && draft.due) step.dueFrom = 'nextClass';
          if (conflict(draft, others)) {
            const match = others.find(o => o.class === draft.class && similar(o.title, draft.title));
            Object.assign(step, { outcome: 'sameTitle', match: match ? String(match.title).slice(0, 120) : null });
            result.dropped++; continue;
          }
          const same = await sameWork(draft, others, postedAt(a), complete);
          if (same) { Object.assign(step, { outcome: 'sameWork', match: String(same.title).slice(0, 120) }); result.dropped++; continue; }
          const made = virtual.create({ title: draft.title, class: draft.class, due: draft.due ? draft.due.toISOString() : null,
            from: { announcement: a.id, link: a.link || null } });
          if (!made.ok) { step.outcome = 'notAdded'; continue; }
          step.outcome = 'kept';
          others.push(draft);
          record.kept++;
          result.kept.push({ title: draft.title, class: draft.class, due: draft.due ? draft.due.toISOString() : null });
        }
      }
      state.scanned[a.id] = record;
      known.add(a.id);
      result.scanned++;
      writeState({ known: [...known], scanned: state.scanned });
      if (!newOnly) live.setScan(PROJECT_ROOT, todo.slice(i + 1).map(x => x.id));
    }
    return result;
  } finally {
    live.setScan(PROJECT_ROOT, []);
    dropLock();
  }
}

module.exports = { mayScanNow, freeMemoryGb, scanCopy, SCAN_COPY, SYSTEM, SKIP_CLASSWORK, systemFor, NEW_MAX_AGE_DAYS, NEW_MAX_PER_RUN, readState, seedKnown, pendingNew, promptFor, SAME_SYSTEM, compareList, sameWork, parseItems, resolveWhen, nextMeetingDue, grounded, similar, conflict, scan, STATE_FILE };

// `node 38-announcement-scan.js --new`: the automatic scan after a check.
// Redraws the page when it added reminders, so they show at once.
if (require.main === module && process.argv.includes('--new')) {
  scan({ newOnly: true }).then(r => {
    console.log(JSON.stringify({ ...r, kept: r.kept ? r.kept.length : 0 }));
    if (r.kept && r.kept.length) {
      require('child_process').spawnSync(process.execPath, [path.join(__dirname, '05-playwright-draft.js'), '--redraw'], { stdio: 'ignore' });
    }
  });
}
