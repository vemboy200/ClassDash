/**
 * Link suggestions: which assignments look like the same work posted on two
 * platforms (an Edpuzzle also posted in Classroom, say). Pure: it's given the
 * items and the pairs already turned down, and answers pairs. Nothing here
 * links anything; 31-assignment-links.js puts the answers on the cards, and
 * linking still takes a click.
 *
 * A WRONG SUGGESTION IS WORSE THAN A MISSED ONE. Teachers' titles are nearly
 * the same all year ("Homework 3", "Homework 4"), so there's no similarity
 * score with a threshold: those two are 90% alike. Instead titles are read
 * into parts (words, numbers with what they number, dates) and those have to
 * be the same, after undoing what really varies between two posts of one
 * thing: case, punctuation, emoji, "Ch." for "Chapter", "Edpuzzle:" in front.
 *
 * A pair needs all of: different platforms, the same class as shown, and
 *   - the same title in that sense, due within DUE_CLOSE_MS of each other; or
 *   - one's instructions hold the other's own address, with titles and due
 *     dates that don't contradict that.
 */

const DAY = 864e5;
// By title alone, both need a due date: without one there's nothing to tell
// this week's from last month's.
const DUE_CLOSE_MS = 2 * DAY;
// With the other's address in the post the dates only have to be plausible:
// a review a month later can point back at the same video.
const DUE_CLOSE_WITH_LINK_MS = 7 * DAY;

// ── Reading a title ──

// Every spelling of the words teachers shorten, English and Russian.
const SPELLINGS = new Map(Object.entries({
  chapter: 'ch chap chapter chapters chs гл глава главы',
  unit: 'unit units u',
  part: 'pt part parts pts часть части ч',
  lesson: 'lesson lessons les урок уроки',
  section: 'section sections sec sect раздел разделы параграф',
  module: 'module modules mod модуль модули',
  week: 'week weeks wk неделя недели',
  page: 'page pages pg pgs pp p стр страница страницы с',
  day: 'day days день',
  period: 'period periods per',
  question: 'question questions вопрос вопросы',
  exercise: 'exercise exercises ex упражнение упражнения упр',
  volume: 'volume vol том',
  version: 'version ver v версия вариант',
  form: 'form', group: 'group группа', set: 'set', act: 'act', scene: 'scene',
  book: 'book', topic: 'topic тема', level: 'level уровень',
  ww: 'ww',
  homework: 'homework homeworks hw дз домашка',
  assignment: 'assignment assignments asgn assgn задание задания',
  quiz: 'quiz quizz quizzes квиз викторина',
  test: 'test tests тест тесты',
  worksheet: 'worksheet worksheets ws',
  vocabulary: 'vocabulary vocab',
  video: 'video videos видео',
  watch: 'watch смотреть посмотреть посмотри посмотрите',
  edpuzzle: 'edpuzzle edpuzzles',
}).flatMap(([word, spellings]) => spellings.split(' ').map(s => [s, word])));

// Words that say what a number counts: "Chapter 4 part 2" isn't "Chapter 2
// part 4". The short spellings (p, u, v, с, ч) only mean this before a value.
const MARKERS = new Set(['chapter', 'unit', 'part', 'lesson', 'section', 'module', 'week', 'page', 'day', 'period',
  'question', 'exercise', 'volume', 'version', 'form', 'group', 'set', 'act', 'scene', 'book', 'topic', 'level', 'ww']);

// Words so common in titles that the same one twice says nothing by itself:
// a class has a "Quiz" on both platforms every week.
const GENERIC = new Set(['homework', 'assignment', 'quiz', 'test', 'exam', 'worksheet', 'vocabulary', 'video', 'watch',
  'edpuzzle', 'note', 'reading', 'classwork', 'practice', 'review', 'lab', 'project', 'essay', 'exit', 'ticket', 'warm',
  'up', 'warmup', 'daily', 'weekly', 'journal', 'discussion', 'bell', 'ringer', 'do', 'now', 'work', 'online', 'final',
  'midterm', 'extra', 'credit', 'correction', 'untitled', 'новое', 'контрольная', 'работа', 'проверочная',
  'самостоятельная', 'классная', 'чтение', 'проект', 'эссе', 'конспект', 'практика', 'повторение', 'экзамен']);

