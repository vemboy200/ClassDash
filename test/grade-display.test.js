// How grades look (Settings → Grades): a letter guessed from a percent the
// school gave without one, letters in their own colors, the Grades center's
// small graphs on folded classes, and the center without its AI chat.
// Made-up classes.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

const base = { language: 'en', email: 'a@b', canvas: '', gradesProvider: 'q', aiProvider: 'ollama', aiModel: 'made-up:1b' };
const proj = T.makeProject({ 'settings.json': base, 'last-collection.json': [] });
process.chdir(proj);
const S = require(path.join(proj, '19-settings.js'));
const H = require(path.join(proj, '45-grade-history.js'));

const q = (cls, period, grade, percent) => ({ period, class: cls, grade, percent, term: 'S1', assignments: [] });
const list = [q('Made-up Biology', '1', 'B+', 88.4), q('Made-up Math', '2', null, 91), q('Made-up Art', '3', null, 59.5)];
fs.writeFileSync('grades.json', JSON.stringify({ checkedAt: new Date().toISOString(), triedAt: new Date().toISOString(), ok: true, classes: list }));
// Two points a class, so each has a graph.
H.record({ classes: list.map(c => ({ ...c, source: 'q', percent: c.percent - 2 })) }, new Date(Date.now() - 5 * 864e5));
H.record({ classes: list.map(c => ({ ...c, source: 'q' })) }, new Date(Date.now() - 864e5));

const errors = [];
function page(extra) {
  fs.writeFileSync('settings.json', JSON.stringify({ ...base, ...extra }));
  T.redraw(proj);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) errors.push(String(e.message)); });
  const w = new JSDOM(fs.readFileSync(path.join(proj, 'summary.html'), 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://classdash.localhost/summary.html', virtualConsole: vc,
    beforeParse(win) { win.setTimeout = () => 0; win.setInterval = () => 0; } }).window;
  return w;
}
const letters = d => Object.fromEntries([...d.querySelectorAll('#grades-section .grade-row')].map(r => [r.querySelector('.grade-class').textContent.trim(), r.querySelector('.grade-mark b')]));

// ── settings ──
ok('a color is #rrggbb', S.validate('gradeColorA', '#1F9D55').value === '#1f9d55' && !S.validate('gradeColorA', 'red').ok && !S.validate('gradeColorA', '#123" onload="x').ok);
ok('the toggles are true/false', S.validate('gradeGuess', false).ok && S.validate('gradeGraphBig', true).ok && S.validate('gradesAiHidden', true).ok && S.validate('gradeColors', true).ok);
ok('defaults: big graphs, guessing on, no colors, chat shown', (r => r.gradeGraphBig === true && r.gradeGuess === true && r.gradeColors === false && r.gradesAiHidden === false)(S.read()));

// ── the defaults ──
let w = page({}), d = w.document, L = letters(d);
ok('a percent with no letter gets a guessed one, with a *', L['Made-up Math'] && L['Made-up Math'].textContent === 'A*' && L['Made-up Math'].classList.contains('grade-guessed'), L['Made-up Math'] && L['Made-up Math'].outerHTML);
ok('...on the plain scale, so under 60 is an F', L['Made-up Art'].textContent === 'F*');
ok('...and a letter the school gave stays as it is', L['Made-up Biology'].textContent === 'B+' && !L['Made-up Biology'].classList.contains('grade-guessed'));
ok('...the Grades center guesses too', [...d.querySelectorAll('#grades-center .gc-class .grade-mark b')].map(b => b.textContent).join(',') === 'B+,A*,F*');
const shown = el => w.getComputedStyle(el).display !== 'none';
ok('no colors unless turned on', !d.body.classList.contains('grade-colors-on') && w.getComputedStyle(L['Made-up Biology']).color !== 'rgb(171, 205, 239)');
ok('each letter says its base letter, for its color: B+ is B', L['Made-up Biology'].dataset.grade === 'B' && L['Made-up Math'].dataset.grade === 'A');
ok('the center has its AI chat', shown(d.querySelector('#grades-center .gc-ai')) && !d.body.classList.contains('gc-no-ai'));
ok('big graphs: no small-graph class', !d.body.classList.contains('gc-small-graphs'));
ok('Settings → Grades has the four switches and five colors, colors folded away while off',
  ['gradeGraphBig', 'gradeGuess', 'gradeColors', 'gradesAiHidden'].every(k => d.querySelector(`[data-bool-key="${k}"]`)) && d.querySelectorAll('#grade-colors-row input[type="color"]').length === 5 && d.getElementById('grade-colors-row').hidden);
const box = d.querySelector('[data-bool-key="gradeColors"]');
box.checked = true; box.dispatchEvent(new w.Event('change', { bubbles: true }));
ok('...and ticking Color shows them', !d.getElementById('grade-colors-row').hidden);
// Without a reload: the page itself changes as the settings do.
ok('...and colors the letters at once', d.body.classList.contains('grade-colors-on'));
const pick = d.querySelector('[data-key="gradeColorB"]');
pick.value = '#123456'; pick.dispatchEvent(new w.Event('input', { bubbles: true }));
ok('a new color shows while it\'s being picked', d.body.style.getPropertyValue('--grade-b') === '#123456');
const flip = (k, on) => { const x = d.querySelector(`[data-bool-key="${k}"]`); x.checked = on; x.dispatchEvent(new w.Event('change', { bubbles: true })); };
flip('gradeGuess', false);
ok('guessing off: the guess goes at once', !shown(L['Made-up Math']) && shown(L['Made-up Biology']));
flip('gradeGuess', true);
ok('...and comes back', shown(L['Made-up Math']));
flip('gradesAiHidden', true);
ok('hiding the chat: gone at once', !shown(d.querySelector('#grades-center .gc-ai')));
flip('gradeGraphBig', false);
ok('small graphs at once', d.body.classList.contains('gc-small-graphs'));
w.close();

