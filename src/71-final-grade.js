/**
 * "What do I need on the final?": the arithmetic, as pure functions. No
 * files, no settings, no page (that's 72-final-calculator.js).
 *
 * finalNeed() is also copied into the page as it is (its source text goes in
 * the page's script), so the answer changes as the student types. So it must
 * not use anything outside itself, and it's written in the page's plain
 * JavaScript.
 *
 * ── The idea ──
 *
 * With everything else fixed, the class grade is a straight line in the
 * final's score: some grade with a 0, some grade with a 100%. Work out both
 * ends and the score needed is where the line crosses the target. The three
 * ways a class can count differ only in how a grade is worked out:
 *
 *   cat     weighted categories: each one's points, times its weight. A
 *           category with nothing graded has its weight spread over the
 *           others, until the final lands in it and takes its weight back.
 *   points  every point counts the same.
 *   worth   the final is a plain share of the grade ("20% of the grade"),
 *           and today's grade is the rest.
 *
 * ── Weights that don't add up to 100 ──
 *
 * Weights count as shares of whatever they add up to. Canvas differs above
 * 100 (lib/grade_calculator.rb, calculate_total_from_group_scores, read
 * 2026-12): it scales weights up when the graded categories come to less
 * than 100%, but doesn't scale them down when they come to more. That's how
 * a teacher makes an extra credit category. capAt100 is that rule.
 */

/** The plain scale ClassDash guesses letters on (gradeLetter in 08-page.js):
 *  never a + or −, since schools split those differently. */
const LETTERS = [['A', 90], ['B', 80], ['C', 70], ['D', 60]];
const letterFor = percent => (LETTERS.find(([, from]) => percent >= from) || ['F'])[0];

/**
 * What the final has to be. q:
 *   {mode: 'cat', cats: [{name, weight, earned, possible}], cat: index or
 *    'new', weight (a new category's), points, capAt100, target}
 *   {mode: 'points', earned, possible, points, target}
 *   {mode: 'worth', now, worth, target}
 * Percents are 0 to 100 (or more); anything not known is null.
 *
 * Answers {ok: false, missing: [{what, name?}]} while a number it needs isn't
 * there: it never fills one in. Otherwise {ok: true, kind, need, needPoints,
 * now, at0, at100, weights, waiting}:
 *   kind      'need', 'already' (even with a 0), 'out' (even with 100%), or
 *             'none' (the final doesn't change the grade)
 *   need      the percent, exact; needPoints the same in points, or null
 *   now       today's grade by these numbers, or null
 *   weights   what all the weights add up to (cat), null if one's unknown
 *   waiting   the names of other categories with nothing graded yet (cat)
 */
