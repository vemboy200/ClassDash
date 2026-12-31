// Guess my grade when grades arrive together, twice under one name, or go
// missing from a check and come back. Made-up data only.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const proj = T.makeProject({ 'settings.json': { language: 'en', gradeGame: true } });
process.chdir(proj);
const game = require(path.join(proj, '70-grade-game.js'));
const s = { gradeGame: true };
const item = (title, percent, extra = {}) => ({ title, due: '2026-12-21', score: percent, possible: 100, percent, ...extra });
const see = (...assignments) => game.apply([{ class: 'Made-up History', source: 'q', percent: 85, assignments }], s)[0];
const hidden = c => c.assignments.filter(a => a.guessing).map(a => a.title + (a.assigned ? ' ' + a.assigned.slice(-2) : ''));
const start = (...old) => { fs.rmSync(game.FILE, { force: true }); see(...old); };
const old = item('Homework 1', 90, { due: '2026-12-01' });

start(old);
let c = see(old, item('Unit 5 Test', 71), item('Homework 2', 95));
ok('a test and homework in one check: the test is hidden', hidden(c).join() === 'Unit 5 Test' && c.guessing, hidden(c).join());
c = see(old, item('Homework 3', 100), item('Unit 5 Test', 71), item('Homework 2', 95));
ok('...and stays hidden when something else is posted', hidden(c).join() === 'Unit 5 Test');
c = see(old, item('Final exam', 64), item('Unit 5 Test', 71));
ok('two tests in one class: both hidden, each its own', hidden(c).length === 2 && new Set(c.assignments.filter(a => a.guessing).map(a => a.guessing.key)).size === 2);

start(old);
see(old, item('Unit 5 Test', 71));
see(old);
c = see(old, item('Unit 5 Test', 71));
ok('missing from one check, then back: still hidden', hidden(c).join() === 'Unit 5 Test', JSON.stringify(hidden(c)));
see(old, { ...item('Unit 5 Test', 71), percent: null, score: null });
c = see(old, item('Unit 5 Test', 74));
ok('ungraded, then graded again: still hidden', hidden(c).join() === 'Unit 5 Test');

const a = item('Unit 5 Test', 71, { assigned: '2026-12-10' }), b = item('Unit 5 Test', 88, { assigned: '2026-12-11' });
start(old);
c = see(old, b, a);
const keys = c.assignments.filter(x => x.guessing).map(x => x.guessing.key);
ok('two with the same name and date: guessed one at a time', keys.length === 2 && keys[0] !== keys[1], JSON.stringify(keys));
start(old, a);
c = see(b, old, a);
ok('...a second one posted later is hidden, and the first isn\'t', hidden(c).join() === 'Unit 5 Test 11', JSON.stringify(hidden(c)));

// The progress report couldn't be read: the test isn't listed, but the class's grade has it in it.
start(old);
see(old, item('Unit 5 Test', 71));
c = see(old);
ok('the test missing from the list: its class is still hidden', c.guessing && c.percent === null, JSON.stringify(c));
c = see(old, item('Unit 5 Test', 71));
ok('...and the test is there to guess when it\'s back', hidden(c).join() === 'Unit 5 Test' && !Object.values(JSON.parse(fs.readFileSync(game.FILE)).pending)[0].missing);
see(old);
{
  const f = JSON.parse(fs.readFileSync(game.FILE));
  for (const p of Object.values(f.pending)) p.missing = new Date(Date.now() - 8 * 864e5).toISOString();
  fs.writeFileSync(game.FILE, JSON.stringify(f));
  c = see(old);
  ok('...gone for over a week: the class shows again', !c.guessing && c.percent === 85);
}
start(old);
c = see(old, item('Unit 5 Test', 0, { missing: true, extra: { 'Scored As': '0 F' } }));
{
  const a = c.assignments.find(x => x.guessing);
  ok('a hidden test isn\'t marked missing, and its extra columns are hidden', a && a.missing === false && a.extra === null, JSON.stringify(a));
}

