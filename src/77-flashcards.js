/**
 * Flashcards, the part that's only arithmetic and text: when a card comes
 * back, and cards read from and written as plain text. No files, no clock of
 * its own. The decks and their pane are in 78-card-decks.js.
 *
 * ── When a card comes back ──
 *
 * SM-2 (the SuperMemo 2 method, which Anki's older scheduler is built on
 * too), with four answers instead of six grades. A card has an interval in
 * days, and an ease: how much the interval grows each time it's known.
 *
 *            first time   second time   after that             ease (2.5 at first)
 *   again    today        today         today                  - 0.20
 *   hard     1 day        interval x 1.2 (at least a day more) - 0.15
 *   good     1 day        6 days        interval x ease        same
 *   easy     4 days       more than good: interval x ease x 1.3 + 0.15
 *
 * Ease never goes under 1.3, nor an interval over a year. "Again" starts the
 * card over (its next good is 1 day), and it stays due until it's known.
 * After the first time, good is always at least a day more than hard, and
 * easy than good.
 *
 * ── Days, not hours ──
 *
 * A card is due on a day of the calendar ("2026-03-08"), never at a moment.
 * Days are counted on the calendar alone, so a 23 or 25 hour day when the
 * clocks change, or the hour a card was answered at, never moves one.
 *
 * Days missed cost nothing: a card waits, its interval as it was, and the
 * next one is counted from the day it's answered, not the day it was due.
 */
const MAX_INTERVAL = 365;
const EASE = 2.5;
const MIN_EASE = 1.3;
const GRADES = ['again', 'hard', 'good', 'easy'];

/** The calendar day where this computer is. */
function dayOf(date) {
  const two = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A calendar day, n days on. In UTC, where every day has 24 hours. */
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** A card never answered yet has no due day, and is always there to learn. */
const isDue = (card, today) => !card.due || card.due <= today;

/** What a card's schedule becomes: { due, interval, ease, reps, lapses, last }. */
function schedule(card, grade, today) {
  const interval = card.interval > 0 ? card.interval : 0;
  const reps = card.reps > 0 ? card.reps : 0;
  let ease = card.ease >= MIN_EASE ? card.ease : EASE;
  const out = days => {
    const next = Math.min(MAX_INTERVAL, days);
    return { due: addDays(today, next), interval: next, ease: Math.round(ease * 100) / 100, reps: reps + 1, lapses: card.lapses || 0, last: today };
  };
  if (grade === 'again') {
    ease = Math.max(MIN_EASE, ease - 0.2);
    return { due: today, interval: 0, ease: Math.round(ease * 100) / 100, reps: 0, lapses: (card.lapses || 0) + (reps ? 1 : 0), last: today };
  }
  const hard = reps ? Math.max(interval + 1, Math.round(interval * 1.2)) : 1;
  const good = reps ? Math.max(hard + 1, reps === 1 ? 6 : Math.round(interval * ease)) : 1;
  const easy = reps ? Math.max(good + 1, Math.round(interval * ease * 1.3)) : 4;
  if (grade === 'hard') { ease = Math.max(MIN_EASE, ease - 0.15); return out(hard); }
  if (grade === 'easy') { ease += 0.15; return out(easy); }
  return out(good);
}

/** How many days each answer would put it off: { again: 0, hard, good, easy }. */
function choices(card, today) {
  return Object.fromEntries(GRADES.map(g => [g, schedule(card, g, today).interval]));
}

// ── As text ──
//
// One card a line: "term, definition", or with a tab between, which is what
// spreadsheets and other flashcard apps copy out. A tab wins over a comma, and
// only the first of either splits, so a definition can have commas. Either
// side can be in quotes, the way spreadsheets do it ("" for a quote inside),
// which is how one holds a comma, a tab or a new line.
//
// These two also run in the pane (78-card-decks.js puts their source in its
// script), so they use nothing from outside themselves.

/** { cards: [{ front, back }], bad: [lines that aren't a card] } */
function cardsFromText(given) {
  const text = String(given || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cards = [], bad = [];
  const lineEnd = from => { const i = text.indexOf('\n', from); return i === -1 ? text.length : i; };
  let at = 0;
  while (at < text.length) {
    const line = text.slice(at, lineEnd(at));
    const first = / *"([^"]*(?:""[^"]*)*)" *[\t,]/y;
    first.lastIndex = at;
    let m = first.exec(text), front, start;
    if (m) { front = m[1].replace(/""/g, '"'); start = first.lastIndex; } else {
      const cut = line.includes('\t') ? line.indexOf('\t') : line.indexOf(',');
      if (cut === -1) { if (line.trim()) bad.push(line.trim()); at += line.length + 1; continue; }
      front = line.slice(0, cut);
      start = at + cut + 1;
    }
    const second = / *"([^"]*(?:""[^"]*)*)" *(?=\n|$)/y;
    second.lastIndex = start;
    m = second.exec(text);
    const end = m ? second.lastIndex : lineEnd(start);
    const back = m ? m[1].replace(/""/g, '"') : text.slice(start, end);
    if (front.trim() && back.trim()) cards.push({ front: front.trim(), back: back.trim() });
    else if (line.trim()) bad.push(line.trim());
    at = end + 1;
  }
  return { cards, bad };
}

/** The same text back: sep is '\t' or ','. */
function cardsToText(cards, sep) {
  const quote = s => '"' + s.replace(/"/g, '""') + '"';
  return cards.map(c => {
    // A tab anywhere in the line would be taken for the split.
    const tab = c.front.includes('\t') || c.back.includes('\t');
    const odd = s => /[\t\n"]/.test(s) || (sep === ',' && s.includes(','));
    return (odd(c.front) || tab ? quote(c.front) : c.front) + sep + (sep === ',' && !odd(c.back) ? ' ' : '') + (odd(c.back) ? quote(c.back) : c.back);
  }).join('\n');
}

module.exports = { GRADES, MAX_INTERVAL, dayOf, addDays, isDue, schedule, choices, cardsFromText, cardsToText };
