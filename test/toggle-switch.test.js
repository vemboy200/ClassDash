// Toggle switches: a round pixel track and knob, which squeezes while held
// and lands on the other end smeared toward the middle, then snaps round.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const proj = T.makeProject({ 'settings.json': { language: 'en' } }); T.redraw(proj);
const html = fs.readFileSync(path.join(proj, 'summary.html'), 'utf8');
const ok = (n, c, x='') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

// The CSS: a round track sprite, not the old stepped frame, and a knob
// shape for every frame, pinned to the right end when on.
const TOGGLE = 'input[type="checkbox"].toggle';
ok('the track is its own sprite, not the checkboxes\' stepped frame', html.includes(`${TOGGLE} { background-image: url("data:image/svg+xml,`) &&
  !html.includes(`${TOGGLE} { border-image-source`));
for (const [cls, w, h] of [['', 14, 14], ['.tg-press', 16, 12], ['.tg-land0', 20, 10], ['.tg-land1', 18, 12], ['.tg-land2', 16, 14]]) {
  const rule = new RegExp(`${TOGGLE.replace(/[[\].]/g, '\\$&')}${cls.replace('.', '\\.')}::before \\{\\s*width: ${w}px; height: ${h}px; top: ${(22 - h) / 2}px; left: 4px;`);
  ok(`knob ${cls || 'at rest'} is ${w}x${h}, centred, against the left end`, rule.test(html));
  ok(`...and against the right end when on`, html.includes(`${TOGGLE}${cls}:checked::before { left: ${36 - w}px; }`));
}

// The script: held → tg-press; changed → tg-land0, 1, 2, then round again.
const timers = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'file:///summary.html', virtualConsole: new VirtualConsole(),
  beforeParse(w) {
    w.webkit = { messageHandlers: { classdash: { postMessage() {} } } };
    w.setTimeout = (fn, ms) => { timers.push([ms, fn]); return timers.length; };
    w.clearTimeout = () => {};
  } });
const w = dom.window, d = w.document;
const sw = d.querySelector(TOGGLE);
ok('the page has a toggle to try', !!sw);
const label = sw.closest('label');
const fire = (el, type, init) => el.dispatchEvent(new w.MouseEvent(type, Object.assign({ bubbles: true, button: 0 }, init)));

fire(sw, 'pointerdown');
ok('pressing it squeezes the knob', sw.classList.contains('tg-press'));
fire(sw, 'pointerup');
ok('letting go un-squeezes it', !sw.classList.contains('tg-press'));

const text = label && label.querySelector('.field-name');
if (text) {
  fire(text, 'pointerdown');
  ok('pressing its row\'s name squeezes it too', sw.classList.contains('tg-press'));
  fire(text, 'pointerup');
}

timers.length = 0;
sw.checked = !sw.checked;
sw.dispatchEvent(new w.Event('change', { bubbles: true }));
const seen = [];
for (let i = 0; i < 4; i++) {
  seen.push(['tg-land0', 'tg-land1', 'tg-land2'].filter(c => sw.classList.contains(c)).join() || 'round');
  // Only the landing's own timers (saving the setting starts others).
  const at = timers.findIndex(([ms]) => ms === 45 || ms === 40);
  if (at >= 0) timers.splice(at, 1)[0][1]();
}
ok('landing steps through the three frames, then round', seen.join(' ') === 'tg-land0 tg-land1 tg-land2 round', seen.join(' '));

const typing = d.querySelector('.setting-row input[type="text"]');
if (typing) {
  fire(typing, 'pointerdown');
  ok('pressing something else squeezes no toggle', !d.querySelector('.tg-press'));
}
process.exit(process.exitCode || 0);
