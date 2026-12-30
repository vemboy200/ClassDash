/**
 * The home API's TLS certificate, bearer token, and running-process
 * tracking — its own file, not part of 17-api.js.
 *
 * ── Why its own file ──
 *
 * Two different processes need this: 17-api.js itself (reads the token on
 * every request, writes its own pid on startup) and
 * 21-notifier-actions.js (starts/stops the server when the settings-panel
 * toggle changes, rolls the token when the page's "roll" button is
 * clicked). Neither should require the other — 21-notifier-actions.js
 * spawns 17-api.js as a detached child, requiring it directly would pull
 * in an http server it never runs. A third, leaf file both can require
 * avoids that, same reasoning as 22-class-activity.js.
 *
 * It also fixes a real race: generating the cert/token used to happen
 * lazily, inside 17-api.js's own start(), the first time the server
 * actually ran. If 21-notifier-actions.js just spawned that process and
 * moved on to redrawing the page — which reads these same files to show
 * the token in the settings panel — the redraw could easily win the
 * race and show nothing, or a client could ask before either file
 * existed. Generating them HERE, synchronously, before the server is
 * even spawned, means they're guaranteed to exist by the time anything
 * downstream looks for them.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const selfsigned = require('selfsigned');
const { PROJECT_ROOT } = require('./00-project-root.js');

const CERT_FILE = path.join(PROJECT_ROOT, 'api-cert.pem');
const KEY_FILE = path.join(PROJECT_ROOT, 'api-key.pem');
const TOKEN_FILE = path.join(PROJECT_ROOT, 'api-token.txt');
const PID_FILE = path.join(PROJECT_ROOT, 'api-server.pid');
// The app's own key (see ensureAppKey()).
const APP_KEY_FILE = path.join(PROJECT_ROOT, 'app-key.txt');

/** Generates the self-signed cert + key on first run only — never
 *  regenerated after, since a client pins the fingerprint of whatever
 *  it first saw, and a silent replacement would just lock them out.
 *
 *  USED TO SHELL OUT TO openssl, MATCHING THIS EXACT COMMAND:
 *  `openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes
 *  -subj /CN=classdash-local -keyout KEY_FILE -out CERT_FILE`. That's a
 *  real dependency macOS happens to have around (Xcode Command Line
 *  Tools) but Windows never ships at all — confirmed live: enabling the
 *  home API there failed outright ("node exited with status 1") because
 *  execFileSync('openssl', ...) couldn't find it. selfsigned (built on
 *  node-forge, pure JS, no native compilation) generates the exact same
 *  shape of cert without needing anything external — pinned to 4.x
 *  specifically, not ^4 or later: 5.0 made generate() async-only, which
 *  would ripple into making this whole file's caller chain
 *  (startApiServer() → main()'s 'config' case → both call sites that
 *  invoke main()) async too, for no benefit here. */
//
// The certificate's private key is kept in a store item of its own
// (16-secrets.js: keychain account "api-tls-key", or api-tls-key.dat on
// Windows), not api-key.pem: with it, something else on the network could
// pass as this computer to Home Assistant and paired devices. Its own item
// because it's too big to share the main one (a keychain item goes in
// through one 4 KB line). An api-key.pem from before is moved in here; if
// the store can't be used, the file stays, so the server still starts.
const tlsStore = () => require('./16-secrets.js').itemStore('api-tls-key', 'api-tls-key');

function storedTlsKey() {
  try { return tlsStore().load().pem || null; } catch { return undefined; /* unreadable */ }
}

function ensureCert() {
  const stored = storedTlsKey();
  const hasCert = fs.existsSync(CERT_FILE);
  if (hasCert && fs.existsSync(KEY_FILE)) {
    if (stored === undefined) return;
    try {
      const pem = fs.readFileSync(KEY_FILE, 'utf8');
      if (stored !== pem) tlsStore().save({ pem });
      fs.unlinkSync(KEY_FILE);
    } catch { /* stays in the file, still working */ }
    return;
  }
  if (hasCert && stored) return;
  const pems = selfsigned.generate(
    [{ name: 'commonName', value: 'classdash-local' }],
    { algorithm: 'sha256', days: 3650, keySize: 2048 }
  );
  try { tlsStore().save({ pem: pems.private }); } catch { writePrivate(KEY_FILE, pems.private); }
  fs.writeFileSync(CERT_FILE, pems.cert);
}

/** The certificate's private key, for the server to start with. */
function tlsKey() {
  return storedTlsKey() || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8') : null);
}

