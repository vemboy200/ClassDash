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
//     bells: { row: { schedule: { start: 'HH:MM', end: 'HH:MM' } } }
//            when each row starts and ends (24-hour, the computer's time) on
//            each bell schedule. A row is a period ('1', '2', …) or one of
//            `extras` (its id). A row missing from a schedule doesn't happen
//            that day (an assembly drops a period, office hours only on
//            regular days). Passing periods are the gaps between rows, so
//            they aren't typed in. For the iPhone's Live Activity: what
//            class you're in and how long until the bell. Saved before there
//            were bell schedules: { '1': { start, end } }, read as Regular.
//     bellSchedules: [{ id: 's1', name, words: ['assembly'], weekdays: [3] }]
//            the school's other bell schedules, beside the two every school
//            has: 'regular' and 'minimum' (Minimum day). See bellScheduleOn
//            for which one a date gets.
//     extras: [{ id: 'x1', kind: 'break' | 'lunch' | 'other', name }]
//            rows that aren't classes: snack, recess, lunch, office hours.
//     bellDays: { 'YYYY-MM-DD': schedule }   a bell schedule set by hand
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
// The two bell schedules every school has; the others are the user's.
const BUILT_IN = ['regular', 'minimum'];
const EXTRA_KINDS = ['break', 'lunch', 'other'];
const SCHEDULE_ID = /^s\d{1,3}$/, EXTRA_ID = /^x\d{1,3}$/;
// The notification window opens at this hour on the last school day before
// the day in question: after school, the evening before.
const NOTICE_HOUR = 15;

const fromKey = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const other = day => (day === 'A' ? 'B' : 'A');
const asDate = date => (typeof date === 'string' ? fromKey(date) : new Date(date.getFullYear(), date.getMonth(), date.getDate()));

function emptySchedule() {
  return { type: 'none', ab: { anchor: null, anchorDay: 'A', flipMode: 'day' }, flips: [], classes: [], bells: {},
    bellSchedules: [], extras: [], bellDays: {}, notified: {}, dismissed: {} };
}

function readSchedule() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* none yet */ }
  const base = emptySchedule();
  if (!saved || typeof saved !== 'object') return base;
  return { ...base, ...saved, ab: { ...base.ab, ...(saved.ab || {}) }, bells: bellsByRow(saved.bells) };
}

function writeSchedule(sched) {
  fs.writeFileSync(FILE, JSON.stringify(sched, null, 2));
}

/** Bell times as { row: { schedule: times } }; a row saved before there
 *  were bell schedules ({ start, end }) is Regular's. */
function bellsByRow(bells) {
  const out = {};
  if (!bells || typeof bells !== 'object' || Array.isArray(bells)) return out;
  for (const [row, v] of Object.entries(bells)) {
    if (!v || typeof v !== 'object') continue;
    out[row] = typeof v.start === 'string' ? { regular: { start: v.start, end: v.end } } : v;
  }
  return out;
}