function finalNeed(q) {
  var missing = [];
  function known(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }
  function want(good, what, name) { if (!good) missing.push(name === undefined ? { what: what } : { what: what, name: name }); }
  var grade, now = null, weights = null, waiting = [], points = known(q.points) && q.points > 0 ? q.points : null;

  if (q.mode === 'cat') {
    var cats = (q.cats || []).map(function (c, i) {
      return { name: c.name, weight: c.weight, earned: c.earned, possible: c.possible, mine: i === q.cat };
    });
    if (q.cat === 'new') cats.push({ name: null, weight: q.weight, earned: 0, possible: 0, mine: true });
    var mine = cats.filter(function (c) { return c.mine; })[0];
    want(!!mine, 'cat');
    cats.forEach(function (c) {
      if (c.name !== null) { want(known(c.earned), 'earned', c.name); want(known(c.possible), 'possible', c.name); }
      // A category nothing is graded in doesn't count yet, so its weight
      // isn't needed for an answer.
      if (c.possible > 0 || c.mine) { if (c.name === null) want(known(c.weight), 'weight'); else want(known(c.weight), 'weight', c.name); }
      else waiting.push(c.name);
    });
    // In a category of its own the final is the whole category, whatever
    // it's out of. Beside other work, its points decide how much it moves.
    if (mine && (mine.possible > 0 || mine.earned > 0)) want(points !== null, 'points');
    if (cats.every(function (c) { return known(c.weight); })) weights = cats.reduce(function (n, c) { return n + c.weight; }, 0);
    // x: the final's score as a fraction, or null to leave the final out.
    grade = function (x) {
      var sum = 0, total = 0;
      cats.forEach(function (c) {
        var F = c.mine && x !== null ? (points === null ? 1 : points) : 0;
        var possible = c.possible + F;
        if (!(possible > 0)) return;
        sum += c.weight * (c.earned + (F ? x * F : 0)) / possible;
        total += c.weight;
      });
      if (!(total > 0)) return null;
      return sum / (q.capAt100 && total > 100 ? 100 : total) * 100;
    };
  } else if (q.mode === 'points') {
    want(known(q.earned), 'earned'); want(known(q.possible), 'possible'); want(points !== null, 'points');
    grade = function (x) {
      var possible = q.possible + (x === null ? 0 : points);
      return possible > 0 ? (q.earned + (x === null ? 0 : x * points)) / possible * 100 : null;
    };
  } else {
    want(known(q.worth) && q.worth > 0 && q.worth <= 100, 'worth');
    // Worth all of it: today's grade doesn't matter.
    want(q.worth === 100 || known(q.now), 'now');
    grade = function (x) {
      if (x === null) return known(q.now) ? q.now : null;
      return (q.worth === 100 ? 0 : q.now * (1 - q.worth / 100)) + x * q.worth;
    };
  }
  want(known(q.target) && q.target > 0, 'target');
  if (missing.length) return { ok: false, missing: missing };

  now = grade(null);
  var at0 = grade(0), at100 = grade(1);
  // No weight anywhere: there's no grade to work out.
  if (at0 === null || at100 === null) return { ok: false, missing: [{ what: 'weights' }] };
  // A hair of slack, so 0.1 + 0.2 arithmetic can't turn an exact hit into a miss.
  var slack = 1e-9, slope = at100 - at0, kind, need = null;
  if (at0 >= q.target - slack) kind = slope < slack ? 'none' : 'already';
  else if (slope < slack) kind = 'none';
  else {
    need = (q.target - at0) / slope * 100;
    kind = need > 100 + 1e-6 ? 'out' : 'need';
  }
  return { ok: true, kind: kind, need: need, needPoints: need !== null && points !== null ? need / 100 * points : null,
    now: now, at0: at0, at100: at100, reached: at0 >= q.target - slack, weights: weights, waiting: waiting };
}

/** A score needed, rounded up, so getting exactly what's shown is enough. */
function roundUp(n, digits) { var k = Math.pow(10, digits); return Math.ceil(n * k - 1e-6) / k; }
/** A grade reached, rounded down: 89.996 isn't shown as a 90. */
function roundDown(n, digits) { var k = Math.pow(10, digits); return Math.floor(n * k + 1e-6) / k; }

/** Close enough to be the same grade, one of the two being rounded. */
const SAME = 0.15;
const isNumber = n => typeof n === 'number' && isFinite(n);
const scored = a => a.score !== null && a.score !== undefined;
const counts = a => !a.excused && !a.omitted;

/** A class's points by category, before any weight is known: the same math
 *  as estimateGrade (40-grades.js), without drop rules, which Q's reports
 *  already apply (dropped work is omitted). */
function categoriesFrom(assignments, weights) {
  const out = new Map();
  for (const a of assignments) {
    if (!a.category || !counts(a)) continue;
    if (!out.has(a.category)) out.set(a.category, { name: a.category, weight: isNumber(weights[a.category]) ? weights[a.category] : null, earned: 0, possible: 0 });
    if (!scored(a)) continue;
    const c = out.get(a.category);
    c.earned += isNumber(a.points) ? a.points : a.score;
    c.possible += a.extraCredit ? 0 : a.possible || 0;
  }
  const two = n => Math.round(n * 100) / 100;
  return [...out.values()].map(c => ({ ...c, earned: two(c.earned), possible: two(c.possible) }));
}