// A post with one of these that only mentions the other's address is likely
// its own work about it: "Unit 3 quiz corrections: watch this again".
const SEPARATE_WORK = new Set(['correction', 'retake', 'makeup', 'redo', 'revision', 'review', 'reflection', 'study',
  'guide', 'note', 'worksheet', 'quiz', 'test', 'exam', 'lab', 'essay', 'project', 'исправление', 'исправления',
  'пересдача', 'повторение', 'контрольная', 'эссе', 'проект', 'конспект', 'экзамен']);

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];
const SPELLED = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// By their beginnings, so "Oct", "October" and "октября" are all the tenth.
const MONTHS = [
  'jan(?:uary)?|январ[ья]', 'feb(?:ruary)?|феврал[ья]', 'mar(?:ch)?|марта?', 'apr(?:il)?|апрел[ья]', 'may|ма[йя]',
  'june?|июн[ья]', 'july?|июл[ья]', 'aug(?:ust)?|августа?', 'sept?(?:ember)?|сентябр[ья]', 'oct(?:ober)?|октябр[ья]',
  'nov(?:ember)?|ноябр[ья]', 'dec(?:ember)?|декабр[ья]'];
const MONTH = `(${MONTHS.join('|')})`;
const monthNumber = word => MONTHS.findIndex(m => new RegExp(`^(?:${m})$`, 'u').test(word)) + 1;
const EDGE = '(?<![\\p{L}\\d./])', END = '(?![\\p{L}\\d/])';
const SLASH_DATE = new RegExp(`${EDGE}(\\d{1,2})/(\\d{1,2})(?:/(?:\\d{4}|\\d{2}))?${END}`, 'gu');
const MONTH_DAY = new RegExp(`${EDGE}${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?${END}`, 'gu');
const DAY_MONTH = new RegExp(`${EDGE}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}${END}`, 'gu');

/**
 * A title in comparable parts:
 *   words    its other words, in order ("mitosis to meiosis" isn't the reverse)
 *   generic  its generic words, sorted ("Quiz: cells" is "Cells quiz")
 *   numbers  every number, with its marker: "chapter:4", ":12", "part:b"
 *   dates    "10-14"
 */
