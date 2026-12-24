/**
 * The workspace's focus timer: a stretch of focus, a short break, and a long
 * break after every few (25/5/15 and four, all changeable), on its own or
 * tied to an assignment.
 *
 * ── Right without counting ──
 *
 * Nothing here counts seconds. A running timer is the moment it ends
 * (endsAt), and what's left is worked out from the clock whenever someone
 * looks, so a page in the background, a reload, a closed workspace or a
 * sleeping computer can't make it wrong. A stretch whose end has passed is
 * settled by whoever looks first (settle), as of when it ended, not now.
 *
 * The next stretch never starts by itself: it waits for Start. Otherwise a
 * computer left alone would run through focus after focus nobody did.
 *
 * ── One timer ──
 *
 * It's one file, workspace/timer.json, changed under a lock, so every window
 * of this ClassDash has the same timer. Each change also writes a number to
 * live/study-timer.js. The apps already tell the page when anything in
 * live/ changes, and the main page then has the desk look again.
 *
 * ── Focused time ──
 *
 * With an assignment picked, the time its focus ran is added to its total
 * when it's paused, skipped, over, or moved to another assignment. Breaks
 * and pauses don't count, and neither does focus with no assignment. It's
 * the timer's time: if the computer sleeps through the end of a stretch,
 * that stretch counts in full, never more. Only totals are kept: no days,
 * no streaks.
 */
const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const store = require('./81-study-store.js');

const file = () => path.join(require('./46-workspace.js').DIR, 'timer.json');
const MIN = 60 * 1000;
const PHASES = ['focus', 'short', 'long'];
// Minutes, and how many focuses before the long break: [usual, least, most].
const LENGTHS = { focus: [25, 1, 180], short: [5, 1, 60], long: [15, 1, 120], every: [4, 1, 12] };
const MAX_TOTALS = 500;

function cleanLengths(raw, base = {}) {
  const out = {};
  for (const [key, [usual, least, most]] of Object.entries(LENGTHS)) {
    const n = Math.round(Number((raw || {})[key]));
    out[key] = n >= least && n <= most ? n : base[key] || usual;
  }
  return out;
}

const lengthOf = (s, phase = s.phase) => s.lengths[phase] * MIN;

function fresh() {
  const lengths = cleanLengths();
  return { version: 1, lengths, sound: false, phase: 'focus', running: false, left: lengths.focus * MIN, round: 0, assignment: null, ended: null, totals: {} };
}

/** The file as it may be used: anything odd in it back to its usual value. */
function clean(raw) {
  const s = { ...fresh(), ...(raw && typeof raw === 'object' ? raw : {}) };
  s.lengths = cleanLengths(s.lengths);
  if (!PHASES.includes(s.phase)) s.phase = 'focus';
  s.running = s.running === true && Number.isFinite(s.endsAt) && Number.isFinite(s.since);
  if (!s.running) { delete s.endsAt; delete s.since; if (!(s.left > 0)) s.left = lengthOf(s); }
  if (!(s.round >= 0)) s.round = 0;
  if (!s.assignment || typeof s.assignment.id !== 'string') s.assignment = null;
  if (!s.totals || typeof s.totals !== 'object') s.totals = {};
  return s;
}

/** Adds the focus since it was last started (or moved) to its assignment. */
function credit(s, now) {
  if (!s.running || s.phase !== 'focus') return;
  // The clock can be set back or forward meanwhile: never less than
  // nothing, never past the end.
  const ms = Math.max(0, Math.min(now, s.endsAt) - s.since);
  s.since = Math.min(now, s.endsAt);
  if (!s.assignment || !ms) return;
  const { id, title } = s.assignment;
  s.totals[id] = { title, ms: ((s.totals[id] || {}).ms || 0) + ms, at: now };
  const ids = Object.keys(s.totals);
  if (ids.length > MAX_TOTALS) delete s.totals[ids.sort((a, b) => s.totals[a].at - s.totals[b].at)[0]];
}

/** On to the next stretch, waiting for Start. */
function advance(s, finished) {
  if (s.phase === 'focus') {
    // Only a focus that was finished counts towards the long break.
    if (finished) s.round++;
    s.phase = finished && s.round >= s.lengths.every ? 'long' : 'short';
  } else {
    if (s.phase === 'long') s.round = 0;
    s.phase = 'focus';
  }
  s.running = false;
  delete s.endsAt; delete s.since;
  s.left = lengthOf(s);
}

