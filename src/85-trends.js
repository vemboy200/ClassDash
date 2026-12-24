/**
 * School-trend Easter eggs, and the archive that keeps the found ones
 * (Settings → System, at the bottom).
 *
 *   apple      The bouncy apple: an apple with forks stuck in it bounces like
 *              a ball. Pressing Clottie's face above the archive throws one.
 *   inventors  "F students are inventors" (inventorDesk in 08-page.js), found
 *              by getting the graphite where it goes.
 *
 * An egg not found yet is "???", with nothing about what it is or where. The
 * inventors' entry says only what's on the desk: how someone comes across it
 * depends on their grades, and Settings isn't where those show. Played from
 * here it needs no grade at all, and leaves out the quote.
 *
 * Which are found is the trendsFound setting (19-settings.js), so it isn't
 * lost with a reload.
 */
const { t } = require('./18-language.js');

const TREND_IDS = ['apple', 'inventors'];

// Rects on a pixel grid, as the page's other drawn art: [x, y, w, h, fill].
function art(w, h, px, rects) {
  return `<svg width="${w * px}" height="${h * px}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" aria-hidden="true">${
    rects.map(([x, y, rw, rh, fill]) => `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" fill="${fill}"/>`).join('')}</svg>`;
}

// Clottie's face, pixel for pixel the one in assets/boot/clottie.png, with
// the outline in the page's own ink.
function clottieSvg() {
  const ink = 'currentColor', face = '#4efefe';
  return art(20, 13, 2, [
    [2, 0, 16, 13, ink], [1, 1, 18, 11, ink], [0, 2, 20, 9, ink],
    [2, 1, 16, 11, face], [1, 2, 18, 9, face],
    [4, 3, 2, 1, ink], [3, 4, 1, 1, ink], [6, 4, 1, 1, ink],
    [14, 3, 2, 1, ink], [13, 4, 1, 1, ink], [16, 4, 1, 1, ink],
  ]);
}

const APPLE_GRID = 20, APPLE_PX = 3;
function appleSvg() {
  const red = '#d0312d', light = '#f0706a', dark = '#9c1f1d', steel = '#aab0b9', shade = '#7d848f';
  return art(APPLE_GRID, APPLE_GRID, APPLE_PX, [
    [6, 6, 3, 1, red], [11, 6, 3, 1, red], [5, 7, 10, 1, red], [4, 8, 12, 6, red], [5, 14, 10, 2, red], [6, 16, 3, 1, red], [11, 16, 3, 1, red],
    [6, 8, 2, 3, light], [14, 9, 1, 5, dark], [7, 15, 7, 1, dark],
    [10, 3, 1, 4, '#6b4226'], [11, 3, 3, 1, '#3f9b45'], [11, 4, 2, 1, '#3f9b45'],
    // The forks: the end of the tines at the skin, the handle sticking out.
    [3, 9, 1, 3, shade], [0, 10, 3, 1, steel], [16, 10, 1, 3, shade], [17, 11, 3, 1, steel], [9, 17, 3, 1, shade], [10, 18, 1, 2, steel],
  ]);
}

/** The bottom of Settings → System. deskHtml is the inventors' desk
 *  (inventorDeskBody in 08-page.js), kept in a template until it's played. */
function trendArchive(found, deskHtml, escapeHtml) {
  return `
      <div class="settings-subhead">${escapeHtml(t('trendsTitle'))}</div>
      <p class="field-hint">${escapeHtml(t('trendsHint'))}</p>
      <ul class="trend-list" id="trend-list" data-found="${escapeHtml(JSON.stringify(found))}"></ul>
      <div id="trend-stage" hidden></div>
      <template id="trend-desk"><section class="gc-invent" id="gc-invent">
          <p class="gc-invent-warn trend-warn">${escapeHtml(t('gcInventWarn'))}</p>
${deskHtml}        </section></template>
      <template id="trend-apple-art">${appleSvg()}</template>
      <div class="clottie-by">
        <button type="button" class="clottie-blob" onclick="throwApple(this)" aria-label="Clottie" title="Clottie">${clottieSvg()}</button>
        <p class="trend-still hint" id="trend-still" hidden></p>
      </div>`;
}

