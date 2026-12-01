#!/usr/bin/env node
/**
 * ClassDash push relay: the one piece of ClassDash that runs on Clottie's
 * server instead of yours.
 *
 * Apple only delivers a notification to an iPhone app when it's sent with
 * the app's push key, and that key can't ship inside an open-source app. So
 * your computer sends the notification here, and this sends it on to Apple
 * (APNs) with the key.
 *
 * What it sees: the phone's push token and a sealed box. Your computer seals
 * the notification (AES-256-GCM) with a key only it and your phone know,
 * made by the phone and handed over the paired connection; the phone's
 * notification extension opens it. This relay never has that key, so it
 * can't read what the notification says, and it keeps nothing about who
 * they went to: no log of tokens or contents. It counts, though: how many
 * went through each day and how each ended (GET /stats, from home only), and
 * per token this hour, in memory, for the rate limit.
 *
 *   POST /v1/push  {"token": "<hex>", "sandbox": false, "data": "<base64>"}
 *     200 {ok:true}
 *     400 bad request, 410 the phone's token is no longer valid (forget it),
 *     413 too big, 429 too many, 502 Apple said something else
 *   GET /health    200 ok
 *   GET /stats     the counts: total and per day (UTC), by outcome. Only
 *                  from the home network: through the Cloudflare tunnel
 *                  (which adds cf-connecting-ip) it's a 404.
 *
 * Settings, all from the environment:
 *   APNS_KEY_FILE  the .p8 key from developer.apple.com (Keys, with APNs)
 *   APNS_KEY_ID    that key's ID
 *   APNS_TEAM_ID   the team it belongs to
 *   APNS_TOPIC     the app's bundle ID (com.clottie.classdash)
 *   PORT           where to listen (8091)
 *   STATS_FILE     where the counts are kept across restarts (optional;
 *                  without it they start over each time)
 *
 * No dependencies: Node's own http, http2 and crypto.
 */
'use strict';
const http = require('http');
const http2 = require('http2');
const crypto = require('crypto');
const fs = require('fs');

const PORT = Number(process.env.PORT) || 8091;
const TOPIC = process.env.APNS_TOPIC || 'com.clottie.classdash';
// Tests point this at a stand-in for Apple.
const ORIGINS = {
  production: process.env.APNS_ORIGIN || 'https://api.push.apple.com',
  sandbox: process.env.APNS_SANDBOX_ORIGIN || process.env.APNS_ORIGIN || 'https://api.sandbox.push.apple.com',
};

// A whole APNs payload can be 4 KB; the sealed box is most of it.
const MAX_DATA = 3000;
const MAX_BODY = 4096;
// Per phone, and per address sending (one computer usually has one or two
// phones). Plenty for a few checks an hour, not enough to spam someone.
const PER_TOKEN_HOUR = 30;
const PER_ADDRESS_HOUR = 300;

// ---- the token Apple wants (a JWT signed with the key, ES256) ----

let signingKey = null;
function key() {
  if (!signingKey) signingKey = crypto.createPrivateKey(fs.readFileSync(process.env.APNS_KEY_FILE, 'utf8'));
  return signingKey;
}

const b64url = buf => Buffer.from(buf).toString('base64url');
let jwt = null, jwtMadeAt = 0;
/** Apple wants the same token for at least 20 minutes and refuses it after an
 *  hour, so a new one every 50. */
function bearer(now = Date.now()) {
  if (jwt && now - jwtMadeAt < 50 * 60 * 1000) return jwt;
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }));
  const claims = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(now / 1000) }));
  const signature = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), { key: key(), dsaEncoding: 'ieee-p1363' });
  jwt = `${head}.${claims}.${b64url(signature)}`;
  jwtMadeAt = now;
  return jwt;
}

// ---- talking to Apple: one HTTP/2 connection per environment, kept open ----

