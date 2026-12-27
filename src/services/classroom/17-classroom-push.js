/**
 * Hearing from Google Classroom the moment something changes in a class,
 * instead of waiting for the next check (settings.classroomPush, off by
 * default). The API server runs it (startListening, at the bottom).
 *
 * Classroom's own web page keeps a channel open to Google's push service
 * while it's on the screen, and this opens the same one. What comes down it
 * is only "something changed in this class", never what. So a message starts an ordinary quick check, and
 * everything after that (what's new, the notifications, the phone) is that
 * check's, unchanged. docs/classroom-data-calls.md ("Push") has what was
 * learned about the channel, from listening to it on school days.
 *
 * ── Two parts ──
 *
 *   the sign-in    a hidden browser opens one class page for a few seconds
 *                  and notes what the page sends to open its channel, and
 *                  the cookies. In a process of its own (--capture), so the
 *                  server never loads Playwright.
 *   the channel    plain requests from the server, no browser, for as long
 *                  as that sign-in is accepted.
 *
 * THE SIGN-IN STAYS IN MEMORY. The cookies are the person's school account.
 * They go from one process to the other over a pipe between the two, and are
 * never written to a file or a log, like the rest of what's captured.
 *
 * ── What keeps it alive ──
 *
 * Google closes the channel about every 20 minutes, and doesn't accept a
 * copied sign-in twice at that distance (it was refused at 40 minutes, every
 * time). So a new one is copied 14 minutes after each opening, while the old
 * channel still listens, and the next opening uses it.
 *
 * ── The browser profile is the check's ──
 *
 * Two browsers can't have it open at once, and a check must never wait on
 * this or fail because of it. So a check, or the sign-in window, asks for
 * the profile (askForProfile) and the capture closes its browser and goes
 * away; it's tried again later.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PROJECT_ROOT } = require('../../00-project-root.js');

const ORIGIN = 'https://classroom.google.com';
const HOST = 'https://signaler-pa.clients6.google.com';
const PROFILE_DIR = path.join(PROJECT_ROOT, 'browser-profile');
const COLLECTION_LOCK = path.join(PROJECT_ROOT, '.collection-lock');
const CAPTURE_LOCK = path.join(PROJECT_ROOT, 'classroom-push.lock');
const CAPTURE_STOP = path.join(PROJECT_ROOT, 'classroom-push.stop');

const SECOND = 1000, MINUTE = 60 * SECOND;
const TIMES = {
  look: 15 * SECOND,         // how often it looks whether it should be listening
  refresh: 14 * MINUTE,      // after an opening, the sign-in for the next one is copied
  idle: 90 * SECOND,         // nothing but noops this long: the channel is dead
  reopen: SECOND,            // nothing is heard between two channels, so not long
  settle: 3 * SECOND,        // from a message to its check: they come in pairs
  between: MINUTE,           // checks started here are at least this far apart
  captureLimit: MINUTE,      // a capture never lasts longer
  gap: 5 * MINUTE,           // not listening for longer than this may have missed something
  retry: [30 * SECOND, MINUTE, 2 * MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE],
};

const sleep = (ms, signal) => new Promise(resolve => {
  if (signal && signal.aborted) return resolve();
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); if (signal) signal.removeEventListener('abort', done); resolve(); }
  if (signal) signal.addEventListener('abort', done);
});

// ── Whose turn it is with the profile ──

function alivePid(file) {
  try {
    const pid = Number(fs.readFileSync(file, 'utf8'));
    if (!pid) return 0;
    try { process.kill(pid, 0); return pid; } catch (e) { return e.code === 'EPERM' ? pid : 0; }
  } catch { return 0; }
}

/** Whether a capture has the profile right now. One older than its own time
 *  limit is a leftover, whoever has its process id today. */
function capturing() {
  try {
    if (Date.now() - fs.statSync(CAPTURE_LOCK).mtimeMs > TIMES.captureLimit + 15 * SECOND) return false;
  } catch { return false; }
  return !!alivePid(CAPTURE_LOCK);
}

/**
 * For whoever is about to open the profile (a check, the sign-in window):
 * ends a capture that has it, and waits until its browser is closed. Returns
 * at once when there's none, which is nearly always.
 */
async function askForProfile(limitMs = 15 * SECOND) {
  if (!capturing()) return false;
  fs.writeFileSync(CAPTURE_STOP, '');
  try {
    for (const start = Date.now(); capturing() && Date.now() - start < limitMs;) await sleep(100);
    await require('../../20-browser.js').waitUntilClosed(PROFILE_DIR).catch(() => {});
  } finally { fs.rmSync(CAPTURE_STOP, { force: true }); }
  return true;
}

