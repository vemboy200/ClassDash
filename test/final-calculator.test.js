// "What do I need on the final?": the arithmetic (79-final-grade.js) against
// examples worked out by hand, and the form in the Grades center
// (72-final-calculator.js). Made-up classes and scores throughout.
process.env.CLASSDASH_GRADES_STORE = 'file';
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-6;
const { JSDOM, VirtualConsole } = T.jsdom();

const windows = [];
function open(proj) {
  T.redraw(proj);
  const errors = [];
  const w = new JSDOM(fs.readFileSync(path.join(proj, 'summary.html'), 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://classdash.localhost/summary.html', virtualConsole: new VirtualConsole(),
    beforeParse(win) { win.setTimeout = () => 0; win.setInterval = () => 0; win.addEventListener('error', e => errors.push(e.message)); } }).window;
  windows.push(w);
  w.pageErrors = errors;
  return w;
}

(async () => {
  const proj = T.makeProject({ 'settings.json': { language: 'en' } });
  process.chdir(proj);
  const F = require(path.join(proj, '79-final-grade.js'));
  const need = q => F.finalNeed(q);
  const cat = (name, weight, earned, possible) => ({ name, weight, earned, possible });
  const lacks = r => r.missing.map(m => m.what + (m.name ? ':' + m.name : '')).join();

  // ── a set share of the grade ──
  // 85 now, final 20%: 0.8 × 85 = 68, and (90 − 68) / 0.2 = 110.
  let r = need({ mode: 'worth', now: 85, worth: 20, target: 90 });
  ok('share: 85% now, worth 20%, for 90% needs 110%: out of reach', r.kind === 'out' && near(r.need, 110) && near(r.at0, 68) && near(r.at100, 88), JSON.stringify(r));
  // (80 − 68) / 0.2 = 60.
  r = need({ mode: 'worth', now: 85, worth: 20, target: 80 });
  ok('...and 60% for 80%', r.kind === 'need' && near(r.need, 60) && r.needPoints === null);
  r = need({ mode: 'worth', now: 95, worth: 10, target: 80 });
  ok('...95% now, worth 10%: 85.5 even with a 0, so 80% is safe', r.kind === 'already' && near(r.at0, 85.5));
  r = need({ mode: 'worth', now: null, worth: 100, target: 70 });
  ok('...worth everything: the target itself, today\'s grade not needed', r.ok && near(r.need, 70));
  ok('...exactly 100% is still in reach', need({ mode: 'worth', now: 80, worth: 50, target: 90 }).kind === 'need' && near(need({ mode: 'worth', now: 80, worth: 50, target: 90 }).need, 100));

  // ── points ──
  // 340/400, final out of 100: 90% of 500 is 450, so 110 points.
  r = need({ mode: 'points', earned: 340, possible: 400, points: 100, target: 90 });
  ok('points: 340/400 and a 100-point final, for 90% needs 110 points', r.kind === 'out' && near(r.needPoints, 110) && near(r.now, 85));
  // 80% of 450 is 360, so 20 of 50 points.
  r = need({ mode: 'points', earned: 340, possible: 400, points: 50, target: 80 });
  ok('...a 50-point one for 80%: 20 points, 40%', r.kind === 'need' && near(r.need, 40) && near(r.needPoints, 20));
  r = need({ mode: 'points', earned: 0, possible: 0, points: 50, target: 80 });
  ok('...nothing graded yet: the final is the grade', near(r.need, 80) && r.now === null);

  // ── weighted categories ──
  // Tests 60%: 90/100. Homework 20%: 40/50. The final, 20%, is its own
  // category: 54 + 16 = 70, so 80% needs 10/20 = 50%. Now: 70/80 = 87.5%.
  const three = [cat('Tests', 60, 90, 100), cat('Homework', 20, 40, 50), cat('Final', 20, 0, 0)];
  r = need({ mode: 'cat', cats: three, cat: 2, points: 150, target: 80 });
  ok('a final in its own category, empty until now: 50%, 75 of 150 points', r.kind === 'need' && near(r.need, 50) && near(r.needPoints, 75), JSON.stringify(r));
  ok('...its weight is spread over the others in today\'s grade', near(r.now, 87.5) && near(r.at0, 70) && near(r.at100, 90) && r.weights === 100 && !r.waiting.length);
  ok('...and the points aren\'t needed for the percent', near(need({ mode: 'cat', cats: three, cat: 2, points: null, target: 80 }).need, 50) && need({ mode: 'cat', cats: three, cat: 2, points: null, target: 80 }).needPoints === null);
  // The same as a category that isn't listed yet.
  r = need({ mode: 'cat', cats: three.slice(0, 2), cat: 'new', weight: 20, target: 80 });
  ok('...the same typed in as a new category', near(r.need, 50) && near(r.now, 87.5));
  // In Tests, beside 90/100, out of 100: Homework gives 16 of 80, Tests
  // 60 × (90 + x) / 200. For 85% of the 80 (68): (90 + x) = 52 × 200 / 60 =
  // 173.33, x = 83.33.
  r = need({ mode: 'cat', cats: three, cat: 0, points: 100, target: 85 });
  ok('a final among the Tests: 83.33 of 100', r.kind === 'need' && near(r.need, 250 / 3) && near(r.needPoints, 250 / 3), JSON.stringify(r));
  ok('...with the empty Final category still spread, and named', r.waiting.join() === 'Final');
  // Weights of 60 and 20 alone, add up to 80: shares of 80.
  r = need({ mode: 'cat', cats: three.slice(0, 2), cat: 0, points: 100, target: 85 });
  ok('weights that add up to 80: shares of the 80', near(r.need, 250 / 3) && r.weights === 80);
  // 60, 20 and 40 = 120. As shares: (54 + 16 + 40x) / 120 = 0.8, x = 0.65.
  // Canvas's way, undivided: 70 + 40x = 80, x = 0.25.
  const over = [three[0], three[1], cat('Final', 40, 0, 0)];
  ok('weights that add up to 120: shares of the 120', near(need({ mode: 'cat', cats: over, cat: 2, target: 80 }).need, 65));
  r = need({ mode: 'cat', cats: over, cat: 2, target: 80, capAt100: true });
  ok('...but Canvas doesn\'t scale down past 100', near(r.need, 25) && r.weights === 120 && near(r.now, 87.5));
  ok('...and does scale up below it', near(need({ mode: 'cat', cats: three.slice(0, 2), cat: 0, points: 100, target: 85, capAt100: true }).need, 250 / 3));
  r = need({ mode: 'cat', cats: [three[0], cat('Practice', 0, 5, 10)], cat: 1, points: 10, target: 95 });
  ok('a category worth nothing: it can\'t change the grade', r.kind === 'none' && !r.reached && near(r.at0, 90));
  ok('...reached or not is still told', need({ mode: 'cat', cats: [three[0], cat('Practice', 0, 5, 10)], cat: 1, points: 10, target: 90 }).reached);
  // Extra credit: 105/100 in a category stays over 100.
  ok('over 100% in a category counts', near(need({ mode: 'cat', cats: [cat('Tests', 50, 105, 100)], cat: 'new', weight: 50, target: 90 }).need, 75));

  // ── asking, never filling in ──
  ok('a missing weight is asked for by name', lacks(need({ mode: 'cat', cats: [cat('Tests', null, 90, 100), three[1]], cat: 1, points: 10, target: 80 })) === 'weight:Tests');
  ok('...not for a category with nothing graded', need({ mode: 'cat', cats: [three[0], cat('Projects', null, 0, 0)], cat: 0, points: 10, target: 80 }).ok);
  ok('...the final\'s points, category, weight and target', lacks(need({ mode: 'cat', cats: three, cat: 0, points: null, target: null })) === 'points,target' &&
    lacks(need({ mode: 'cat', cats: three, cat: null, target: 80 })) === 'cat' && lacks(need({ mode: 'cat', cats: three, cat: 'new', weight: null, target: 80 })) === 'weight');
  ok('...today\'s grade and the share', lacks(need({ mode: 'worth', now: null, worth: null, target: 80 })) === 'worth,now' && lacks(need({ mode: 'worth', now: 80, worth: 120, target: 80 })) === 'worth');
  ok('...points so far, and a 0-point final', lacks(need({ mode: 'points', earned: null, possible: -1, points: 0, target: 80 })) === 'earned,possible,points');
  ok('...all the weights 0', lacks(need({ mode: 'cat', cats: [cat('Tests', 0, 9, 10)], cat: 0, points: 10, target: 80 })) === 'weights');
  ok('a score needed rounds up, a grade reached down', F.roundUp(83.3333, 1) === 83.4 && F.roundUp(50, 1) === 50 && F.roundUp(60.00000001, 1) === 60 && F.roundDown(89.996, 2) === 89.99 && F.roundDown(88, 2) === 88);
  ok('the letters are the scale the app guesses on', JSON.stringify([95, 90, 89.9, 70, 60, 59].map(F.letterFor)) === '["A","A","B","C","D","F"]');

  // ── what's known about a class ──
  const wk = (title, category, score, possible, more = {}) => ({ title, category, score, possible, ...more });
  const cls = { class: 'Made-up Biology', source: 'q', percent: 85, estimate: null, categories: ['Tests'], typedWeights: null, report: null, totals: { earned: 49, possible: 60, percent: 81.67 }, upcoming: [], assignments: [] };
  let d = F.classData({ ...cls, typedWeights: { Tests: 60, Labs: 40 }, assignments: [wk('T1', 'Tests', 45, 50), wk('T2', 'Tests', 0, 50, { excused: true }), wk('T3', 'Tests', 1, 50, { omitted: true }),
    wk('L1', 'Labs', 9, 10), wk('Bonus', 'Labs', 2, 5, { extraCredit: true }), wk('Rubric', 'Labs', 4, 10, { points: 8 }), wk('Final', 'Tests', null, 100), wk('Lost', 'Labs', null, 10, { missing: true }), wk('EX', 'Labs', null, 10, { scoreText: 'EX' })] });
  ok('Q categories: excused, dropped and ungraded work out, extra credit and Q\'s own points in', JSON.stringify(d.cats) === JSON.stringify([cat('Tests', 60, 45, 50), cat('Labs', 40, 19, 20)].map(x => ({ name: x.name, weight: x.weight, earned: x.earned, possible: x.possible }))), JSON.stringify(d.cats));
  ok('...the ungraded final offered, not missing or excused work', JSON.stringify(d.work) === JSON.stringify([{ title: 'Final', possible: 100, category: 'Tests' }]) && d.missing === 1 && d.mode === 'cat' && d.typed);
  ok('Q points that don\'t land on its grade aren\'t filled in', F.classData(cls).points === null && F.classData(cls).mode === 'worth' && F.classData(cls).now === 85);
  d = F.classData({ ...cls, percent: 81.7 });
  ok('...and are when they do', d.mode === 'points' && d.points.earned === 49 && d.points.possible === 60);
  d = F.classData({ ...cls, upcoming: [{ title: 'Quiz 9' }, { title: 'Old one', overdue: true }, { title: 'quiz 8' }], assignments: [wk('Quiz 8', null, 5, 10)] }, [{ assignments: [wk('Essay', 'Writing', null, 40)] }]);
  ok('work from the to-do list and linked places, not what\'s scored or overdue', JSON.stringify(d.work.map(w => [w.title, w.possible, w.category])) === '[["Essay",40,null],["Quiz 9",null,null]]', JSON.stringify(d.work));
  d = F.classData({ ...cls, percent: null, guessing: true, assignments: [wk('Midterm', 'Tests', null, 100, { guessing: { key: 'k' } })] });
  ok('a class being guessed: its name and nothing else', JSON.stringify(d) === JSON.stringify({ name: 'Made-up Biology', source: 'q', guessing: true }));

  // ── the form ──
  const base = { language: 'en', canvas: 'https://made-up.instructure.example', canvasToken: 'made-up-token' };
  const settings = more => fs.writeFileSync(path.join(proj, 'settings.json'), JSON.stringify({ ...base, ...more }));
  settings();
  const grades = require(path.join(proj, 'services/q/40-grades.js'));
  const ca = (id, name, group, score, possible) => grades.canvasAssignment({ id, name, points_possible: possible, assignment_group_id: group, submission: score === null ? {} : { score } });
  const weighting = grades.canvasWeighting({ apply_assignment_group_weights: true }, [{ id: 1, name: 'Made-up Tests', group_weight: 60 }, { id: 2, name: 'Made-up Homework', group_weight: 20 }, { id: 3, name: 'Made-up Exam <i>', group_weight: 20 }]);
  const HIST = 'Made-up History', ART = 'Made-up Art';
  const work = [ca(1, 'Made-up Unit Test', 1, 90, 100), ca(2, 'Made-up Sheet', 2, 40, 50), ca(3, 'Made-up Final </script>', 3, null, 150)];
  const save = list => grades.saveCanvasGrades([{ name: HIST, enrollments: [{ type: 'student', computed_current_score: 87.5 }] }, { name: ART, enrollments: [{ type: 'student', computed_current_score: 95 }] }],
    { [HIST]: list, [ART]: [ca(9, 'Made-up Sketch', 7, 19, 20)] }, new Date(), { [HIST]: weighting });
  save(work);
  let w = open(proj);
  const el = id => w.document.getElementById('fc' + (id ? '-' + id : ''));
  const set = (id, v) => { const f = typeof id === 'string' ? el(id) : id; f.value = v; f.dispatchEvent(new w.Event(f.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const pick = name => set('class', [...el('class').options].find(o => o.textContent === name).value);
  const text = () => el('answer').textContent;
  const notes = () => el('notes').textContent;
  const seen = id => !el(id + '-row').hidden;
  ok('it\'s at the top of the Grades center, folded, with no page errors', el() && !el().open && el().parentElement.classList.contains('gc-classes') && el().parentElement.firstElementChild === el() && !w.pageErrors.length, w.pageErrors.join());
  ok('...nothing until a class is picked', el('form').hidden);
  pick(HIST);
  ok('a weighted Canvas class: its categories filled in, asks for the rest', !el('form').hidden && el('mode').value === 'cat' && el('cats').querySelectorAll('input').length === 9 &&
    el('cats').querySelector('input').value === '60' && text() === 'Still needed: its category, the grade you want.', text());
  set('work', '0');
  ok('picking the final fills in its category and points', el('cat').value === '2' && el('points').value === '150');
  set('target', 'B');
  ok('the answer, in percent and points', text() === 'You need 50% on it (75 of 150 points) to get a B (80%).', text());
  ok('...says today\'s grade, the letter scale and that it\'s an estimate', /your grade is 87.5% now/.test(notes()) && /plain scale/.test(notes()) && /This is an estimate/.test(notes()), notes());
  set('target', 'percent');
  ok('a percent target asks for its number', seen('percent') && text() === 'Still needed: the grade you want.');
  set('percent', '92');
  // 70 + 20x = 92, so 110%; a perfect one gets 90%.
  ok('out of reach is said plainly', text() === "You'd need 110% (165 of 150 points) to get 92%, so it's out of reach without extra credit. A 100% would get you 90%.", text());
  set('percent', '70');
  ok('...and so is already having it', text() === 'You already have 70%, even with a 0 on it: that would leave you at 70%.', text());
  set(el('cats').querySelector('input[data-is="weight"][data-cat="0"]'), '');
  ok('a weight taken out is asked for, not guessed', text() === 'Still needed: the weight of Made-up Tests.', text());
  set(el('cats').querySelector('input[data-is="weight"][data-cat="0"]'), '30');
  ok('a corrected one that no longer lands on Canvas\'s grade warns', el('notes').querySelector('.fc-warn') && /but Canvas says 87.5%/.test(notes()) && /add up to 70%/.test(notes()), notes());
  set('mode', 'worth');
  ok('as a share of the grade: today\'s grade filled in, the share asked', seen('worth') && seen('now') && !seen('cat') && el('cats').hidden && el('now').value === '87.5' && /how much of the grade/.test(text()), text());
  const kept = w.localStorage.getItem('classdash-final-calculator');
  ok('kept on this computer: the choices, no grades or category numbers', /"mode":"worth"/.test(kept) && /"percent":70/.test(kept) && !/87\.5|earned|now/.test(kept), kept);
  pick(ART);
  ok('an unweighted class starts without the other\'s choices', el('mode').value !== 'cat' && el('target').value === '');
  pick(HIST);
  ok('...and the last choices come back, with fresh numbers', el('mode').value === 'worth' && el('percent').value === '70' && el('cats').querySelector('input').value === '60');
  el('reset').click();
  ok('Start over forgets them', el('mode').value === 'cat' && el('target').value === '' && !w.localStorage.getItem('classdash-final-calculator').includes(HIST));

  // ── Hide ──
  ok('shown while grades are', !el().classList.contains('fc-off'));
  w.document.querySelector('.grades-toggle').click();
  ok('Hide covers it at once', el().classList.contains('fc-off'));
  const css = [...w.document.querySelectorAll('style')].map(s => s.textContent).join('');
  ok('...answer, numbers and all', css.includes('.fc.fc-off .fc-body') && !!el('answer').closest('.fc-body') && !el().querySelector('.fc-hidden').closest('.fc-body'));
  w.document.querySelector('.grades-toggle').click();
  ok('...and Show brings it back', !el().classList.contains('fc-off'));
  settings({ gradesHidden: true });
  w = open(proj);
  ok('hidden from the start when the setting is on', el().classList.contains('fc-off'));

  // ── a grade being guessed ──
  settings({ gradeGame: true });
  grades.gradesView();
  save([...work.slice(0, 2), ca(3, 'Made-up Final </script>', 3, 123, 150)]);
  w = open(proj);
  const json = JSON.parse(el('data').textContent);
  ok('a class with a grade to guess: nothing about it in the calculator', JSON.stringify(json.find(c => c.name === HIST)) === JSON.stringify({ name: HIST, guessing: true }) && json.find(c => c.name === ART).now === 95, el('data').textContent);
  pick(HIST);
  ok('...it says it\'s back after the guess', el('form').hidden && !el('guessing').hidden && /back after your guess/.test(el('guessing').textContent));
  pick(ART);
  ok('...and other classes still work', !el('form').hidden && el('guessing').hidden);

  // ── Russian ──
  settings({ language: 'ru' });
  w = open(proj);
  pick(ART); set('mode', 'worth'); set('worth', '10'); set('target', 'A');
  ok('in Russian too', /^У вас уже есть A|^Чтобы получить A/.test(text()) && !/\{\w+\}/.test(text() + notes()), text());

  for (const x of windows) x.close();
})();
