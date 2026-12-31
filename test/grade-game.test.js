// Guess my grade (70-grade-game.js): new grades on big work stay hidden
// until guessed. Made-up classes and scores; the AI is a stand-in.
process.env.CLASSDASH_GRADES_STORE = 'file';
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const { JSDOM, VirtualConsole } = T.jsdom();

const windows = [];
function open(proj, posted) {
  T.redraw(proj);
  const w = new JSDOM(fs.readFileSync(path.join(proj, 'summary.html'), 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://classdash.localhost/summary.html', virtualConsole: new VirtualConsole(),
    beforeParse(win) { win.setTimeout = () => 0; win.setInterval = () => 0; if (posted) win.webkit = { messageHandlers: { classdash: { postMessage: m => posted.push(m) } } }; } }).window;
  windows.push(w);
  return w;
}
const act = (proj, move) => JSON.parse(T.run(proj, '21-notifier-actions.js', ['gradeGame', Buffer.from(JSON.stringify(move)).toString('base64url')]).stdout.trim().split('\n').pop());

(async () => {
  const base = { language: 'en', canvas: 'https://made-up.instructure.example', canvasToken: 'made-up-token', aiProvider: 'ollama', aiModel: 'made-up:1b' };
  const proj = T.makeProject({ 'settings.json': base });
  process.chdir(proj);
  const grades = require(path.join(proj, 'services/q/40-grades.js'));
  const game = require(path.join(proj, '70-grade-game.js'));
  const settingsFile = path.join(proj, 'settings.json');
  const set = more => fs.writeFileSync(settingsFile, JSON.stringify({ ...base, ...more }));
  const CLS = 'Made-up Canvas History';
  const ca = (id, name, score, possible, more = {}) => grades.canvasAssignment({ id, name, points_possible: possible, submission: score === null ? {} : { score }, ...more });
  const save = work => grades.saveCanvasGrades([{ name: CLS, enrollments: [{ type: 'student', computed_current_score: 88, computed_current_grade: 'B+' }] }], { [CLS]: work });

  // ── which work counts ──
  const words = game.wordsOf({ gradeGameWords: 'final, exam, midterm, test' });
  ok('words: "test" finds "Unit 2 Test" and "Tests" but not "Latest news"', game.matches({ title: 'Unit 2 Test' }, words) && game.matches({ title: 'x', category: 'Tests' }, words) && !game.matches({ title: 'Latest news' }, words));
  ok('..."final" finds "Finals review"; no words means everything', game.matches({ title: 'Finals review' }, words) && game.matches({ title: 'Homework 3' }, game.wordsOf({ gradeGameWords: '' })));
  ok('...defaults to final, exam, midterm, test', game.wordsOf({}).join() === 'final,exam,midterm,test');

  // ── the yes/no answers ──
  const a = { percent: 72, score: 36, possible: 50, stats: { min: 10, max: 50, mean: 30 } };
  ok('above / below', game.answer(a, 'above', 70) === 'yes' && game.answer(a, 'above', 72) === 'no' && game.answer(a, 'below', 80) === 'yes' && game.answer(a, 'above', '') === null);
  ok('age jokes: could be president (35+, not 34.9), in my 70s, not retired, not dead', game.answer(a, 'president') === 'yes' && game.answer({ percent: 35 }, 'president') === 'yes' && game.answer({ percent: 34.9 }, 'president') === 'no' && game.answer(a, 'seventies') === 'yes' && game.answer(a, 'retired') === 'yes' && game.answer(a, 'dead') === 'no');
  ok('°F: 72 is shorts weather? no (75+); jacket? no (under 60); coat? no; freezing? no', game.answer(a, 'shorts') === 'no' && game.answer(a, 'jacket') === 'no' && game.answer(a, 'coat') === 'no' && game.answer(a, 'freeze') === 'no');
  ok('...32 freezes, 31.9 needs a coat, 59 a jacket, 75 is shorts', game.answer({ percent: 32 }, 'freeze') === 'yes' && game.answer({ percent: 31.9 }, 'coat') === 'yes' && game.answer({ percent: 59 }, 'jacket') === 'yes' && game.answer({ percent: 75 }, 'shorts') === 'yes');
  ok('...beat the class average, only with stats', game.answer(a, 'mean') === 'yes' && game.answer({ ...a, stats: null }, 'mean') === null && game.answer(a, 'nonsense') === null);

  // ── off: nothing hidden, no file ──
  save([ca(1, 'Made-up Unit 1 Test', 40, 50), ca(2, 'Made-up Homework', 9, 10)]);
  let view = grades.gradesView(undefined, { assignments: true });
  ok('off: grades as they are, no file', view.classes[0].percent === 88 && !fs.existsSync(game.FILE));

  // ── on: what's already graded stays shown ──
  set({ gradeGame: true });
  view = grades.gradesView(undefined, { assignments: true });
  ok('switched on: old grades stay shown', view.classes[0].percent === 88 && view.classes[0].assignments.every(x => x.score !== null) && fs.existsSync(game.FILE));

  // ── a new test grade comes in ──
  save([ca(1, 'Made-up Unit 1 Test', 40, 50), ca(2, 'Made-up Homework', 9, 10), ca(3, 'Made-up Midterm Exam', 81, 100, { score_statistics: { min: 40, max: 98, mean: 75 } }), ca(4, 'Made-up Homework 2', 10, 10)]);
  view = grades.gradesView(undefined, { assignments: true });
  const c = view.classes[0];
  const mid = c.assignments.find(x => x.id === '3');
  ok('the new midterm is hidden: no score, percent or comment', mid.guessing && mid.score === null && mid.percent === null && mid.comment === null && mid.stats && mid.stats.mean === 75, JSON.stringify(mid));
  ok('...new homework isn\'t (not a matching word)', c.assignments.find(x => x.id === '4').score === 10);
  ok('...and the class\'s grade is hidden with it', c.guessing && c.percent === null && c.grade === null && c.estimate === null);
  ok('...but the raw view (grade history) has the real one', grades.gradesView(undefined, { raw: true }).classes[0].percent === 88);
  ok('...the plain view (Grades list, API) hides it too', grades.gradesView().classes[0].percent === null && !('assignments' in grades.gradesView().classes[0]));
  const text = require(path.join(proj, '41-grades-center.js')).gradesText(require(path.join(proj, '41-grades-center.js')).centerData());
  ok('...the AI sidebar is told it\'s hidden, and never sees 81', /hidden: the student is playing a game/.test(text) && /hidden while the student guesses/.test(text) && !/81/.test(text));

  // ── the page ──
  let w = open(proj);
  let d = w.document;
  const box = d.querySelector('.gg');
  ok('page: a Guess it box on the midterm, folded', box && box.querySelector('.gg-panel').hidden && box.closest('tr').querySelector('.gc-score').textContent.trim() === '??/100');
  ok('...the presets, with the class average one (stats)', box.querySelectorAll('.gg-presets:not(.gg-temps) button').length === 6 && !box.querySelector('[data-ask="pass"]') && box.querySelector('[data-ask="president"]'));
  ok('...no AI box while that switch is off', !box.querySelector('.gg-ai'));
  ok('...the °F clothing questions, with no note giving the cutoffs away', box.querySelectorAll('.gg-temps button').length === 4 && box.querySelector('[data-ask="jacket"]') && !/Fahrenheit|under 60/.test(box.textContent));
  ok('...and a note that the ages are US ones', /US ages: 18 to vote, 35 to be president/.test(box.querySelector('.gg-note').textContent));
  ok('...nowhere on the page says 81', !/\b81\b/.test(d.querySelector('#grades-center').textContent));
  ok('...the class shows Guess first', d.querySelector('.gg-masked') && /Guess first/.test(d.querySelector('.gg-masked').textContent));
  const posted = [];
  w = open(proj, posted); d = w.document;
  d.querySelector('.gg-open').click();
  d.querySelector('.gg-n').value = '70';
  d.querySelector('.gg [data-ask="above"]').click();
  const sent = posted.find(m => m.action === 'gradeGame');
  ok('...Above? sends the key and the number, nothing else', sent && JSON.stringify(JSON.parse(Buffer.from(sent.arg, 'base64url').toString())) === JSON.stringify({ ask: 'above', value: 70, key: box.getAttribute('data-key') }), sent && sent.arg);

  // ── the phone's view (/api/grades/detail) ──
  const api = require(path.join(proj, '17-api.js'));
  const phone = api.HANDLERS['/api/grades/detail']();
  const pc = phone.classes[0], pm = pc.assignments.find(x => x.title === 'Made-up Midterm Exam');
  ok('phone: the game\'s words, and the class hidden with no graph history', phone.game && phone.game.ages.length === 5 && phone.game.temps.length === 4 && phone.game.words.guess === 'Guess and reveal' &&
    pc.guessing === true && pc.history.length === 0, JSON.stringify(phone.game && phone.game.words));
  ok('...the midterm with its key and no score', pm.guessing && pm.guessing.key === mid.guessing.key && pm.score === null && pm.percent === null && !JSON.stringify(phone).includes('"81'));
  ok('...the grades list says the class is being guessed', api.HANDLERS['/api/grades']().classes[0].guessing === true && api.HANDLERS['/api/grades']().classes[0].percent === null);

  // ── playing, through the action ──
  const key = mid.guessing.key;
  let r = act(proj, { key, ask: 'above', value: 70 });
  ok('action: above 70? Yes, in words', r.ok && r.answer === 'yes' && r.line === 'Above 70%? Yes', JSON.stringify(r));
  r = act(proj, { key, ask: 'dead' });
  ok('...would I be dead? Yes (81 is past 80)', r.ok && r.line === 'Would I be dead at this age? Yes', JSON.stringify(r));
  r = act(proj, { key, ai: 'can I rent a car?' });
  ok('...a typed question needs its switch', !r.ok && /isn't switched on/.test(r.why), JSON.stringify(r));
  ok('...the questions are kept, and drawn after a reload', open(proj).document.querySelectorAll('.gg-log li').length === 2);
  r = act(proj, { key, guess: 80 });
  ok('...the guess shows it: 81%, off by 1, 2 questions', r.ok && r.text === 'It was 81%. You guessed 80%: off by 1, after 2 questions.', JSON.stringify(r));
  ok('...with the score for its row', r.scoreText === '81' && r.percentText === '81%');
  view = grades.gradesView(undefined, { assignments: true });
  ok('...then everything shows again', view.classes[0].percent === 88 && view.classes[0].assignments.find(x => x.id === '3').score === 81);
  d = open(proj).document;
  ok('...and the phone gets the guess line too', api.HANDLERS['/api/grades/detail']().classes[0].assignments.find(x => x.title === 'Made-up Midterm Exam').guessed === 'You guessed 80%, off by 1 (2 questions)');
  ok('...with how close the guess was under it', d.querySelector('.gg-past') && d.querySelector('.gg-past').textContent === 'You guessed 80%, off by 1 (2 questions)');
  r = act(proj, { key, ask: 'above', value: 1 });
  ok('...and nothing more to ask', !r.ok && /isn't hidden any more/.test(r.why));

  // ── let someone else guess ──
  const pageText = el => el.textContent + ' ' + [...el.querySelectorAll('*')].map(x => [...x.attributes].map(y => y.value).join(' ')).join(' ');
  const summaryAt = fs.statSync(path.join(proj, 'summary.html')).mtimeMs;
  const saved = fs.readFileSync(game.FILE, 'utf8');
  r = act(proj, { key, friend: true, ask: 'below', value: 90 });
  ok('someone else: a question is answered on the finished grade', r.ok && r.line === 'Below 90%? Yes' && !/81/.test(JSON.stringify(r)), JSON.stringify(r));
  r = act(proj, { key, friend: true, guess: 78, asked: 1 });
  ok('...their guess, next to the owner\'s', r.ok && r.text === 'It was 81%. This guess was 78%: off by 3, after 1 question.' && r.ownerText === 'The student\'s own guess was 80%: off by 1, after 2 questions.', JSON.stringify(r));
  r = act(proj, { key, friend: true, give: true });
  ok('...or just shown', r.ok && r.text === 'It was 81%.' && /80%/.test(r.ownerText));
  ok('...a guess that isn\'t a number, or an unknown grade, is refused', !act(proj, { key, friend: true, guess: '' }).ok && !act(proj, { key: 'toString', friend: true, guess: 5 }).ok);
  ok('...nothing saved, and the page not redrawn', fs.readFileSync(game.FILE, 'utf8') === saved && fs.statSync(path.join(proj, 'summary.html')).mtimeMs === summaryAt);
  ok('...so the grade stays shown everywhere else', api.HANDLERS['/api/grades']().classes[0].percent === 88);
  ok('...the phone gets its key, with the button\'s words', (x => x.classes[0].assignments.find(y => y.title === 'Made-up Midterm Exam').guessedKey === key && x.game.words.friend === 'Let someone else guess')(api.HANDLERS['/api/grades/detail']()));
  {
    const sentTo = [];
    const fw = open(proj, sentTo), fd = fw.document, cover = fd.getElementById('gg-cover');
    const answer = (x, res) => fw.classdashBridgeResult(sentTo.filter(m => m.action === 'gradeGame')[x].id, res);
    const played = x => JSON.parse(Buffer.from(sentTo.filter(m => m.action === 'gradeGame')[x].arg, 'base64url').toString());
    const shown = el => fw.getComputedStyle(el).visibility !== 'hidden';
    fw.toggleGradesCenter(true);
    fd.querySelector('.gg-friend-open').click();
    ok('page: a cover that shows, with the rest of the page hidden', !cover.hidden && shown(cover) && shown(cover.querySelector('.gg-guess')) &&
      ['.gc-score', '.gg-past', '.gc-history-chart', '#grades-section', '#app-nav'].every(q => !fd.querySelector(q) || !shown(fd.querySelector(q))) && fd.querySelector('.gc-score') !== null);
    ok('...with nothing about the answer in it: not the score, the class grade or the owner\'s guess', !/\b(81|88|80|B\+)\b/.test(pageText(cover).replace('and about 80 for', '')) && !cover.querySelector('.gc-stats-you'), pageText(cover).slice(0, 600));
    ok('...the class\'s low, mean and high stay as a hint', !!cover.querySelector('.gc-stats-mean') && !!cover.querySelector('[data-ask="mean"]'));
    cover.querySelector('.gg-n').value = '78';
    cover.querySelector('[data-ask="above"]').click();
    ok('...a question goes out as a friend\'s', played(0).friend === true && played(0).key === key && played(0).value === 78, JSON.stringify(played(0)));
    answer(0, { ok: true, line: 'Above 78%? Yes' });
    cover.querySelector('.gg-guess').click();
    ok('...and the guess with how many questions it took', played(1).friend === true && played(1).guess === 78 && played(1).asked === 1);
    answer(1, { ok: true, scoreText: '81', text: 'It was 81%.', ownerText: 'Own guess 80%.' });
    ok('...the end shows both', /It was 81%\./.test(cover.textContent) && /Own guess 80%\./.test(cover.textContent) && cover.querySelector('.gg-round-score').textContent === '81/100');
    const key2 = k => fd.body.dispatchEvent(new fw.KeyboardEvent('keydown', { key: k, bubbles: true }));
    key2('Escape');
    ok('...Escape closes only the cover, and everything is back', cover.hidden && !cover.children.length && !fd.getElementById('grades-center').hidden && shown(fd.querySelector('.gc-score')) && /off by 1/.test(fd.querySelector('.gg-past').textContent));
    fd.querySelector('.gg-friend-open').click();
    cover.querySelector('.gg-n').value = '50';
    cover.querySelector('[data-ask="below"]').click();
    fw.closeFriendRound();
    fd.querySelector('.gg-friend-open').click();
    answer(2, { ok: true, line: 'Below 50%? No' });
    ok('...an answer to a round that was left doesn\'t land in the next one', cover.querySelectorAll('.gg-log li').length === 0);
  }

  // ── half a percent off is nailed ──
  {
    const { t: say } = require(path.join(proj, '18-language.js'));
    const n = x => x.toLocaleString('ru', { maximumFractionDigits: 2 });
    ok('nailed: up to and including 0.5', game.nailed(0) && game.nailed(0.5) && !game.nailed(0.51) && !game.nailed(null));
    ok('...worded so, with a comma in the numbers too', /nailed it/.test(game.pastText({ guess: 81, off: 0.5, questions: 1 }, say, n)) && /off by 0,51/.test(game.pastText({ guess: 81, off: 0.51, questions: 1 }, say, n)));
    let id = 20;
    const plays = async (percent, guess) => {
      const mine = String(id++);
      save([ca(1, 'Made-up Unit 1 Test', 40, 50), ca(3, 'Made-up Midterm Exam', 81, 100), ca(Number(mine), 'Made-up Test ' + mine, percent, 100)]);
      const x = grades.gradesView(undefined, { assignments: true }).classes[0].assignments.find(y => y.id === mine);
      const first = await game.play({ key: x.guessing.key, guess });
      const again = await game.play({ key: x.guessing.key, friend: true, guess });
      return [first, again].map(y => game.nailed(y.off) && /nailed it/.test(game.revealText(y, say, String).text)).join();
    };
    // 80.8 - 80.3 and 81.3 - 80.8 don't come out as exactly 0.5.
    ok('...a guess exactly 0.5 off, both ways round and through floating point', [await plays(81.5, 81), await plays(81.5, 82), await plays(80.8, 80.3), await plays(80.8, 81.3)].every(y => y === 'true,true'));
    ok('...0.51 and 0.6 off aren\'t', [await plays(81.51, 81), await plays(81.6, 81)].every(y => y === 'false,false'));
  }
  // The rest starts from the grades as they were.
  save([ca(1, 'Made-up Unit 1 Test', 40, 50), ca(2, 'Made-up Homework', 9, 10), ca(3, 'Made-up Midterm Exam', 81, 100), ca(4, 'Made-up Homework 2', 10, 10)]);
  grades.gradesView(undefined, { assignments: true });

  // ── the AI answers one word, whatever it writes ──
  save([...[ca(1, 'Made-up Unit 1 Test', 40, 50), ca(2, 'Made-up Homework', 9, 10), ca(3, 'Made-up Midterm Exam', 81, 100), ca(4, 'Made-up Homework 2', 10, 10)], ca(5, 'Made-up Final', 93, 100)]);
  set({ gradeGame: true, gradeGameAi: true });
  const s = require(path.join(proj, '19-settings.js')).read();
  const fin = grades.gradesView(s, { assignments: true }).classes[0].assignments.find(x => x.id === '5');
  ok('a new final is hidden', fin.guessing);
  let prompt = null;
  r = await game.play({ key: fin.guessing.key, ai: 'is it 93?' }, { s, complete: async x => { prompt = x; return { ok: true, text: 'Yes! It is 93%, great job.' }; } });
  ok('AI: only its yes comes back, never the rest', r.ok && r.answer === 'yes' && JSON.stringify(r).indexOf('93%') < 0, JSON.stringify(r));
  ok('...it was told the score and to say one word', /93%/.test(prompt.prompt) && /exactly one word/.test(prompt.system) && prompt.think === false);
  r = await game.play({ key: fin.guessing.key, ai: 'what is it?' }, { s, complete: async () => ({ ok: true, text: 'It is ninety-three.' }) });
  ok('...anything else is Not sure', r.ok && r.answer === 'unsure');
  r = await game.play({ key: fin.guessing.key, give: true }, { s });
  ok('Just show me: the score, no guess', r.ok && r.skipped && r.percent === 93 && r.guess === null);

  {
    const before = fs.readFileSync(game.FILE, 'utf8');
    r = await game.play({ key: fin.guessing.key, friend: true, ai: 'is it 93?' }, { s, complete: async () => ({ ok: true, text: 'Yes! It is 93%.' }) });
    ok('someone else can ask the AI too, one word back and nothing kept', r.ok && r.answer === 'yes' && !/93%/.test(JSON.stringify(r)) && fs.readFileSync(game.FILE, 'utf8') === before, JSON.stringify(r));
    r = await game.play({ key: fin.guessing.key, friend: true, ai: 'is it 93?' }, { s: { ...s, gradeGameAi: false }, complete: async () => ({ ok: true, text: 'Yes' }) });
    ok('...only with its switch on', !r.ok && r.why === 'aioff');
    r = await game.play({ key: fin.guessing.key, friend: true, guess: 90 }, { s });
    ok('...and on a grade that was just shown, there\'s no owner\'s guess to compare', r.ok && r.owner === null && r.off === 3);
  }

  // ── off again: the file goes, everything shows ──
  save([ca(5, 'Made-up Final', 93, 100), ca(6, 'Made-up Test 3', 50, 100)]);
  set({ gradeGame: false });
  view = grades.gradesView(undefined, { assignments: true });
  ok('off: everything shows and the file is gone', view.classes[0].assignments.every(x => x.score !== null) && !fs.existsSync(game.FILE));

  // Settings → Grades shows the switch, its words and the AI one.
  d = open(proj).document;
  ok('Settings → Grades: the switch, off', d.querySelector('[data-bool-key="gradeGame"]') && !d.querySelector('[data-bool-key="gradeGame"]').checked && d.getElementById('grade-game-more').hidden &&
    d.querySelector('[data-key="gradeGameWords"]').value === 'final, exam, midterm, test');

  windows.forEach(x => x.close());
  T.done();
})();
