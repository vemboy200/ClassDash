// The school-trend Easter eggs and their archive (77-trends.js): the apple
// always leaves the window and leaves nothing running, an egg is "???" until
// found and playable after, and the inventors' desk played from the archive
// needs no F and gives the Grades center's own back. Made-up classes.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const { ok } = T;

const base = { language: 'en', email: 'a@b', canvas: '', gradesProvider: 'q' };
const proj = T.makeProject({ 'settings.json': base, 'last-collection.json': [] });
process.chdir(proj);
const S = require(path.join(proj, '19-settings.js'));

const errors = [];
function page(extra, { grade = null, still = false } = {}) {
  const at = new Date().toISOString();
  fs.writeFileSync('grades.json', JSON.stringify({ checkedAt: at, triedAt: at, ok: true, classes: [{ period: '1', class: 'Made-up Art', grade: grade || 'A', percent: grade ? 52 : 95, term: 'S1', assignments: [] }] }));
  fs.writeFileSync('settings.json', JSON.stringify({ ...base, ...extra }));
  T.redraw(proj);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation|Not implemented|live\//i.test(e.message)) errors.push(String(e.message)); });
  const sent = [], frames = [];
  const w = new JSDOM(fs.readFileSync('summary.html', 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://classdash.localhost/summary.html', virtualConsole: vc,
    beforeParse(win) {
      win.Element.prototype.scrollIntoView = () => {};
      win.setTimeout = () => 0; win.setInterval = () => 0;
      win.requestAnimationFrame = f => { frames.push(f); return frames.length; };
      win.matchMedia = q => ({ matches: still && /reduced-motion/.test(q), addEventListener() {}, addListener() {} });
      win.webkit = { messageHandlers: { classdash: { postMessage: m => sent.push(m) } } };
    } }).window;
  frames.length = 0;
  const saved = () => sent.filter(m => m.action === 'config').map(m => JSON.parse(Buffer.from(m.arg, 'base64url').toString()));
  return { w, d: w.document, frames, saved };
}
const rows = d => [...d.querySelectorAll('#trend-list li')].map(li => li.textContent);

ok('trendsFound takes only the eggs there are', S.validate('trendsFound', ['apple', 'apple']).value.join() === 'apple' && !S.validate('trendsFound', ['grades']).ok);
ok('...and none are found to begin with', S.read().trendsFound.length === 0);

// ── nothing found ──
let p = page({}), { w, d } = p;
const section = d.querySelector('.settings-section[data-section="advanced"]');
ok('the archive is at the bottom of Settings → System, all of it unknown', section.contains(d.getElementById('trend-list')) && rows(d).join() === '???,???', rows(d).join());
ok('...with nothing to play', !d.querySelector('#trend-list button'));
ok('...and nothing about what the others are', !/Chromebook|graphite|apple|\bF\b/i.test([...section.children].filter(x => x.tagName !== 'TEMPLATE').slice(-6).map(x => x.textContent).join(' ')));
ok('no desk on the page without an F, so nothing moves', !d.getElementById('gc-invent') && p.frames.length === 0);

// ── the apple ──
const blob = d.querySelector('.clottie-blob');
blob.click();
const apple = () => d.querySelectorAll('.trend-apple');
ok('Clottie\'s face throws a pixel apple', apple().length === 1 && apple()[0].querySelector('svg rect'));
ok('...that never takes a click', w.getComputedStyle(apple()[0]).pointerEvents === 'none' && apple()[0].getAttribute('aria-hidden') === 'true');
ok('...and is found, and remembered', /bouncy apple/.test(rows(d)[0]) && rows(d)[1] === '???' && JSON.stringify(p.saved()) === '[{"trendsFound":["apple"]}]', JSON.stringify(p.saved()));
d.querySelector('[data-trend="apple"]').click();
ok('it can be thrown again, from the archive too, without saving again', apple().length === 2 && p.saved().length === 1);
for (let i = 0; i < 5; i++) blob.click();
ok('...but not without end', apple().length === 3);
let now = 0, n = 0;
while (p.frames.length && n < 20000) { n++; now += 16; p.frames.splice(0).forEach(f => f(now)); }
ok('they all leave, and nothing keeps running', apple().length === 0 && p.frames.length === 0, `${n} frames`);
blob.click();
ok('then another can be thrown', apple().length === 1);

