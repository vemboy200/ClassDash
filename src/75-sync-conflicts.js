/**
 * What a follower did while cut off, against what happened on the master
 * meanwhile. Before this, everything waiting was simply done there on
 * reconnecting, over whatever had been changed there.
 *
 * Now each waiting action is written down with what it touched: how that was
 * here just before it (the master's, as last copied) and how it was after. On
 * reconnecting, the master's own files are read first:
 *   still as it was before      nobody touched it there, so it goes through
 *   already as it is after      done there too, or it got there after all and
 *                               only the answer was lost: nothing to do
 *   anything else               changed there too: the master's stays, and the
 *                               person is told here which change wasn't applied
 *
 * It's all on this side, with what a master has always answered (its copied
 * files and shared settings), so it works with an older one too.
 *
 * ── What counts as one item ──
 *
 * One reminder. One assignment's links. Whether one assignment is hidden, or not
 * urgent (two separate things, and adding the same one twice can't disagree;
 * only deleting it for good looks at both). One setting. And in the calendar and
 * the schedule, which are saved whole, one day, one mark, one class, one bell
 * time: only the ones changed here are put into the master's version.
 */
const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');

const REFUSED_FILE = path.join(PROJECT_ROOT, 'sync-refused.json');
const MAX_REFUSED = 30;

const MUTED = 'не-срочно.txt', HIDDEN = 'скрытые.txt', DELETED = 'deleted-assignments.txt';
const LINKS = 'assignment-links.json', REMINDERS = 'virtual-assignments.json';
const CALENDAR = 'school-calendar.json', SCHEDULE = 'school-schedule.json', ITEMS = 'last-collection.json';

const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = v => (Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])]))
    : v === undefined ? null : v);
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const plain = s => { try { return decodeURIComponent(String(s || '')); } catch { return String(s || ''); } };
const decode = arg => parse(Buffer.from(String(arg), 'base64url').toString('utf8'), null);
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const local = name => { try { return fs.readFileSync(path.join(PROJECT_ROOT, name), 'utf8'); } catch { return ''; } };

// ── One thing: a reminder, a link, a card's hiding ──

const inList = (text, id) => text.split('\n').some(line => line.trim() && plain(line.trim()) === plain(id));
const groupsWith = (text, ids) => (parse(text, []) || []).filter(g => g && Array.isArray(g.items) && g.items.some(i => ids.includes(i)))
  .map(g => [...g.items].sort()).sort();
const reminder = (text, id) => {
  const v = (parse(text, []) || []).find(x => x && x.id === id);
  return v ? { title: v.title, class: v.class || null, due: v.due || null, done: !!v.done, hidden: !!v.hidden } : null;
};
const reminderId = (action, arg) => (action === 'virtualCreate' || action === 'virtualEdit' ? (decode(arg) || {}).id : arg);

/** How an action's item is, given a way to read a copied file. */
const STATES = {
  quiet: { files: [MUTED], of: (read, id) => inList(read(MUTED), id) },
  hide: { files: [HIDDEN], of: (read, id) => inList(read(HIDDEN), id) },
  // Gone for good, so hiding it or putting it off there in the meantime counts.
  deleteAssignment: { files: [DELETED, HIDDEN, MUTED], of: (read, id) => (inList(read(DELETED), id) ? 'deleted' : [inList(read(HIDDEN), id), inList(read(MUTED), id)]) },
  linkAssignments: { files: [LINKS], of: (read, arg) => groupsWith(read(LINKS), String(arg || '').split(',').map(plain)) },
  virtual: { files: [REMINDERS], of: (read, id) => reminder(read(REMINDERS), id) },
  clearCalendar: { files: [CALENDAR], of: read => {
    const cal = parse(read(CALENDAR), {}) || {};
    const p = cal.pdf;
    return [p ? { at: p.importedAt, selected: p.selected, meanings: p.meanings, days: p.days } : null, cal.overrides || {}];
  } },
  setCalendarIcs: { files: [CALENDAR], of: read => ((parse(read(CALENDAR), {}) || {}).ics || {}).url || '' },
  aiUndo: { files: [SCHEDULE], of: read => { const s = parse(read(SCHEDULE), {}) || {}; return [(s.aiUndo || {}).at || null, s.bells || {}]; } },
};
function stateOf(action, arg) {
  if (action.startsWith('virtual')) return { ...STATES.virtual, arg: reminderId(action, arg) };
  if (action === 'saveSchedule' && 'aiUndo' in (decode(arg) || {})) return { ...STATES.aiUndo, arg };
  const kind = STATES[{ unquiet: 'quiet', unhide: 'hide', unlinkAssignment: 'linkAssignments' }[action] || action];
  return kind ? { ...kind, arg } : null;
}

// ── Things saved whole, taken apart ──
//
// {'<part>:<key>': value} for the calendar and the schedule. fields() says which
// parts a save sends, and build() puts a changed set back into what's sent.