function readTitle(title) {
  let text = String(title || '')
    // Before NFKC, which turns № into "No". The other two are the invisible
    // parts of an emoji like 3️⃣, which leave its 3 behind.
    .replace(/№/g, '#').replace(/[\uFE0F\u20E3]/g, '')
    .normalize('NFKC').toLowerCase().replace(/ё/g, 'е')
    .replace(/['’ʼ`]/g, '').replace(/&/g, ' and ')
    .replace(/(?<!\p{L})(д|h)\/(з|w)(?!\p{L})/gu, '$1$2')
    .replace(/(?<!\p{L})домашн(?:ее задание|яя работа)(?!\p{L})/gu, 'дз')
    .replace(/(?<!\p{L})world war(?!\p{L})/gu, 'ww')
    .replace(/(?<!\p{L})ww(i{1,2})(?!\p{L})/gu, 'ww $1')
    .replace(/(?<!\p{L})make[- ]up(?!\p{L})/gu, 'makeup');

  const dates = [];
  const date = (month, day, whole) => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return whole;
    dates.push(`${month}-${day}`);
    return ' ';
  };
  text = text
    .replace(SLASH_DATE, (whole, a, b) => (+a > 12 ? date(+b, +a, whole) : date(+a, +b, whole)))
    .replace(MONTH_DAY, (whole, m, d) => date(monthNumber(m), +d, whole))
    .replace(DAY_MONTH, (whole, d, m) => date(monthNumber(m), +d, whole));

  // "3a" is one value; "3rd" and "3 a" aren't. The signs of maths are words of
  // their own: "Integers +" isn't "Integers -".
  const tokens = text.match(/\d+(?:\.\d+)*(?:\p{L}(?![\p{L}\d]))?|[\p{L}\p{M}]+|[+<>=×÷]/gu) || [];
  const isNumber = tk => tk !== undefined && /^\d/.test(tk);
  const number = tk => tk.replace(/^0+(?=\d)/, '');
  /** What a token is worth right after a marker ("Part II", "Part B", "Part two"), or null. */
  const valueOf = tk => {
    if (tk === undefined) return null;
    if (isNumber(tk)) return number(tk);
    if (ROMAN.includes(tk)) return String(ROMAN.indexOf(tk) + 1);
    if (SPELLED.includes(tk)) return String(SPELLED.indexOf(tk) + 1);
    return /^\p{L}$/u.test(tk) ? tk : null;
  };
  const markerOf = tk => { const w = SPELLINGS.get(tk); return MARKERS.has(w) ? w : null; };

  const words = [], generic = [], numbers = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const marker = markerOf(tk);
    if (marker && valueOf(tokens[i + 1]) !== null) { numbers.push(`${marker}:${valueOf(tokens[++i])}`); continue; }
    if (isNumber(tk)) {
      // "4 глава", but in "Homework 3 part B" the part has its own value.
      const after = tokens[i + 1] !== undefined && tokens[i + 1].length > 1 ? markerOf(tokens[i + 1]) : null;
      if (after && valueOf(tokens[i + 2]) === null) { numbers.push(`${after}:${number(tk)}`); i++; } else numbers.push(`:${number(tk)}`);
      continue;
    }
    // Two letters or more, so "I" stays the word.
    if (tk.length > 1 && ROMAN.includes(tk)) { numbers.push(`:${ROMAN.indexOf(tk) + 1}`); continue; }
    if (tk === 'the' || tk === 'due') continue;
    const word = (tk.length > 1 && SPELLINGS.get(tk)) || (/[^s]s$/.test(tk) && tk.length > 3 ? tk.slice(0, -1) : tk);
    // A marker with nothing after it ("Unit test") names no unit.
    (GENERIC.has(word) || MARKERS.has(word) ? generic : words).push(word);
  }
  return { words, generic: generic.sort(), numbers: numbers.sort(), dates: dates.sort() };
}

// ── Comparing two ──

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Words that only say where a post is or points: "Edpuzzle: ", "(video)". */
function placeWords(a, b) {
  const words = new Set(`${a.platform} ${b.platform}`.toLowerCase().split(/\s+/));
  if (words.has('edpuzzle')) for (const w of ['video', 'watch']) words.add(w);
  return words;
}

/** How far apart two due dates are, or null when either has none. */
const apart = (a, b) => (a.due && b.due ? Math.abs(a.due - b.due) : null);

/** Dates written in both titles have to be the same; one in a single title
 *  has to fit when the other is due. */
function datesAgree(a, b) {
  if (a.read.dates.length && b.read.dates.length) return same(a.read.dates, b.read.dates);
  const [dated, other] = a.read.dates.length ? [a, b] : [b, a];
  if (!dated.read.dates.length) return true;
  if (!other.due) return false;
  return dated.read.dates.every(d => {
    const [month, day] = d.split('-').map(Number);
    const year = other.due.getFullYear();
    return [year - 1, year, year + 1].some(y => Math.abs(new Date(y, month - 1, day, 12) - other.due) <= DUE_CLOSE_MS);
  });
}

function sameTitle(a, b) {
  const place = placeWords(a, b);
  const content = list => list.filter(w => !place.has(w));
  const words = content(a.read.words);
  if (!same(words, content(b.read.words))) return false;
  if (!same(content(a.read.generic), content(b.read.generic))) return false;
  if (!same(a.read.numbers, b.read.numbers) || !datesAgree(a, b)) return false;
  // Something has to tell this work from the class's other work.
  return words.length > 0 || a.read.numbers.length > 0 || (a.read.dates.length > 0 && b.read.dates.length > 0);
}

/** Titles that can't be one work, however strong the other signs. */
function contradict(a, b) {
  const byMarker = list => {
    const out = new Map();
    for (const n of list) { const [marker, value] = n.split(':'); out.set(marker, [...(out.get(marker) || []), value]); }
    return out;
  };
  const theirs = byMarker(b.read.numbers);
  for (const [marker, values] of byMarker(a.read.numbers)) {
    const other = theirs.get(marker);
    if (other && !values.some(v => other.includes(v))) return true;
  }
  const separate = x => [...new Set([...x.read.words, ...x.read.generic])].filter(w => SEPARATE_WORK.has(w)).sort();
  return !same(separate(a), separate(b)) || !datesAgree(a, b);
}

