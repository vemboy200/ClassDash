/**
 * "What do I need on the final?": the fold-out at the top of the Grades
 * center. The arithmetic, and what's known about each class, are in
 * 79-final-grade.js; this is its form and its words.
 *
 * It all happens in the page: the classes' numbers come with it, and
 * finalNeed's own source is part of SCRIPT, so the answer follows the typing
 * and nothing is sent anywhere.
 *
 * ── What's kept ──
 *
 * The last choices per class (the work, how it counts, the target), in the
 * browser's localStorage, so on this computer only. Never the grades, points
 * or category numbers, corrected or not: those would be out of date by the
 * next grade, and would show without anyone noticing.
 *
 * ── What it mustn't show ──
 *
 * A class whose new grade is being guessed gets a sentence instead (its
 * numbers aren't on the page at all, classData). While the Grades list's
 * Hide is on, the whole calculator is covered, since the answer and the
 * target together give the grade; finalCalcHidden() follows the button.
 */
const { finalNeed, roundUp, roundDown, classData, LETTERS, SAME } = require('./79-final-grade.js');

const GOALS = LETTERS.map(([letter]) => letter);
const STRING_KEYS = ['fcPickClass', 'fcNotListed', 'fcMode_cat', 'fcMode_points', 'fcMode_worth', 'fcPick', 'fcNewCat',
  'fcColWeight', 'fcColEarned', 'fcColPossible', ...GOALS.map(g => 'fcGoal_' + g),
  'fcNeed', 'fcNeedPoints', 'fcOut', 'fcAlready', 'fcNoneYes', 'fcNoneNo',
  'fcAsk', ...['target', 'cat', 'points', 'worth', 'now', 'earned', 'possible', 'weight', 'weights'].map(k => 'fcAsk_' + k),
  ...['weight', 'earned', 'possible'].map(k => 'fcAskOf_' + k),
  'fcRest', 'fcNoteNow', 'fcNoteOff', 'fcNoteUnder', 'fcNoteOver', 'fcNoteOverCanvas', 'fcNoteWaiting', 'fcNoteClassroom', 'fcNoteLetter', 'fcNoteEstimate'];

const CSS = `
  .fc { margin-bottom: 14px; padding: 2px 14px 6px; }
  .fc > summary { list-style: none; display: flex; align-items: center; gap: 12px; padding: 10px 0; cursor: pointer; font-weight: 600; }
  .fc > summary::-webkit-details-marker { display: none; }
  /* The classes' stepped arrow (.gc-class > summary). */
  .fc > summary::before {
    content: ''; flex: none; width: 6px; height: 10px; background: var(--dim);
    clip-path: polygon(0 0, 2px 0, 2px 2px, 4px 2px, 4px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 8px, 2px 8px, 2px 10px, 0 10px);
  }
  .fc[open] > summary::before {
    width: 10px; height: 6px;
    clip-path: polygon(0 0, 10px 0, 10px 2px, 8px 2px, 8px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 4px, 2px 4px, 2px 2px, 0 2px);
  }
  .fc.fc-off .fc-body, .fc:not(.fc-off) .fc-hidden { display: none; }
  .fc-body, .fc-form { display: grid; gap: 8px; max-width: 520px; padding-bottom: 6px; font-size: 13px; }
  .fc-form[hidden], .fc-row[hidden], .fc-cats[hidden] { display: none; }
  .fc p { margin: 0; }
  .fc-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 240px); gap: 8px; align-items: center; }
  .fc-field { width: 100%; min-width: 0; box-sizing: border-box; font: inherit; padding: 4px 8px; border: 2px solid var(--ink); background: var(--bg); color: var(--text); }
  input.fc-field { -moz-appearance: textfield; appearance: textfield; text-align: right; }
  input.fc-field::-webkit-inner-spin-button, input.fc-field::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .fc-cats { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, minmax(0, 76px)); gap: 6px; align-items: center; }
  .fc-cats > span { overflow-wrap: anywhere; }
  .fc-cats > .fc-col { color: var(--dim); font-size: 11px; text-align: right; }
  .fc .fc-answer { font-size: 15px; font-weight: bold; }
  .fc .fc-answer.fc-asking { font-size: 13px; font-weight: normal; }
  .fc-notes { margin: 0; padding-left: 1.4em; display: grid; gap: 3px; font-size: 12px; color: var(--dim); }
  .fc-notes .fc-warn { color: var(--hot); }
  .fc-notes:empty { display: none; }
`;

