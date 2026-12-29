/**
 * Past semesters: Q's classes from terms that are over.
 *
 * Q only lists the classes of the term it's in, and grades.json is replaced
 * by every read. So when a semester ended, its classes, their assignments
 * and their final grades were gone the first time Q listed the next one's.
 * keep() runs just before that (readAndSave in 40-grades.js) and puts what
 * would be lost in past-grades.json, as Q's page and progress report had it:
 *
 *   { classes: [{ ...the class as in grades.json, shown, weights, points,
 *                 savedAt, closed }], notMoved: [Q class name] }
 *
 *   shown    the name it had in ClassDash (its link's, when it was linked)
 *   weights  the category weights typed in for it, for its estimate
 *   points   its grade history (45-grade-history.js), for its graph
 *   closed   the same class is in a later term now, with a graph of its own
 *
 * A term is told apart by the progress report's dates; without a report, by
 * the name Q gives the grade ("Current 1st Semester Grade").
 *
 * A class that goes on under the same name starts a new graph with its new
 * term (startGraphs), so a final grade turning into the first quiz's isn't
 * drawn, or notified about, as a change. One that comes back under the next
 * number ("Made-up English 1", then "Made-up English 2") gets its link
 * offered (suggestions), never moved without a yes: a wrong guess would put
 * two classes together.
 */
const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');

const FILE = path.join(PROJECT_ROOT, 'past-grades.json');