// ── everything switched ──
w = page({ gradeGuess: false, gradeColors: true, gradeColorB: '#123456', gradeColorA: '#abcdef', gradeGraphBig: false, gradesAiHidden: true });
d = w.document; L = letters(d);
ok('guessing off: no letter shows where the school gave none', d.body.classList.contains('grade-guess-off') && w.getComputedStyle(L['Made-up Math']).display === 'none' && /91%/.test(L['Made-up Math'].parentNode.textContent));
ok('colors: B+ takes B\'s color', d.body.classList.contains('grade-colors-on') && d.body.style.getPropertyValue('--grade-b') === '#123456' && L['Made-up Biology'].dataset.grade === 'B');
ok('graphs small while folded: the page says so', d.body.classList.contains('gc-small-graphs'));
ok('...the graph is still in each summary, for the small one', d.querySelectorAll('#grades-center .gc-class > summary .gc-history-chart').length === 3);
ok('chat hidden: no chat, the classes take the width', d.body.classList.contains('gc-no-ai') && w.getComputedStyle(d.querySelector('#grades-center .gc-ai')).display === 'none');
w.document.defaultView.toggleGradesCenter(true);
ok('...and opening the center without it is fine', !d.getElementById('grades-center').hidden);
w.close();

w = page({ gradeColors: true, gradeColorA: '#abcdef' });
L = letters(w.document);
ok('a guessed letter is colored too', L['Made-up Math'].dataset.grade === 'A' && w.document.body.style.getPropertyValue('--grade-a') === '#abcdef');
w.close();
fs.writeFileSync('settings.json', JSON.stringify({ ...base, gradeColors: true, gradeColorA: 'red;background:url(x)' }));
T.redraw(proj);
ok('a hand-edited color that isn\'t #rrggbb is left out', !/url\(x\)/.test(fs.readFileSync(path.join(proj, 'summary.html'), 'utf8')));

// ── "F students are inventors" ──
w = page({}); d = w.document;
const desk = d.getElementById('gc-invent');
ok('an F (Made-up Art) puts the inventor desk at the bottom of the Grades center', desk && desk.closest('.gc-classes') && desk.querySelector('#gc-cb svg .gc-cb-port') && desk.querySelector('#gc-lead svg'));
ok('...marked as a guess-only F, since Art\'s F is guessed', desk.hasAttribute('data-guessed-only'));
ok('...the quote in a box above the desk, with who said it', (box => box && /F students are inventors/.test(box.querySelector('.gc-invent-quote').textContent) && /Azoulay/.test(box.querySelector('.gc-invent-by').textContent) && box.compareDocumentPosition(d.getElementById('gc-desk')) & 4)(desk.querySelector('.gc-invent-box')));
ok('...and under it, in the same box: not advice, and the Chromebook warning', /not actual advice/.test(desk.querySelector('.gc-invent-box .gc-invent-warn').textContent) && /joke/i.test(desk.querySelector('.gc-invent-box .gc-invent-warn').textContent));
ok('...and no instructions: nothing in the status line before the graphite goes in', [...desk.querySelectorAll('.gc-invent-status > span')].every(x => !shown(x)));
w.inventorInsert();
ok('lead in: it smokes', desk.classList.contains('gc-smoking') && d.querySelectorAll('#gc-desk .gc-puff').length >= 1 && shown(desk.querySelector('.gc-invent-smoking')));
w.inventorBoom();
ok('...then blows up', desk.classList.contains('gc-done') && !desk.classList.contains('gc-smoking') && d.querySelectorAll('#gc-desk .gc-spark').length === 40 && !shown(d.getElementById('gc-lead')));
w.inventorReset();
ok('New Chromebook starts over', !desk.classList.contains('gc-done') && !d.querySelector('#gc-desk .gc-spark, #gc-desk .gc-puff') && d.getElementById('gc-lead').style.left === '320px');
w.close();
w = page({ gradeGuess: false });
ok('guessing off hides a desk only a guessed F made', w.getComputedStyle(w.document.getElementById('gc-invent')).display === 'none');
w.close();
fs.writeFileSync('grades.json', JSON.stringify({ checkedAt: new Date().toISOString(), triedAt: new Date().toISOString(), ok: true, classes: [q('Made-up Art', '3', 'F', 52), q('Made-up Math', '2', null, 91)] }));
w = page({ gradeGuess: false });
ok('an F the school gave stays, guessing or not', (x => x && !x.hasAttribute('data-guessed-only') && w.getComputedStyle(x).display !== 'none')(w.document.getElementById('gc-invent')));
w.close();
fs.writeFileSync('grades.json', JSON.stringify({ checkedAt: new Date().toISOString(), triedAt: new Date().toISOString(), ok: true, classes: [q('Made-up Math', '2', null, 91)] }));
w = page({});
ok('no F, no desk', !w.document.getElementById('gc-invent') && !w.document.getElementById('gc-desk'));
w.close();
ok('the page script runs clean', errors.length === 0, errors.join('\n'));