/** The fingerprint a client pins — same value openssl itself would
 *  print, computed the same way rather than shelling out twice for it.
 *  null if the certificate doesn't exist yet (API never started). */
function certFingerprint() {
  if (!fs.existsSync(CERT_FILE)) return null;
  const der = new crypto.X509Certificate(fs.readFileSync(CERT_FILE)).raw;
  return crypto.createHash('sha256').update(der).digest('hex')
    .replace(/(.{2})(?=.)/g, '$1:').toUpperCase();
}

// ── The access key ──
//
// Kept in the secrets store (16-secrets.js: the keychain on a Mac, DPAPI on
// Windows) like the Canvas token, not in a file of its own, and never drawn
// into the page (which is a file on disk too): Settings → Home API's Copy
// and the apps' "Copy Access Key" ask for it (copyAccessKey in
// 21-notifier-actions.js). api-token.txt from before is moved in by
// ensureToken(), at server start.
const settingsFile = () => require('./19-settings.js');

/** Makes the token on first run, or moves an api-token.txt from before in. */
function ensureToken() {
  let saved;
  try { saved = settingsFile().secretValue('apiToken'); } catch { return; /* store unreadable: the file, if any, keeps working */ }
  if (fs.existsSync(TOKEN_FILE)) {
    const old = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    try {
      if (old && old !== saved) settingsFile().saveSecret('apiToken', old);
      fs.unlinkSync(TOKEN_FILE);
    } catch { /* left where it was, still working */ }
    return;
  }
  // Refused while settings.json has a mistake in it: made at a later start.
  if (!saved) try { rollToken(); } catch (e) { console.warn(`no access key made: ${e.message}`); }
}

/** The current token, or null if none has ever been made. Read on every
 *  request (17-api.js), and a roll in another process must count on the very
 *  next one: settingsFile().secretValue() rereads the store whenever
 *  settings.json says the key changed, and otherwise costs a file read. */
function currentToken() {
  try {
    const saved = settingsFile().secretValue('apiToken');
    if (saved) return saved;
  } catch { /* store unreadable: an older file is all there is */ }
  return fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() || null : null;
}

/** Whether a token exists, without reading it (for the settings panel). */
function hasToken() {
  return settingsFile().secretSaved('apiToken') || fs.existsSync(TOKEN_FILE);
}

/** Replaces the token with a new random one — "in case something
 *  happened": a leaked token, a client config shared somewhere it
 *  shouldn't have been. Anything already configured with the old token
 *  stops working immediately, on its very next request; there's no
 *  overlap period, on purpose — a roll is meant to actually cut off
 *  the old value, not just add a new one alongside it. */
function rollToken() {
  const token = crypto.randomBytes(32).toString('hex');
  settingsFile().saveSecret('apiToken', token);
  try { fs.unlinkSync(TOKEN_FILE); } catch { /* none */ }
  return token;
}

/** Writes a key file only this user account can read (0600). The mode on
 *  writeFileSync only applies to a new file, so an existing one (made
 *  before this, with the default 0644) is chmodded too. Windows ignores
 *  the mode; a user's own folder there isn't readable by other accounts
 *  anyway. */
function writePrivate(file, text) {
  fs.writeFileSync(file, text, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* Windows, or a file system without modes */ }
}

// ── The app's own key ──
//
// A second key, next to the access key, that only the ClassDash app uses:
// it sets it as a cookie in its own window (an HttpOnly one, so the page's
// scripts can't read it) before loading the page from this server. A
// request carrying it is the app on this computer; one carrying the
// access key is anything else (a browser, Home Assistant). So the server
// can tell the two apart, and rolling the access key signs browsers and
// other devices out without signing out the app.
//
// It's never shown anywhere. Like the access key, anything running as this
// user account could read the file: it keeps browsers and other devices
// from passing as the app, not other programs on the same account.
//
// Kept in the secrets store as appKey, like the access key. The apps get it
// by running `node 23-api-security.js --app-key` (below), not through an
// action: actions can be started by the page, whose scripts must never see
// it. An app-key.txt from before is moved in, at server start
// (startApiServer in 21-notifier-actions.js, and 17-api.js itself).
function ensureAppKey() {
  let saved;
  try { saved = settingsFile().secretValue('appKey'); } catch { return; /* store unreadable: the file, if any, keeps working */ }
  if (fs.existsSync(APP_KEY_FILE)) {
    const old = fs.readFileSync(APP_KEY_FILE, 'utf8').trim();
    try {
      if (old && old !== saved) settingsFile().saveSecret('appKey', old);
      fs.unlinkSync(APP_KEY_FILE);
    } catch { /* left where it was, still working */ }
    return;
  }
  if (!saved) try { settingsFile().saveSecret('appKey', crypto.randomBytes(32).toString('hex')); } catch (e) { console.warn(`no app key made: ${e.message}`); }
}

