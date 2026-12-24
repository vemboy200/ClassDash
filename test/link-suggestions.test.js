// Link suggestions: which pairs look like the same work (and which only
// nearly do), the line on the card, "Not the same", and the home API.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { suggestLinks, pairKey, readTitle } = require('../src/71-link-suggestions.js');

// ── the table: two titles, due this many days apart, and whether to suggest ──
const day = n => new Date(2026, 9, 14 + n, 23, 59);
const GC = 'Google Classroom', EDP = 'Edpuzzle', CANVAS = 'Canvas';
const item = (id, platform, title, extra = {}) => ({ id, platform, title, class: 'History', due: day(0), link: null, description: null, open: true, ...extra });
const pair = (a, b, ea = {}, eb = {}) => suggestLinks([item('a', GC, a, ea), item('b', EDP, b, eb)]).length === 1;

const SAME = [
  ['Causes of WW1', 'Causes of WW1', 0],
  ['Edpuzzle: Causes of WW1', 'Causes of WWI', 0],
  ['Causes of World War I (video)', 'causes of ww1', 1],
  ['📺 Cell Division!!!', 'Cell division', 0],
  ['Ch. 4 reading', 'Chapter 4 Reading', 0],
  ['Ch.4', 'Chapter 4', 0],
  ['Unit IV Part 2: The Senate', 'Unit 4, Pt. II - the Senate', 2],
  ['HW 3', 'Homework #3', 0],
  ['Homework №3', 'Homework 3️⃣', 0],
  ['Quiz: photosynthesis', 'Photosynthesis Quiz', 0],
  ['Section 4.2 — Factoring', 'Sec. 4.2 Factoring', 0],
  ['Don’t Stop', "Don't stop", 0],
  ['Exit ticket 10/14', 'Exit Ticket Oct 14', 0],
  ['Watch: Osmosis (due 10/14)', 'Osmosis', 0],
  ['Глава 4: Причины войны', 'гл. 4 — причины войны 🎬', 0],
  ['Д/З 5: Ёлки', 'Домашнее задание 5 «Елки»', 1],
  ['Часть 2. Митоз', 'Митоз (2 часть)', 0],
  ['Тест 14 октября', 'Тест 14 октября', 0],
];
const DIFFERENT = [
  ['Homework 3', 'Homework 4', 0],
  ['Homework 3', 'Homework', 0],
  ['Homework 3', 'Worksheet 3', 0],
  ['Causes of WW1', 'Causes of WW2', 0],
  ['World War I', 'World War II', 0],
  ['Lab report Part A', 'Lab report Part B', 0],
  ['Lab report A', 'Lab report', 0],
  ['Problem set 3a', 'Problem set 3b', 0],
  ['Unit 3 quiz', 'Unit 3 quiz corrections', 0],
  ['Unit 3 quiz', 'Unit 3 quiz retake', 0],
  ['Unit 3 quiz', 'Unit 3 test', 0],
  ['Unit 3 quiz', 'Chapter 3 quiz', 0],
  ['Chapter 4 part 2', 'Chapter 2 part 4', 0],
  ['Section 4.2', 'Section 4.3', 0],
  ['Pages 10-14', 'Pages 10-18', 0],
  ['Causes of WW1', 'Causes of WW1', 30],
  ['Causes of WW1', 'Causes of WW1', 3],
  ['Causes of WW1', 'Causes of WW1 notes', 0],
  ['Cell division: mitosis', 'Cell division: meiosis', 0],
  ['Spanish to English', 'English to Spanish', 0],
  ['Exit ticket 10/14', 'Exit ticket 10/15', 1],
  ['Osmosis 9/2', 'Osmosis', 0],
  ['Integers +', 'Integers -', 0],
  ['Solving x > 0', 'Solving x < 0', 0],
  ['1st draft', '2nd draft', 0],
  ['Quiz', 'Quiz', 0],
  ['Unit test', 'Unit Test', 0],
  ['Exit ticket', 'Exit ticket', 0],
  ['🎉', '🎉', 0],
  ['', '', 0],
  ['Глава 4', 'Глава 5', 0],
  ['Часть А: Митоз', 'Часть Б: Митоз', 0],
  ['Контрольная работа', 'Контрольная работа', 0],
  ['Контрольная 3', 'Исправления: контрольная 3', 0],
];
for (const [a, b, days] of SAME) {
  ok(`same work: "${a}" / "${b}"`, pair(a, b, {}, { due: day(days) }), JSON.stringify([readTitle(a), readTitle(b)]));
  ok('...either way round', pair(b, a, {}, { due: day(days) }));
}
for (const [a, b, days] of DIFFERENT) {
  ok(`not suggested: "${a}" / "${b}"${days ? `, ${days} days apart` : ''}`, !pair(a, b, {}, { due: day(days) }) && !pair(b, a, {}, { due: day(days) }), JSON.stringify([readTitle(a), readTitle(b)]));
}

