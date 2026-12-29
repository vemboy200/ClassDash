// Past semesters (86-past-grades.js): a finished semester's Q classes are kept
// before the next one's replace them, each semester gets its own graph, Q
// having no classes between semesters is no problem, and a link is offered to
// the class's next part, never moved by itself. Made-up classes only.
process.env.CLASSDASH_GRADES_STORE = 'file';
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const { JSDOM, VirtualConsole } = T.jsdom();

const S1 = { term: '1st Semester', from: '2026-08-19', to: '2026-12-21' };
const S2 = { term: '2nd Semester', from: '2027-01-11', to: '2027-06-04' };
const cls = (name, period, grade, percent, term, more = {}) => ({
  period, class: name, code: null, grade, percent, term: `Current ${term.term} Grade`,
  report: { ...term, grade, percent, earned: 1, possible: 1, scale: [] },
  assignments: [{ id: '1', title: `Made-up Final ${term.term}`, due: term.to, category: 'Tests', score: percent, possible: 100, percent, missing: false }], ...more,
});
const base = {
  language: 'en', email: 'a@b', canvas: '', canvasApiEnabled: false, gradesProvider: 'q', gradesAddress: 'q.made-up.example/Production/StudentPortal', gradesUsername: 'made-up-user',
  classLinks: [{ name: 'English', classes: ['Made-up English 1', 'Room 5 English'] }, { name: 'Bio', classes: ['Made-up Biology'] }],
  gradesWeights: { 'Made-up English 1': { Tests: 100 } },
};
const proj = T.makeProject({ 'settings.json': base, 'last-collection.json': [] });
process.chdir(proj);
const grades = require(path.join(proj, 'services/q/40-grades.js'));
const past = require(path.join(proj, '86-past-grades.js'));
const history = require(path.join(proj, '45-grade-history.js'));
const settings = require(path.join(proj, '19-settings.js'));
const page = () => {
  T.redraw(proj);
  return new JSDOM(fs.readFileSync(path.join(proj, 'summary.html'), 'utf8'), { virtualConsole: new VirtualConsole() }).window.document;
};
const readAt = async (list, at) => {
  const r = await grades.readAndSave({ s: settings.read(), now: new Date(at), reader: async () => list });
  const changes = r.ok ? history.record(grades.gradesView(undefined, { raw: true }), new Date(at)) : [];
  return { ...r, changes };
};
const eng = (g, p) => cls('Made-up English 1', '1', g, p, S1), bio = (g, p) => cls('Made-up Biology', '2', g, p, S1);