// ── The capture, in its own process ──

/** The watches in the page's requests, each once, by number: number → its text. */
function watchesIn(bodies) {
  const byNumber = new Map();
  for (const body of bodies) {
    const form = new URLSearchParams(body || '');
    for (const [key, text] of form) {
      if (!/^req\d+___data__$/.test(key)) continue;
      let n; try { n = JSON.parse(text)[0][0][0]; } catch { continue; }
      if (!byNumber.has(String(n))) byNumber.set(String(n), text);
    }
  }
  return byNumber;
}

/** What a watch is about: { kind: 'pu' | 'pc' | …, id }, or null. */
function aboutWatch(text) {
  const m = String(text).match(/"(p[a-z])\.(\d+)"/);
  return m ? { kind: m[1], id: m[2] } : null;
}

/** Opens a class page and answers with what its channel was opened with. */
async function capture({ classId, account }) {
  const { launchOptions, lockHeld, forgetOpenTabs } = require('../../20-browser.js');
  const settings = require('../../19-settings.js').read();
  // The lock first, then a look for a check: a check takes its own lock first
  // and then looks for this one, so one of the two always sees the other.
  fs.writeFileSync(CAPTURE_LOCK, String(process.pid));
  process.on('exit', () => { if (alivePid(CAPTURE_LOCK) === process.pid) fs.rmSync(CAPTURE_LOCK, { force: true }); });
  if (alivePid(COLLECTION_LOCK) || lockHeld(PROFILE_DIR) || fs.existsSync(CAPTURE_STOP)) return { busy: true };

  const { chromium } = require('playwright');
  forgetOpenTabs(PROFILE_DIR);
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, { ...launchOptions(settings), headless: true });
  // Asked for the profile, or ClassDash itself went away: closed in the middle
  // of whatever it's doing, since a check is waiting.
  let stopped = false;
  const watching = setInterval(() => {
    if (stopped || !(fs.existsSync(CAPTURE_STOP) || (process.send && !process.connected))) return;
    stopped = true;
    ctx.close().catch(() => {});
  }, 50);
  const closed = async result => { clearInterval(watching); await ctx.close().catch(() => {}); return stopped ? { busy: true } : result; };
  try {
    let choose = null, accepted = false;
    const bodies = [];
    let contentType = null;
    ctx.on('request', r => {
      const u = new URL(r.url());
      if (u.origin !== HOST) return;
      if (u.pathname.endsWith('/chooseServer')) {
        choose = { key: u.searchParams.get('key'), body: r.postData(), headers: r.headers() };
      } else if (r.method() === 'POST') {
        bodies.push(r.postData());
        contentType = contentType || r.headers()['x-webchannel-content-type'] || null;
      }
    });
    ctx.on('response', r => { if (r.url().startsWith(HOST) && r.url().includes('/chooseServer') && r.status() === 200) accepted = true; });
    const page = ctx.pages()[0] || await ctx.newPage();
    await page.goto(`${ORIGIN}/u/${account}/c/${classId}`, { waitUntil: 'domcontentloaded', timeout: 30 * SECOND });
    if (/accounts\.google\.com/.test(page.url())) return await closed({ signedOut: true });
    // The page sends its watches in a request or two after picking a server:
    // done once no more have come for two seconds.
    let count = 0, since = Date.now();
    for (const start = Date.now(); Date.now() - start < 30 * SECOND;) {
      if (stopped) break;
      if (bodies.length !== count) { count = bodies.length; since = Date.now(); }
      if (accepted && count && Date.now() - since > 2 * SECOND) break;
      await sleep(200);
    }
    if (!choose || !accepted || !count) return await closed({ error: 'the page opened no channel' });
    const cookies = (await ctx.cookies(HOST)).map(c => ({ name: c.name, value: c.value }));
    return await closed({ sign: {
      key: choose.key, body: choose.body, contentType: choose.headers['content-type'],
      authuser: choose.headers['x-goog-authuser'] || String(account),
      suffix: (String(choose.headers.authorization).match(/SAPISIDHASH \d+_[0-9a-f]+(_u)?/) || [])[1] || '',
      channelType: contentType, cookies, watches: [...watchesIn(bodies)],
    } });
  } catch (e) {
    return closed({ error: String(e.message).split('\n')[0] });
  }
}