/**
 * What's known about a class (one from centerData, 41-grades-center.js) for
 * the calculator to start from; null for each thing that isn't. `also`: the
 * same class in the other places it's linked to, for their upcoming work.
 *
 * A class with a grade being guessed (70-grade-game.js) gives its name and
 * nothing else: today's grade, or a changed category, would give away the
 * score it's hiding.
 */
function classData(c, also = []) {
  const head = { name: c.class, source: c.source };
  if (c.guessing || [...c.assignments, ...also.flatMap(x => x.assignments || [])].some(a => a.guessing)) return { ...head, guessing: true };
  const official = isNumber(c.percent) ? c.percent : null;
  const est = c.source === 'canvas' ? c.estimate : null;
  const typed = c.typedWeights || {};
  let cats = [], points = null, mode;
  if (est) {
    // Canvas: its categories, after its drop rules, with the teacher's weights.
    if (est.weighted) cats = est.groups.map(g => ({ name: g.name || '?', weight: g.weight, earned: g.earned, possible: g.possible }));
    else points = { earned: est.groups.reduce((n, g) => n + g.earned, 0), possible: est.groups.reduce((n, g) => n + g.possible, 0) };
    mode = est.weighted ? 'cat' : 'points';
  } else {
    cats = categoriesFrom(c.assignments, typed);
    // Points added up are the grade only where they land on it: Q shows two
    // weeks of work without a progress report, and may weight categories.
    const sums = [c.report, c.totals].filter(x => x && isNumber(x.earned) && x.possible > 0);
    const fit = c.source === 'classroom' || official === null ? null : sums.find(x => Math.abs(x.earned / x.possible * 100 - official) < SAME);
    if (fit) points = { earned: fit.earned, possible: fit.possible };
    // Classroom gives no grade of its own: its percent is these points.
    else if (c.source === 'classroom' && c.totals && c.totals.possible > 0) points = { earned: c.totals.earned, possible: c.totals.possible };
    mode = cats.some(x => x.weight !== null) ? 'cat' : points ? 'points' : cats.length ? 'cat' : 'worth';
  }
  // Ungraded work to pick the final from, this place's first: the others'
  // may be the same work under another name, and have other categories.
  const work = new Map();
  const add = (title, possible, category) => {
    const key = String(title || '').trim().toLowerCase();
    if (key && !work.has(key)) work.set(key, { title: String(title).trim(), possible: possible > 0 ? possible : null, category: category || null });
  };
  const open = a => !scored(a) && !a.scoreText && !a.missing && counts(a);
  for (const a of c.assignments) if (open(a)) add(a.title, a.possible, a.category);
  for (const x of also) for (const a of x.assignments || []) if (open(a)) add(a.title, a.possible, null);
  // Work already scored (or missing) here can still be on the to-do list.
  const done = new Set(c.assignments.filter(a => !open(a)).map(a => String(a.title || '').trim().toLowerCase()));
  for (const u of c.upcoming || []) if (!u.overdue && !done.has(String(u.title || '').trim().toLowerCase())) add(u.title, null, null);
  return {
    ...head, official, mode, cats, points,
    // Today's grade: the school's, or our estimate where the teacher hides it.
    now: official !== null ? official : c.estimate ? c.estimate.percent : null,
    capAt100: c.source === 'canvas',
    typed: c.source === 'q' && cats.some(x => x.weight !== null),
    missing: c.assignments.filter(a => a.missing && !scored(a) && counts(a)).length,
    work: [...work.values()].slice(0, 60),
  };
}

module.exports = { finalNeed, roundUp, roundDown, classData, letterFor, LETTERS, SAME };