const STRING_KEYS = ['trendUnknown', 'trendPlay', 'trendStop', 'trendApple', 'trendAppleHint', 'trendAppleStill', 'trendInventors', 'trendInventorsHint'];

const CSS = `  /* The trend archive and Clottie (85-trends.js). */
  .trend-list { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 6px; }
  .trend-list li { display: flex; align-items: center; gap: 10px; min-height: 30px; }
  .trend-list .trend-name { flex: 1 1 auto; min-width: 0; }
  .trend-list li.trend-unknown { color: var(--dim); }
  .trend-list .field-hint { display: block; }
  .trend-warn { border-top: 0; margin: 8px 0; }
  .clottie-by { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 24px 0 8px; }
  .clottie-by button.clottie-blob { padding: 0; border: 0; background: none; box-shadow: none; line-height: 0; color: var(--ink); cursor: pointer; }
  .trend-still { display: flex; align-items: center; gap: 10px; margin: 0; }
  .trend-still[hidden] { display: none; }
  /* Over the page's own parts and the sidebar, under every dialog, bar and banner, and never
     in the way of a click. */
  .trend-apple { position: fixed; left: 0; top: 0; z-index: 71; pointer-events: none; line-height: 0; will-change: transform; }
`;

const SCRIPT = `
// ── School trends (85-trends.js) ──
function trendsFound() {
  var list = document.getElementById('trend-list');
  try { return JSON.parse(list.getAttribute('data-found')) || []; } catch (e) { return []; }
}

function drawTrends() {
  var list = document.getElementById('trend-list');
  if (!list) return;
  var found = trendsFound();
  // Redrawn by its own button: the keyboard stays on it.
  var on = list.contains(document.activeElement) && document.activeElement.getAttribute('data-trend');
  list.textContent = '';
  [['apple', WORDS.trendApple, WORDS.trendAppleHint], ['inventors', WORDS.trendInventors, WORDS.trendInventorsHint]].forEach(function (egg) {
    var known = found.indexOf(egg[0]) !== -1;
    var row = document.createElement('li');
    var name = document.createElement('span');
    name.className = 'trend-name';
    name.textContent = known ? egg[1] : WORDS.trendUnknown;
    row.appendChild(name);
    if (!known) { row.className = 'trend-unknown'; list.appendChild(row); return; }
    var hint = document.createElement('span');
    hint.className = 'field-hint';
    hint.textContent = egg[2];
    name.appendChild(hint);
    var play = document.createElement('button');
    play.type = 'button';
    play.className = 'mini-btn';
    play.setAttribute('data-trend', egg[0]);
    play.textContent = egg[0] === 'inventors' && trendStageOpen ? WORDS.trendStop : WORDS.trendPlay;
    play.addEventListener('click', function () {
      if (egg[0] === 'apple') throwApple(play);
      else if (trendStageOpen) closeTrendStage();
      else openTrendStage();
    });
    row.appendChild(play);
    list.appendChild(row);
    if (on === egg[0]) play.focus();
  });
}

// Remembered like the sidebar's fold: fire and forget, already on screen.
function trendFound(id) {
  var list = document.getElementById('trend-list');
  var found = trendsFound();
  if (!list || found.indexOf(id) !== -1) return;
  found.push(id);
  list.setAttribute('data-found', JSON.stringify(found));
  drawTrends();
  if (canAct()) dispatchAction('config', toBase64Url(JSON.stringify({ trendsFound: found })));
}

// The inventors' desk, played here. The Grades center may have one of its own,
// and the script finds the desk by its ids, so that one steps out of the page
// until this one is put away (toggleGradesCenter and leaving the section do).
var trendStageOpen = false;
var trendParked = null;
function openTrendStage() {
  var stage = document.getElementById('trend-stage');
  var own = document.getElementById('gc-invent');
  if (own) {
    inventorReset();
    trendParked = { desk: own, mark: document.createComment('') };
    own.parentNode.replaceChild(trendParked.mark, own);
  }
  stage.innerHTML = document.getElementById('trend-desk').innerHTML;
  stage.hidden = false;
  trendStageOpen = true;
  inventorDrag();
  drawTrends();
}
function closeTrendStage() {
  if (!trendStageOpen) return;
  var stage = document.getElementById('trend-stage');
  inventorReset();
  stage.textContent = '';
  stage.hidden = true;
  trendStageOpen = false;
  if (trendParked) trendParked.mark.parentNode.replaceChild(trendParked.desk, trendParked.mark);
  trendParked = null;
  drawTrends();
}

// The bouncy apple. One step of its flight, in pixels and seconds: gravity, a
// bounce off the floor and the sides that loses a little each time, and after
// APPLE_WALLS_S the sides let it through, so it always rolls out of the window.
// Answers whether it's gone.
var APPLE_SIZE = ${APPLE_GRID * APPLE_PX}, APPLE_WALLS_S = 6, APPLE_MOST = 3;
function appleStep(a, dt, width, height) {
  var floor = Math.max(0, height - APPLE_SIZE), right = Math.max(0, width - APPLE_SIZE);
  a.age += dt;
  a.vy += 1800 * dt;
  a.x += a.vx * dt;
  a.y += a.vy * dt;
  if (a.y >= floor) {
    a.y = floor;
    a.vy = a.vy > 140 ? -a.vy * 0.8 : 0;
  }
  if (a.age < APPLE_WALLS_S) {
    if (a.x <= 0 && a.vx < 0) { a.x = 0; a.vx = -a.vx * 0.9; }
    if (a.x >= right && a.vx > 0) { a.x = right; a.vx = -a.vx * 0.9; }
  }
  // Never so slow that it stops in view.
  if (Math.abs(a.vx) < 110) a.vx = a.vx < 0 ? -110 : 110;
  // Rolls the way it moves: once around for its own circumference.
  a.turn += a.vx * dt / (APPLE_SIZE * Math.PI) * 360;
  return a.x < -APPLE_SIZE * 1.5 || a.x > width + APPLE_SIZE / 2;
}

function throwApple(from) {
  var still = document.getElementById('trend-still');
  var drawn = document.getElementById('trend-apple-art');
  if (!drawn) return;
  // Less motion asked for: the apple, sitting there.
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (!still.firstChild) {
      still.innerHTML = drawn.innerHTML;
      still.appendChild(document.createTextNode(WORDS.trendAppleStill));
    }
    still.hidden = !still.hidden;
    if (!still.hidden) still.scrollIntoView({ block: 'nearest' });
    trendFound('apple');
    return;
  }
  // Read first: being found redraws the list, and its Play button with it.
  var start = from.getBoundingClientRect();
  trendFound('apple');
  if (document.querySelectorAll('.trend-apple').length >= APPLE_MOST) return;
  var el = document.createElement('div');
  el.className = 'trend-apple';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = drawn.innerHTML;
  var a = { x: start.left + start.width / 2 - APPLE_SIZE / 2, y: start.top - APPLE_SIZE / 2, turn: 0, age: 0,
    vx: (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 220), vy: -500 - Math.random() * 300 };
  // Turned in steps, as sprites are.
  function draw() {
    el.style.transform = 'translate(' + Math.round(a.x) + 'px,' + Math.round(a.y) + 'px) rotate(' + Math.round(a.turn / 22.5) * 22.5 + 'deg)';
  }
  draw();
  document.body.appendChild(el);
  var last = null;
  // Runs only while there's an apple: nothing is left behind once it's gone.
  function frame(now) {
    // A window that was hidden, or a slow frame, doesn't fling it.
    var dt = last === null ? 0 : Math.min(0.033, (now - last) / 1000);
    last = now;
    if (appleStep(a, dt, document.documentElement.clientWidth, window.innerHeight)) { el.remove(); return; }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
drawTrends();
`;

module.exports = { TREND_IDS, trendArchive, appleSvg, clottieSvg, STRING_KEYS, CSS, SCRIPT };