/** capture(), run in a process of its own. Never throws. */
function captureApart(options) {
  return new Promise(resolve => {
    const child = require('child_process').spawn(process.execPath, [__filename, '--capture', String(options.classId), String(options.account)],
      { cwd: __dirname, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
    let answer = null;
    const limit = setTimeout(() => child.kill(), TIMES.captureLimit + 5 * SECOND);
    child.on('message', m => { answer = m; });
    child.on('error', e => { clearTimeout(limit); resolve({ error: e.message }); });
    child.on('exit', () => { clearTimeout(limit); resolve(answer || { error: 'the browser took too long' }); });
  });
}

// ── The channel ──

// Google's header for its web APIs, made from the cookies:
// "<scheme> <time>_<SHA-1 of "<time> <cookie> <origin>">".
const SCHEMES = { SAPISIDHASH: 'SAPISID', SAPISID1PHASH: '__Secure-1PAPISID', SAPISID3PHASH: '__Secure-3PAPISID' };
function authorization(cookies, suffix = '', now = Date.now()) {
  const at = Math.floor(now / 1000);
  return Object.entries(SCHEMES).map(([scheme, name]) => {
    const cookie = cookies.find(c => c.name === name);
    return cookie && `${scheme} ${at}_${crypto.createHash('sha1').update(`${at} ${cookie.value} ${ORIGIN}`).digest('hex')}${suffix}`;
  }).filter(Boolean).join(' ');
}

/** Keeps the cookies an answer replaces. */
function keepCookies(cookies, res) {
  for (const line of res.headers.getSetCookie()) {
    const m = line.match(/^\s*([^=;]+)=([^;]*)/);
    const known = m && cookies.find(c => c.name === m[1].trim());
    if (known) known.value = m[2];
  }
}

/** The channel's stream is "<length>\n<that many characters>", over and over:
 *  what's complete in `text`, and what's left for the next piece. */
function chunksOf(text) {
  const chunks = [];
  for (;;) {
    const m = text.match(/^(\d+)\n/);
    if (!m || text.length < m[0].length + Number(m[1])) return { chunks, rest: text };
    const end = m[0].length + Number(m[1]);
    chunks.push(text.slice(m[0].length, end));
    text = text.slice(end);
  }
}

/**
 * One message, understood:
 *
 *   noop      only keeps the connection open, and says nothing about the watches
 *   over      [[null,[1]]]: nothing but noops comes after it
 *   changed   the numbers of the watches something changed in
 */
function readMessage(payload) {
  const out = { noop: false, over: false, changed: [] };
  if (!Array.isArray(payload)) return out;
  if (payload[0] === 'noop') return { ...out, noop: true };
  const first = payload[0];
  if (Array.isArray(first) && first[0] === null && Array.isArray(first[1])) return { ...out, over: true };
  const about = Array.isArray(first) && Array.isArray(first[0]) ? first[0] : [];
  for (const entry of about) {
    // [number, [null, [what changed, encoded]]]. A routine one, every 20
    // seconds, is [number, [null, null, [token]]].
    if (!Array.isArray(entry) || !Array.isArray(entry[1])) continue;
    if (Array.isArray(entry[1][1]) && entry[1][1].length) out.changed.push(String(entry[0]));
  }
  return out;
}

/**
 * Opens a channel with a captured sign-in and listens until it's over.
 * Answers why it ended: 'over' (open another), 'auth' (the sign-in isn't
 * accepted any more), 'stopped', or 'failed: …'.
 */
async function listen(sign, { watches, signal, opened = () => {}, alive = () => {}, changed = () => {}, host = HOST }) {
  const headers = extra => ({
    authorization: authorization(sign.cookies, sign.suffix), 'x-goog-authuser': sign.authuser,
    origin: ORIGIN, referer: `${ORIGIN}/`, cookie: sign.cookies.map(c => `${c.name}=${c.value}`).join('; '), ...extra,
  });
  const timed = ms => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  const bad = res => (res.status === 401 || res.status === 403 ? 'auth' : `failed: HTTP ${res.status}`);
  const random = () => crypto.randomBytes(6).toString('hex');
  try {
    const picked = await fetch(`${host}/punctual/v1/chooseServer?key=${encodeURIComponent(sign.key)}`,
      { method: 'POST', body: sign.body, headers: headers({ 'content-type': sign.contentType }), signal: timed(30 * SECOND) });
    keepCookies(sign.cookies, picked);
    if (picked.status !== 200) return bad(picked);
    const gsessionid = JSON.parse(await picked.text())[0];

    const channel = extra => `${host}/punctual/multi-watch/channel?` +
      new URLSearchParams({ VER: '8', gsessionid, key: sign.key, ...extra, zx: random(), t: '1' });
    const form = new URLSearchParams({ count: String(watches.length), ofs: '0' });
    watches.forEach((text, i) => form.set(`req${i}___data__`, text));
    const open = await fetch(channel({ RID: String(10000 + crypto.randomInt(80000)), CVER: '22' }), {
      method: 'POST', body: form, signal: timed(30 * SECOND),
      headers: headers({ 'content-type': 'application/x-www-form-urlencoded', ...(sign.channelType ? { 'x-webchannel-content-type': sign.channelType } : {}) }),
    });
    keepCookies(sign.cookies, open);
    if (open.status !== 200) return bad(open);
    const sid = ((await open.text()).match(/\["c","([^"]+)"/) || [])[1];
    if (!sid) return 'failed: no session id';
    opened();

    let seen = 0;
    while (!signal.aborted) {
      const quiet = new AbortController();
      let timer;
      const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), TIMES.idle); alive(); };
      heard();
      try {
        const res = await fetch(channel({ RID: 'rpc', SID: sid, AID: String(seen), CI: '0', TYPE: 'xmlhttp' }),
          { headers: headers(), signal: AbortSignal.any([signal, quiet.signal, AbortSignal.timeout(10 * MINUTE)]) });
        keepCookies(sign.cookies, res);
        if (res.status !== 200) return bad(res);
        const decoder = new TextDecoder();
        let text = '';
        for await (const piece of res.body) {
          const { chunks, rest } = chunksOf(text + decoder.decode(piece, { stream: true }));
          text = rest;
          for (const chunk of chunks) {
            for (const [id, payload] of JSON.parse(chunk)) {
              seen = Math.max(seen, Number(id) || 0);
              if (payload && payload[0] === 'close') return 'over';
              const m = readMessage(payload);
              if (m.noop) continue; // a dead channel still sends them
              heard();
              if (m.over) return 'over';
              if (m.changed.length) changed(m.changed);
            }
          }
        }
      } catch (e) {
        if (signal.aborted) return 'stopped';
        if (quiet.signal.aborted) return 'over';
        throw e;
      } finally { clearTimeout(timer); }
    }
    return 'stopped';
  } catch (e) {
    return signal.aborted ? 'stopped' : `failed: ${String(e.message).split('\n')[0]}`;
  }
}