// Q's older work is numbered by where it is in the progress report, so new work shifts the numbers.
const report = (...list) => list.map((a, i) => ({ ...a, id: `report-${i}` }));
start(...report(old, item('Essay', 80)));
c = see(...report(old, item('Unit 5 Test', 71), item('Homework 2', 95), item('Essay', 80)));
ok('two new things in one check, and the numbers shift: the test is hidden, old work isn\'t', hidden(c).join() === 'Unit 5 Test', hidden(c).join());
c = see(old, item('Unit 5 Test', 71, { id: '2590001' }), item('Essay', 80));
ok('...the same one with an id from Q\'s page', hidden(c).join() === 'Unit 5 Test' && Object.keys(JSON.parse(fs.readFileSync(game.FILE)).pending).length === 1);

// A file from before, by id: nothing already seen is hidden, a guess and a game being played are kept.
{
  const list = [item('Unit 4 Test', 60, { id: '2580001' }), ...report(old, item('Midterm', 77)), item('Unit 5 Test', 71, { id: '2590001' })];
  const k = a => game.keyOf({ source: 'q', class: 'Made-up History' }, a);
  fs.writeFileSync(game.FILE, JSON.stringify({ known: list.map(k), pending: { [k(list[3])]: { at: 'x', questions: [{ ask: 'president', answer: 'yes' }] } }, done: { [k(list[2])]: { guess: 70, off: 7, questions: 1, at: 'x' } } }));
  c = see(...list, item('Final exam', 64, { id: '2590002' }));
  const by = t => c.assignments.find(a => a.title === t);
  ok('from before: what was seen stays shown, new work is hidden', hidden(c).join() === 'Unit 5 Test,Final exam' && by('Unit 4 Test').percent === 60, hidden(c).join());
  ok('...with the guess and the questions so far', by('Midterm').guessed.guess === 70 && by('Unit 5 Test').guessing.questions.length === 1);
}

(async () => {
  // The answer comes from the one asked about, not the other.
  const grades = require(path.join(proj, 'services/q/40-grades.js'));
  fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', gradeGame: true, gradesProvider: 'q', gradesAddress: 'https://q.school.test' }));
  const save = (...assignments) => fs.writeFileSync('grades.json', JSON.stringify({ readAt: new Date().toISOString(), classes: [{ class: 'Made-up History', percent: 80, grade: 'B-', assignments }] }));
  fs.rmSync(game.FILE, { force: true });
  save(old); grades.gradesView();
  save(b, old, a);
  const view = () => grades.gradesView(undefined, { assignments: true }).classes[0].assignments;
  const key = assigned => view().find(x => x.assigned === assigned).guessing.key;
  const first = key('2026-12-10'), second = key('2026-12-11');
  const r = await game.play({ key: second, guess: 80 });
  ok('...guessing one shows its own score', r.ok && r.percent === 88, JSON.stringify(r));
  ok('...and leaves the other hidden', !!view().find(x => x.assigned === '2026-12-10').guessing && !view().find(x => x.assigned === '2026-12-11').guessing);
  const r2 = await game.play({ key: first, guess: 70 });
  ok('...to be guessed next', r2.ok && r2.percent === 71 && r2.off === 1, JSON.stringify(r2));

  // One guessed while the AI is still thinking about another.
  fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', gradeGame: true, gradeGameAi: true, gradesProvider: 'q', gradesAddress: 'https://q.school.test', aiChatProvider: 'ollama', aiChatModel: 'made-up' }));
  fs.rmSync(game.FILE, { force: true });
  save(old); grades.gradesView();
  save(old, item('Test A', 71), item('Test B', 60));
  const of = t => view().find(x => x.title === t);
  const keyA = of('Test A').guessing.key, keyB = of('Test B').guessing.key;
  const settings = require(path.join(proj, '19-settings.js')).read();
  const slow = await game.play({ key: keyA, ai: 'did I do well?' }, { s: settings, complete: async () => { await game.play({ key: keyB, guess: 58 }); return { ok: true, text: 'YES' }; } });
  ok('a slow AI answer doesn\'t undo another guess', slow.ok && of('Test B').percent === 60 && !of('Test B').guessing, JSON.stringify([slow, of('Test B')]));
  ok('...and is kept', of('Test A').guessing.questions.length === 1);
})();