const each = (part, map) => Object.entries(map || {}).map(([k, v]) => [`${part}:${k}`, v]);
const under = (parts, part) => Object.fromEntries(Object.entries(parts).filter(([k, v]) => k.startsWith(part + ':') && v !== undefined).map(([k, v]) => [k.slice(part.length + 1), v]));

const WHOLE = {
  saveCalendar: {
    file: CALENDAR,
    parts(cal) {
      const pdf = cal.pdf || {}, ics = cal.ics || {};
      return Object.fromEntries([...each('meanings', pdf.meanings), ...each('days', pdf.days), ...each('icsMeanings', ics.meanings), ...each('icsDays', ics.days),
        ...each('overrides', cal.overrides), ...(pdf.selected ? [['pages:', pdf.selected]] : [])]);
    },
    build(parts, changed) {
      const out = {};
      for (const key of changed) {
        const at = key.indexOf(':'), part = key.slice(0, at);
        if (part === 'pages') out.pages = parts[key];
        // Sent whole, the others only as far as they're given.
        else if (part === 'overrides') out.overrides = under(parts, 'overrides');
        else (out[part] ||= {})[key.slice(at + 1)] = parts[key] === undefined ? '' : parts[key];
      }
      return out;
    },
  },
  saveSchedule: {
    file: SCHEDULE,
    parts(s) {
      const bells = Object.entries(s.bells || {}).flatMap(([row, by]) => each(`bells:${row}`, by && typeof by.start === 'string' ? { regular: by } : by));
      const classes = {};
      for (const c of s.classes || []) (classes[c.class] ||= []).push(c);
      return Object.fromEntries([['type:', s.type || 'none'], ['ab:', { anchor: null, anchorDay: 'A', flipMode: 'day', ...s.ab }],
        ...(s.flips || []).map(d => [`flips:${d}`, true]), ...each('classes', classes), ...bells,
        ...(s.bellSchedules || []).map(b => [`bellSchedules:${b.id}`, b]), ...(s.extras || []).map(x => [`extras:${x.id}`, x]),
        ...each('bellDays', s.bellDays)]);
    },
    build(parts, changed) {
      const out = {};
      for (const part of new Set(changed.map(k => k.slice(0, k.indexOf(':'))))) {
        const now = under(parts, part);
        if (part === 'type' || part === 'ab') out[part] = parts[`${part}:`];
        else if (part === 'flips') out.flips = Object.keys(now);
        else if (part === 'classes') out.classes = Object.values(now).flat();
        else if (part === 'bellSchedules' || part === 'extras') out[part] = Object.values(now);
        else if (part === 'bellDays') out.bellDays = now;
        else if (part === 'bells') {
          out.bells = {};
          for (const [key, v] of Object.entries(now)) {
            const at = key.indexOf(':');
            (out.bells[key.slice(0, at)] ||= {})[key.slice(at + 1)] = v;
          }
        }
      }
      return out;
    },
  },
};

/** The parts a save set out to change: only those it sent, since saving can
 *  tidy up others by itself, and the master will too. */
function sentParts(action, arg) {
  const sent = Object.keys(decode(arg) || {});
  return key => sent.includes(key.slice(0, key.indexOf(':')));
}

// ── While cut off: writing down what an action touched ──

/** Before the action runs here. finish() goes with it, after. */
function begin(action, arg) {
  if (action === 'config') {
    const now = require('./19-settings.js').read();
    return { config: Object.fromEntries(Object.keys(decode(arg) || {}).map(key => [key, now[key]])) };
  }
  const state = stateOf(action, arg);
  if (state) return { was: state.of(local, state.arg), title: titleOf(action, arg) };
  if (WHOLE[action]) return { parts: WHOLE[action].parts(parse(local(WHOLE[action].file), {}) || {}) };
  return null;
}

/** What's kept in the queue beside the action, or null for one that can't
 *  conflict (reading the calendar's feed again, putting a heads-up away). */
function finish(started, action, arg) {
  if (!started) return null;
  if (started.config) {
    const after = decode(arg) || {};
    return { parts: Object.fromEntries(Object.keys(after).map(key => [key, [started.config[key], after[key]]])) };
  }
  if (started.parts) {
    const after = WHOLE[action].parts(parse(local(WHOLE[action].file), {}) || {});
    const mine = sentParts(action, arg);
    const keys = [...new Set([...Object.keys(started.parts), ...Object.keys(after)])].filter(k => mine(k) && !same(started.parts[k], after[k]));
    // null, since undefined isn't kept in a file.
    return { parts: Object.fromEntries(keys.map(k => [k, [started.parts[k] ?? null, after[k] ?? null]])) };
  }
  const state = stateOf(action, arg);
  // A feed's link is only saved here once it has been read, which is later.
  const now = action === 'setCalendarIcs' ? plain(arg).trim() : state.of(local, state.arg);
  return { was: started.was, now, title: started.title || titleOf(action, arg) };
}