/**
 * An address as one assignment on one site, or null for any other page (a
 * site's front page is every assignment's fallback link). Edpuzzle's and
 * Canvas's end in assignments/<id>, Classroom's are c/<class>/a/<id>.
 */
function assignmentAddress(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const m = /(?:\/courses\/[^/]+)?\/assignments\/[^/]+|\/c\/[^/]+\/a\/[^/]+/.exec(u.pathname);
  return m ? { site: u.hostname.replace(/^www\./, ''), key: m[0] } : null;
}

/** The assignments a text has the addresses of. */
function addressesIn(text) {
  return (String(text || '').match(/https?:\/\/[^\s<>()"]+/g) || [])
    .map(url => assignmentAddress(url.replace(/[.,;:!?'\]…]+$/, ''))).filter(Boolean);
}

/** Whether a's instructions point at b, and at no other assignment on b's
 *  site: a post listing three videos isn't any one of them. */
function pointsAt(a, b) {
  if (!b.address || !a.mentions.length) return false;
  const found = new Set(a.mentions.filter(m => m.site === b.address.site).map(m => m.key));
  return found.size === 1 && found.has(b.address.key);
}

/** 'link', 'title' or null: why two items look like the same work. */
function whySame(a, b) {
  if (a.platform === b.platform || !a.class || a.class !== b.class) return null;
  const gap = apart(a, b);
  if ((pointsAt(a, b) || pointsAt(b, a)) && (gap === null || gap <= DUE_CLOSE_WITH_LINK_MS) && !contradict(a, b)) return 'link';
  return gap !== null && gap <= DUE_CLOSE_MS && sameTitle(a, b) ? 'title' : null;
}

const pairKey = (a, b) => JSON.stringify([a, b].sort());

/**
 * The pairs worth asking about: [{ a, b, why }], ids, no item in two pairs.
 *
 * items: { id, title, platform, class (as shown), due (Date or null), link,
 * description, open }. Only `open` ones are suggested; the rest (turned in,
 * hidden) are there because one of them can be the real match, which makes
 * an open lookalike the wrong one. dismissed: a Set of pairKey()s.
 *
 * An item that matches several gets no suggestion, unless exactly one of them
 * is by address: that one is it.
 */
function suggestLinks(items, dismissed = new Set()) {
  const byClass = new Map();
  for (const x of items) {
    if (!x.id || !x.class) continue;
    if (!byClass.has(x.class)) byClass.set(x.class, []);
    byClass.get(x.class).push(x);
  }
  const pairs = [];
  for (const group of byClass.values()) {
    // Most classes are on one platform: nothing to read there.
    if (new Set(group.filter(x => x.open).map(x => x.platform)).size < 2) continue;
    // Once per item, not per pair: a class can have hundreds.
    const read = group.map(x => ({
      ...x, read: readTitle(x.title), address: assignmentAddress(x.link), mentions: addressesIn(x.description),
    }));
    for (let i = 0; i < read.length; i++) {
      for (let j = i + 1; j < read.length; j++) {
        const a = read[i], b = read[j];
        if (!a.open && !b.open) continue;
        const why = whySame(a, b);
        if (why && !dismissed.has(pairKey(a.id, b.id))) pairs.push({ a: a.id, b: b.id, why, open: a.open && b.open });
      }
    }
  }
  const pairsOf = new Map();
  for (const p of pairs) for (const id of [p.a, p.b]) pairsOf.set(id, [...(pairsOf.get(id) || []), p]);
  const winner = id => {
    const all = pairsOf.get(id);
    const byLink = all.filter(p => p.why === 'link');
    return all.length === 1 ? all[0] : byLink.length === 1 ? byLink[0] : null;
  };
  return pairs.filter(p => p.open && winner(p.a) === p && winner(p.b) === p).map(({ a, b, why }) => ({ a, b, why }));
}

module.exports = { suggestLinks, pairKey, readTitle };