// ── Listening, for as long as it should (the API server) ──

const STATE_NAME = 'classroom-push.json';
const stateFile = () => path.join(PROJECT_ROOT, 'live', STATE_NAME);

/**
 * How it's going, from any process: { state, since, lastChange }, or null
 * when the setting is off or no server is saying. `state`:
 *
 *   listening   the channel is open
 *   connecting  it's being opened
 *   waiting     not listening on purpose, `why`: 'paused' (quiet hours or a
 *               pause), 'battery', 'app' (the app isn't open), 'classes' (no
 *               class list yet), 'internet' (there's none)
 *   signedOut   Google wants a sign-in
 *   trouble     it didn't work, and is tried again
 */
function readState(settings = require('../../19-settings.js').read()) {
  if (settings.classroomPush !== true || settings.classroomEnabled === false) return null;
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    return s && typeof s.state === 'string' ? s : null;
  } catch { return null; }
}

/**
 * Whether to listen now: { on } or { on: false, why }. The same things that
 * hold an automatic check back (52-check-schedule.js), except how often those
 * run: with them off while the computer is in use, this still works, and is
 * a way to have checks only when there's something new.
 */
function wanted({ settings, host, headless, heldBack, quiet }) {
  if (settings.classroomPush !== true || settings.classroomEnabled === false) return { on: false, why: 'off' };
  if (heldBack) return { on: false, why: 'off' }; // the computer it follows does this
  if (quiet && quiet.paused) return { on: false, why: 'paused' };
  if (!host && !headless) return { on: false, why: 'app' };
  if (settings.freshCheckOnlyWhenCharging !== false && host && host.onBattery) return { on: false, why: 'battery' };
  return { on: true };
}

/** The classes to listen for: course number → class. Not the ones on the skip
 *  list. One skipped as stale stays: something new is what brings it back. */