// ── what else has to hold ──
const T1 = 'Causes of WW1';
ok('not on one platform', suggestLinks([item('a', EDP, T1), item('b', EDP, T1)]).length === 0);
ok('not in different classes', !pair(T1, T1, {}, { class: 'Math' }));
ok('not without a class', !pair(T1, T1, { class: null }, { class: null }));
ok('not by name alone when one has no due date', !pair(T1, T1, { due: null }));
ok('"Edpuzzle:" only means the place when the other one is there',
  suggestLinks([item('a', GC, 'Edpuzzle: ' + T1), item('b', CANVAS, T1)]).length === 0);

// The other's address in the instructions.
const E1 = 'https://edpuzzle.com/assignments/aaa111/watch', E2 = 'https://edpuzzle.com/assignments/bbb222/watch';
const linked = (title, description, extra = {}, edp = {}) => suggestLinks([
  item('a', GC, title, { description, ...extra }), item('b', EDP, 'The July Crisis', { link: E1, ...edp })]);
ok('a post with the Edpuzzle\'s address: other name, no due date', (linked('Week 5 video', `Watch this (${E1}).`, { due: null })[0] || {}).why === 'link');
ok('...whatever comes after the id', linked('Week 5 video', 'https://www.edpuzzle.com/assignments/aaa111?x=1').length === 1);
ok('...not another Edpuzzle\'s', linked('Week 5 video', E2).length === 0);
ok('...not one of two in the post', linked('Week 5 videos', `${E1} ${E2}`).length === 0);
ok('...not Edpuzzle\'s front page', linked('Week 5 video', 'https://edpuzzle.com/', {}, { link: 'https://edpuzzle.com' }).length === 0);
ok('...not a post pointing back at it a month later', linked('Week 5 video', E1, { due: day(30) }).length === 0);
ok('...not corrections that say to watch it again', linked('Unit 3 quiz corrections', E1).length === 0);
ok('...not when the numbers contradict', linked('Chapter 5', E1, {}, { title: 'Chapter 4' }).length === 0);

// Several matches.
const twins = [item('a1', GC, T1), item('a2', GC, T1), item('b', EDP, T1, { link: E1 })];
ok('one matching two others: none', suggestLinks(twins).length === 0);
ok('...unless one of them has its address',
  JSON.stringify(suggestLinks([{ ...twins[0], description: E1 }, twins[1], twins[2]])) === JSON.stringify([{ a: 'a1', b: 'b', why: 'link' }]));
ok('...or the other was turned down', suggestLinks(twins, new Set([pairKey('b', 'a2')])).length === 1);
ok('a turned-in match is never suggested', suggestLinks([item('a', GC, T1, { open: false }), item('b', EDP, T1)]).length === 0);
ok('...and makes an open lookalike no clear match', suggestLinks([twins[0], { ...twins[1], open: false }, twins[2]]).length === 0);

// ── in a project ──
const HIST = 'Period 3 (U.S. History)', HIST_EDP = 'Mr. V Edpuzzle', MATH = 'Precalculus';
const soon = n => new Date(Date.now() + n * 864e5).toISOString();
const saved = (id, platform, cls, title, extra = {}) => ({ id, ...(platform ? { platform } : {}), class: cls, type: 'Assignment', title, due: null, due_iso: soon(3), link: 'https://x/' + id, ...extra });
const both = (n, cls, title, extra = {}, edp = {}) => [saved('cr' + n, null, cls, title, extra), saved('edp' + n, EDP, cls === HIST ? HIST_EDP : cls, title, { ...extra, ...edp })];
const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'a@b', canvas: '', classLinks: [{ name: 'US History', classes: [HIST, HIST_EDP] }] },
  'classes.json': [{ id: 'h', name: HIST }, { id: 'm', name: MATH }],
  'last-collection.json': [
    ...both(1, HIST, 'Causes of <b>WW1</b>'),
    ...both(2, HIST, 'The July Crisis', { due_iso: soon(-3) }),
    ...both(3, HIST, 'Trench warfare', { due_iso: soon(-3) }),
    ...both(4, HIST, 'The Armistice'),
    ...both(5, HIST, 'Versailles', {}, { removed: true, removedAt: soon(0) }),
    ...both(6, HIST, 'No date given', { due_iso: null }),
    saved('m1', null, MATH, 'Logarithms'), saved('m2', EDP, HIST_EDP, 'Logarithms'),
  ],
  'скрытые.txt': 'cr3\n',
  'assignment-links.json': [{ items: ['cr4', 'edp4'] }],
});
process.chdir(proj);
require(path.join(proj, '24-virtual-assignments.js')).create({ title: 'Logarithms', class: MATH, due: soon(3) });
const links = require(path.join(proj, '31-assignment-links.js'));
const api = require(path.join(proj, '17-api.js'));
const actions = require(path.join(proj, '21-notifier-actions.js'));
const sync = require(path.join(proj, '58-sync.js'));
const list = () => { const g = api.gather(); return [...api.HANDLERS['/api/assignments'](g), ...api.HANDLERS['/api/done'](g), ...api.HANDLERS['/api/removed'](g), ...api.HANDLERS['/api/virtual'](g)]; };
const suggested = () => list().filter(x => x.linkSuggestion).map(x => `${x.id}>${x.linkSuggestion.id}`).sort().join();
const setting = on => fs.writeFileSync('settings.json', JSON.stringify({ ...JSON.parse(fs.readFileSync('settings.json', 'utf8')), assignmentLinkSuggestions: on }));

