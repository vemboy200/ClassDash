/**
 * What lets an OPEN summary page notice things without being refreshed:
 * that a newer page has been written, and that a collection is running.
 *
 * And that an AI scan is reading an announcement (live/ai-scan, below).
 *
 * The facts, each written to `live/` twice — as JSON and as a one-line
 * script — because there are two ways for a page to get at them:
 *
 *   live/page-version.json / .js   <number>          / window.classdashPageVersion = <number>;
 *   live/check-run.json / .js      {running, done,   / window.classdashCheckRun = {...};
 *                                   total, at}
 *   live/ai-scan.json / .js        {running, ids,    / window.classdashAiScan = {...};
 *                                   at, pid}
 *
 * PUSHED (preferred). The app that hosts the page — 16-summary.swift on
 * macOS, electron/main.js on Windows — watches this folder and, when
 * anything in it changes, reads the .json files and calls
 * window.classdashLiveChanged({run, version, scan}) inside the page. Nothing
 * polls, and the page hears about a change the moment it's written.
 *
 * POLLED (fallback). A page opened as a plain browser tab has no app
 * around it to push, and can't read files or hold a connection either.
 * What it CAN do is load a script tag, so until (unless) something pushes,
 * it re-loads the .js files every few seconds (see "Live updates" in
 * 08-page.js). That is also what keeps a page working under an app that
 * hasn't been rebuilt to push yet.
 *
 * The folder is its own, not the project root, because build.sh and
 * electron-builder both bundle `*.js` from the root into the installer's
 * template — a generated file named *.js there would ship inside every
 * install.
 *
 * ── Why two files and not one ──
 *
 * Different processes write them: writePage() (08-page.js, which also runs
 * from settings saves, hides and the API) owns the version, and a
 * collection owns the run. One file would have two writers racing to
 * replace each other's half.
 *
 * ── Why the run has a heartbeat ──
 *
 * A collection that dies (killed, crashed, the laptop lid closing) can't
 * write "finished". Every few seconds the run stamps `at`, and a page
 * treats a run whose stamp has stopped advancing as over, whether or not
 * it said so. (Each stamp is also a file change, so under a pushing app
 * the heartbeat doubles as the nudge that keeps the page's copy fresh.)
 *
 * Nothing here is allowed to break a collection: every write is wrapped,
 * and a failure just means the page doesn't get the live extras.
 */

const fs = require('fs');
const path = require('path');

const HEARTBEAT_MS = 4000;

// A run whose stamp is older than this counts as over. The page uses the same
// number (LIVE_STALE_MS in 08-page.js), so the page and the API never
// disagree about whether a check is running.
const STALE_MS = 30000;

function liveDir(baseDir) {
  return path.join(baseDir, 'live');
}

// Written to a temp name and renamed into place: a page polling at the
// wrong instant would otherwise catch a half-written file, which is a
// syntax error in a script tag and just silently fails to load.
function writeAtomic(baseDir, name, body) {
  const dir = liveDir(baseDir);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, name + '.tmp');
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, path.join(dir, name));
}

/** Called by writePage() right after the page itself is on disk. The number
 *  is also baked into that page, and a page reloads only when the file
 *  holds a LARGER one — so a failed or out-of-order write here can leave a
 *  page un-refreshed, but can never make it reload in a loop. */
function publishPageVersion(baseDir, version) {
  try {
    const n = Number(version);
    writeAtomic(baseDir, 'page-version.json', `${n}\n`);
    writeAtomic(baseDir, 'page-version.js', `window.classdashPageVersion = ${n};\n`);
    // There before the first scan too: a page polling for a script that isn't
    // there logs an error every few seconds.
    if (!fs.existsSync(path.join(liveDir(baseDir), 'ai-scan.js'))) writeScanState(baseDir, []);
  } catch (e) {
    console.warn('couldn\'t publish the page version:', e.message);
  }
}

// ── The run a collection reports ──

const run = { baseDir: null, running: false, full: false, done: 0, total: 0, timer: null };

function writeRun() {
  if (!run.baseDir) return;
  try {
    const state = JSON.stringify({
      running: run.running, full: run.full, done: run.done, total: run.total, at: Date.now(),
    });
    writeAtomic(run.baseDir, 'check-run.json', state + '\n');
    writeAtomic(run.baseDir, 'check-run.js', 'window.classdashCheckRun = ' + state + ';\n');
  } catch { /* the page just won't get a bar */ }
}

/** A collection has begun. total is unknown until the class list has been
 *  read, so it starts at 0 and the page shows "starting" until it isn't. */
function startRun(baseDir, { full = false } = {}) {
  run.baseDir = baseDir;
  run.running = true;
  // A full check also reads what only it reads (Edpuzzle): the page says
  // "Checking…" on a repair only for a check that will look at it.
  run.full = !!full;
  run.done = 0;
  run.total = 0;
  writeRun();
  clearInterval(run.timer);
  run.timer = setInterval(writeRun, HEARTBEAT_MS);
  // unref: a heartbeat must never be what keeps a finished process alive.
  run.timer.unref();
}

function setProgress(done, total) {
  if (!run.running) return;
  run.done = done;
  run.total = total;
  writeRun();
}

/** Synchronous on purpose — it's also the process's 'exit' handler, where
 *  nothing async gets to finish. Safe to call more than once. */
function endRun() {
  if (!run.running) return;
  run.running = false;
  clearInterval(run.timer);
  writeRun();
}

