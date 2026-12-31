/**
 * Guess my grade (Settings → Grades, off by default): a new grade on a big
 * assignment (a name or category with one of the words in gradeGameWords:
 * final, exam, midterm, test) is kept hidden until the student guesses it.
 * Like the "guessing my midterm grade" videos: they ask yes/no questions
 * about the percent ("is it above 70?", or the age jokes, "could I be
 * president at this age?" meaning 35 or more, or as a temperature in °F, "would I need
 * a jacket?"), then guess the number, then see it.
 *
 * ── What's new ──
 *
 * grade-game.json keeps every graded assignment it has seen (known), the
 * ones being guessed (pending, with the questions asked so far) and the
 * last guesses (done). The first time with the switch on, everything
 * already graded is known, so only grades from then on are hidden. Off
 * removes the file: everything shows, and switching it back on starts over.
 * Known keys are never pruned, so a check that read nothing (Canvas down)
 * can't make every old grade "new" the next time. Nor are pending ones: work
 * that a check misses, or that's ungraded for a while, is still hidden when
 * its grade is back. Its class stays hidden too, for up to a week: when Q's
 * progress report can't be read, only the last two weeks of work are listed, and
 * the class's grade has the test's score in it. A week, since the teacher may
 * have deleted it.
 *
 * ── What's hidden ──
 *
 * apply() runs inside gradesView (40-grades.js), so everything that shows
 * grades gets the hidden version: the page, the AI sidebar, the workspace
 * AI and MCP tools, and the API (the iPhone, Home Assistant). A guessed
 * assignment has no score, percent, teacher comment or extra columns, and
 * isn't marked missing (any of them could give it away); the class's statistics stay, as a hint, like the videos'
 * grade card. Its class has no grade or estimate either, since a changed
 * class grade gives the score away; and any class shown under the same
 * name (a linked Q class) is hidden with it. Only the grade history reads
 * the real ones (gradesView's raw), so the graph is right once it's shown.
 *
 * ── The answers ──
 *
 * Always worked out here from the real percent, never sent to the page
 * before the reveal. An AI (gradeGameAi, off by default) can answer a typed
 * question, but only its first YES/NO/UNSURE word comes back: whatever else
 * it writes, the score can't leak through it.
 *
 * ── Someone else's round ──
 *
 * A finished grade can be guessed again by whoever is holding the device
 * (friend: true on a move). It's only read here, never saved: hiding the
 * grade again would hide it from the owner's other devices, Home Assistant
 * and the AI too. So the page or phone playing it covers the grade itself
 * and counts the questions, and leaving halfway leaves nothing behind.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PROJECT_ROOT } = require('./00-project-root.js');

const FILE = path.join(PROJECT_ROOT, 'grade-game.json');
const MAX_KNOWN = 5000;
// How long a class stays hidden for a test that isn't in its list anymore.
const MISSING_DAYS = 7;
const MAX_DONE = 200;
const MAX_QUESTIONS = 60;
const MAX_TYPED = 300;
const DEFAULT_WORDS = 'final, exam, midterm, test';

// The age jokes, as percents: the same thresholds the videos go by.
const PRESETS = {
  vote: { min: 18 },
  president: { min: 35 },
  seventies: { min: 70, below: 80 },
  retired: { min: 65 },
  dead: { min: 80 },
  // The percent as a temperature in °F, and what you'd wear in it.
  shorts: { min: 75 },
  jacket: { below: 60 },
  coat: { below: 40 },
  freeze: { max: 32 },
};
const AGES = ['vote', 'president', 'seventies', 'retired', 'dead'];
const TEMPS = ['shorts', 'jacket', 'coat', 'freeze'];

const hash = (c, rest) => crypto.createHash('sha1').update(`${c.source}|${c.sourceClass || c.class}|${rest}`).digest('hex').slice(0, 16);
/** An assignment's key by its id. Not for Q's: see keysOf. */
const keyOf = (c, a) => hash(c, a.id || `${a.title || ''}|${a.due || ''}`);

/**
 * Every assignment of a class with its key: Map(assignment -> key). Q's go by
 * name and due date, since their id isn't theirs to keep: only the newest ones
 * have one from Q's page, and those from the progress report are numbered by
 * where they are in it (42-progress-report.js), so with two new things in one
 * check the test could get a number that was already known, and showed. Ones
 * with the same name and date are told apart by when they were assigned, or
 * else by their order.
 */
