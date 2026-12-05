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
//     aiUndo: { at, before: { bellSchedules, extras, bells } }   what the
//            bell times were before the AI pane changed them (setBellsFromAi),
//            until the user undoes or keeps it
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
  if ('aiUndo' in choices) {
    // Settings → Schedule's answer to the AI having changed the bell times:
    // 'undo' puts them back, 'keep' just forgets the old ones.
    if (!['undo', 'keep'].includes(choices.aiUndo)) return { ok: false, why: 'undo or keep' };
    const was = sched.aiUndo && sched.aiUndo.before;
    if (choices.aiUndo === 'undo' && was) Object.assign(sched, { bellSchedules: was.bellSchedules, extras: was.extras, bells: was.bells });
    delete sched.aiUndo;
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
  if ('bellSchedules' in choices) calendar.forgetSpecials(sched.bellSchedules.map(b => b.id));
  writeSchedule(sched);
  return { ok: true };
}

// ── The AI pane filling in bell times (set_bell_schedule, 47-ai-tools.js) ──

// Changes within this long of each other undo together: one answer often
// fills in several schedules, one call each.
const AI_UNDO_JOIN_MS = 10 * 60000;

/**
 * "8:05", "08:05", "8.05", "8:05 AM", "1:05 pm", "13:05" → "HH:MM", or null.
 * Without AM or PM, 1:00 to 6:59 is taken as the afternoon: bell schedules
 * often leave it out, and no school day starts at 1 in the morning.
 */
function schoolTime(text) {
  const m = /^\s*(\d{1,2})\s*[:.]\s*(\d{2})\s*([ap])?\.?\s*(m\.?)?\s*$/i.exec(String(text || ''));
  if (!m) return null;
  let h = Number(m[1]); const min = Number(m[2]);
  if (min > 59 || h > 23) return null;
  const half = m[3] && m[3].toLowerCase();
  if (half) {
    if (h < 1 || h > 12) return null;
    if (half === 'p' && h < 12) h += 12;
    if (half === 'a' && h === 12) h = 0;
  } else if (h >= 1 && h <= 6) h += 12;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Which bell schedule a name means: 'regular', 'minimum', a saved one's id,
 *  or null (a new one). */
function scheduleByName(name, sched) {
  const n = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (['regular', 'normal', 'regular day', 'normal day', 'regular schedule', 'normal schedule'].includes(n)) return 'regular';
  if (['minimum', 'minimum day', 'min day', 'minimum day schedule', 'minimum schedule'].includes(n)) return 'minimum';
  const own = (sched.bellSchedules || []).find(b => b.name.toLowerCase() === n);
  return own ? own.id : null;
}

const TIME = '(\\d{1,2}\\s*[:.]\\s*\\d{2}\\s*(?:[ap]\\.?\\s*m?\\.?)?)';
const RANGE = new RegExp(`${TIME}\\s*(?:-|–|—|to)\\s*${TIME}`, 'gi');

/**
 * One row as a line of the schedule, the way small models copy it:
 * "Period 1 8:00 - 8:52", "P3: 10:06–10:58", "1st period 8:00 to 8:52",
 * "Lunch 11:56 - 12:31". → { name, start, end } (the name says the period,
 * see setBellsFromAi), or { error }.
 */
function rowFromLine(line) {
  const text = String(line || '').trim();
  const ranges = [...text.matchAll(RANGE)];
  if (!ranges.length) return { error: `"${text.slice(0, 60)}": no start and end time in it` };
  if (ranges.length > 1) return { error: `"${text.slice(0, 60)}": more than one time in it (one row per line, only this schedule's times)` };
  const m = ranges[0];
  let name = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/[:|,\-–—]+\s*$/, '').replace(/^\s*[:|,\-–—]+/, '').trim();
  const nth = /^(\d{1,2})(?:st|nd|rd|th)?\s*(?:period)?$/i.exec(name);
  if (nth) name = 'Period ' + nth[1];
  return { name, start: m[1], end: m[2] };
}

const nextId = (prefix, list) => prefix + (list.reduce((m, x) => Math.max(m, parseInt(String(x.id).slice(1), 10) || 0), 0) + 1);
// Brunch is the morning break at many schools, not lunch.
const extraKind = name => (/break|snack|recess|nutrition|brunch/i.test(name) ? 'break' : /lunch/i.test(name) ? 'lunch' : 'other');