/** The fold-out, from centerData's classes; '' with none. */
function panel(classes, { hidden, labels, t, escapeHtml, jsonForScript }) {
  const data = classes.filter(c => !c.superseded).map(c => {
    const d = classData(c, classes.filter(x => x.superseded && x.class === c.class));
    if (d.guessing) return { name: d.name, guessing: true };
    return { ...d, label: labels[d.source], missingNote: d.missing ? t('fcNoteMissing', d.missing) : null };
  });
  if (!data.length) return '';
  const w = k => escapeHtml(t(k));
  const row = (id, label, field) => `            <label class="fc-row" id="${id}-row"><span>${w(label)}</span>${field}</label>`;
  const select = (id, label, options = '') => row(id, label, `<select class="fc-field" id="${id}">${options}</select>`);
  const number = (id, label) => row(id, label, `<input class="fc-field" type="number" min="0" step="any" inputmode="decimal" id="${id}">`);
  const goals = `<option value="">${w('fcPick')}</option>` +
    LETTERS.map(([letter, from]) => `<option value="${letter}">${escapeHtml(t('fcLetter').replace('{letter}', letter).replace('{from}', from))}</option>`).join('') +
    `<option value="percent">${w('fcPercent')}</option>`;
  return `        <details class="fc${hidden ? ' fc-off' : ''}" id="fc">
          <summary>${w('fcTitle')}</summary>
          <p class="hint fc-hidden">${w('fcHidden')}</p>
          <div class="fc-body">
            <p class="hint">${w('fcIntro')}</p>
${select('fc-class', 'fcClass')}
            <p class="hint" id="fc-guessing" hidden>${w('fcGuessing')}</p>
            <div class="fc-form" id="fc-form" hidden>
${select('fc-work', 'fcWork')}
${select('fc-mode', 'fcMode')}
${select('fc-cat', 'fcCat')}
${number('fc-weight', 'fcNewWeight')}
${number('fc-points', 'fcPoints')}
${number('fc-worth', 'fcWorth')}
${number('fc-now', 'fcNow')}
${number('fc-earned', 'fcEarned')}
${number('fc-possible', 'fcPossible')}
            <div class="fc-cats" id="fc-cats" role="group" aria-label="${w('fcCats')}"></div>
${select('fc-target', 'fcTarget', goals)}
${number('fc-percent', 'fcTargetPercent')}
            <p class="fc-answer" id="fc-answer" role="status"></p>
            <ul class="fc-notes" id="fc-notes"></ul>
            <div><button type="button" class="mini-btn" id="fc-reset">${w('fcReset')}</button></div>
            </div>
          </div>
          <script type="application/json" id="fc-data">${jsonForScript(data)}</script>
        </details>
`;
}

