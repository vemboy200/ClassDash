/**
 * Whether there's any internet to check with, asked before a check opens a browser.
 *
 * Without this, a check on no connection or a bad one (school Wi-Fi, say) sat on
 * "starting" for minutes, since the first steps wait on pages that may never answer.
 *
 * Errs on the side of going ahead: only not reaching a place at all counts. Any
 * answer does, even an error or a certificate this can't check, because a school's
 * filter can answer in ways the browser copes with, and the check itself then
 * reports whatever's really wrong.
 */
const http = require('http');
const https = require('https');

const NO_INTERNET = 'no internet connection';
const NOT_REACHED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETDOWN', 'EADDRNOTAVAIL']);

function reaches(url, timeoutMs) {
  return new Promise(resolve => {
    let req, timer;
    const done = yes => { clearTimeout(timer); resolve(yes); };
    try {
      req = (String(url).startsWith('http:') ? http : https).request(url, { method: 'GET', agent: false, rejectUnauthorized: false }, res => {
        // The answer starting is all this needs, so the rest isn't fetched.
        done(true);
        res.destroy();
      });
    } catch { return done(true); }
    // A timer of its own: a request's setTimeout only starts counting once it's
    // connected, so with a router that's up and no internet behind it, this
    // waited 75 seconds for macOS to give up (2026-12-26).
    timer = setTimeout(() => { done(false); req.destroy(); }, timeoutMs);
    req.on('error', e => done(!NOT_REACHED.has(e.code)));
    req.end();
  });
}

/** True as soon as any of these answers, trying twice. */
async function online(urls, { timeoutMs = 5000, tries = 2 } = {}) {
  for (let i = 0; i < tries; i++) {
    const answers = urls.map(url => reaches(url, timeoutMs).then(yes => (yes ? true : Promise.reject(new Error('no')))));
    try { await Promise.any(answers); return true; } catch { /* none answered */ }
  }
  return false;
}

/**
 * Watches for the internet going away while a check runs. `lost` is a promise
 * that only ever rejects, once none of `urls` has answered several times in a
 * row; `gone()` says whether it has. Pages that hang have limits of a minute
 * each, and with many of them a check sat there until it was cut off.
 *
 * Slower to decide than the question before a check (about half a minute when
 * nothing answers at all): a check's own reading can keep a bad connection busy.
 */
function watchConnection(urls, { everyMs = 5000, timeoutMs = 8000, tries = 3 } = {}) {
  let isGone = false, stopped = false, timer = null, fail;
  const lost = new Promise((_, reject) => { fail = reject; });
  lost.catch(() => {}); // nobody may be waiting on it
  const look = async () => {
    const yes = await online(urls, { timeoutMs, tries });
    if (stopped) return;
    if (yes) { timer = setTimeout(look, everyMs); timer.unref(); return; }
    isGone = true;
    fail(new Error(NO_INTERNET));
  };
  if (urls.length) { timer = setTimeout(look, everyMs); timer.unref(); }
  return { lost, gone: () => isGone, stop() { stopped = true; clearTimeout(timer); } };
}

/** Whether what a check recorded means the network, not the service: said so
 *  above, or the browser's or Node's own words for it from partway through. */
function isNetworkProblem(detail) {
  return String(detail || '').includes(NO_INTERNET)
    || /net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|NETWORK_CHANGED|CONNECTION_TIMED_OUT)|ENOTFOUND|ENETUNREACH|EAI_AGAIN/.test(String(detail || ''));
}

module.exports = { NO_INTERNET, online, reaches, watchConnection, isNetworkProblem };
