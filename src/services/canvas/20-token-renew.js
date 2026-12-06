/**
 * Keeps the Canvas access token alive by itself (settings.canvasTokenRenew).
 *
 * Since the 2026 Canvas breach, Instructure makes every token a person creates
 * expire. Some schools allow 90 days, some 120, and some only 30, so someone
 * reading Canvas with a token had to make a new one every month. A token can
 * make its own replacement, though: POST /api/v1/users/self/tokens, sent with
 * the token itself, answers with a new active token. Checked against a real
 * school's Canvas on 2026-12-06:
 *
 *   - the new token's value comes back in `visible_token` (70 characters), and
 *     it works on its own;
 *   - `token[expires_at]` is required ("Expiration date is required"), and a
 *     date past the school's limit is refused with HTTP 400, "Expiration date
 *     cannot be more than 30 days in the future". The limit still applies, so
 *     nothing is got around: the token is only renewed before it runs out;
 *   - a token can't list the tokens (GET …/tokens answers 404), but it can
 *     delete one by its id. So the id of every token made here is kept, to
 *     delete it once its replacement is saved.
 *
 * What's kept (canvas-token.json, next to settings.json): the id and the
 * expiry of the token ClassDash made, and the token's fingerprint, so a token
 * pasted in by hand afterwards isn't mistaken for it. No token value: that
 * stays in the keychain (16-secrets.js).
 *
 * A token pasted in by hand has no record, so its expiry isn't known: it's
 * replaced at the first check, and the hand-made one is left to run out by
 * itself (its id can't be found to delete it).
 *
 * The order is the safe one: make the new token, check it answers as the same
 * person, save it, and only then delete the old one. If anything before the
 * save fails, the new token is deleted again and the old one goes on working.
 */

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('../../00-project-root.js');

const STATE_FILE = path.join(PROJECT_ROOT, 'canvas-token.json');
// The name the tokens get in Canvas → Account → Settings, so whoever looks
// there knows what they are and that deleting one is fine.
const PURPOSE = 'ClassDash (renews itself)';
const DAY = 864e5;
// Asked for first. A school with a shorter limit refuses it and says its limit,
// which is asked for next. 120 days is the longest limit seen (students, at
// some schools); a longer one isn't worth a token living longer.
const FIRST_ASK_DAYS = 120;
// Renewed with this much left (or half its life, for a short one), so a few
// days of the computer being off don't let it lapse.
const RENEW_LEFT_MS = 7 * DAY;
// After a failed try, the next one waits: a school that doesn't let students
// make tokens shouldn't be asked every 10 minutes.
const RETRY_AFTER_MS = DAY;
const TIMEOUT_MS = 15000;

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } };
const writeState = s => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));

/** When this token should be renewed: now, for one ClassDash didn't make. */
function renewAt(state, fp) {
  if (!state.token || state.token.fingerprint !== fp || !state.token.expiresAt) return 0;
  const end = Date.parse(state.token.expiresAt);
  const start = Date.parse(state.token.madeAt) || end - 30 * DAY;
  return end - Math.min(RENEW_LEFT_MS, (end - start) / 2);
}

/**
 * One request with a token. Errors name the step, never the token.
 * @returns {Promise<{status: number, body: any}>}
 */
