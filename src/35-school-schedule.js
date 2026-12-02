// The class schedule: which classes meet on which school day, for schools
// whose days rotate.
//
// Three kinds (Settings → Schedule):
//   daily    the same classes every school day, by period
//   ab       school days alternate A, B, A, B (no-school days skipped)
//   oddEven  the date decides: odd dates are one set of classes, even the other
//
// Stored in school-schedule.json:
//   { type: 'none' | 'daily' | 'ab' | 'oddEven',
//     ab: { anchor: 'YYYY-MM-DD', anchorDay: 'A' | 'B', flipMode: 'day' | 'shift' },
//     flips: ['YYYY-MM-DD', …],
//     classes: [{ class, period, days: 'all' | 'A' | 'B' }],
//     bells: { '1': { start: 'HH:MM', end: 'HH:MM' }, … }   when each period
//            starts and ends (24-hour, the computer's time), every school day.
//            For the iPhone's Live Activity: what class you're in and how
//            long until the bell.
//     notified: { 'flip:YYYY-MM-DD' | 'repeat:YYYY-MM-DD': iso },
//     dismissed: { same keys: iso } }   heads-ups dismissed from the page's banner
//
// Odd/even uses the same A/B inside: A is odd, B is even.
//
// A FLIPPED DAY is one the school swaps (a B day on what would be an A
// day). Typed in by hand, or marked on the school calendar (PDF or feed,
// see flipDays in 33-school-calendar.js). With odd/even, only that date swaps: the next date decides itself.
// With A/B it depends on the school, so it's a setting: 'day' swaps only
// that day, 'shift' restarts the alternation from it, so every later day
// swaps too.
//
// Two things are worth a heads-up the day before (see headsUps), as a
// notification and a banner: a flipped day, and with odd/even a school day
// that's the same as the one before it (the 31st then the 1st, or a
// holiday in between), which makes it easy to bring the wrong work.
//
// Which days are school days comes from the school calendar
// (33-school-calendar.js): weekdays without one.
const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const calendar = require('./33-school-calendar.js');
const { dayKey, isSchoolDay, nextSchoolDay } = calendar;

const FILE = path.join(PROJECT_ROOT, 'school-schedule.json');
const TYPES = ['none', 'daily', 'ab', 'oddEven'];
const DAYS = ['all', 'A', 'B'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// The notification window opens at this hour on the last school day before
// the day in question: after school, the evening before.
const NOTICE_HOUR = 15;

const fromKey = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const other = day => (day === 'A' ? 'B' : 'A');
const asDate = date => (typeof date === 'string' ? fromKey(date) : new Date(date.getFullYear(), date.getMonth(), date.getDate()));

function emptySchedule() {
  return { type: 'none', ab: { anchor: null, anchorDay: 'A', flipMode: 'day' }, flips: [], classes: [], bells: {}, notified: {}, dismissed: {} };
}

function readSchedule() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* none yet */ }
  const base = emptySchedule();
  if (!saved || typeof saved !== 'object') return base;
  return { ...base, ...saved, ab: { ...base.ab, ...(saved.ab || {}) } };
}

function writeSchedule(sched) {
  fs.writeFileSync(FILE, JSON.stringify(sched, null, 2));
}

const validDate = v => typeof v === 'string' && DATE.test(v) && dayKey(fromKey(v)) === v;
const validTime = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/**
 * Saves what the page sends: any of { type, ab: {anchor, anchorDay,
 * flipMode}, flips, classes }. What's sent replaces what was there; a field
 * that doesn't check out refuses the whole save, so nothing half-saves.
 */