/** Ends a stretch whose time is up. Whether it did. */
function settle(s, now) {
  if (!s.running || now < s.endsAt) return false;
  const at = s.endsAt, phase = s.phase;
  credit(s, at);
  advance(s, true);
  s.ended = { phase, at };
  return true;
}

/**
 * One thing done to the timer, at a given moment: { op, ... }.
 *   state   nothing, only a look
 *   start, pause, skip, restart, dismiss (the notice that a stretch ended)
 *   lengths { lengths }, sound { on }, assign { id, title } (no id: none)
 *   forget  { id }: an assignment's focused time
 * Changes s; answers { ok, justEnded }.
 */
function apply(s, given, now) {
  const justEnded = settle(s, now);
  const full = !s.running && s.left === lengthOf(s);
  switch (given.op) {
    case 'state': break;
    // Meant for the stretch that ended on the way here, not for the next one.
    case 'pause': case 'skip': case 'restart':
      if (justEnded) break;
      credit(s, now);
      if (given.op === 'skip') { advance(s, false); s.ended = null; break; }
      if (given.op === 'pause') { if (s.running) s.left = Math.max(1000, Math.min(s.endsAt - now, lengthOf(s))); } else s.left = lengthOf(s);
      s.running = false;
      delete s.endsAt; delete s.since;
      break;
    case 'start':
      if (s.running || justEnded) break;
      s.running = true;
      s.since = now;
      s.endsAt = now + s.left;
      s.ended = null;
      break;
    case 'dismiss': s.ended = null; break;
    // A stretch under way keeps the length it started with.
    case 'lengths':
      s.lengths = cleanLengths(given.lengths, s.lengths);
      if (full) s.left = lengthOf(s);
      break;
    case 'sound': s.sound = given.on === true; break;
    case 'assign': {
      const id = typeof given.id === 'string' ? given.id.slice(0, 300) : '';
      credit(s, now);
      s.assignment = id ? { id, title: String(given.title || '').trim().slice(0, 300) || id } : null;
      break;
    }
    case 'forget':
      delete s.totals[String(given.id)];
      if (s.running && s.assignment && s.assignment.id === given.id) s.since = Math.min(now, s.endsAt);
      break;
    default: return { ok: false, why: 'unknown op' };
  }
  return { ok: true, justEnded };
}

/** The timer after `given`, saved if that changed it. */
function change(given, now = Date.now()) {
  return store.withLock(file(), () => {
    const s = clean(store.read(file(), null));
    const before = JSON.stringify(s);
    const r = apply(s, given, now);
    if (r.ok && JSON.stringify(s) !== before) {
      store.write(file(), s);
      // Only a number: enough to know there's something to look at.
      const live = path.join(PROJECT_ROOT, 'live');
      fs.mkdirSync(live, { recursive: true });
      const temp = path.join(live, `study-timer.${process.pid}.tmp`);
      fs.writeFileSync(temp, `window.classdashStudyTimer = ${JSON.stringify(now + '-' + process.pid)};\n`);
      fs.renameSync(temp, path.join(live, 'study-timer.js'));
    }
    return r.ok ? { ok: true, timer: s, justEnded: r.justEnded } : r;
  });
}

/** The assignments the timer can be tied to: not done, not hidden. */
function assignments() {
  const d = require('./17-api.js').gather();
  const seen = new Set();
  return [...d.burning, ...d.later, ...d.undated, ...d.overdue]
    .filter(x => !x.hidden && !x.done && x.id && !seen.has(x.id) && seen.add(x.id))
    .map(x => ({ id: String(x.id), title: String(x.title || ''), class: String(x.class || '') }));
}

/** The studyTimer action. arg: base64url JSON for apply(), or { op: 'assignments' }. */
function act(arg) {
  const given = store.decode(arg);
  if (!given) return { ok: false, why: 'could not parse' };
  if (given.op === 'assignments') return { ok: true, assignments: assignments() };
  return change(given);
}

// ── The desk's part ──