const sessions = {};
function session(env) {
  const open = sessions[env];
  if (open && !open.closed && !open.destroyed) return open;
  const s = http2.connect(ORIGINS[env]);
  s.on('error', () => { /* the request in flight gets its own error */ });
  s.on('close', () => { if (sessions[env] === s) delete sessions[env]; });
  // Not a reason to keep the process alive on its own.
  s.unref();
  sessions[env] = s;
  return s;
}

/** Sends one notification. Resolves {status, reason}. */
function toApple({ token, sandbox, data }) {
  const payload = JSON.stringify({
    // What shows if the phone can't open the box (the extension failed or
    // ran out of time). The extension replaces both.
    aps: { alert: { title: 'ClassDash', body: 'Something new. Open ClassDash to see it.' }, sound: 'default', 'mutable-content': 1 },
    e: data,
  });
  return new Promise(resolve => {
    let req;
    try {
      req = session(sandbox ? 'sandbox' : 'production').request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${bearer()}`,
        'apns-topic': TOPIC,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
      });
    } catch (e) {
      return resolve({ status: 0, reason: e.message });
    }
    let status = 0, text = '';
    req.setTimeout(15000, () => { req.close(); resolve({ status: 0, reason: 'timeout' }); });
    req.on('response', h => { status = h[':status']; });
    req.setEncoding('utf8');
    req.on('data', c => { text += c; });
    req.on('end', () => {
      let reason = '';
      try { reason = JSON.parse(text).reason || ''; } catch { /* 200 has no body */ }
      resolve({ status, reason });
    });
    req.on('error', e => resolve({ status: 0, reason: e.message }));
    req.end(payload);
  });
}

// ---- rate limits: counts per hour, in memory only ----

const counts = new Map();
/** Whether one more fits under `limit` this hour for `name`. */
function allow(name, limit, now = Date.now()) {
  const hour = Math.floor(now / 3600000);
  const seen = counts.get(name);
  const n = seen && seen.hour === hour ? seen.n : 0;
  if (n >= limit) return false;
  counts.set(name, { hour, n: n + 1 });
  return true;
}
// Last hour's counters go, so the map doesn't grow forever.
setInterval(() => {
  const hour = Math.floor(Date.now() / 3600000);
  for (const [name, seen] of counts) if (seen.hour !== hour) counts.delete(name);
}, 10 * 60 * 1000).unref();

// ---- counts, for curiosity: how many went through, never to whom ----

// Outcomes: sent, gone (Apple no longer knows the phone), limited (over a
// rate limit, ours or Apple's), refused (a bad request), failed (anything else).
// For what was sent, also: its size in bytes (sealed, so only roughly the
// text's length), whether it went to Apple's test service (sandbox: a build
// from Xcode) or the real one (production: TestFlight, the App Store), and
// how many different phones got one that day.
let stats = { since: new Date().toISOString(), total: {}, days: {} };
try {
  const saved = JSON.parse(fs.readFileSync(process.env.STATS_FILE, 'utf8'));
  if (saved && saved.total && saved.days) stats = saved;
} catch { /* first start, or no file: from zero */ }

let saveTimer = null;
function saveStats() {
  saveTimer = null;
  if (!process.env.STATS_FILE) return;
  try { fs.writeFileSync(process.env.STATS_FILE, JSON.stringify(stats, null, 2) + '\n'); } catch (e) { console.warn('stats not saved:', e.message); }
}

// Phones seen today, to count them: each token hashed with a key made at
// start and never written down, so the set can't be turned back into
// tokens, and it's emptied when the day changes. After a restart the day's
// count starts again from what was saved, so a phone seen before and after
// can count twice.
const phoneSalt = crypto.randomBytes(32);
let phonesDay = '';
let phonesToday = new Set();
let phonesBase = 0;

const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

/** One more `outcome` today, and for one that was sent, its size, service
 *  and phone. The last 90 days are kept. */
function count(outcome, sent = null, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const today = stats.days[day] || (stats.days[day] = {});
  add(today, outcome);
  add(stats.total, outcome);
  if (sent) {
    add(today, 'bytes', sent.bytes);
    add(stats.total, 'bytes', sent.bytes);
    const service = sent.sandbox ? 'sandbox' : 'production';
    add(today, service);
    add(stats.total, service);
    // A new day, or the first one sent since starting: from what was saved.
    if (phonesDay !== day) { phonesDay = day; phonesToday = new Set(); phonesBase = today.phones || 0; }
    phonesToday.add(crypto.createHmac('sha256', phoneSalt).update(sent.token).digest('hex'));
    today.phones = phonesBase + phonesToday.size;
  }
  const days = Object.keys(stats.days).sort();
  for (const old of days.slice(0, Math.max(0, days.length - 90))) delete stats.days[old];
  // Written a few seconds later, so a burst is one write.
  if (!saveTimer) saveTimer = setTimeout(saveStats, 5000);
}

// ---- the server ----

function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** The sender's address: Cloudflare's header when it came through the tunnel. */
function address(req) {
  return String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
}

async function handle(req, res) {
  if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true });
  if (req.method === 'GET' && req.url === '/stats') {
    if (req.headers['cf-connecting-ip']) return reply(res, 404, { error: 'not found' });
    // Every number shown, 0 until it happens, so nothing looks missing.
    const fields = ['sent', 'gone', 'limited', 'refused', 'failed', 'bytes', 'sandbox', 'production'];
    const full = (o, phones) => Object.fromEntries([...fields, ...(phones ? ['phones'] : [])].map(k => [k, o[k] || 0]));
    const days = Object.fromEntries(Object.entries(stats.days).map(([d, o]) => [d, full(o, true)]));
    return reply(res, 200, {
      since: stats.since,
      today: full(stats.days[new Date().toISOString().slice(0, 10)] || {}, true),
      total: full(stats.total, false),
      days,
    });
  }
  if (req.url !== '/v1/push') return reply(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' });

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return reply(res, 413, { error: 'too big' });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return reply(res, 400, { error: 'not JSON' }); }
  const token = String(body.token || '');
  const data = String(body.data || '');
  if (!/^[0-9a-f]{64,200}$/i.test(token)) { count('refused'); return reply(res, 400, { error: 'bad token' }); }
  if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) { count('refused'); return reply(res, 400, { error: 'bad data' }); }
  if (data.length > MAX_DATA) { count('refused'); return reply(res, 413, { error: 'too big' }); }

  if (!allow('a:' + address(req), PER_ADDRESS_HOUR) || !allow('t:' + token, PER_TOKEN_HOUR)) {
    count('limited');
    return reply(res, 429, { error: 'too many' });
  }

  const sent = await toApple({ token, sandbox: body.sandbox === true, data });
  if (sent.status === 200) {
    count('sent', { bytes: Buffer.byteLength(data), sandbox: body.sandbox === true, token });
    return reply(res, 200, { ok: true });
  }
  // The app was deleted, or the token is from another environment: the
  // computer should stop sending to it.
  if (sent.status === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(sent.reason)) {
    count('gone');
    return reply(res, 410, { error: 'unregistered', reason: sent.reason });
  }
  count(sent.status === 429 ? 'limited' : 'failed');
  if (sent.status === 429) return reply(res, 429, { error: 'too many', reason: sent.reason });
  console.warn(`apple said ${sent.status} ${sent.reason}`);
  return reply(res, 502, { error: 'apple', status: sent.status, reason: sent.reason });
}

if (require.main === module) {
  for (const name of ['APNS_KEY_FILE', 'APNS_KEY_ID', 'APNS_TEAM_ID']) {
    if (!process.env[name]) { console.error(`${name} isn't set`); process.exit(1); }
  }
  key();   // fails now, not on the first push, if the key file is wrong
  http.createServer((req, res) => handle(req, res).catch(e => reply(res, 500, { error: e.message })))
    .listen(PORT, () => console.log(`push relay on :${PORT}, topic ${TOPIC}`));
  // Docker stops it with SIGTERM: the last few seconds' counts aren't lost.
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveStats(); process.exit(0); });
}

module.exports = { handle, bearer, allow, count };
