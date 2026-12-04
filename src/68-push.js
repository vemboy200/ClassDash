/**
 * Notifications on a paired phone while its app is closed.
 *
 * The phone, when its notifications are turned on, hands this computer two
 * things over the paired connection (POST /api/push): its push token, and a
 * key it made itself. Both are kept with the device (23-api-security.js), so
 * revoking the device ends its notifications.
 *
 * When a check shows a notification here (05-playwright-draft.js notify()),
 * the same words go to each such phone: sealed with that phone's key
 * (AES-256-GCM, in the layout Apple's CryptoKit opens as a SealedBox), and
 * sent to ClassDash's push relay (relay/push-relay.js), which passes the
 * sealed box to Apple with the app's push key. The relay and Apple can't read
 * it; the phone's notification extension opens it and shows the words.
 *
 * Which notifications go is the phone's choice, by kind:
 *   'new'     new assignments, courses and teacher posts
 *   'due'     the summary at the summary hours, when something is due soon
 *   'grades'  grade alerts
 * Anything else (sign-in trouble, the schedule heads-up) stays on the computer.
 */
const crypto = require('crypto');
const security = require('./23-api-security.js');

const KINDS = ['new', 'due', 'grades'];
const RELAY = process.env.CLASSDASH_PUSH_RELAY || 'https://sussynotifications.clottie.com/v1/push';

/** What a phone sends, checked: {token, key, sandbox, kinds} or an error. */
function cleanRegistration(body) {
  const token = String(body && body.token || '');
  if (!/^[0-9a-f]{64,200}$/i.test(token)) return { error: 'expected a hex push token' };
  const key = String(body.key || '');
  if (Buffer.from(key, 'base64').length !== 32) return { error: 'expected a 32-byte base64 key' };
  const kinds = Array.isArray(body.kinds) ? KINDS.filter(k => body.kinds.includes(k)) : KINDS.slice();
  return { token: token.toLowerCase(), key, sandbox: body.sandbox === true, kinds };
}

/** Seals `message` with a 32-byte base64 key: nonce (12) + ciphertext + tag
 *  (16), base64. */
function seal(message, key) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'base64'), nonce);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(message), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString('base64');
}

/** The other way round, for tests (the phone does this in Swift). */
function open(data, key) {
  const raw = Buffer.from(data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString('utf8'));
}

// Apple's limit for the whole payload is 4 KB and the relay takes 3000
// characters of sealed box, so the words are cut well short of that.
const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** POSTs one sealed notification to the relay. Resolves the status (0 when
 *  it couldn't be reached). */
function post(body, url = RELAY) {
  return new Promise(resolve => {
    const json = JSON.stringify(body);
    // http only for a test's stand-in relay on this computer.
    const req = require(url.startsWith('http:') ? 'http' : 'https').request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(json) },
      timeout: 15000,
    }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve(0));
    req.end(json);
  });
}

/**
 * Sends a notification to every phone that wants this kind. Never throws:
 * a phone that can't be reached isn't a reason for a check to fail. A phone
 * whose token Apple no longer knows (the app was deleted) is forgotten.
 * Resolves how many were sent.
 */
async function send(kind, { title, subtitle, body }) {
  let phones;
  try { phones = security.pushDevices().filter(d => (d.push.kinds || KINDS).includes(kind)); } catch { return 0; }
  const message = { k: kind, t: clip(title, 80), s: clip(subtitle, 120), b: clip(body, 600) };
  const results = await Promise.all(phones.map(async d => {
    const status = await post({ token: d.push.token, sandbox: d.push.sandbox === true, data: seal(message, d.push.key) });
    if (status === 410) { try { security.setDevicePush(d.id, null); } catch { /* next time */ } }
    if (status !== 200) console.warn(`push to ${d.name} not sent (${status || 'no answer'})`);
    return status === 200;
  }));
  return results.filter(Boolean).length;
}

module.exports = { KINDS, RELAY, cleanRegistration, seal, open, send, post };