/**
 * The collection as the home API reports it (/api/collection), read from
 * the file a run writes, so it works from any process — the API doesn't
 * need to be the one collecting.
 *
 *   running    a run is under way: it said so AND its heartbeat is recent.
 *              A run that died can't write "finished", so a stopped
 *              heartbeat counts as over, same as on the page.
 *   done/total sources read of sources to read. total is 0 while the class
 *              list is still being read ("starting").
 *   percent    0-100 once total is known; null while starting.
 *   updatedAt  the run's last heartbeat, ISO — the run's own, not the clock's.
 *
 * done, total and percent are null unless a run is going: the numbers of a
 * finished or dead run describe nothing anyone can act on.
 */
function readCollection(baseDir, now = Date.now()) {
  let file = null;
  try {
    file = JSON.parse(fs.readFileSync(path.join(liveDir(baseDir), 'check-run.json'), 'utf8'));
  } catch { /* no run has ever been written, or it's mid-rename: nothing running */ }

  const stamp = file && Number.isFinite(file.at) ? file.at : null;
  const running = !!(file && file.running === true && stamp !== null && now - stamp < STALE_MS);
  const total = running ? Math.max(0, Number(file.total) || 0) : null;
  const done = running ? Math.min(Math.max(0, Number(file.done) || 0), total) : null;
  return {
    running,
    done,
    total,
    percent: running && total > 0 ? Math.round(done / total * 100) : null,
    updatedAt: stamp !== null ? new Date(stamp).toISOString() : null,
  };
}

/** A Stop from OUTSIDE the collection (21-notifier-actions.js's stopCheck):
 *  marks the run over on its behalf, keeping how far it got. On Windows
 *  the collector is killed outright and its own endRun never runs, so
 *  without this the page kept showing the check as running, Stop greyed
 *  out, until the heartbeat went stale 30 seconds later. Harmless on
 *  macOS and Linux, where the collector's own exit writes the same. */
function markRunStopped(baseDir) {
  let last = {};
  try { last = JSON.parse(fs.readFileSync(path.join(liveDir(baseDir), 'check-run.json'), 'utf8')) || {}; } catch { /* none yet */ }
  try {
    const state = JSON.stringify({ running: false, done: last.done || 0, total: last.total || 0, at: Date.now() });
    writeAtomic(baseDir, 'check-run.json', state + '\n');
    writeAtomic(baseDir, 'check-run.js', 'window.classdashCheckRun = ' + state + ';\n');
  } catch { /* the page falls back to the heartbeat going stale */ }
}

// ── The announcements an AI scan is reading ──
//
// A scan (38-announcement-scan.js) can be started from the phone, another
// window or by itself after a check, so the card being read says so on every
// open page, not only where it was started. Written the same way as a check's
// run, by whichever process scans, and with the same heartbeat: a scan that
// dies with its process can't say it's over, so a stamp that stopped counts as
// over and a card never stays on "Scanning…".
//
// A served page gets this through the dashboard's data (dashboardView's
// `scanning`), not these files, so only the server's clock decides.

const scan = { baseDir: null, ids: [], timer: null, exitHooked: false };

function writeScanState(baseDir, ids) {
  try {
    const state = JSON.stringify({ running: ids.length > 0, ids, at: Date.now(), pid: process.pid });
    writeAtomic(baseDir, 'ai-scan.json', state + '\n');
    writeAtomic(baseDir, 'ai-scan.js', 'window.classdashAiScan = ' + state + ';\n');
  } catch { /* the page just won't show it */ }
}

/** The announcements being read right now; an empty list when it's over. */
function setScan(baseDir, ids) {
  if (!ids.length && !scan.ids.length) return;
  scan.baseDir = baseDir;
  scan.ids = ids.map(String);
  writeScanState(baseDir, scan.ids);
  clearInterval(scan.timer);
  if (!scan.ids.length) return;
  scan.timer = setInterval(() => writeScanState(scan.baseDir, scan.ids), HEARTBEAT_MS);
  scan.timer.unref();
  if (!scan.exitHooked) {
    scan.exitHooked = true;
    process.on('exit', () => setScan(scan.baseDir, []));
  }
}

function readScanFile(baseDir) {
  try { return JSON.parse(fs.readFileSync(path.join(liveDir(baseDir), 'ai-scan.json'), 'utf8')) || {}; } catch { return {}; }
}

/** The ids of the announcements being read, by any process; [] when none. */
function readScan(baseDir, now = Date.now()) {
  const file = readScanFile(baseDir);
  const going = file.running === true && Number.isFinite(file.at) && now - file.at < STALE_MS;
  return going && Array.isArray(file.ids) ? file.ids.map(String) : [];
}

/** For a server starting up: a scan its last run was in the middle of ended
 *  with that process, so it's marked over now rather than when it goes stale.
 *  One whose process is still there (the scan after a check) is left alone. */
function clearDeadScan(baseDir) {
  const file = readScanFile(baseDir);
  if (file.running !== true) return;
  if (file.pid && file.pid !== process.pid) {
    // EPERM is a process that's there, only not ours to signal.
    try { process.kill(file.pid, 0); return; } catch (e) { if (e.code === 'EPERM') return; }
  }
  writeScanState(baseDir, []);
}

module.exports = { setScan, readScan, clearDeadScan, publishPageVersion, startRun, setProgress, endRun, markRunStopped, readCollection, HEARTBEAT_MS, STALE_MS };