function keysOf(c) {
  const list = c.assignments || [];
  if (c.source !== 'q') return new Map(list.map(a => [a, keyOf(c, a)]));
  const same = new Map();
  for (const a of list) {
    const name = `${String(a.title || '').replace(/\s+/g, ' ').trim().toLowerCase()}|${String(a.due || '').slice(0, 10)}`;
    same.set(name, [...(same.get(name) || []), a]);
  }
  const keys = new Map();
  for (const [name, group] of same) {
    if (group.every(a => a.assigned)) group.sort((x, y) => String(x.assigned).localeCompare(String(y.assigned)));
    group.forEach((a, i) => keys.set(a, hash(c, `name:${name}${i ? `#${i + 1}` : ''}`)));
  }
  return keys;
}
/** A class as pending entries keep it. */
const classId = c => `${c.source}|${c.sourceClass || c.class}`;
const graded = a => typeof a.percent === 'number' && isFinite(a.percent) && !a.excused;

/** The words, from the setting: split on commas, lower case. None means
 *  every new grade is guessed. */
function wordsOf(s) {
  const raw = typeof s.gradeGameWords === 'string' ? s.gradeGameWords : DEFAULT_WORDS;
  return raw.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
}
// A word at the start of a word, so "test" finds "Tests" and "Unit test"
// but not "latest", and "final" finds "Finals".
const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function matches(a, words) {
  if (!words.length) return true;
  const text = `${a.title || ''} ${a.category || ''}`;
  return words.some(w => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}`, 'iu').test(text));
}

function read() {
  try {
    const x = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { known: Array.isArray(x.known) ? x.known : [], pending: x.pending && typeof x.pending === 'object' ? x.pending : {}, done: x.done && typeof x.done === 'object' ? x.done : {}, byName: x.byName === true };
  } catch { return null; }
}
function write(state) {
  const known = state.known.slice(-MAX_KNOWN);
  const done = Object.fromEntries(Object.entries(state.done).sort((a, b) => String(a[1].at).localeCompare(String(b[1].at))).slice(-MAX_DONE));
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ known, pending: state.pending, done, byName: state.byName }, null, 2));
  fs.renameSync(tmp, FILE);
}

/**
 * Brings grade-game.json up to date with the classes (gradesView's, with
 * assignments): new grades on matching work become pending. Returns the state, or null while off.
 */
function sync(classes, s) {
  if (!s.gradeGame) {
    try { fs.unlinkSync(FILE); } catch { /* none */ }
    return null;
  }
  let state = read();
  const first = !state;
  if (first) state = { known: [], pending: {}, done: {}, byName: true };
  const known = new Set(state.known);
  const words = wordsOf(s);
  const now = new Date().toISOString();
  let changed = first;
  // A file from when Q's work went by id: what it knew carries over, once.
  if (!state.byName && classes.some(c => c.source === 'q' && (c.assignments || []).some(graded))) {
    for (const c of classes) {
      if (c.source !== 'q') continue;
      for (const [a, key] of keysOf(c)) {
        const was = keyOf(c, a);
        if (!known.has(was) || known.has(key)) continue;
        known.add(key);
        state.known.push(key);
        for (const part of [state.pending, state.done]) if (part[was]) { part[key] = part[was]; delete part[was]; }
      }
    }
    state.byName = true;
    changed = true;
  }
  const listed = new Map();
  for (const c of classes) for (const key of keysOf(c).values()) listed.set(key, c);
  for (const [key, p] of Object.entries(state.pending)) {
    const c = listed.get(key);
    if (c && (p.missing || p.class !== classId(c))) { p.class = classId(c); delete p.missing; changed = true; }
    // Not when its class wasn't read at all: then there's nothing to show.
    else if (!c && !p.missing && classes.some(x => classId(x) === p.class)) { p.missing = now; changed = true; }
  }
  for (const c of classes) {
    for (const [a, key] of keysOf(c)) {
      if (!graded(a)) continue;
      if (known.has(key)) continue;
      known.add(key);
      state.known.push(key);
      changed = true;
      if (!first && !state.done[key] && matches(a, words)) state.pending[key] = { at: now, questions: [], class: classId(c) };
    }
  }
  if (changed) {
    try { write(state); } catch { /* shown hidden next time */ }
  }
  return state;
}

/**
 * gradesView's classes (with every assignment) as they're shown: synced
 * first, then the guessed assignments and their classes' grades hidden.
 * Each guessed assignment carries guessing (its key and the questions so
 * far); a guessed one carries guessed (the guess and how far off it was).
 */
function apply(classes, s) {
  const state = sync(classes, s);
  if (!state) return classes;
  const hiddenNames = new Set();
  for (const c of classes) for (const [a, key] of keysOf(c)) if (graded(a) && state.pending[key]) hiddenNames.add(c.class);
  // One from a semester that's over (86-past-grades.js) doesn't hide the same
  // class's new one.
  const past = new Set();
  if (Object.values(state.pending).some(p => p.missing)) for (const c of pastClasses(s)) for (const key of keysOf(c).values()) past.add(key);
  const missing = new Set(Object.entries(state.pending).filter(([key]) => !past.has(key)).map(([, p]) => p).filter(p => p.missing && Date.now() - Date.parse(p.missing) < MISSING_DAYS * 864e5).map(p => p.class));
  for (const c of classes) if (missing.has(classId(c))) hiddenNames.add(c.class);
  return dressed(classes, state, hiddenNames);
}

/** Classes of past semesters, the same way, but only read: nothing in them
 *  is new. One not guessed before its semester ended still can be. */
function cover(classes, s) {
  const state = s.gradeGame ? read() : null;
  if (!state) return classes;
  const hiddenNames = new Set();
  for (const c of classes) for (const [a, key] of keysOf(c)) if (graded(a) && state.pending[key]) hiddenNames.add(c.class);
  return dressed(classes, state, hiddenNames);
}
const pastClasses = s => require('./86-past-grades.js').classes(s, { raw: true });

function dressed(classes, state, hiddenNames) {
  return classes.map(c => {
    const keys = keysOf(c);
    const assignments = (c.assignments || []).map(a => {
      if (!graded(a)) return a;
      const key = keys.get(a);
      const p = state.pending[key];
      if (p) return { ...a, score: null, percent: null, points: null, scoreText: null, comment: null, extra: null, missing: false, guessing: { key, questions: p.questions || [] } };
      const d = state.done[key];
      return d ? { ...a, guessed: { key, guess: d.guess, off: d.off, questions: d.questions, skipped: !!d.skipped } } : a;
    });
    if (!hiddenNames.has(c.class)) return { ...c, assignments };
    return { ...c, assignments, grade: null, percent: null, estimate: null, report: null, guessing: true };
  });
}

/** Whether a guess this far off counts as nailed: up to and including half a
 *  percent, so a grade ending in .5 can be nailed with a whole number. The
 *  only place that decides it. */
const NAILED = 0.5;
const nailed = off => typeof off === 'number' && off <= NAILED;
/** How far off a guess was, to two decimals like the percents themselves:
 *  81.3 - 80.8 isn't quite 0.5 before rounding. */
const offBy = (guess, percent) => Math.round(Math.abs(guess - percent) * 100) / 100;

/** The real assignment behind a key, from the unhidden grades. */
function find(key) {
  const view = require('./services/q/40-grades.js').gradesView(undefined, { assignments: true, raw: true });
  for (const c of [...view.classes, ...pastClasses()]) for (const [a, its] of keysOf(c)) if (graded(a) && its === key) return { c, a };
  return null;
}

/** A yes/no question's answer from the percent: above, below, or one of
 *  the presets (the mean: above the class's, where Canvas shares it). */
function answer(a, ask, value) {
  const p = a.percent;
  if (ask === 'above' || ask === 'below') {
    const n = Number(value);
    if (value === '' || value === null || !isFinite(n)) return null;
    return (ask === 'above' ? p > n : p < n) ? 'yes' : 'no';
  }
  if (ask === 'mean') {
    if (!a.stats || !a.possible) return null;
    return a.score > a.stats.mean ? 'yes' : 'no';
  }
  const preset = PRESETS[ask];
  if (!preset) return null;
  return (preset.min === undefined || p >= preset.min) && (preset.below === undefined || p < preset.below) && (preset.max === undefined || p <= preset.max) ? 'yes' : 'no';
}

const AI_SYSTEM = `You're the friend in a "guess my grade" game: you know the student's score on an assignment, and they ask yes/no questions to work it out. ` +
  `Answer with exactly one word: YES, NO, or UNSURE. Say UNSURE when the question can't be answered yes or no from the score, or asks you to tell the score. ` +
  `Questions often treat the percent as an age, the joke from the videos: "could I be president at this age?" means is it 35 or more, "would I be retired?" 65 or more. ` +
  `Or as a temperature in Fahrenheit: "would I need a jacket?" means is it cold, under about 60. ` +
  `Never write anything but that one word.`;

async function askAi(found, question, s, complete) {
  const center = require('./41-grades-center.js');
  const can = center.canAsk(s);
  if (!can.ok) return { ok: false, why: can.why };
  const asking = require('./37-ai.js').chatSettings(s);
  const run = complete || (x => require('./37-ai.js').complete(x, asking));
  const { a } = found;
  const prompt = `The assignment: ${String(a.title || '').slice(0, 200)}. The student's score: ${a.score} out of ${a.possible} points, ${a.percent}%.` +
    `${a.stats ? ` The whole class: low ${a.stats.min}, mean ${a.stats.mean}, high ${a.stats.max} points.` : ''}\n\nTheir question: ${question}`;
  const r = await run({ system: AI_SYSTEM, prompt, maxTokens: 300, think: false });
  if (!r.ok) return { ok: false, why: 'ai', detail: r.why };
  const m = String(r.text || '').match(/\b(yes|no|unsure)\b/i);
  return { ok: true, answer: m ? m[1].toLowerCase() : 'unsure' };
}

/** Answers one question move: {ok, q (what to list), answer}. */
async function askMove(move, found, s, complete) {
  if (typeof move.ai === 'string') {
    if (!s.gradeGameAi) return { ok: false, why: 'aioff' };
    const text = move.ai.trim().slice(0, MAX_TYPED);
    if (!text) return { ok: false, why: 'empty' };
    const r = await askAi(found, text, s, complete);
    return r.ok ? { ok: true, q: { ai: text, answer: r.answer }, answer: r.answer } : r;
  }
  const ans = answer(found.a, move.ask, move.value);
  if (!ans) return { ok: false, why: 'bad' };
  return { ok: true, q: { ask: move.ask, ...(move.ask === 'above' || move.ask === 'below' ? { value: Number(move.value) } : {}), answer: ans }, answer: ans };
}

/** The number in a guess move, or null when it isn't one. */
const guessOf = move => (move.guess === '' || move.guess === null || !isFinite(Number(move.guess)) ? null : Number(move.guess));

/** A move in someone else's round, on a finished grade: nothing is saved. */
async function playFriend(move, done, found, s, complete) {
  if (move.ask || typeof move.ai === 'string') {
    const r = await askMove(move, found, s, complete);
    return r.ok ? { ok: true, friend: true, answer: r.answer, questions: [r.q] } : r;
  }
  if (move.guess === undefined && !move.give) return { ok: false, why: 'bad' };
  const skipped = !!move.give;
  const n = skipped ? null : guessOf(move);
  if (!skipped && n === null) return { ok: false, why: 'bad' };
  const { percent, score, possible } = found.a;
  const asked = Number.isInteger(move.asked) && move.asked > 0 ? move.asked : 0;
  return {
    ok: true, friend: true, percent, score, possible, guess: n, off: skipped ? null : offBy(n, percent), questions: asked, skipped,
    // The owner's guess against the same percent, in case the teacher has
    // changed the grade since; what's saved stays as it was.
    owner: done.skipped || typeof done.guess !== 'number' ? null : { guess: done.guess, off: offBy(done.guess, percent), questions: done.questions || 0 },
  };
}

/**
 * The page's moves, from the gradeGame action ({key, ...}):
 *   {ask: 'above'|'below', value}  or  {ask: preset}  a yes/no question
 *   {ai: text}                     a typed question, for the AI
 *   {guess: n}                     the final guess: shows the score
 *   {give: true}                   just show it
 *   {friend: true, ...}            any of these in someone else's round on a
 *                                  finished grade, with the guess's asked:
 *                                  how many questions it took
 * Answers {ok, answer} for a question, {ok, percent, score, possible,
 * guess, off, questions} for a reveal, with owner (their guess, off and
 * questions, or null) in someone else's round.
 */
async function play(move, { s = require('./19-settings.js').read(), complete } = {}) {
  if (!s.gradeGame) return { ok: false, why: 'off' };
  const key = move && typeof move.key === 'string' ? move.key : '';
  const state = read();
  if (move && move.friend) {
    const again = state && Object.prototype.hasOwnProperty.call(state.done, key) ? find(key) : null;
    return again ? playFriend(move, state.done[key], again, s, complete) : { ok: false, why: 'gonefriend' };
  }
  if (!state || !state.pending[key]) return { ok: false, why: 'gone' };
  const found = find(key);
  if (!found) return { ok: false, why: 'gone' };
  const p = state.pending[key];
  p.questions = p.questions || [];
  const save = () => { try { write(state); } catch { /* the page still has it */ } };

  if (move.ask || typeof move.ai === 'string') {
    if (p.questions.length >= MAX_QUESTIONS) return { ok: false, why: 'many' };
    const r = await askMove(move, found, s, complete);
    if (!r.ok) return r;
    // Read again: an AI can take a while, and another grade may have been
    // guessed (or this one) meanwhile.
    const latest = read();
    const its = latest && latest.pending[key];
    if (!its) return { ok: false, why: 'gone' };
    its.questions = [...(its.questions || []), r.q];
    try { write(latest); } catch { /* the page still has it */ }
    return { ok: true, answer: r.answer, questions: its.questions };
  }

  if (move.guess !== undefined || move.give) {
    const skipped = !!move.give;
    const n = skipped ? null : guessOf(move);
    if (!skipped && n === null) return { ok: false, why: 'bad' };
    const off = skipped ? null : offBy(n, found.a.percent);
    state.done[key] = { guess: n, off, questions: p.questions.length, skipped, at: new Date().toISOString() };
    delete state.pending[key];
    save();
    return { ok: true, percent: found.a.percent, score: found.a.score, possible: found.a.possible, guess: n, off, questions: p.questions.length, skipped };
  }
  return { ok: false, why: 'bad' };
}

/**
 * What the phone needs to draw the game (/api/grades/detail): every button's
 * words in the computer's language, and which questions there are. line()
 * and past() word a question and a finished guess; they're not sent.
 */
function phoneInfo(s) {
  const { t, locale } = require('./18-language.js');
  const num = n => Number(n).toLocaleString(locale(), { maximumFractionDigits: 2 });
  const info = {
    ai: !!s.gradeGameAi,
    ages: AGES.map(id => ({ id, label: t('ggAsk_' + id) })),
    temps: TEMPS.map(id => ({ id, label: t('ggAsk_' + id) })),
    mean: { id: 'mean', label: t('ggAsk_mean') },
    words: Object.fromEntries(['ggOpen', 'ggHidden', 'ggIntro', 'ggPercent', 'ggAbove', 'ggBelow', 'ggAgesUs', 'ggAiPlaceholder', 'ggAiAsk', 'ggGuess', 'ggGive', 'ggDone', 'ggMasked', 'ggNeedsNumber', 'ggFailed', 'ggFriend', 'ggFriendTitle', 'ggFriendIntro']
      .map(k => [k.slice(2, 3).toLowerCase() + k.slice(3), t(k)])),
  };
  Object.defineProperty(info, 'line', { value: q => questionText(q, t, num), enumerable: false });
  Object.defineProperty(info, 'past', { value: g => pastText(g, t, num), enumerable: false });
  return info;
}

/** One question and its answer, as the page lists them: "Above 70%? No". */
function questionText(q, t, num) {
  const asked = q.ai !== undefined ? q.ai : q.ask === 'above' ? t('ggAskedAbove', num(q.value)) : q.ask === 'below' ? t('ggAskedBelow', num(q.value)) : t('ggAsk_' + q.ask);
  return `${asked} ${t({ yes: 'ggYes', no: 'ggNo' }[q.answer] || 'ggUnsure')}`;
}

/** A finished guess in words, for under its assignment. */
const pastText = (g, t, num) => t('ggPast', num(g.guess), num(g.off), t('ggQuestions', g.questions), nailed(g.off));

/** A reveal in words: {text}, and in someone else's round ownerText, the
 *  owner's guess beside theirs. */
function revealText(r, t, num) {
  const q = t('ggQuestions', r.questions);
  const text = r.skipped ? t('ggShown', num(r.percent)) : t(r.friend ? 'ggFriendResult' : 'ggResult', num(r.percent), num(r.guess), num(r.off), q, nailed(r.off));
  if (!r.friend) return { text };
  return { text, ownerText: r.owner ? t('ggFriendOwner', num(r.owner.guess), num(r.owner.off), t('ggQuestions', r.owner.questions), nailed(r.owner.off)) : t('ggFriendOwnerSkipped') };
}

module.exports = { nailed, pastText, revealText, phoneInfo, AGES, TEMPS, questionText, apply, cover, sync, play, answer, matches, wordsOf, keyOf, read, PRESETS, DEFAULT_WORDS, FILE, AI_SYSTEM };