/** What to call the item, from what this computer has. */
function titleOf(action, arg) {
  if (action.startsWith('virtual')) return (reminder(local(REMINDERS), reminderId(action, arg)) || {}).title || '';
  if (!['quiet', 'unquiet', 'hide', 'unhide', 'deleteAssignment', 'linkAssignments', 'unlinkAssignment'].includes(action)) return '';
  const ids = String(arg || '').split(',').map(plain);
  const items = parse(local(ITEMS), []) || [];
  return ids.map(id => (items.find(x => x && x.id === id) || {}).title).filter(Boolean).join(', ');
}

// ── Connected again ──

/**
 * What to do with one waiting action. `readFile(name)` and `readSettings()` ask
 * the master. Answers {arg, refused}: the argument to send (null for nothing),
 * and what the master changed too: [{action, title}] or [{action, part}].
 */
async function settle(entry, { readFile, readSettings }) {
  const { action, arg, touched } = entry;
  // Written down by an older version, or nothing to disagree about.
  if (!touched) return { arg, refused: [] };

  if (touched.parts) {
    const spec = WHOLE[action];
    const theirs = spec ? spec.parts(parse(await readFile(spec.file), {}) || {}) : await readSettings();
    const go = [], refused = [];
    for (const [key, [was, now]] of Object.entries(touched.parts)) {
      // An older master doesn't have this setting: it can say so itself.
      const known = spec || key in theirs;
      if (known && same(theirs[key], now)) continue;
      if (!known || same(theirs[key], was)) go.push(key);
      else refused.push({ action, part: key });
    }
    if (!go.length) return { arg: null, refused };
    if (!spec) return { arg: encode(Object.fromEntries(go.map(key => [key, touched.parts[key][1]]))), refused };
    const merged = { ...theirs };
    for (const key of go) { const now = touched.parts[key][1]; if (now === null) delete merged[key]; else merged[key] = now; }
    return { arg: encode(spec.build(merged, go)), refused };
  }

  const state = stateOf(action, arg);
  const files = {};
  for (const name of state.files) files[name] = await readFile(name);
  const theirs = state.of(name => files[name] || '', state.arg);
  if (same(theirs, touched.now)) return { arg: null, refused: [] };
  if (same(theirs, touched.was)) return { arg, refused: [] };
  return { arg: null, refused: [{ action, title: touched.title }] };
}

// ── Telling the person ──

function readRefused() {
  const list = parse(local('sync-refused.json'), []);
  return Array.isArray(list) ? list : [];
}

function noteRefused(items, now = Date.now()) {
  if (!items.length) return;
  const temp = `${REFUSED_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify([...readRefused(), ...items.map(x => ({ ...x, at: now }))].slice(-MAX_REFUSED), null, 2), { mode: 0o600 });
  fs.renameSync(temp, REFUSED_FILE);
}

function clearRefused() { try { fs.unlinkSync(REFUSED_FILE); } catch { /* none */ } }

/** One of them in words: 'Reminder "Bring calculator": edited'. */
function describeRefused(x) {
  const { t, locale } = require('./18-language.js');
  const day = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }); };
  if (x.action === 'config') return t('syncNotAppliedSetting', SETTING_WORDS[x.part] ? t(SETTING_WORDS[x.part]) : x.part);
  if (x.part) {
    const at = x.part.indexOf(':'), key = x.part.slice(at + 1);
    const detail = /^\d{4}-\d{2}-\d{2}$/.test(key) ? day(key) : x.part.startsWith('classes:') ? key : '';
    const where = t(x.action === 'saveCalendar' ? 'syncNotAppliedCalendar' : 'syncNotAppliedSchedule');
    return detail ? `${where}: ${detail}` : where;
  }
  const words = t('syncNotApplied_' + x.action);
  const what = words === 'syncNotApplied_' + x.action ? x.action : words;
  return (x.title ? `“${x.title}”: ${what}` : what) + (x.why ? ` (${x.why})` : '');
}

// The settings with a name on the page. Any other goes by its own.
const SETTING_WORDS = {
  exclusions: 'settingsExclusions', classLinks: 'settingsClassLinks', assignmentLinksSameClass: 'settingsAssignmentLinksSameClass',
  showEmptyClasses: 'settingsShowEmpty', hideInactiveClasses: 'settingsHideInactive', staleMonths: 'settingsStaleMonths',
  announcementPhotos: 'settingsAnnouncementPhotos', summaryHours: 'settingsHours', gradeAlerts: 'gradeAlerts',
  email: 'settingsEmail', account: 'settingsAccount', canvas: 'settingsCanvas', gradesAddress: 'gradesAddress',
  freshCheckAwakeMinutes: 'settingsFreshCheckAwake', freshCheckAsleepMinutes: 'settingsFreshCheckAsleep', freshCheckOnlyWhenCharging: 'settingsFreshCheckCharging',
  quietHours: 'settingsQuietHours', quietHoursStart: 'settingsQuietHoursStart', quietHoursEnd: 'settingsQuietHoursEnd',
  classroomPush: 'settingsClassroomPush',
};

module.exports = { REFUSED_FILE, WHOLE, begin, finish, settle, readRefused, noteRefused, clearRefused, describeRefused };