function classesToHear(settings) {
  const { courseNumber } = require('./16-classroom-calls.js');
  let classes = [];
  try { classes = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'classes.json'), 'utf8')); } catch { /* none read yet */ }
  const skipped = new Set(settings.exclusions || []);
  const out = new Map();
  for (const c of Array.isArray(classes) ? classes : []) {
    const course = c && !skipped.has(c.name) && courseNumber(c.id);
    if (course) out.set(course, c);
  }
  return out;
}

/** Of the page's watches, the ones that matter: yours ("pu", which hears about
 *  your own work, like something turned in) and each class's ("pc"). The page
 *  has one for every class ever joined, archived ones included. */
function watchesFor(watches, classes) {
  return watches.filter(([, text]) => {
    const about = aboutWatch(text);
    return about && (about.kind === 'pu' || (about.kind === 'pc' && classes.has(about.id)));
  }).map(([, text]) => text);
}

/**
 * Turns messages into checks. The first one starts a check almost at once.
 * A teacher writing a draft sends dozens, none of them with anything to find,
 * so checks are at least a minute apart; one more always follows the last
 * message, which is the one that says it was posted.
 */
function checkStarter({ start, busy, log, times = TIMES }) {
  let timer = null, last = -Infinity;
  let changed = false; // or only catching up on what may have been missed
  const go = () => {
    timer = null;
    // One is running: it may have read that class already, so another follows.
    if (busy()) { timer = setTimeout(go, times.settle); timer.unref(); return; }
    last = Date.now();
    log(changed ? 'Classroom says something changed: running a quick check'
      : 'Classroom push: listening again after a gap, running a quick check for anything missed');
    changed = false;
    start('quick');
  };
  return {
    heard() { changed = true; this.soon(); },
    soon() {
      if (timer) return;
      timer = setTimeout(go, Math.max(times.settle, last + times.between - Date.now()));
      timer.unref();
    },
    cancel() { clearTimeout(timer); timer = null; changed = false; },
  };
}

/**
 * Starts it, and answers with a way to stop it.
 *
 *   start(kind)   runs a check
 *   log           a line for the server's log (never a class's name)
 *   copySign, open, reach  the capture, the channel, and whether there's any
 *                 internet; the tests put in their own
 */