// No template strings inside: it goes into the page's script as it is.
const SCRIPT = `${finalNeed}
${roundUp}
${roundDown}
var FC_LETTERS = ${JSON.stringify(Object.fromEntries(LETTERS))}, FC_SAME = ${SAME};
` + String.raw`
// The Grades list's Hide covers the calculator too (72-final-calculator.js).
function finalCalcHidden() {
  var box = document.getElementById('fc'), list = document.getElementById('grades-section');
  if (box && list) box.classList.toggle('fc-off', list.classList.contains('grades-hidden'));
}
(function () {
  var box = document.getElementById('fc');
  if (!box) return;
  var KEY = 'classdash-final-calculator';
  var data = JSON.parse(document.getElementById('fc-data').textContent);
  var current = null;
  function el(id) { return document.getElementById('fc-' + id); }
  function show(id, on) { el(id + '-row').hidden = !on; }
  function fill(text, values) { return text.replace(/\{(\w+)\}/g, function (all, k) { return values[k] === undefined ? all : values[k]; }); }
  function num(n) { return n.toLocaleString(WORDS.calendarLocale, { maximumFractionDigits: 2 }); }
  function value(input) { var v = input.value.trim(); return v === '' || !isFinite(Number(v)) ? null : Number(v); }
  function put(id, n) { el(id).value = typeof n === 'number' && isFinite(n) ? String(Math.round(n * 100) / 100) : ''; }
  function options(select, list) {
    select.textContent = '';
    list.forEach(function (o) {
      var opt = document.createElement('option');
      opt.value = o[0]; opt.textContent = o[1];
      select.appendChild(opt);
    });
  }
  // A saved choice that isn't offered any more counts as not saved.
  function choose(select, v, otherwise) {
    select.value = v;
    if (select.selectedIndex < 0) select.value = otherwise;
  }
  function readSaved() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save() {
    if (!current) return;
    // Classes that are gone are left out, so it doesn't grow forever.
    var saved = readSaved(), kept = {};
    data.forEach(function (c) { if (saved[c.name]) kept[c.name] = saved[c.name]; });
    var cat = el('cat').value;
    kept[current.name] = {
      work: el('work').value === '' ? null : current.work[Number(el('work').value)].title,
      mode: el('mode').value, cat: cat === '' || cat === 'new' ? cat : { name: current.cats[Number(cat)].name },
      weight: value(el('weight')), points: value(el('points')), worth: value(el('worth')),
      target: el('target').value, percent: value(el('percent')),
    };
    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch (e) { /* only means it starts empty next time */ }
  }
  function catIndex(name) {
    for (var i = 0; i < current.cats.length; i++) if (current.cats[i].name === name) return String(i);
    return '';
  }
  function drawCats() {
    var host = el('cats');
    host.textContent = '';
    ['', WORDS.fcColWeight, WORDS.fcColEarned, WORDS.fcColPossible].forEach(function (w) {
      var s = document.createElement('span');
      s.className = 'fc-col'; s.textContent = w;
      host.appendChild(s);
    });
    current.cats.forEach(function (c, i) {
      var name = document.createElement('span');
      name.textContent = c.name;
      host.appendChild(name);
      [['weight', WORDS.fcColWeight], ['earned', WORDS.fcColEarned], ['possible', WORDS.fcColPossible]].forEach(function (f) {
        var input = document.createElement('input');
        input.type = 'number'; input.min = '0'; input.step = 'any'; input.className = 'fc-field'; input.inputMode = 'decimal';
        input.setAttribute('data-cat', i); input.setAttribute('data-is', f[0]);
        input.setAttribute('aria-label', c.name + ': ' + f[1]);
        if (typeof c[f[0]] === 'number') input.value = String(c[f[0]]);
        host.appendChild(input);
      });
    });
  }
  // A class was picked: what's known about it, then the last choices.
  function start(saved) {
    var i = el('class').value;
    var c = i === '' ? null : data[Number(i)];
    el('guessing').hidden = !(c && c.guessing);
    current = c && !c.guessing ? c : null;
    el('form').hidden = !current;
    if (!current) return;
    saved = saved || {};
    options(el('work'), [['', WORDS.fcNotListed]].concat(c.work.map(function (w, n) { return [String(n), w.title]; })));
    show('work', c.work.length > 0);
    options(el('mode'), (c.cats.length ? ['cat'] : []).concat(['points', 'worth']).map(function (m) { return [m, WORDS['fcMode_' + m]]; }));
    options(el('cat'), [['', WORDS.fcPick]].concat(c.cats.map(function (x, n) { return [String(n), x.name]; }), [['new', WORDS.fcNewCat]]));
    var work = '';
    c.work.forEach(function (w, n) { if (saved.work && w.title === saved.work) work = String(n); });
    // The saved work is graded or gone: its points and category were its own.
    var stale = !!saved.work && work === '';
    el('work').value = work;
    choose(el('mode'), saved.mode || c.mode, c.mode);
    choose(el('cat'), stale || !saved.cat ? '' : saved.cat === 'new' ? 'new' : catIndex(saved.cat.name), '');
    put('weight', stale ? null : saved.weight); put('points', stale ? null : saved.points); put('worth', stale ? null : saved.worth);
    put('now', c.now); put('earned', c.points && c.points.earned); put('possible', c.points && c.points.possible);
    choose(el('target'), saved.target || '', '');
    put('percent', saved.percent);
    drawCats();
    answer();
  }
  function asked(m) { return m.name === undefined ? WORDS['fcAsk_' + m.what] : fill(WORDS['fcAskOf_' + m.what], { name: m.name }); }
  function answer() {
    var c = current, mode = el('mode').value, isCat = mode === 'cat', cat = el('cat').value;
    var cats = c.cats.map(function (x) { return { name: x.name }; });
    Array.prototype.forEach.call(el('cats').querySelectorAll('input'), function (input) {
      cats[Number(input.getAttribute('data-cat'))][input.getAttribute('data-is')] = value(input);
    });
    var picked = cat !== '' && cat !== 'new' ? cats[Number(cat)] : null;
    show('cat', isCat); show('weight', isCat && cat === 'new'); el('cats').hidden = !isCat;
    // In a category of its own, what it's out of changes nothing but the
    // answer in points.
    show('points', mode !== 'worth'); show('worth', mode === 'worth'); show('now', mode === 'worth');
    show('earned', mode === 'points'); show('possible', mode === 'points');
    var goal = el('target').value;
    show('percent', goal === 'percent');
    var r = finalNeed({
      mode: mode, cats: cats, cat: cat === 'new' ? 'new' : cat === '' ? null : Number(cat), weight: value(el('weight')), points: value(el('points')),
      capAt100: c.capAt100, earned: value(el('earned')), possible: value(el('possible')), now: value(el('now')), worth: value(el('worth')),
      target: goal === 'percent' ? value(el('percent')) : goal ? FC_LETTERS[goal] : null,
    });
    var out = el('answer'), notes = el('notes');
    out.classList.toggle('fc-asking', !r.ok);
    notes.textContent = '';
    function note(text, warn) {
      var li = document.createElement('li');
      li.textContent = text;
      if (warn) li.className = 'fc-warn';
      notes.appendChild(li);
    }
    if (!r.ok) {
      out.textContent = fill(WORDS.fcAsk, { list: r.missing.map(asked).join(', ') });
      // A likely weight for a new category: said, not filled in.
      var sum = cats.reduce(function (n, x) { return n + x.weight; }, 0);
      if (isCat && cat === 'new' && value(el('weight')) === null && cats.every(function (x) { return x.weight !== null; }) && sum > 0 && sum < 99.99)
        note(fill(WORDS.fcRest, { sum: num(sum), rest: num(100 - sum) }));
      return;
    }
    var target = goal === 'percent' ? num(value(el('percent'))) + '%' : WORDS['fcGoal_' + goal];
    out.textContent = fill({ need: WORDS.fcNeed, out: WORDS.fcOut, already: WORDS.fcAlready, none: r.reached ? WORDS.fcNoneYes : WORDS.fcNoneNo }[r.kind], {
      target: target, need: r.need === null ? '' : num(roundUp(r.need, 1)), best: num(roundDown(r.at100, 2)), worst: num(roundDown(r.at0, 2)),
      points: r.needPoints === null ? '' : fill(WORDS.fcNeedPoints, { points: num(roundUp(r.needPoints, 2)), total: num(value(el('points'))) }),
    });
    if (r.now !== null && mode !== 'worth') {
      var off = c.official !== null && Math.abs(r.now - c.official) >= FC_SAME;
      note(fill(off ? WORDS.fcNoteOff : WORDS.fcNoteNow, { now: num(r.now), source: c.label, official: c.official === null ? '' : num(c.official) }), off);
    }
    if (isCat) {
      if (r.weights !== null && Math.abs(r.weights - 100) > 0.01)
        note(fill(r.weights < 100 ? WORDS.fcNoteUnder : c.capAt100 ? WORDS.fcNoteOverCanvas : WORDS.fcNoteOver, { sum: num(r.weights) }));
      if (r.waiting.length) note(fill(WORDS.fcNoteWaiting, { list: r.waiting.join(', ') }));
    }
    if (c.missingNote) note(c.missingNote);
    if (c.source === 'classroom' && mode === 'points') note(WORDS.fcNoteClassroom);
    if (goal !== 'percent') note(WORDS.fcNoteLetter);
    note(WORDS.fcNoteEstimate);
  }
  options(el('class'), [['', WORDS.fcPickClass]].concat(data.map(function (c, i) { return [String(i), c.name]; })));
  function changed(e) {
    if (e.target === el('class')) {
      var i = el('class').value;
      start(i === '' ? null : readSaved()[data[Number(i)].name]);
      return;
    }
    if (!current) return;
    if (e.target === el('work')) {
      var w = el('work').value === '' ? null : current.work[Number(el('work').value)];
      put('points', w && w.possible);
      el('cat').value = w && w.category ? catIndex(w.category) : '';
    }
    answer();
    save();
  }
  // A number answers at every key; a select once, when something's picked.
  box.addEventListener('input', function (e) { if (e.target.tagName === 'INPUT') changed(e); });
  box.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT') changed(e); });
  el('reset').addEventListener('click', function () {
    var saved = readSaved();
    delete saved[current.name];
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) { /* nothing was kept then */ }
    start(null);
  });
})();
`;

module.exports = { panel, CSS, SCRIPT, STRING_KEYS };