/**
 * The bell times one schedule as the AI read them (from a PDF, usually):
 *   { schedule: 'Regular' | 'Minimum day' | another name (made if new),
 *     words?, weekdays?, rows: [{ period?, name?, kind?, start, end }],
 *     replace? (default true: rows left out don't happen on it) }
 * A row is a period (a number, or a name like "Period 3") or a break,
 * lunch or other row by name (made if new). Rows that don't check out are
 * skipped and said so; the rest is saved. The first change in a while keeps
 * what was there before, for Settings → Schedule's Undo.
 */
function setBellsFromAi(args = {}, now = new Date()) {
  const sched = readSchedule();
  const warnings = [];
  const rows = Array.isArray(args.rows) ? args.rows.slice(0, 40) : [];
  if (!String(args.schedule || '').trim()) return { error: 'Say which schedule: "Regular", "Minimum day", or a name for another one.' };
  if (!rows.length) return { error: 'No rows: give each period (and break or lunch) with its start and end.' };

  const own = [...(sched.bellSchedules || [])];
  let id = scheduleByName(args.schedule, sched);
  if (!id) {
    if (own.length >= 10) return { error: 'There are already 10 schedules of the school\'s own; use one of their names.' };
    id = nextId('s', own);
    own.push({ id, name: String(args.schedule).trim().slice(0, 40), words: [], weekdays: [] });
  }
  const mine = own.find(b => b.id === id);
  if (mine) {
    if (Array.isArray(args.words)) mine.words = args.words.map(w => String(w).trim().slice(0, 40)).filter(Boolean).slice(0, 10);
    if (Array.isArray(args.weekdays)) mine.weekdays = args.weekdays.map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 5);
  }

  const extras = [...(sched.extras || [])];
  const bells = JSON.parse(JSON.stringify(sched.bells || {}));
  if (args.replace !== false) for (const row of Object.keys(bells)) delete bells[row][id];
  let saved = 0;
  const periods = new Set();
  for (let r of rows) {
    if (typeof r === 'string') {
      r = rowFromLine(r);
      if (r.error) { warnings.push(r.error); continue; }
    }
    const start = schoolTime(r && r.start), end = schoolTime(r && r.end);
    const label = r && (r.name || (r.period !== undefined ? `period ${r.period}` : '?'));
    if (!start || !end) { warnings.push(`${label}: times not understood ("${r && r.start}", "${r && r.end}")`); continue; }
    if (start >= end) { warnings.push(`${label}: starts after it ends (${start}–${end})`); continue; }
    // Small models make up their own field names: "label" or "row" for the name.
    const rowName = String(r.name || r.label || r.row || '').trim();
    let period = r.period !== undefined && r.period !== null && r.period !== '' && Number.isInteger(Number(r.period)) ? Number(r.period) : null;
    if (period === null) { const m = /^\s*(?:period|per\.?|pd\.?|p)\s*(\d{1,2})\s*$/i.exec(rowName) || /^\s*(\d{1,2})(?:st|nd|rd|th)?\s*(?:period)?\s*$/i.exec(rowName); if (m) period = Number(m[1]); }
    let key;
    if (period !== null) {
      if (period < 0 || period > 20) { warnings.push(`period ${period}: periods go from 0 to 20`); continue; }
      key = String(period);
      periods.add(key);
    } else {
      const name = rowName.slice(0, 40);
      if (!name) { warnings.push(`the row ${start}–${end} has neither "period" nor "name", so it was skipped`); continue; }
      let x = extras.find(e => e.name.toLowerCase() === name.toLowerCase());
      if (!x) {
        if (extras.length >= 15) { warnings.push(`${name}: there are already 15 breaks and other rows`); continue; }
        x = { id: nextId('x', extras), kind: EXTRA_KINDS.includes(r.kind) ? r.kind : extraKind(name), name };
        extras.push(x);
      }
      key = x.id;
    }
    (bells[key] ||= {})[id] = { start, end };
    saved++;
  }
  for (const row of Object.keys(bells)) if (!Object.keys(bells[row]).length) delete bells[row];
  if (!saved) {
    return { error: 'Nothing saved: ' + warnings.slice(0, 5).join('; ') + (warnings.length > 5 ? '; …' : '') +
      '. Call set_bell_schedule again with each row as its line from the schedule, like "Period 1 8:00 - 8:52" and "Lunch 11:56 - 12:31".' };
  }

  const onList = new Set((sched.classes || []).map(c => c.period).filter(p => p !== null && p !== undefined).map(String));
  const missing = [...periods].filter(p => !onList.has(p));
  if (missing.length && onList.size) warnings.push(`period ${missing.join(', ')} isn't on the student's class list (saved anyway)`);

  const before = { bellSchedules: sched.bellSchedules || [], extras: sched.extras || [], bells: sched.bells || {} };
  const keepOld = sched.aiUndo && now - new Date(sched.aiUndo.at) < AI_UNDO_JOIN_MS;
  const result = saveSchedule({ bellSchedules: own, extras, bells });
  if (!result.ok) return { error: result.why };
  const after = readSchedule();
  after.aiUndo = keepOld ? { ...sched.aiUndo, at: now.toISOString() } : { at: now.toISOString(), before };
  writeSchedule(after);
  return { saved: `${saved} row${saved === 1 ? '' : 's'} on ${mine ? mine.name : id === 'minimum' ? 'Minimum day' : 'Regular'}`, ...(warnings.length ? { warnings } : {}) };
}