function startListening({ headless = false, start, log, copySign = captureApart, open = listen, reach = () => require('../../60-network-check.js').online([`${ORIGIN}/`], { tries: 1 }), times = TIMES }) {
  const schedule = require('../../52-check-schedule.js');
  const { readCollection } = require('../../28-live-state.js');
  const { lockHeld } = require('../../20-browser.js');
  const settingsNow = () => require('../../19-settings.js').read();
  const checking = () => readCollection(PROJECT_ROOT).running || !!alivePid(COLLECTION_LOCK);
  const checks = checkStarter({ start, busy: checking, log, times });

  let session = null, now = {}, deafSince = null;
  function say(state, why = null) {
    if (now.state === state && now.why === why) return;
    now = { ...now, state, why, since: Date.now() };
    save();
  }
  function save() {
    try {
      const file = stateFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(now) + '\n');
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* only the line in Settings */ }
  }

  function heard(numbers) {
    now.lastChange = Date.now();
    save();
    log(`Classroom push: ${numbers.length === 1 ? 'a change' : `${numbers.length} changes`}`);
    checks.heard();
  }

  /** Something may have been posted while nothing was listening (the computer
   *  asleep, quiet hours, the server just started): one check, unless there
   *  was one since or in the last ten minutes. */
  function catchUp() {
    const away = deafSince === null ? Infinity : Date.now() - deafSince;
    deafSince = null;
    const minutes = schedule.minutesSinceLastCollection();
    if (away > times.gap && minutes !== null && minutes >= 10) checks.soon();
  }

  async function keepListening(signal) {
    let next = null, failures = 0;
    // The waits between tries get longer because a browser is opened for each.
    // With no internet it's only asked whether there is some again, every few
    // seconds, and then tried right away.
    const wait = async () => {
      if (!await reach()) {
        log('Classroom push: no internet, listening again when it\'s back');
        do { say('waiting', 'internet'); await sleep(times.look, signal); } while (!signal.aborted && !await reach());
        failures = 0;
        return;
      }
      await sleep(times.retry[Math.min(failures++, times.retry.length - 1)], signal);
    };
    const copy = async () => {
      // Somebody has the browser: looked at here, so no process is started for it.
      if (checking() || lockHeld(PROFILE_DIR)) return { busy: true };
      const settings = settingsNow();
      const [first] = classesToHear(settings).values();
      return first ? copySign({ classId: first.id, account: Number(settings.account) || 0 }) : { none: true };
    };
    while (!signal.aborted) {
      if (now.state !== 'listening') say('connecting');
      const answer = next ? { sign: next } : await copy();
      next = null;
      if (signal.aborted) break;
      if (!answer.sign) {
        if (deafSince && Date.now() - deafSince > times.between) say('connecting');
        if (answer.busy) { await sleep(times.look, signal); continue; }
        if (answer.none) { say('waiting', 'classes'); await sleep(times.between, signal); continue; }
        if (failures === 0) log(`Classroom push: ${answer.signedOut ? 'Google wants a sign-in' : answer.error}`);
        say(answer.signedOut ? 'signedOut' : 'trouble');
        await wait();
        continue;
      }
      // The next opening's sign-in, copied while this channel still listens.
      // One that finds the browser in use tries again until it's needed.
      const over = new AbortController();
      const refresh = async () => {
        await sleep(times.refresh, over.signal);
        for (let tries = 0; !over.signal.aborted && !next;) {
          const fresh = await copy();
          if (fresh.sign) next = fresh.sign;
          else await sleep(fresh.busy ? times.look : times.retry[Math.min(tries++, times.retry.length - 1)], over.signal);
        }
      };
      let refreshing = null, openedAt = null, aliveAt = null;
      const opened = () => {
        openedAt = Date.now();
        say('listening');
        catchUp();
        refreshing = refresh();
      };
      const ended = await open(answer.sign, { watches: watchesFor(answer.sign.watches, classesToHear(settingsNow())), signal, opened, alive: () => { aliveAt = Date.now(); }, changed: heard });
      // From the last message, not from now: a computer that slept finds out late.
      if (deafSince === null) deafSince = aliveAt || openedAt || 0;
      over.abort();
      if (refreshing) await refreshing;
      if (signal.aborted) break;
      if (ended !== 'over') {
        log(`Classroom push: ${ended === 'auth' ? 'the sign-in isn\'t accepted any more' : ended}`);
        // Refused halfway, the one copied meanwhile may still be good. Refused
        // at the door, it isn't.
        if (!openedAt) next = null;
        else if (!await reach()) { await wait(); continue; }
      }
      // One that listened for a while ended the way they all do: on to the
      // next. One that didn't would have a browser opened over and over.
      if (openedAt && Date.now() - openedAt >= times.between) {
        failures = 0;
        await sleep(times.reopen, signal);
      } else {
        say('trouble');
        await wait();
      }
    }
  }

  function look() {
    const settings = settingsNow();
    const want = wanted({
      settings, headless, host: schedule.readHostState(),
      heldBack: require('../../58-sync.js').checksHeldBack(),
      quiet: require('../../71-check-pause.js').state(settings),
    });
    if (want.on && !session) {
      const mine = session = new AbortController();
      keepListening(mine.signal)
        .catch(e => { log(`Classroom push: ${e.message}`); say('trouble'); })
        .finally(() => { if (session === mine) session = null; });
    } else if (!want.on) {
      if (session) {
        session.abort();
        session = null;
        if (deafSince === null) deafSince = Date.now();
        checks.cancel();
      }
      if (want.why !== 'off') say('waiting', want.why);
      else if (now.state) { now = {}; fs.rmSync(stateFile(), { force: true }); }
    }
  }
  fs.rmSync(stateFile(), { force: true }); // the last server's
  const safely = () => { try { look(); } catch (e) { log(`Classroom push: ${e.message}`); } };
  safely();
  const timer = setInterval(safely, times.look);
  timer.unref();
  return () => { clearInterval(timer); if (session) session.abort(); session = null; checks.cancel(); };
}

module.exports = {
  TIMES, CAPTURE_LOCK, CAPTURE_STOP, HOST,
  capturing, askForProfile, watchesIn, aboutWatch, captureApart, authorization, chunksOf, readMessage, listen, sleep,
  readState, wanted, classesToHear, watchesFor, checkStarter, startListening,
};

if (require.main === module && process.argv[2] === '--capture') {
  setTimeout(() => process.exit(1), TIMES.captureLimit).unref();
  capture({ classId: process.argv[3], account: Number(process.argv[4]) || 0 })
    .catch(e => ({ error: String(e.message).split('\n')[0] }))
    .then(answer => { if (process.send) process.send(answer, () => process.exit(0)); else process.exit(0); });
}