function currentAppKey() {
  try {
    const saved = settingsFile().secretValue('appKey');
    if (saved) return saved;
  } catch { /* store unreadable: an older file is all there is */ }
  return fs.existsSync(APP_KEY_FILE) ? fs.readFileSync(APP_KEY_FILE, 'utf8').trim() || null : null;
}

/** The cookie a browser showing the page sends instead of the header: a
 *  page loaded by typing an address can't add an Authorization header to
 *  its own requests, its scripts or its images. Set by /login in 17-api.js,
 *  HttpOnly (the page's scripts can't read it), Secure, and SameSite=Strict
 *  (another website's page can't make the browser send it). */
const COOKIE_NAME = 'classdash_token';
// The app's own cookie, holding the app key (see ensureAppKey()).
const APP_COOKIE_NAME = 'classdash_app';

/** One cookie's value from a request, or ''. */
function cookieValue(req, name) {
  for (const part of (req.headers['cookie'] || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return '';
}

/** Timing-safe comparison of a given key with the expected one. */
function sameKey(given, expected) {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** The token a request carries, from the Authorization header, or failing
 *  that the cookie. */
function givenToken(req) {
  const header = req.headers['authorization'] || '';
  const prefix = 'Bearer ';
  if (header.startsWith(prefix)) return header.slice(prefix.length);
  return cookieValue(req, COOKIE_NAME);
}

/** Whether a token is this install's access key, timing-safe. */
function isToken(given) {
  return sameKey(given, currentToken());
}

// ── Device keys and pairing codes ──
//
// Each device that pairs gets a key of its own, next to the access key, so
// one lost phone or old laptop can be cut off in Settings → API without
// signing out everything else. A device gets its key by trading a pairing
// code for it: a short code the app makes on request, which is good for
// one trade only, for PAIR_MINUTES, and PAIR_TRIES wrong guesses. It can't
// read anything itself; all it can do is become a key.
//
// Only a hash of each device key is kept (device-keys.json), so the file
// alone can't sign anyone in. The code is kept the same way
// (pairing-code.json). Both are files rather than this process's memory
// because the code is made by 21-notifier-actions.js (the app's Settings)
// and traded in 17-api.js, two different processes.
//
// The access key stays as it was, so Home Assistant and anything else set
// up with it keeps working.
const DEVICES_FILE = path.join(PROJECT_ROOT, 'device-keys.json');
const PAIRING_FILE = path.join(PROJECT_ROOT, 'pairing-code.json');
// No 0/O or 1/I, so a code read off a screen can't be typed wrong that way.
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_LENGTH = 6;
const PAIR_MINUTES = 10;
const PAIR_TRIES = 5;
// How often a device's "last used" is written down, at most.
const TOUCH_EVERY_MS = 10 * 60 * 1000;

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function readDevices() {
  const list = readJson(DEVICES_FILE, []);
  return Array.isArray(list) ? list.filter(d => d && typeof d.hash === 'string' && typeof d.id === 'string') : [];
}

function writeDevices(list) {
  writePrivate(DEVICES_FILE, JSON.stringify(list, null, 2) + '\n');
}

/** The paired devices, without their key hashes: what Settings shows. A
 *  follower is another ClassDash copying this one's data (58-sync.js). */
function listDevices() {
  return readDevices().map(({ id, name, created, lastUsed, follower, push }) => ({ id, name, created, lastUsed: lastUsed || null, follower: follower === true, notifications: !!push }));
}

/** Upper case, and only the code's own letters: "abc-d2f" and "ABC D2F" are
 *  the same code. */
function normalizeCode(given) {
  return String(given || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Whether something typed is shaped like a pairing code (rather than an
 *  access key), so the sign-in page knows which it was given. */
function looksLikePairingCode(given) {
  const code = normalizeCode(given);
  return code.length === PAIR_LENGTH && [...code].every(c => PAIR_ALPHABET.includes(c));
}

/** A new pairing code, replacing any earlier one that's still waiting. The
 *  code itself is only in what this returns; the file keeps its hash. */
function makePairingCode() {
  let code = '';
  for (let i = 0; i < PAIR_LENGTH; i++) code += PAIR_ALPHABET[crypto.randomInt(PAIR_ALPHABET.length)];
  const expires = Date.now() + PAIR_MINUTES * 60 * 1000;
  writePrivate(PAIRING_FILE, JSON.stringify({ hash: hashKey(code), expires, tries: 0 }) + '\n');
  return { code: code.slice(0, 3) + '-' + code.slice(3), expires };
}

function cancelPairingCode() {
  try { fs.unlinkSync(PAIRING_FILE); } catch { /* none waiting */ }
}

/** Whether a code is waiting to be used, and until when. */
function pairingStatus() {
  const pending = readJson(PAIRING_FILE, null);
  if (!pending || !(pending.expires > Date.now())) return { waiting: false };
  return { waiting: true, expires: pending.expires };
}

/** A device name from what it says it is, cleaned up: no control
 *  characters, at most 60 characters. */
function cleanName(name) {
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return clean || 'Device';
}

/** Trades a pairing code for a new device key. Returns {key, id, name}
 *  once, or {error: 'none' | 'expired' | 'wrong'}. A wrong guess uses up
 *  one of the code's tries, and the last one ends the code. */
function redeemPairingCode(given, name, { follower = false } = {}) {
  const pending = readJson(PAIRING_FILE, null);
  if (!pending || typeof pending.hash !== 'string') return { error: 'none' };
  if (!(pending.expires > Date.now())) { cancelPairingCode(); return { error: 'expired' }; }
  if (!sameKey(hashKey(normalizeCode(given)), pending.hash)) {
    const tries = (Number(pending.tries) || 0) + 1;
    if (tries >= PAIR_TRIES) cancelPairingCode();
    else writePrivate(PAIRING_FILE, JSON.stringify({ ...pending, tries }) + '\n');
    return { error: 'wrong' };
  }
  cancelPairingCode();
  const key = crypto.randomBytes(32).toString('hex');
  const device = {
    id: crypto.randomBytes(6).toString('hex'),
    name: cleanName(name),
    hash: hashKey(key),
    created: Date.now(),
    lastUsed: Date.now(),
    ...(follower ? { follower: true } : {}),
  };
  writeDevices([...readDevices(), device]);
  return { key, id: device.id, name: device.name };
}

/** Removes a device's key; it's signed out on its next request. */
function revokeDevice(id) {
  const list = readDevices();
  const kept = list.filter(d => d.id !== id);
  if (kept.length === list.length) return false;
  writeDevices(kept);
  return true;
}

/** Saves (or with null, removes) a device's push registration: its phone's
 *  push token and the key its notifications are sealed with (68-push.js).
 *  Kept with the device, so revoking the device ends its notifications too. */
function setDevicePush(id, push) {
  const list = readDevices();
  const found = list.find(d => d.id === id);
  if (!found) return false;
  if (push) found.push = push; else delete found.push;
  writeDevices(list);
  return true;
}

/** The devices with notifications on, with their registrations. */
function pushDevices() {
  return readDevices().filter(d => d.push && typeof d.push.token === 'string' && typeof d.push.key === 'string')
    .map(({ id, name, push }) => ({ id, name, push }));
}

/** Saves (or with null, removes) a device's Live Activity record
 *  (69-live-activity.js): its tokens, its settings and what was last sent.
 *  With a function, that's called with the current record (or null) and
 *  what it returns is saved, in one read and write. */
function setDeviceLive(id, live) {
  const list = readDevices();
  const found = list.find(d => d.id === id);
  if (!found) return false;
  const next = typeof live === 'function' ? live(found.live || null) : live;
  if (next) found.live = next; else delete found.live;
  writeDevices(list);
  return true;
}

/** The devices with a Live Activity record. */
function liveDevices() {
  return readDevices().filter(d => d.live && typeof d.live === 'object').map(({ id, name, live }) => ({ id, name, live }));
}

/** The paired device a key belongs to, or null. */
function deviceFor(given) {
  if (!given) return null;
  const hash = hashKey(given);
  return readDevices().find(d => sameKey(hash, d.hash)) || null;
}

const lastTouched = new Map();
/** Notes that a device was just used, at most every TOUCH_EVERY_MS so a
 *  busy page doesn't rewrite the file on every request. */
function touchDevice(device) {
  const now = Date.now();
  if (now - (lastTouched.get(device.id) || device.lastUsed || 0) < TOUCH_EVERY_MS) return;
  lastTouched.set(device.id, now);
  try {
    const list = readDevices();
    const found = list.find(d => d.id === device.id);
    if (found) { found.lastUsed = now; writeDevices(list); }
  } catch { /* only the "last used" date is lost */ }
}

/** Who's asking: 'app' (the ClassDash app on this computer, by its app-key
 *  cookie), 'key' (anything with the access key: a browser, Home
 *  Assistant, a script), 'device' (a paired device, by its own key), or
 *  null (not signed in). */
function clientKind(req) {
  if (sameKey(cookieValue(req, APP_COOKIE_NAME), currentAppKey())) return 'app';
  const given = givenToken(req);
  if (isToken(given)) return 'key';
  const device = deviceFor(given);
  if (device) { touchDevice(device); return 'device'; }
  return null;
}

/** Timing-safe, and tolerant of a missing/malformed header or cookie or a
 *  not-yet-generated key — those are just "not authorized", not a
 *  crash. */
function isAuthorized(req) {
  return clientKind(req) !== null;
}

/** When this computer last started, to the second or so: now minus how long
 *  it's been up. */
function bootTime() {
  return Date.now() - os.uptime() * 1000;
}

/** The server's pid, or null when there's no pid file, or it was written
 *  before this computer last restarted. A restart ends the server without
 *  it clearing its pid file, and the system then hands its old pid to
 *  whatever starts next (on Windows, often within seconds of booting), so
 *  a pid from before the restart is never the server, even when something
 *  answers to it. Trusting it used to keep the server from being started
 *  again after a reboot, and stopping it would have signalled an unrelated
 *  program. A pid file from before this check existed is a bare number,
 *  taken as it is. */
function readPid() {
  let text;
  try { text = fs.readFileSync(PID_FILE, 'utf8'); } catch { return null; }
  let pid, boot = null;
  try {
    const saved = JSON.parse(text);
    if (saved && typeof saved === 'object') { pid = saved.pid; boot = saved.boot; } else pid = saved;
  } catch { pid = parseInt(text, 10); }
  pid = parseInt(pid, 10);
  if (!pid) return null;
  // Uptime drifts a little against the wall clock (sleep, clock changes),
  // so only a gap of more than a few minutes means a restart.
  if (typeof boot === 'number' && Math.abs(boot - bootTime()) > 5 * 60 * 1000) return null;
  return pid;
}

/** Whether the server process this pid file points at is actually still
 *  alive — same "signal 0" check 05-playwright-draft.js's own
 *  acquireLock() uses for its collection lock, same reason: a crashed
 *  process leaves the file behind, and trusting its mere existence
 *  would make the toggle think the API is running when it isn't. */
function isServerRunning() {
  const pid = readPid();
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Called by 17-api.js itself, once listening: its pid, when this computer
 *  started (see readPid), and how it was started. */
function writePid({ headless = false, network = false } = {}) {
  fs.writeFileSync(PID_FILE, JSON.stringify({ pid: process.pid, boot: Math.round(bootTime()), ...(headless ? { headless, network } : {}) }));
}

/** {network} when the running server has no app in front of it (--headless),
 *  or null. What the page says about pairing goes by this, and so does whether
 *  ClassDash may restart the server itself. */
function headlessServer() {
  if (!isServerRunning()) return null;
  const saved = readJson(PID_FILE, null);
  return saved && saved.headless === true ? { network: saved.network === true } : null;
}

function clearPid() {
  try { fs.unlinkSync(PID_FILE); } catch { /* already gone */ }
}

module.exports = {
  CERT_FILE, KEY_FILE, TOKEN_FILE, PID_FILE, tlsKey,
  ensureCert, certFingerprint, ensureToken, currentToken, hasToken, rollToken,
  APP_KEY_FILE, ensureAppKey, currentAppKey, APP_COOKIE_NAME, clientKind,
  COOKIE_NAME, isToken, isAuthorized, isServerRunning, headlessServer, readPid, writePid, clearPid, givenToken,
  DEVICES_FILE, PAIRING_FILE, PAIR_MINUTES, PAIR_TRIES, listDevices, makePairingCode, cancelPairingCode,
  pairingStatus, redeemPairingCode, revokeDevice, deviceFor, looksLikePairingCode, cleanName,
  setDevicePush, pushDevices, setDeviceLive, liveDevices,
};

// `node 23-api-security.js --app-key`: the app key on stdout, for the
// ClassDash app to sign its own window in with (16-summary.swift,
// electron/main.js). Only the app runs it. It reads, and makes one only when
// there's none anywhere: moving an app-key.txt from before is left to the
// server's start, so a server still running older code (which reads the
// file) keeps recognizing the app until it's restarted.
if (require.main === module && process.argv[2] === '--app-key') {
  if (!currentAppKey()) ensureAppKey();
  const key = currentAppKey();
  if (key) process.stdout.write(key + '\n'); else process.exitCode = 1;
}