/** The bell schedules as the AI pane sees them (get_bell_schedules). */
function bellsForAi(sched = readSchedule()) {
  const name = id => (id === 'regular' ? 'Regular' : id === 'minimum' ? 'Minimum day' : ((sched.bellSchedules || []).find(b => b.id === id) || {}).name);
  const rowOf = key => {
    const x = (sched.extras || []).find(e => e.id === key);
    return x ? { name: x.name, kind: x.kind } : { period: Number(key) };
  };
  const schedules = [...BUILT_IN, ...(sched.bellSchedules || []).map(b => b.id)].map(id => {
    const own = (sched.bellSchedules || []).find(b => b.id === id);
    const rows = Object.entries(sched.bells || {}).filter(([, v]) => v[id]).map(([k, v]) => ({ ...rowOf(k), start: v[id].start, end: v[id].end }))
      .sort((a, b) => (a.start < b.start ? -1 : 1));
    return { name: name(id), ...(own ? { words: own.words, weekdays: own.weekdays } : { builtIn: id === 'regular' ? 'every normal school day' : 'days the school calendar marks as minimum days' }), rows };
  });
  return {
    classes: (sched.classes || []).map(c => ({ period: c.period, class: c.class, days: c.days })),
    schedules,
    note: (sched.classes || []).length ? undefined : 'The student has no classes on their schedule yet (Settings → Schedule): times can still be saved by period.',
  };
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
 *   'special'   the school calendar makes it a special day on that bell
 *               schedule (a mark or a kind of event set to it, or the day
 *               changed to it by hand, 33-school-calendar.js)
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
  const info = calendar.dayInfo(key, cal);
  if (info.special && list.some(b => b.id === info.special)) return pick(info.special, 'special');
  const texts = calendar.dayTexts(key, cal).map(t => t.toLowerCase());
  const byWord = list.find(b => (b.words || []).some(w => texts.some(t => t.includes(w))));
  if (byWord) return pick(byWord.id, 'calendar');
  const byWeekday = list.find(b => (b.weekdays || []).includes(d.getDay()));
  if (byWeekday) return pick(byWeekday.id, 'weekday');
  if (info.kind === 'minimumDay') return pick('minimum', 'minimumDay');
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
  const { notified, dismissed, aiUndo, ...saved } = sched;
  // Only when the AI changed the bell times, not what they were.
  if (aiUndo) saved.aiChanged = aiUndo.at;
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
  FILE, TYPES, BUILT_IN, EXTRA_KINDS, readSchedule, schoolTime, rowFromLine, setBellsFromAi, bellsForAi, bellScheduleOn, bellScheduleUpcoming, saveSchedule, periodFromName, dayTypes, dayType, classesOn, previousSchoolDay,
  headsUps, dueNotifications, markNotified, dismissHeadsUp, scheduleView, schedulePayload, nextMeetings,
};