const validDate = v => typeof v === 'string' && DATE.test(v) && dayKey(fromKey(v)) === v;
const validTime = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/**
 * Saves what the page sends: any of { type, ab: {anchor, anchorDay,
 * flipMode}, flips, classes, bells, bellSchedules, extras, bellDays }. What's sent replaces what was there; a field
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
  if ('bellSchedules' in choices) {
    const list = choices.bellSchedules;
    const text = v => typeof v === 'string' && v.trim() && v.length <= 40;
    const fine = b => b && SCHEDULE_ID.test(b.id) && text(b.name) &&
      Array.isArray(b.words || []) && (b.words || []).length <= 10 && (b.words || []).every(text) &&
      Array.isArray(b.weekdays || []) && (b.weekdays || []).every(d => Number.isInteger(d) && d >= 1 && d <= 5);
    if (!Array.isArray(list) || list.length > 10 || !list.every(fine) || new Set(list.map(b => b.id)).size !== list.length) return { ok: false, why: 'bad bell schedules' };
    sched.bellSchedules = list.map(b => ({
      id: b.id, name: b.name.trim(),
      words: [...new Set((b.words || []).map(w => w.trim().toLowerCase()))],
      weekdays: [...new Set(b.weekdays || [])].sort(),
    }));
  }
  if ('extras' in choices) {
    const list = choices.extras;
    const fine = x => x && EXTRA_ID.test(x.id) && EXTRA_KINDS.includes(x.kind) && typeof x.name === 'string' && x.name.trim() && x.name.length <= 40;
    if (!Array.isArray(list) || list.length > 15 || !list.every(fine) || new Set(list.map(x => x.id)).size !== list.length) return { ok: false, why: 'bad breaks' };
    sched.extras = list.map(x => ({ id: x.id, kind: x.kind, name: x.name.trim() }));
  }
  const scheduleIds = [...BUILT_IN, ...sched.bellSchedules.map(b => b.id)];
  if ('bells' in choices) {
    // Replaces them all: { row: { schedule: { start, end } } }, start before
    // end. The old shape, { period: { start, end } }, is still taken as
    // Regular (a computer following this one may be on an older version).
    const bells = choices.bells;
    if (!bells || typeof bells !== 'object' || Array.isArray(bells)) return { ok: false, why: 'bad bell times' };
    const out = {};
    for (const [row, byRow] of Object.entries(bellsByRow(bells))) {
      const n = Number(row);
      const isPeriod = Number.isInteger(n) && n >= 0 && n <= 20 && String(n) === row;
      if (!isPeriod && !EXTRA_ID.test(row)) return { ok: false, why: 'bad period for bell times' };
      const name = isPeriod ? `period ${n}` : row;
      for (const [id, b] of Object.entries(byRow)) {
        if (!scheduleIds.includes(id)) return { ok: false, why: `${name}: no bell schedule "${id}"` };
        if (!b || !validTime(b.start) || !validTime(b.end)) return { ok: false, why: `${name}: times are HH:MM` };
        if (b.start >= b.end) return { ok: false, why: `${name}: it has to start before it ends` };
        (out[row] ||= {})[id] = { start: b.start, end: b.end };
      }
    }
    sched.bells = out;
  }
  if ('bellDays' in choices) {
    const days = choices.bellDays;
    if (!days || typeof days !== 'object' || Array.isArray(days) || Object.keys(days).length > 400) return { ok: false, why: 'bad bell schedule days' };
    for (const [date, id] of Object.entries(days)) {
      if (!validDate(date) || !scheduleIds.includes(id)) return { ok: false, why: 'bad bell schedule days' };
    }
    sched.bellDays = { ...days };
  }
  // A bell schedule or a break that's gone takes its times and days with it.
  const extraIds = sched.extras.map(x => x.id);
  for (const row of Object.keys(sched.bells)) {
    if (EXTRA_ID.test(row) && !extraIds.includes(row)) { delete sched.bells[row]; continue; }
    for (const id of Object.keys(sched.bells[row])) if (!scheduleIds.includes(id)) delete sched.bells[row][id];
    if (!Object.keys(sched.bells[row]).length) delete sched.bells[row];
  }
  for (const [date, id] of Object.entries(sched.bellDays)) if (!scheduleIds.includes(id)) delete sched.bellDays[date];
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

/**
 * Which bell schedule a date runs on: { id, name, why }. `name` is the
 * user's, null for the two built in (the page and the API say those in the
 * user's language). Strongest first:
 *   'set'       set for that date by hand (Settings → Schedule)
 *   'calendar'  a title on the school calendar that day has one of a bell
 *               schedule's words ("Minimum Day - Assembly" → "assembly"),
 *               first in the list wins
 *   'weekday'   a bell schedule for that weekday (a late start every
 *               Wednesday)
 *   'minimumDay' the school calendar marks a minimum day
 *   null        Regular
 */