function read() {
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch { return { classes: [], notMoved: [] }; }
  // A file that's there but can't be read stops keep(), and with it the read
  // that would have replaced the grades: better than writing over it.
  const x = JSON.parse(text);
  return { classes: Array.isArray(x.classes) ? x.classes : [], notMoved: Array.isArray(x.notMoved) ? x.notMoved : [] };
}
function readOrNone() { try { return read(); } catch { return { classes: [], notMoved: [] }; } }
function write(data) {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

const dayOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const endOf = c => (c.report && c.report.to) || null;
/** The term's name: "1st Semester", from the report or Q's own label. */
const termOf = c => (c.report && c.report.term) || String(c.term || '').replace(/^\s*current\s+/i, '').replace(/\s+grade\s*$/i, '').trim();
const over = (c, today) => !!endOf(c) && endOf(c) < today;
/** One class in one term. */
const keyOf = c => `${c.class}|${termOf(c)}|${(c.report && c.report.from) || ''}`;
/** The same class in the same term, whether or not both have a report. */
const sameTerm = (a, b) => a.class === b.class && !!termOf(a) && termOf(a) === termOf(b) && (!endOf(a) || !endOf(b) || endOf(a) === endOf(b));

/** Whether `b` is the class in a later term than `a`. */
function isNewTerm(a, b, today) {
  if (endOf(a) && b.report && b.report.from) return b.report.from >= endOf(a);
  // One of them without its report: the school's quarters and semesters can
  // go by different names, so not before the known end of the first one.
  if (endOf(a) && today <= endOf(a)) return false;
  return !!termOf(a) && !!termOf(b) && termOf(a) !== termOf(b);
}

/** Whether every class with known dates is from a term that's over: what an
 *  empty list in Q means then is a break, not something wrong. */
function betweenTerms(classes, now = new Date()) {
  const dated = (classes || []).filter(endOf);
  return dated.length > 0 && dated.every(c => over(c, dayOf(now)));
}

const hasGrade = c => !!c.grade || (c.percent !== null && c.percent !== undefined);

/**
 * Before `next` replaces `saved` in grades.json: keeps the classes that
 * would be lost, or whose term is over. Throws when it can't save them, so
 * the caller keeps what it has.
 */
function keep(saved, next, now = new Date()) {
  const today = dayOf(now);
  const going = (saved || []).filter(c => {
    if (!c || !c.class || (!hasGrade(c) && !(c.assignments || []).length)) return false;
    const n = next.find(x => x.class === c.class);
    return !n || over(c, today) || isNewTerm(c, n, today);
  });
  if (!going.length) return 0;
  const data = read();
  const s = require('./19-settings.js').read();
  const { linkedName } = require('./29-class-links.js');
  const history = require('./45-grade-history.js').readHistory().series;
  let changed = 0;
  for (const c of going) {
    const at = data.classes.findIndex(x => keyOf(x) === keyOf(c));
    const old = at === -1 ? null : data.classes[at];
    // A read that came back without the grade doesn't replace one with it.
    if (old && hasGrade(old) && !hasGrade(c)) continue;
    const points = old && old.closed ? old.points : (history[`q:${c.class}`] || {}).points || [];
    const entry = {
      ...c, shown: linkedName(c.class), weights: (s.gradesWeights || {})[c.class] || null,
      points: old && (old.points || []).length > points.length ? old.points : points,
      savedAt: now.toISOString(), closed: !!(old && old.closed),
    };
    if (old && JSON.stringify({ ...old, savedAt: 0 }) === JSON.stringify({ ...entry, savedAt: 0 })) continue;
    if (old) data.classes[at] = entry; else data.classes.push(entry);
    changed++;
  }
  if (changed) write(data);
  return changed;
}

/** After the new classes are saved: a new graph for each one that was in an
 *  earlier term under the same name. Its old points are with the old term. */
function startGraphs(classes, now = new Date()) {
  const today = dayOf(now);
  const data = readOrNone();
  const fresh = [];
  for (const c of classes) {
    for (const old of data.classes) {
      if (old.class !== c.class || old.closed || !isNewTerm(old, c, today)) continue;
      old.closed = true;
      fresh.push(`q:${c.class}`);
    }
  }
  if (!fresh.length) return 0;
  require('./45-grade-history.js').startOver(fresh);
  write(data);
  return fresh.length;
}

/** The kept classes in gradesView's shape (40-grades.js), newest term first,
 *  without any still in grades.json. `raw`: with a grade to guess showing. */
function classes(s = require('./19-settings.js').read(), { raw = false } = {}) {
  if (s.gradesProvider !== 'q') return [];
  const q = require('./services/q/40-grades.js');
  const now = q.readGrades().classes || [];
  const list = readOrNone().classes.filter(c => !now.some(n => sameTerm(n, c))).map(c => ({
    source: 'q', period: c.period, class: c.shown || c.class, ...(c.shown && c.shown !== c.class ? { sourceClass: c.class } : {}),
    grade: c.grade || null, percent: typeof c.percent === 'number' ? c.percent : null, term: c.term || null,
    estimate: q.typedEstimate(c, c.weights || undefined),
    assignments: c.assignments || [], report: c.report || null, points: c.points || [], past: termOf(c) || null, savedAt: c.savedAt,
  }));
  const shown = raw ? list : list.map(c => require('./70-grade-game.js').cover([c], s)[0]);
  const when = c => (c.report && c.report.to) || String(c.savedAt || '').slice(0, 10);
  return shown.sort((a, b) => when(b).localeCompare(when(a)) || String(a.period || '').localeCompare(String(b.period || ''), undefined, { numeric: true }));
}

/** classes() by term: [{ term, from, to, classes }]. */
function terms(s, options) {
  const out = [];
  for (const c of classes(s, options)) {
    const r = c.report || {};
    let g = out.find(x => x.term === c.past && (x.to === (r.to || null) || !r.to || !x.to));
    if (!g) out.push(g = { term: c.past, from: null, to: null, classes: [] });
    g.from = g.from || r.from || null;
    g.to = g.to || r.to || null;
    g.classes.push(c);
  }
  return out;
}

// ── Moving a link to the next semester's class ──

/** A class's name without what numbers its half of the year: a last single
 *  digit or A/B, also stuck to the word before it ("Made-up GeoA"). */
const stem = name => String(name).replace(/\s+/g, ' ').trim()
  .replace(/[\s\-–]+(?:s(?:em(?:ester)?)?\s*)?(?:\d|[AB]|I{1,2})$/i, '').replace(/([a-z])[AB]$/, '$1').toLowerCase();

/** [{ from, to, link }]: a class of a past term in a link, and the new one
 *  that looks like its next part. Only when there's just one it could be. */
function suggestions(s = require('./19-settings.js').read()) {
  if (s.gradesProvider !== 'q' || !(s.classLinks || []).length) return [];
  const data = readOrNone();
  if (!data.classes.length) return [];
  const live = (require('./services/q/40-grades.js').readGrades().classes || []).map(c => c.class);
  const linked = new Set(s.classLinks.flatMap(l => l.classes));
  const past = new Set(data.classes.map(c => c.class));
  const old = s.classLinks.flatMap(l => l.classes.filter(c => past.has(c) && !live.includes(c)).map(from => ({ from, link: l.name })));
  const fresh = live.filter(c => !linked.has(c) && !past.has(c));
  const out = [];
  for (const to of fresh) {
    if (data.notMoved.includes(to)) continue;
    const from = old.filter(o => stem(o.from) === stem(to));
    if (from.length !== 1 || fresh.filter(c => stem(c) === stem(to)).length !== 1) continue;
    out.push({ from: from[0].from, to, link: from[0].link });
  }
  return out;
}

/** The answer to a suggestion: { to, yes }. Only ever one that's offered. */
function answer({ to, yes } = {}) {
  const settings = require('./19-settings.js');
  const s = settings.read();
  const found = suggestions(s).find(x => x.to === to);
  if (!found) return { ok: false, why: 'not offered any more' };
  if (yes) return settings.write('classLinks', s.classLinks.map(l => ({ ...l, classes: l.classes.map(c => c === found.from ? to : c) })));
  const data = read();
  data.notMoved.push(to);
  write(data);
  return { ok: true };
}

module.exports = { FILE, keep, startGraphs, classes, terms, betweenTerms, isNewTerm, termOf, stem, suggestions, answer };