async function call(site, token, method, apiPath, form) {
  let res;
  try {
    res = await fetch(site + apiPath, {
      method,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`,
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const why = (e.cause && (e.cause.code || e.cause.message)) || e.name || 'network error';
    throw new Error(`couldn't reach Canvas (${why})`);
  }
  let body = null;
  try { body = JSON.parse((await res.text()).replace(/^while\(1\);?/, '')); } catch { /* not JSON */ }
  return { status: res.status, body };
}

// Canvas's own words for a refusal, e.g. [{"message":"…"}] or {"errors":[…]}.
function canvasSays(body) {
  const list = Array.isArray(body) ? body : body && Array.isArray(body.errors) ? body.errors : [];
  const said = list.map(e => e && e.message).filter(Boolean).join('; ');
  return said || (body && typeof body.message === 'string' ? body.message : '');
}

/** Makes a token that lasts as long as the school allows. */
async function makeToken(site, token, now) {
  const ask = days => call(site, token, 'POST', '/api/v1/users/self/tokens', {
    'token[purpose]': PURPOSE,
    'token[expires_at]': new Date(now + days * DAY).toISOString(),
  });
  let r = await ask(FIRST_ASK_DAYS);
  const limit = r.status === 400 && /more than (\d+) days?/i.exec(canvasSays(r.body));
  // An hour short of the limit, so the clocks of this computer and Canvas
  // disagreeing a little doesn't get it refused again.
  if (limit) r = await ask(Number(limit[1]) - 1 / 24);
  if (r.status !== 200 && r.status !== 201) {
    const said = canvasSays(r.body);
    throw new Error(`Canvas didn't make a new token (it responded ${r.status}${said ? ': ' + said : ''})`);
  }
  const value = String((r.body && (r.body.visible_token || r.body.token)) || '').trim();
  if (!value || r.body.id === undefined) throw new Error('Canvas made a token but didn\'t hand it back');
  return { id: r.body.id, value, expiresAt: r.body.expires_at || null };
}

const remove = (site, token, id) => call(site, token, 'DELETE', `/api/v1/users/self/tokens/${encodeURIComponent(id)}`);

/**
 * Renews the token when it's due. Called after a check read Canvas with it,
 * so the token is known to work right now.
 *
 * @param settings  the settings the check read with; on a renewal its
 *                  canvasToken becomes the new one, so what the check records
 *                  as applied (markApplied, 05-playwright-draft.js) matches
 *                  the saved token and no "needs a fresh check" notice appears
 * @param opts.now  for tests
 * @returns {Promise<null | {renewed: true, expiresAt} | {renewed: false, why}>}
 *          null when there was nothing to do
 */
async function renewIfDue(settings, { now = Date.now(), log = () => {} } = {}) {
  if (settings.canvasTokenRenew !== true) return null;
  const token = String(settings.canvasToken || '').trim();
  const { normalizeCanvasSite } = require('./10-canvas.js');
  const site = normalizeCanvasSite(settings.canvas);
  if (!token || !site) return null;
  // The token only ever goes over https (10-canvas.js), or to a Canvas on
  // this computer, for development and the tests.
  if (!/^https:\/\//i.test(site) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(site)) return null;

  const store = require('../../16-secrets.js');
  const fp = store.fingerprint(token);
  const state = readState();
  if (now < renewAt(state, fp)) return null;
  if (state.failed && state.failed.fingerprint === fp && now - Date.parse(state.failed.at) < RETRY_AFTER_MS) return null;

  let made = null;
  try {
    const me = await call(site, token, 'GET', '/api/v1/users/self');
    if (me.status !== 200 || !me.body || me.body.id === undefined) throw new Error(`Canvas didn't answer who the token is (it responded ${me.status})`);
    made = await makeToken(site, token, now);
    const check = await call(site, made.value, 'GET', '/api/v1/users/self');
    if (check.status !== 200 || !check.body || check.body.id !== me.body.id) throw new Error('the new token didn\'t answer as you');
    const saved = require('../../19-settings.js').write('canvasToken', made.value);
    if (!saved.ok) throw new Error(saved.why);
  } catch (e) {
    if (made) { try { await remove(site, token, made.id); } catch { /* it runs out by itself */ } }
    writeState({ ...state, failed: { fingerprint: fp, at: new Date(now).toISOString(), why: e.message } });
    log(`  Canvas: couldn't renew the access token (${e.message})`);
    return { renewed: false, why: e.message };
  }

  // Saved: from here on the new token is the one. The old one is deleted if
  // ClassDash made it (a hand-made one's id isn't known); if that fails, it
  // runs out by itself.
  const old = state.token && state.token.fingerprint === fp ? state.token.id : null;
  writeState({ token: { id: made.id, fingerprint: store.fingerprint(made.value), madeAt: new Date(now).toISOString(), expiresAt: made.expiresAt } });
  settings.canvasToken = made.value;
  if (old !== null && old !== undefined) {
    try {
      const r = await remove(site, made.value, old);
      if (r.status !== 200 && r.status !== 404) log(`  Canvas: couldn't delete the old token (it responded ${r.status}); it runs out by itself`);
    } catch (e) { log(`  Canvas: couldn't delete the old token (${e.message}); it runs out by itself`); }
  }
  log(`  Canvas: renewed the access token, good until ${made.expiresAt || 'unknown'}`);
  return { renewed: true, expiresAt: made.expiresAt };
}

module.exports = { renewIfDue, STATE_FILE, PURPOSE };