// The flight itself, over many throws and window sizes.
let worst = 0, sank = false, bounced = true;
for (const [width, height] of [[320, 500], [1200, 800], [3840, 1600], [40, 40]]) {
  for (let v = -400; v <= 400; v += 40) {
    const a = { x: width / 2, y: height / 2, vx: v, vy: -600, turn: 0, age: 0 };
    let up = 0, gone = false;
    while (!gone && a.age < 120) { const before = a.vy; gone = w.appleStep(a, 0.016, width, height); if (before > 0 && a.vy < 0) up++; if (a.y > Math.max(0, height - 60)) sank = true; }
    worst = Math.max(worst, a.age);
    // A window no taller than the apple leaves it nowhere to bounce.
    if (height > 60 && up < 2) bounced = false;
  }
}
ok('it bounces, stays above the bottom of the window, and is always gone in the end', bounced && !sank && worst < 60, `longest ${worst.toFixed(1)} s`);
w.close();

// ── less motion asked for ──
p = page({}, { still: true }); d = p.d;
const joke = d.getElementById('trend-still');
d.querySelector('.clottie-blob').click();
ok('reduced motion: it just sits there', !joke.hidden && joke.querySelector('svg') && /less motion/.test(joke.textContent) && !d.querySelector('.trend-apple') && p.frames.length === 0);
ok('...and still counts as found', /bouncy apple/.test(rows(d)[0]));
d.querySelector('.clottie-blob').click();
ok('...and goes again', joke.hidden);
p.w.close();

// ── the inventors, from the archive ──
p = page({ trendsFound: ['inventors'] }); ({ w, d } = p);
ok('found before: named after a reload, with no word about grades', /The inventors/.test(rows(d)[1]) && !/\bF\b|grade|student/i.test(rows(d)[1]) && rows(d)[0] === '???', rows(d)[1]);
const play = () => d.querySelector('[data-trend="inventors"]');
play().click();
const stage = d.getElementById('trend-stage');
ok('it plays with no F anywhere', !stage.hidden && stage.querySelector('#gc-desk #gc-lead svg') && !/F student/.test(stage.textContent) && /real Chromebook/.test(stage.textContent));
w.inventorInsert();
ok('...and works the same', d.getElementById('gc-invent').classList.contains('gc-smoking') && p.saved().length === 0);
play().click();
ok('putting it away takes it off the page', stage.hidden && !d.getElementById('gc-invent'));
w.close();

p = page({ trendsFound: [] }, { grade: 'F' }); ({ w, d } = p);
const own = d.getElementById('gc-invent');
ok('having an F alone finds nothing', own && rows(d)[1] === '???');
w.inventorInsert();
ok('getting the graphite in does', /The inventors/.test(rows(d)[1]) && JSON.stringify(p.saved()) === '[{"trendsFound":["inventors"]}]');
w.openTrendStage();
ok('played from the archive with the Grades center\'s own there: one desk at a time', d.querySelectorAll('#gc-invent').length === 1 && !own.isConnected);
w.toggleGradesCenter(true);
ok('...and the Grades center opens with its own back in place, as new', own.isConnected && own.closest('#grades-center') && d.querySelectorAll('#gc-invent').length === 1 && !own.classList.contains('gc-smoking'));
w.close();

// ── both languages ──
p = page({ language: 'ru', trendsFound: ['apple', 'inventors'] });
ok('in Russian too', /яблоко/i.test(rows(p.d)[0]) && /Изобретатели/.test(rows(p.d)[1]));
p.w.close();
ok('no page script errors', errors.length === 0, errors.join('|'));
T.done('trends');