const STRING_KEYS = ['ptTimer', 'ptFocus', 'ptShort', 'ptLong', 'ptStart', 'ptPause', 'ptContinue', 'ptSkip', 'ptRestart', 'ptRound',
  'ptFor', 'ptNoAssignment', 'ptWithTime', 'ptFocused', 'ptForget', 'ptOptions', 'ptLenFocus', 'ptLenShort', 'ptLenLong', 'ptLenEvery', 'ptSound',
  'ptEnded_focus', 'ptEnded_break', 'ptStartNext_focus', 'ptStartNext_break', 'ptDismiss', 'ptHours', 'ptMinutes', 'ptUnderMinute', 'ptFailed'];

const CSS = `
  .top { position: relative; }
  .pt-btn { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-notice { display: flex; align-items: center; gap: 8px; font-size: 13px; }
  .pt-why { color: var(--hot); font-size: 12px; }
  .pt-why:empty { display: none; }
  .pt-pop { position: absolute; top: calc(100% + 4px); right: 12px; z-index: 6; width: 300px; max-width: calc(100vw - 24px); max-height: calc(100vh - 70px); overflow-y: auto;
    background: var(--card); border: 2px solid var(--ink); box-shadow: 3px 3px 0 var(--ink); padding: 12px; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
  .pt-pop .pt-now { display: flex; align-items: baseline; justify-content: space-between; }
  .pt-pop .pt-time { font: 700 34px/1 ui-monospace, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
  .pt-pop .pt-round, .pt-pop .pt-total { color: var(--dim); font-size: 12px; }
  .pt-pop .pt-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .pt-pop label.pt-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .pt-pop select { font: inherit; width: 100%; color: var(--text); background: var(--bg); border: 2px solid var(--ink); border-radius: 0; padding: 3px 4px; }
  .pt-pop summary { cursor: pointer; }
  .pt-pop .pt-lens label { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; }
  .pt-pop input[type="number"] { font: inherit; width: 64px; color: var(--text); background: var(--bg); border: 2px solid var(--ink); border-radius: 0; padding: 2px 4px; }
`;

