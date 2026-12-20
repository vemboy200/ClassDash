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
  ok('age jokes: can drink (21+), in my 70s, not retired, not dead', game.answer(a, 'drink') === 'yes' && game.answer(a, 'seventies') === 'yes' && game.answer(a, 'retired') === 'yes' && game.answer(a, 'dead') === 'no');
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
  ok('...the presets, with the class average one (stats)', box.querySelectorAll('.gg-presets:not(.gg-temps) button').length === 6 && !box.querySelector('[data-ask="pass"]') && box.querySelector('[data-ask="drink"]'));
  ok('...no AI box while that switch is off', !box.querySelector('.gg-ai'));
  ok('...the °F clothing questions, with no note giving the cutoffs away', box.querySelectorAll('.gg-temps button').length === 4 && box.querySelector('[data-ask="jacket"]') && !/Fahrenheit|under 60/.test(box.textContent));
  ok('...and a note that the ages are US ones', /US ages: 18 to vote, 21 to drink/.test(box.querySelector('.gg-note').textContent));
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