function bellScheduleOn(date, sched = readSchedule(), cal = calendar.readCalendar()) {
  const d = asDate(date), key = dayKey(d);
  const list = sched.bellSchedules || [];
  const pick = (id, why) => {
    const own = list.find(b => b.id === id);
    return { id, name: own ? own.name : null, why };
  };
  const set = (sched.bellDays || {})[key];
  if (set && (BUILT_IN.includes(set) || list.some(b => b.id === set))) return pick(set, 'set');
  const texts = calendar.dayTexts(key, cal).map(t => t.toLowerCase());
  const byWord = list.find(b => (b.words || []).some(w => texts.some(t => t.includes(w))));
  if (byWord) return pick(byWord.id, 'calendar');
  const byWeekday = list.find(b => (b.weekdays || []).includes(d.getDay()));
  if (byWeekday) return pick(byWeekday.id, 'weekday');
  if (calendar.dayInfo(key, cal).kind === 'minimumDay') return pick('minimum', 'minimumDay');
  return pick('regular', null);
}

/** Does this bell schedule have any times typed in? */
function hasTimes(id, sched) {
  return Object.values(sched.bells || {}).some(byRow => byRow && byRow[id]);
}

/** One day for the page and the API. Classes get their times from the
 *  day's bell schedule; `blocks` is every row with times that day, classes
 *  and breaks, in order. */
function dayView(date, sched, cal) {
  const type = dayType(date, sched, cal);
  const bell = bellScheduleOn(date, sched, cal);
  const timesOf = row => ((sched.bells || {})[row] || {})[bell.id] || null;
  const classes = classesOn(date, sched, cal).map(c => {
    const t = c.period !== null && c.period !== undefined && timesOf(String(c.period));
    return { class: c.class, period: c.period, ...(t ? { start: t.start, end: t.end } : {}) };
  });
  const blocks = [
    ...classes.filter(c => c.start).map(c => ({ kind: 'class', ...c })),
    ...(sched.extras || []).map(x => ({ x, t: timesOf(x.id) })).filter(e => e.t)
      .map(({ x, t }) => ({ kind: x.kind, name: x.name, start: t.start, end: t.end })),
  ].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return {
    date: dayKey(asDate(date)),
    schoolDay: isSchoolDay(asDate(date), cal),
    day: type ? type.day : null,
    flipped: type ? type.flipped : false,
    bellSchedule: { ...bell, times: hasTimes(bell.id, sched) },
    classes,
    blocks,
  };
}

/** School days from tomorrow through `days` ahead that aren't on Regular:
 *  [{ date, id, name, why }], for the page to show what's coming. Ones a
 *  weekly schedule gives aren't listed: every Wednesday would fill it, and
 *  that schedule's own tab says which day it is. */
function bellScheduleUpcoming(now = new Date(), days = 60, sched = readSchedule(), cal = calendar.readCalendar()) {
  const out = [];
  for (let i = 1; i <= days; i++) {
    const d = addDays(asDate(now), i);
    if (!isSchoolDay(d, cal)) continue;
    const bell = bellScheduleOn(d, sched, cal);
    if (bell.why === 'weekday') continue;
    if (bell.id !== 'regular' || bell.why === 'set') out.push({ date: dayKey(d), ...bell });
  }
  return out;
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
  return {
    saved, days: dayTypes(addDays(now, -200), addDays(now, 400), sched, cal), view: scheduleView(now, sched, cal),
    bellUpcoming: bellScheduleUpcoming(now, 60, sched, cal),
  };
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
  FILE, TYPES, BUILT_IN, EXTRA_KINDS, readSchedule, bellScheduleOn, bellScheduleUpcoming, saveSchedule, periodFromName, dayTypes, dayType, classesOn, previousSchoolDay,
  headsUps, dueNotifications, markNotified, dismissHeadsUp, scheduleView, schedulePayload, nextMeetings,
};