// In the desk's script, beside its bridge(), b64(), menu, closeMenu() and syncWeb().
const SCRIPT = String.raw`
// ── The focus timer (82-pomodoro.js) ──
const timer = { s: null, pop: null, list: null, btn: null, notice: null, sound: null, asking: false, retryAt: 0 };

async function timerDo(op, more) {
  const r = await bridge('studyTimer', b64(JSON.stringify(Object.assign({ op }, more))));
  if (!r || !r.ok || !r.timer) {
    timer.why.textContent = L.ptFailed + ' ' + ((r && r.why) || '');
    return { ok: false, why: r && r.why };
  }
  timer.why.textContent = '';
  timer.s = r.timer;
  // Only the window that saw it end, and only then: not on opening the
  // workspace an hour later.
  if (r.justEnded && r.timer.sound && r.timer.ended && Date.now() - r.timer.ended.at < 30000) timerBeep();
  drawTimer();
  return r;
}

function timerLeft() {
  const s = timer.s;
  return s.running ? Math.max(0, s.endsAt - Date.now()) : s.left;
}
function timerClock(ms) {
  const sec = Math.ceil(ms / 1000);
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function timerSpent(ms) {
  const min = Math.floor(ms / 60000);
  if (!min) return L.ptUnderMinute;
  return [Math.floor(min / 60) ? Math.floor(min / 60) + ' ' + L.ptHours : '', min % 60 ? min % 60 + ' ' + L.ptMinutes : ''].filter(Boolean).join(' ');
}
const timerPhase = phase => ({ focus: L.ptFocus, short: L.ptShort, long: L.ptLong }[phase]);
function timerTotal(id) {
  const s = timer.s;
  const saved = s.totals[id] ? s.totals[id].ms : 0;
  const live = s.running && s.phase === 'focus' && s.assignment && s.assignment.id === id ? Math.max(0, Math.min(Date.now(), s.endsAt) - s.since) : 0;
  return saved + live;
}

// Two short, soft blips.
function timerBeep() {
  try {
    const ctx = timer.sound || (timer.sound = new (window.AudioContext || window.webkitAudioContext)());
    [[0, 660], [0.18, 880]].forEach(([at, hz]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = hz;
      g.gain.value = 0.04;
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.12);
    });
  } catch (e) { /* no sound here: the notice is still there */ }
}
// A page may only make sound after a click in it, so it's got ready by one.
function timerReadySound() {
  try {
    if (!timer.sound) timer.sound = new (window.AudioContext || window.webkitAudioContext)();
    if (timer.sound.resume) timer.sound.resume();
  } catch (e) {}
}
function timerStart() { if (timer.s.sound) timerReadySound(); return timerDo('start'); }

// Every second: only what's written, worked out from the clock.
function tickTimer() {
  const s = timer.s;
  if (!s) return;
  const left = timerLeft();
  timer.btn.textContent = s.running || s.left !== s.lengths[s.phase] * 60000 || s.phase !== 'focus' ? timerPhase(s.phase) + ' ' + timerClock(left) : L.ptTimer;
  if (timer.pop) {
    timer.pop.querySelector('.pt-time').textContent = timerClock(left);
    const total = s.assignment ? timerTotal(s.assignment.id) : 0;
    timer.pop.querySelector('.pt-total').textContent = total ? L.ptFocused + ' ' + timerSpent(total) : '';
    timer.pop.querySelector('.pt-forget').hidden = !total;
  }
  if (s.running && !left && !timer.asking && Date.now() >= timer.retryAt) {
    timer.asking = true;
    timer.retryAt = Date.now() + 5000;
    timerDo('state').then(() => { timer.asking = false; });
  }
}

function drawTimer() {
  const s = timer.s;
  timer.btn.classList.toggle('on', s.running);
  const next = s.phase === 'focus' ? 'focus' : 'break';
  timer.notice.hidden = !s.ended;
  if (s.ended) {
    timer.notice.querySelector('span').textContent = s.ended.phase === 'focus' ? L.ptEnded_focus : L.ptEnded_break;
    timer.notice.querySelector('.pt-next').textContent = L['ptStartNext_' + next];
  }
  const pop = timer.pop;
  if (pop) {
    pop.querySelector('.pt-phase').textContent = timerPhase(s.phase);
    pop.querySelector('.pt-round').textContent = s.phase === 'focus' ? L.ptRound.replace('{n}', Math.min(s.round + 1, s.lengths.every)).replace('{of}', s.lengths.every) : '';
    const go = pop.querySelector('.pt-go');
    go.textContent = s.running ? L.ptPause : s.left < s.lengths[s.phase] * 60000 ? L.ptContinue : L.ptStart;
    drawTimerList();
    for (const input of pop.querySelectorAll('.pt-lens input[type="number"]')) if (input !== document.activeElement) input.value = s.lengths[input.dataset.len];
    pop.querySelector('.pt-sound').checked = s.sound;
  }
  tickTimer();
  syncWeb();
}

// The assignments to pick from: the ones not done, then any others with
// focused time saved.
function drawTimerList() {
  const s = timer.s, select = timer.pop.querySelector('select');
  const open = timer.list || [];
  const others = Object.keys(s.totals).filter(id => !open.some(a => a.id === id));
  if (s.assignment && !open.some(a => a.id === s.assignment.id) && !others.includes(s.assignment.id)) others.unshift(s.assignment.id);
  const key = JSON.stringify([open, others]);
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.textContent = '';
    select.appendChild(new Option(L.ptNoAssignment, ''));
    for (const a of open) select.appendChild(new Option(a.title + (a.class ? ' · ' + a.class : ''), a.id));
    if (others.length) {
      const group = document.createElement('optgroup');
      group.label = L.ptWithTime;
      for (const id of others) group.appendChild(new Option((s.totals[id] || s.assignment).title, id));
      select.appendChild(group);
    }
  }
  select.value = s.assignment ? s.assignment.id : '';
}

function openTimer() {
  if (timer.pop) { closeMenu(); return; }
  closeMenu();
  if (!timer.s) { timerDo('state').then(r => { if (r.ok) openTimer(); }); return; }
  const pop = document.createElement('div');
  pop.className = 'pt-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', L.ptTimer);
  pop.innerHTML = '<div class="pt-now"><div><b class="pt-phase"></b><div class="pt-round"></div></div><span class="pt-time"></span></div>' +
    '<div class="pt-row"><button class="pt-go"></button><button class="pt-skip"></button><button class="pt-restart"></button></div>' +
    '<label class="pt-field"><span></span><select></select></label>' +
    '<div class="pt-row"><span class="pt-total grow"></span><button class="small pt-forget" hidden></button></div>' +
    '<details class="pt-lens"><summary></summary></details>';
  pop.querySelector('.pt-skip').textContent = L.ptSkip;
  pop.querySelector('.pt-restart').textContent = L.ptRestart;
  pop.querySelector('.pt-field span').textContent = L.ptFor;
  pop.querySelector('.pt-forget').textContent = L.ptForget;
  pop.querySelector('summary').textContent = L.ptOptions;
  const lens = pop.querySelector('.pt-lens');
  for (const [key, word, most] of [['focus', L.ptLenFocus, 180], ['short', L.ptLenShort, 60], ['long', L.ptLenLong, 120], ['every', L.ptLenEvery, 12]]) {
    const label = document.createElement('label');
    label.textContent = word;
    const input = document.createElement('input');
    input.type = 'number'; input.min = 1; input.max = most; input.dataset.len = key;
    input.onchange = () => timerDo('lengths', { lengths: { [key]: Number(input.value) } }).then(() => { if (timer.s) input.value = timer.s.lengths[key]; });
    label.appendChild(input);
    lens.appendChild(label);
  }
  const sound = document.createElement('label');
  sound.textContent = L.ptSound;
  const box = document.createElement('input');
  box.type = 'checkbox'; box.className = 'pt-sound';
  box.onchange = () => { if (box.checked) { timerReadySound(); timerBeep(); } timerDo('sound', { on: box.checked }); };
  sound.appendChild(box);
  lens.appendChild(sound);
  lens.addEventListener('toggle', syncWeb);
  pop.querySelector('.pt-go').onclick = () => (timer.s.running ? timerDo('pause') : timerStart());
  pop.querySelector('.pt-skip').onclick = () => timerDo('skip');
  pop.querySelector('.pt-restart').onclick = () => timerDo('restart');
  pop.querySelector('.pt-forget').onclick = () => timerDo('forget', { id: timer.s.assignment.id });
  const select = pop.querySelector('select');
  select.onchange = () => {
    const a = (timer.list || []).find(x => x.id === select.value);
    const saved = timer.s.totals[select.value];
    timerDo('assign', { id: select.value, title: a ? a.title : saved ? saved.title : '' });
  };
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); timer.btn.focus(); } });
  $('close-btn').parentNode.appendChild(pop);
  timer.pop = pop;
  timer.btn.setAttribute('aria-expanded', 'true');
  menu = { el: pop, pane: null, closed: () => { timer.pop = null; timer.btn.setAttribute('aria-expanded', 'false'); } };
  drawTimer();
  pop.querySelector('.pt-go').focus();
  bridge('studyTimer', b64(JSON.stringify({ op: 'assignments' }))).then(r => {
    if (!r || !r.ok) { timer.why.textContent = L.ptFailed + ' ' + ((r && r.why) || ''); return; }
    timer.list = r.assignments;
    if (timer.pop) drawTimer();
  });
}

function makeTimer() {
  const top = $('close-btn').parentNode;
  timer.why = document.createElement('span');
  timer.why.className = 'pt-why';
  timer.why.setAttribute('role', 'alert');
  timer.notice = document.createElement('div');
  timer.notice.className = 'pt-notice';
  timer.notice.setAttribute('role', 'status');
  timer.notice.hidden = true;
  timer.notice.innerHTML = '<span></span><button class="small pt-next"></button><button class="small pt-x">×</button>';
  timer.notice.querySelector('.pt-next').onclick = timerStart;
  timer.notice.querySelector('.pt-x').title = L.ptDismiss;
  timer.notice.querySelector('.pt-x').setAttribute('aria-label', L.ptDismiss);
  timer.notice.querySelector('.pt-x').onclick = () => timerDo('dismiss');
  timer.btn = document.createElement('button');
  timer.btn.className = 'pt-btn';
  timer.btn.textContent = L.ptTimer;
  timer.btn.setAttribute('aria-haspopup', 'dialog');
  timer.btn.setAttribute('aria-expanded', 'false');
  // Or a click on it would shut the panel first and then open it again.
  timer.btn.addEventListener('pointerdown', e => { if (timer.pop) e.stopPropagation(); });
  timer.btn.onclick = openTimer;
  top.insertBefore(timer.why, $('close-btn'));
  top.insertBefore(timer.notice, $('close-btn'));
  top.insertBefore(timer.btn, $('close-btn'));
  setInterval(tickTimer, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) timerDo('state'); });
  timerDo('state');
}
`;

module.exports = { LENGTHS, fresh, clean, apply, change, act, assignments, STRING_KEYS, CSS, SCRIPT };
