/**
 * Checks that use less of the computer (Settings → Checking).
 *
 * ── Light checks ──
 *
 * A check reads every class at the same time, each in a tab of its own when
 * it needs one, so the whole thing takes as long as the slowest class. The
 * price is memory: eight Classroom tabs at once is gigabytes, which a weak
 * laptop or a NAS doesn't have. With lightChecks at 1 or 2, what opens tabs
 * takes turns instead, that many at a time.
 *
 * It's the reading that takes a turn, not each tab: a reader opens its tab,
 * finishes and closes it inside its turn. Counting tabs instead could lock
 * up, with every reader holding one tab and waiting for a second.
 */

const LIGHT_LIMITS = [1, 2];

/** How many readers may have tabs open at once; 0 is no limit, as always. */
function readersAtOnce(settings) {
  const n = Number(settings.lightChecks);
  return LIGHT_LIMITS.includes(n) ? n : 0;
}

/**
 * turn(fn) runs fn when it's its turn, first come first served, and answers
 * with what fn does. A fn that throws gives its turn back like any other.
 * With no limit it's a plain call, so a normal check runs as it always did.
 */
function turns(limit) {
  if (!limit) return fn => fn();
  let busy = 0;
  const waiting = [];
  return async fn => {
    if (busy < limit) busy++;
    else await new Promise(resolve => waiting.push(resolve)); // handed over below, still counted
    try {
      return await fn();
    } finally {
      if (waiting.length) waiting.shift()();
      else busy--;
    }
  };
}

/**
 * openPage for one reader that might not close its own tabs (a custom
 * service, or one cut off for taking too long): closeAll() closes what it
 * left open, and nothing opens for it after that.
 */
function ownTabs(openPage) {
  const open = new Set();
  let over = false;
  const close = async page => { try { await page.close(); } catch { /* already closed */ } };
  return {
    openPage: async () => {
      const page = over ? null : await openPage();
      if (over) {
        if (page) await close(page);
        throw new Error('its time to read is over');
      }
      open.add(page);
      return page;
    },
    closeAll: async () => { over = true; await Promise.all([...open].map(close)); },
  };
}

module.exports = { LIGHT_LIMITS, readersAtOnce, turns, ownTabs };