(async () => {
  // ── during the semester ──
  let r = await readAt([], '2026-10-01T18:00:00Z');
  ok('no classes and none ever read: a problem, as before', !r.ok && /found no classes/.test(r.why));
  await readAt([eng('B', 85), bio('A', 95)], '2026-10-01T18:00:00Z');
  await readAt([eng('A-', 91), bio('A', 96)], '2026-12-18T18:00:00Z');
  ok('mid-semester reads keep nothing aside', !fs.existsSync(past.FILE));
  r = await readAt([], '2026-12-18T19:00:00Z');
  ok('no classes before the semester\'s end: still a problem', !r.ok && /found no classes/.test(r.why));
  ok('...with the last grades kept', grades.readGrades().classes.length === 2);

  // ── between semesters ──
  r = await readAt([], '2026-12-29T18:00:00Z');
  ok('no classes after its end: fine', r.ok && r.noClasses && grades.readDetail(r) === 'no classes in Q right now, showing your last grades');
  const view = grades.gradesView();
  ok('...the last grades stay, as old as they are', view.ok && view.noClasses && view.classes.length === 2 && view.checkedAt === '2026-12-18T18:00:00.000Z', JSON.stringify(view));
  let doc = page();
  ok('...and the Grades list says so', !!doc.querySelector('.grades-between') && !doc.querySelector('.gc-past'));

  // ── the next semester ──
  const real = fs.readFileSync(path.join(proj, 'grades.json'), 'utf8');
  fs.writeFileSync(past.FILE, '{ broken');
  r = await readAt([cls('Made-up English 2', '1', 'C', 75, S2)], '2027-01-12T18:00:00Z');
  ok('what was kept can\'t be read: the old grades aren\'t replaced', !r.ok && /last semester/.test(r.why) && JSON.stringify(grades.readGrades().classes) === JSON.stringify(JSON.parse(real).classes), r.why);
  fs.unlinkSync(past.FILE);

  const next = [cls('Made-up English 2', '1', 'C', 75, S2), cls('Made-up Biology', '2', 'F', 40, S2)];
  r = await readAt(next, '2027-01-12T19:00:00Z');
  const kept = JSON.parse(fs.readFileSync(past.FILE, 'utf8')).classes;
  ok('both classes kept, with their work', r.ok && kept.length === 2 && kept.every(c => c.assignments.length === 1 && c.report.term === '1st Semester'), JSON.stringify(kept));
  ok('...their graphs', kept.every(c => c.points.length === 2));
  ok('...and the names and weights they had', kept[0].shown === 'English' && kept[0].weights.Tests === 100 && kept[1].shown === 'Bio');
  ok('a class going on under its name starts a new graph', history.readHistory().series['q:Made-up Biology'].points.length === 1);
  ok('...so a final turning into a first quiz is no change to notify about', r.changes.length === 0, JSON.stringify(r.changes));
  r = await readAt([next[0], cls('Made-up Biology', '2', 'D', 65, S2)], '2027-01-20T19:00:00Z');
  ok('a real change after that is one', r.changes.length === 1 && r.changes[0].to.percent === 65 && JSON.parse(fs.readFileSync(past.FILE, 'utf8')).classes.length === 2);
  r = await readAt([{ ...next[0], report: null }, { ...cls('Made-up Biology', '2', 'D', 65, S2), report: null }], '2027-01-21T19:00:00Z');
  ok('a report that can\'t be read once isn\'t a new semester', history.readHistory().series['q:Made-up Biology'].points.length === 2 && past.terms().length === 1);
  await readAt([next[0], cls('Made-up Biology', '2', 'D', 65, S2)], '2027-01-22T19:00:00Z');

  doc = page();
  const blocks = [...doc.querySelectorAll('.gc-past .gc-class')];
  ok('Past semesters in the Grades center: the term with its dates, its classes and work',
    /1st Semester/.test(doc.querySelector('.gc-past-term summary').textContent) && /2026/.test(doc.querySelector('.gc-past-term summary').textContent) &&
    blocks.length === 2 && /91%/.test(blocks[0].textContent) && /Made-up Final 1st/.test(blocks[0].textContent), doc.querySelector('.gc-past') && doc.querySelector('.gc-past').textContent);
  ok('...with a graph, and no weights to type in', blocks.every(b => b.querySelector('.gc-history-chart') && !b.querySelector('.gc-weights')));
  ok('...folded', !doc.querySelector('.gc-past details[open]'));
  ok('the Grades list has only this semester\'s', doc.querySelectorAll('.grades-list .grade-row').length === 2 && !doc.querySelector('.grades-between'));

  // ── the link ──
  const move = doc.querySelector('.link-move');
  ok('the next part of a linked class is asked about', move && move.getAttribute('data-to') === 'Made-up English 2' && /Made-up English 1/.test(move.textContent) && doc.querySelectorAll('.link-move').length === 1);
  ok('...and nothing moved by itself', settings.read().classLinks[0].classes.includes('Made-up English 1'));
  ok('a class that isn\'t offered can\'t be moved', !past.answer({ to: 'Made-up Biology', yes: true }).ok);
  const act = said => JSON.parse(T.run(proj, '21-notifier-actions.js', ['moveClassLink', Buffer.from(JSON.stringify(said)).toString('base64url')]).stdout.trim().split('\n').pop());
  ok('No: not asked again, the link stays', act({ to: 'Made-up English 2', yes: false }).ok && past.suggestions().length === 0 && settings.read().classLinks[0].classes.includes('Made-up English 1'));
  fs.writeFileSync(past.FILE, JSON.stringify({ ...JSON.parse(fs.readFileSync(past.FILE, 'utf8')), notMoved: [] }));
  ok('Yes: the new class is in the link in place of the old, the rest stays', act({ to: 'Made-up English 2', yes: true }).ok &&
    JSON.stringify(settings.read().classLinks) === JSON.stringify([{ name: 'English', classes: ['Made-up English 2', 'Room 5 English'] }, base.classLinks[1]]), JSON.stringify(settings.read().classLinks));
  ok('...and the past one keeps the name it had', past.classes().some(c => c.class === 'English' && c.past === '1st Semester') && past.suggestions().length === 0);
  ok('names: a number, A/B or Semester at the end; not a grade level', past.stem('Made-up Math 2 Semester 1') === past.stem('Made-up Math 2 Semester 2') && past.stem('Made-up GeoA') === past.stem('Made-up GeoB') &&
    past.stem('Made-up English 10') !== past.stem('Made-up English 11') && past.stem('Made-up Art 1') !== past.stem('Made-up Drama 1'));

  // ── a year with the same names again ──
  const NEXT = { term: '1st Semester', from: '2027-08-18', to: '2027-12-20' };
  r = await readAt([cls('Made-up Biology', '2', 'B', 80, NEXT)], '2027-09-01T19:00:00Z');
  ok('next year\'s 1st semester isn\'t this year\'s', r.changes.length === 0 && past.terms().map(g => `${g.term} ${g.to}`).join() === '2nd Semester 2027-06-04,1st Semester 2026-12-21', JSON.stringify(past.terms().map(g => [g.term, g.to])));

  // ── Guess my grade ──
  {
    const game = require(path.join(proj, '70-grade-game.js'));
    settings.write('gradeGame', true);
    grades.gradesView();   // what's there already is known
    const F = { term: '2nd Semester', from: '2028-01-10', to: '2028-06-02' };
    const final = { ...cls('Made-up Biology', '2', 'C', 71, NEXT) };
    final.assignments = [...final.assignments, { id: '9', title: 'Made-up Surprise Final', due: '2027-12-19', category: 'Tests', score: 71.5, possible: 100, percent: 71.5, missing: false }];
    await readAt([final], '2027-12-19T19:00:00Z');
    grades.gradesView();
    const key = Object.keys(game.read().pending)[0];
    await readAt([cls('Made-up Biology', '2', 'A', 99, F)], '2028-01-12T19:00:00Z');
    const now = grades.gradesView(undefined, { assignments: true }).classes.find(c => c.class === 'Bio');
    ok('a final not guessed in time: the new semester\'s class isn\'t hidden for it', key && now && now.assignments.every(a => a.title !== 'Made-up Surprise Final') && (!now.guessing || now.assignments.some(a => a.guessing)), JSON.stringify(now));
    const old = past.classes().find(c => c.report === null && c.guessing);
    ok('...the past one is, grade, graph and all', old && old.grade === null && old.assignments.find(a => a.title === 'Made-up Surprise Final').score === null);
    const html = page().querySelector('.gc-past').innerHTML;
    ok('...and its score is nowhere in Past semesters', !/71\.5/.test(html) && html.includes(`data-key="${key}"`));
    const shown = await game.play({ key, guess: 70 });
    ok('...but can still be guessed, and then shows', shown.ok && shown.percent === 71.5 && past.classes().some(c => c.percent === 71), JSON.stringify(shown));
  }
})();