ok('the API: both of a pair, due soon and overdue; not hidden, linked, turned in, undated, a reminder or another class',
  suggested() === 'cr1>edp1,cr2>edp2,edp1>cr1,edp2>cr2', suggested());
const cr1 = list().find(x => x.id === 'cr1');
ok('...with the other one\'s title, platform and link', JSON.stringify(cr1.linkSuggestion) === JSON.stringify({ id: 'edp1', title: 'Causes of <b>WW1</b>', platform: EDP, link: 'https://x/edp1' }), JSON.stringify(cr1.linkSuggestion));
ok('...null without one', list().find(x => x.id === 'm1').linkSuggestion === null);
ok('nothing was linked by itself', links.readLinks().length === 1);
setting(false);
ok('switched off: none', suggested() === '');
setting(true);

cp.spawnSync('node', ['05-playwright-draft.js', '--redraw'], { cwd: proj });
const { JSDOM, VirtualConsole } = T.jsdom();
(async () => {
  const errors = [], sent = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) errors.push(String(e.message)); });
  const dom = await JSDOM.fromFile(path.join(proj, 'summary.html'), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.Element.prototype.scrollIntoView = function () {}; w.webkit = { messageHandlers: { classdash: { postMessage: m => sent.push(m) } } }; } });
  await sleep(300);
  const w = dom.window, d = w.document;
  const line = id => d.querySelector(`.row[data-id="${id}"] .link-suggestion`);
  ok('the page: a line under the card, the title as text', !!line('cr1') && line('cr1').firstChild.textContent === 'Looks like the same work as “Causes of <b>WW1</b>” on Edpuzzle' && !line('cr1').querySelector('b'), line('cr1') && line('cr1').outerHTML);
  ok('...not inside the card, which is a link', !line('cr1').closest('a') && !line('cr1').closest('.card-actions'));
  ok('...on an overdue card too', !!line('cr2') && /on Google Classroom/.test(line('edp2').textContent));
  ok('...and only on those', d.querySelectorAll('.link-suggestion').length === 4);
  const [link, not] = line('cr1').querySelectorAll('button');
  link.click();
  let msg = sent.find(m => m.action === 'linkAssignments');
  ok('Link sends the same action as linking by hand, this card first', msg && msg.arg === 'cr1,edp1', JSON.stringify(msg));
  w.classdashBridgeResult(msg.id, { ok: false, why: 'assignment not found' });
  ok('...a refusal is said in the line, and it can be tried again', /didn't work: assignment not found/.test(line('cr1').textContent) && !link.disabled);
  not.click();
  msg = sent.find(m => m.action === 'dismissLinkSuggestion');
  ok('Not the same sends the pair', msg && msg.arg === 'cr1,edp1', JSON.stringify(msg));
  ok('the switch is in Settings, on', !!d.querySelector('[data-bool-key="assignmentLinkSuggestions"]') && d.querySelector('[data-bool-key="assignmentLinkSuggestions"]').checked);
  ok('the page script runs clean', errors.length === 0, errors.join(' | '));
  dom.window.close();

  // ── Not the same, and unlinking ──
  ok('the action needs two assignments', actions.main('dismissLinkSuggestion', 'cr1').ok === false && actions.main('dismissLinkSuggestion', '').ok === false);
  ok('Not the same: gone from both, the other pair stays', actions.main('dismissLinkSuggestion', 'edp1,cr1').ok && suggested() === 'cr2>edp2,edp2>cr2', suggested());
  actions.main('dismissLinkSuggestion', 'cr1,edp1');
  ok('...saved once', JSON.parse(fs.readFileSync('not-same-work.json', 'utf8')).length === 1);
  ok('...and they can still be linked by hand', links.link('cr1', 'edp1').ok);
  actions.main('linkAssignments', 'cr2,edp2');
  ok('Link links them, and the line is gone', links.readLinks().some(g => g.items.join() === 'cr2,edp2') && suggested() === '');
  actions.main('unlinkAssignment', 'cr2');
  ok('a pair unlinked by hand isn\'t suggested again', suggested() === '' && links.readLinks().every(g => !g.items.includes('cr2')));
  fs.unlinkSync('not-same-work.json');
  ok('...because it was remembered', suggested() === 'cr2>edp2,edp2>cr2', suggested());
  ok('unlinking something not linked remembers nothing', !links.unlink('m1').ok && !fs.existsSync('not-same-work.json'));
  ok('a follower gets the answers, the switch, and passes them on',
    sync.COPIED_FILES.includes('not-same-work.json') && sync.SHARED_SETTINGS.includes('assignmentLinkSuggestions') && sync.LOCAL_TOO.has('dismissLinkSuggestion'));
  process.exit(process.exitCode || 0);
})();