function saveSchedule(choices = {}) {
  const sched = readSchedule();
  if ('type' in choices) {
    if (!TYPES.includes(choices.type)) return { ok: false, why: 'unknown schedule type' };
    sched.type = choices.type;
  }
  if ('ab' in choices) {
    const ab = choices.ab || {};
    if ('anchor' in ab && ab.anchor !== null && !validDate(ab.anchor)) return { ok: false, why: 'bad date for the A/B start' };
    if ('anchorDay' in ab && !['A', 'B'].includes(ab.anchorDay)) return { ok: false, why: 'the A/B start has to be A or B' };
    if ('flipMode' in ab && !['day', 'shift'].includes(ab.flipMode)) return { ok: false, why: 'unknown flip mode' };
    sched.ab = { ...sched.ab, ...ab };
  }
  if ('flips' in choices) {
    if (!Array.isArray(choices.flips) || choices.flips.length > 400 || !choices.flips.every(validDate)) return { ok: false, why: 'bad flipped days' };
    sched.flips = [...new Set(choices.flips)].sort();
  }
  if ('classes' in choices) {
    const list = choices.classes;
    const fine = c => c && typeof c.class === 'string' && c.class.trim() && c.class.length <= 200 && DAYS.includes(c.days) &&
      (c.period === null || (Number.isInteger(c.period) && c.period >= 0 && c.period <= 20));
    if (!Array.isArray(list) || list.length > 60 || !list.every(fine)) return { ok: false, why: 'bad class list' };
    // Kept in period order (no period last), the way the page lists them.
    const order = c => (c.period === null ? 99 : c.period);
    sched.classes = list.map(c => ({ class: c.class.trim(), period: c.period, days: c.days }))
      .map((c, i) => [c, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map(([c]) => c);
  }
  if ('bells' in choices) {
    // Replaces them all: { period: { start, end } }, start before end.
    const bells = choices.bells;
    if (!bells || typeof bells !== 'object' || Array.isArray(bells)) return { ok: false, why: 'bad bell times' };
    const out = {};
    for (const [period, b] of Object.entries(bells)) {
      const n = Number(period);
      if (!Number.isInteger(n) || n < 0 || n > 20 || String(n) !== period) return { ok: false, why: 'bad period for bell times' };
      if (!b || !validTime(b.start) || !validTime(b.end)) return { ok: false, why: `period ${n}: times are HH:MM` };
      if (b.start >= b.end) return { ok: false, why: `period ${n}: it has to start before it ends` };
      out[period] = { start: b.start, end: b.end };
    }
    sched.bells = out;
  }
  writeSchedule(sched);
  return { ok: true };
}

/**
 * The period a class name gives away, or null: "P1", "Per 2", "Per. 3",
 * "Pd 4", "Period 5", "(P6)", "3rd period". "AP" or "Chap" don't count,
 * and neither does a number standing alone ("Biology 1").
 */
function periodFromName(name) {
  const text = String(name || '');
  const m = /(?:^|[^a-z])(?:p|pd|per|period)\.?\s*(\d{1,2})(?!\d)/i.exec(text) ||
    /(?:^|[^0-9])(\d{1,2})(?:st|nd|rd|th)\s+period\b/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return n <= 20 ? n : null;
}

/** The school day before `date`, or null within 60 days. */
function previousSchoolDay(date, cal) {
  for (let i = 1; i <= 60; i++) {
    const d = addDays(asDate(date), -i);
    if (isSchoolDay(d, cal)) return d;
  }
  return null;
}

/**
 * A and B for every school day from `from` to `to` (Dates or keys), as
 * { 'YYYY-MM-DD': { day, flipped } }. Walked once, so a whole year costs
 * one pass, not one per day.
 */
function dayTypes(from, to, sched = readSchedule(), cal = calendar.readCalendar()) {
  const start = asDate(from), end = asDate(to);
  if (start > end || !['ab', 'oddEven'].includes(sched.type)) return {};
  // Typed in Settings → Schedule, plus the days the school calendar marks
  // (markedDays in 33-school-calendar.js): ones it just calls flipped, and
  // ones it says ARE odd/even (or A/B). Those last are a flip only where
  // the day would otherwise be the other one: "Even Day" on an odd date.
  const marked = calendar.markedDays(cal);
  const flips = new Set([...(sched.flips || []), ...marked.flips]);

  if (sched.type === 'oddEven') {
    const out = {};
    for (let d = start; d <= end; d = addDays(d, 1)) {
      if (!isSchoolDay(d, cal)) continue;
      const key = dayKey(d);
      const base = d.getDate() % 2 === 1 ? 'A' : 'B';
      const day = marked.set[key] || (flips.has(key) ? other(base) : base);
      out[key] = { day, flipped: day !== base };
    }
    return out;
  }

  // A/B: a day the calendar says is A or B that comes out the other way is
  // made a flip, nearest the anchor first, since with 'shift' each one moves
  // the days after it. Whatever still disagrees after that (in 'shift' mode
  // a restart before the anchor doesn't move its own day) is simply set.
  const ab = sched.ab || {};
  const anchorKey = validDate(ab.anchor) ? ab.anchor : null;
  const wanted = Object.keys(marked.set).filter(k => isSchoolDay(fromKey(k), cal))
    .sort((a, b) => Math.abs(fromKey(a) - fromKey(anchorKey || a)) - Math.abs(fromKey(b) - fromKey(anchorKey || b)));
  for (const key of wanted) {
    const now = rotateAB(fromKey(key), fromKey(key), sched, cal, flips)[key];
    if (now && now.day !== marked.set[key]) { if (flips.has(key)) flips.delete(key); else flips.add(key); }
  }
  const out = rotateAB(start, end, sched, cal, flips);
  for (const key of wanted) {
    if (out[key] && out[key].day !== marked.set[key]) out[key] = { day: marked.set[key], flipped: true };
  }
  return out;
}

/** A/B days from `start` to `end` with these flips (see dayTypes). */
function rotateAB(start, end, sched, cal, flips) {
  const out = {};
  // A/B: counted in school days from the anchor, the day the user said
  // what today is. The anchor's own day is the real one, flip or not.
  const ab = sched.ab || {};
  if (!validDate(ab.anchor)) return out;
  const anchor = fromKey(ab.anchor);
  const shift = ab.flipMode === 'shift';
  // In 'day' mode a flipped anchor's real day is the swap of its phase.
  const phase = !shift && flips.has(ab.anchor) && isSchoolDay(anchor, cal) ? other(ab.anchorDay) : ab.anchorDay;
  const at = (d, steps, toggles) => {
    const key = dayKey(d), flipped = flips.has(key);
    let day = steps % 2 === 0 ? phase : other(phase);
    if (toggles % 2 === 1) day = other(day);
    if (!shift && flipped) day = other(day);
    return { day, flipped };
  };
  // Forward: school days in [anchor, d) are the steps; with 'shift', each
  // flip in (anchor, d] toggles from there on.
  let steps = 0, toggles = 0;
  for (let d = anchor; d <= end; d = addDays(d, 1)) {
    if (!isSchoolDay(d, cal)) continue;
    if (shift && flips.has(dayKey(d)) && d > anchor) toggles++;
    if (d >= start) out[dayKey(d)] = at(d, steps, toggles);
    steps++;
  }
  // Backward: school days in [d, anchor) are the steps; with 'shift', each
  // flip in (d, anchor] toggles.
  steps = 0; toggles = 0;
  let after = null;   // the school day after d, walking back
  if (shift && flips.has(ab.anchor) && isSchoolDay(anchor, cal)) toggles++;
  for (let d = addDays(anchor, -1); d >= start; d = addDays(d, -1)) {
    if (!isSchoolDay(d, cal)) continue;
    if (shift && after && flips.has(dayKey(after)) && after < anchor) toggles++;
    steps++;
    out[dayKey(d)] = at(d, steps, toggles);
    after = d;
  }
  return out;
}

/** The day type of one date: { day, flipped } or null (not a school day, or
 *  the schedule doesn't rotate). */
function dayType(date, sched = readSchedule(), cal = calendar.readCalendar()) {
  return dayTypes(date, date, sched, cal)[dayKey(asDate(date))] || null;
}

/** The classes meeting on a date, by period. */
function classesOn(date, sched = readSchedule(), cal = calendar.readCalendar()) {
  if (sched.type === 'none' || !isSchoolDay(asDate(date), cal)) return [];
  let list = sched.classes || [];
  if (sched.type !== 'daily') {
    const type = dayType(date, sched, cal);
    if (!type) return [];
    list = list.filter(c => c.days === 'all' || c.days === type.day);
  }
  const order = c => (c.period === null || c.period === undefined ? 99 : c.period);
  return [...list].sort((a, b) => order(a) - order(b));
}

/**
 * Heads-ups for today (if it's a school day) and the next school day:
 *   { kind: 'flip', date, day, previous? }    the school flipped that day
 *                                             (previous: and so it's the same
 *                                             as the school day before it)
 *   { kind: 'repeat', date, day, previous }   odd/even: the same as the school
 *                                             day before it (31st → 1st, a holiday)
 * A day that's flipped and a repeat is one heads-up, the flip: with odd/even
 * a flip is usually exactly what makes it a repeat.
 */
function headsUps(now = new Date(), sched = readSchedule(), cal = calendar.readCalendar()) {
  if (!['ab', 'oddEven'].includes(sched.type)) return [];
  const targets = [];
  if (isSchoolDay(now, cal)) targets.push(asDate(now));
  targets.push(nextSchoolDay(now, cal));
  const out = [];
  const dismissed = sched.dismissed || {};
  const push = h => out.push({ ...h, dismissed: !!dismissed[`${h.kind}:${h.date}`] });
  for (const target of targets) {
    const type = dayType(target, sched, cal);
    if (!type) continue;
    const date = dayKey(target);
    let previous = null;
    if (sched.type === 'oddEven') {
      const before = previousSchoolDay(target, cal);
      const was = before && dayType(before, sched, cal);
      if (was && was.day === type.day) previous = dayKey(before);
    }
    if (type.flipped) push({ kind: 'flip', date, day: type.day, ...(previous ? { previous } : {}) });
    else if (previous) push({ kind: 'repeat', date, day: type.day, previous });
  }
  return out;
}

/**
 * The next school day's heads-ups that are due a notification and haven't
 * had one: the window opens at 3 PM on the school day before it (so on a
 * weekend, Friday's window is already open for Monday).
 */
function dueNotifications(now = new Date(), sched = readSchedule(), cal = calendar.readCalendar()) {
  const next = nextSchoolDay(now, cal);
  const before = previousSchoolDay(next, cal);
  if (before) {
    const opens = new Date(before.getFullYear(), before.getMonth(), before.getDate(), NOTICE_HOUR);
    if (now < opens) return [];
  }
  const notified = sched.notified || {};
  return headsUps(now, sched, cal).filter(h => h.date === dayKey(next) && !h.dismissed && !notified[`${h.kind}:${h.date}`]);
}

/** Dismisses a heads-up ('flip:YYYY-MM-DD' or 'repeat:YYYY-MM-DD') from the
 *  banner: it isn't shown again, nor notified if that hasn't happened yet. */
function dismissHeadsUp(key, now = new Date()) {
  if (!/^(flip|repeat):\d{4}-\d{2}-\d{2}$/.test(String(key))) return { ok: false, why: 'not a heads-up' };
  const sched = readSchedule();
  const cutoff = dayKey(addDays(now, -60));
  const keep = {};
  for (const [k, v] of Object.entries(sched.dismissed || {})) if (k.split(':')[1] >= cutoff) keep[k] = v;
  keep[key] = now.toISOString();
  sched.dismissed = keep;
  writeSchedule(sched);
  return { ok: true };
}

/** Records heads-ups as notified, so each one goes out once. Old entries
 *  (over 60 days) are dropped. */
function markNotified(list, now = new Date()) {
  if (!list.length) return;
  const sched = readSchedule();
  const keep = {};
  const cutoff = dayKey(addDays(now, -60));
  for (const [k, v] of Object.entries(sched.notified || {})) if (k.split(':')[1] >= cutoff) keep[k] = v;
  for (const h of list) keep[`${h.kind}:${h.date}`] = now.toISOString();
  sched.notified = keep;
  writeSchedule(sched);
}

/** One day for the page and the API. */
function dayView(date, sched, cal) {
  const type = dayType(date, sched, cal);
  return {
    date: dayKey(asDate(date)),
    schoolDay: isSchoolDay(asDate(date), cal),
    day: type ? type.day : null,
    flipped: type ? type.flipped : false,
    classes: classesOn(date, sched, cal).map(c => {
      const bell = c.period !== null && c.period !== undefined && (sched.bells || {})[String(c.period)];
      return { class: c.class, period: c.period, ...(bell ? { start: bell.start, end: bell.end } : {}) };
    }),
  };
}

/** Today, the next school day and the heads-ups, for the page and /api/schedule. */
function scheduleView(now = new Date(), sched = readSchedule(), cal = calendar.readCalendar()) {
  return {
    type: sched.type,
    today: dayView(now, sched, cal),
    next: dayView(nextSchoolDay(now, cal), sched, cal),
    headsUps: headsUps(now, sched, cal),
  };
}

/** What the page needs: the saved schedule (without the notification
 *  record), each school day's A/B around today, and scheduleView. */
function schedulePayload(now = new Date()) {
  const sched = readSchedule();
  const cal = calendar.readCalendar();
  const { notified, dismissed, ...saved } = sched;
  return { saved, days: dayTypes(addDays(now, -200), addDays(now, 400), sched, cal), view: scheduleView(now, sched, cal) };
}

/**
 * When each class on the schedule meets next, after today: { 'Biology':
 * ['YYYY-MM-DD', …], … }, up to `count` dates each, looking `days` ahead.
 * A reminder's due date defaults to its class's next meeting (the page
 * picks the first date after its own today, so a page left open overnight
 * still picks right). Today itself is left out: work set today is due next
 * time, not in an hour. Names are the schedule's, which are the linked
 * class names (scheduleClassChoices in 08-page.js), the same ones the
 * reminder form offers.
 */
function nextMeetings(now = new Date(), sched = readSchedule(), cal = calendar.readCalendar(), { count = 3, days = 45 } = {}) {
  const out = {};
  if (sched.type === 'none' || !(sched.classes || []).length) return out;
  for (let i = 1; i <= days; i++) {
    const d = addDays(asDate(now), i);
    for (const c of classesOn(d, sched, cal)) {
      const list = out[c.class] || (out[c.class] = []);
      if (list.length < count) list.push(dayKey(d));
    }
  }
  return out;
}

module.exports = {
  FILE, TYPES, readSchedule, saveSchedule, periodFromName, dayTypes, dayType, classesOn, previousSchoolDay,
  headsUps, dueNotifications, markNotified, dismissHeadsUp, scheduleView, schedulePayload, nextMeetings,
};
