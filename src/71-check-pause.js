/**
 * When automatic checks are stopped on purpose. Two ways, read by the
 * schedule (52-check-schedule.js), the page and the API:
 *
 *   quiet hours   a setting (quietHours, quietHoursStart, quietHoursEnd in
 *                 19-settings.js): the same hours every day, in this
 *                 computer's own time zone, like 23:00 to 06:00.
 *   a pause       until a given moment, from the page's Pause buttons or a
 *                 program (POST /api/checks/pause), kept in check-pause.json
 *                 so a server restart doesn't forget it.
 *
 * Only AUTOMATIC checks. One somebody asks for (the page, the phone, the
 * API) never comes through here: work due at 11:59 PM has to be checkable
 * at 11:50.
 *
 * ── A pause always ends ──
 *
 * It's made for automations ("while I'm asleep"), and the one that should
 * end it can fail. So it can't be started without an end, and never lasts
 * past MAX_PAUSE_MS. That's checked when it's read too: a clock set back, or
 * a file edited by hand, would otherwise keep checking off for as long.
 *
 * ── The check afterwards ──
 *
 * When it's over, one check is owed (check-owed.json), instead of waiting out
 * a whole interval counted from before. A file, so a restart at the wrong
 * moment doesn't lose it, and one flag for both ways, so a pause ending
 * inside quiet hours still comes to one check. The schedule decides when to
 * run it. It isn't shared by sync, unlike the pause: only the computer that
 * checks owes one.
 */

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');

const PAUSE_FILE = path.join(PROJECT_ROOT, 'check-pause.json');
const OWED_FILE = path.join(PROJECT_ROOT, 'check-owed.json');
const MAX_PAUSE_MS = 24 * 60 * 60 * 1000;
// A clock corrected by a few seconds right after a 24-hour pause started
// mustn't make it look too long.
const CLOCK_SLACK_MS = 5 * 60 * 1000;

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** "7:30" or "07:30" as [7, 30], or null. */
function parseClock(text) {
  const m = CLOCK.exec(String(text === undefined || text === null ? '' : text).trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * The quiet hours around a moment, as [start, end) in ms: the ones that began
 * yesterday, today's and tomorrow's.
 *
 * Built from calendar days with the clock times put in, never by adding 24
 * hours, so on the days the clocks change they still start and end at the
 * times that were typed (the night is just an hour longer or shorter). A time
 * the change skips becomes the one an hour later, and one that happens twice
 * is the first of the two: JavaScript's own rules for local times.
 *
 * The same start and end is no hours at all, not the whole day, which would
 * turn checking off for good.
 */
function quietSpans(settings, now) {
  if (settings.quietHours !== true) return [];
  const from = parseClock(settings.quietHoursStart), to = parseClock(settings.quietHoursEnd);
  if (!from || !to) return [];
  const fromMin = from[0] * 60 + from[1], toMin = to[0] * 60 + to[1];
  if (fromMin === toMin) return [];
  const day = new Date(now);
  const at = (offset, [h, m]) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, h, m).getTime();
  return [-1, 0, 1]
    .map(d => [at(d, from), at(toMin < fromMin ? d + 1 : d, to)])
    .filter(([start, end]) => start < end);
}

/** When the quiet hours going on at a moment end, or null outside them. */
function quietHoursEnd(settings, now) {
  const span = quietSpans(settings, now).find(([start, end]) => start <= now && now < end);
  return span ? span[1] : null;
}

function readPauseFile() {
  try {
    const p = JSON.parse(fs.readFileSync(PAUSE_FILE, 'utf8'));
    return p && Number.isFinite(p.until) ? p : null;
  } catch { return null; }
}

/** When the pause ends (ms), or null when there's none. */
function pausedUntil(now = Date.now()) {
  const p = readPauseFile();
  return p && p.until > now && p.until - now <= MAX_PAUSE_MS + CLOCK_SLACK_MS ? p.until : null;
}

/**
 * What's stopping automatic checks right now:
 *
 *   paused       whether anything is
 *   reason       'pause' or 'hours' (a pause, when it's both: it's the one
 *                that can be ended)
 *   until        when automatic checks can run again (ms), counting both: a
 *                pause ending in the middle of quiet hours goes on to their end
 *   pausedUntil  the pause's own end (ms), or null
 */
function state(settings, now = Date.now(), pause = pausedUntil(now)) {
  const hours = quietHoursEnd(settings, now);
  if (!pause && !hours) return { paused: false, reason: null, until: null, pausedUntil: null };
  // From one into the other and on, until a moment neither covers. Hours that
  // leave only minutes of the day free could chain, so it's bounded.
  let until = now;
  for (let i = 0; i < 4; i++) {
    const next = Math.max(pause || 0, quietHoursEnd(settings, until) || 0);
    if (next <= until) break;
    until = next;
  }
  return { paused: true, reason: pause ? 'pause' : 'hours', until, pausedUntil: pause || null };
}

/** The next moment state() changes by itself, or null. */
function nextChange(settings, now = Date.now(), pause = pausedUntil(now)) {
  const edges = [pause, ...quietSpans(settings, now).flat()].filter(at => at && at > now);
  return edges.length ? Math.min(...edges) : null;
}

/** state() the way the API gives it, as `automaticChecks`. */
function publicState(settings = require('./19-settings.js').read(), now = Date.now()) {
  const s = state(settings, now);
  const iso = ms => (ms ? new Date(ms).toISOString() : null);
  return { paused: s.paused, reason: s.reason, until: iso(s.until), pausedUntil: iso(s.pausedUntil) };
}

// ── Starting and ending a pause ──

const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * Starts a pause, or moves the end of the one there is. `end` is a number of
 * minutes ("480") or an ISO date and time; one without a time zone is this
 * computer's. Answers {ok, until, capped} or {ok: false, why}. Longer than a
 * day is cut to a day rather than refused: an automation asking for too much
 * still gets its night, and the answer says when it really ends.
 */
function pause(end, now = Date.now()) {
  const text = String(end === undefined || end === null ? '' : end).trim();
  let until;
  if (/^\d+(\.\d+)?$/.test(text)) until = now + Number(text) * 60000;
  else if (ISO_TIME.test(text)) until = Date.parse(text.replace(' ', 'T'));
  else return { ok: false, why: text ? `not a number of minutes or an ISO date and time: ${text.slice(0, 60)}` : 'a pause needs an end' };
  if (Number.isNaN(until)) return { ok: false, why: `not a real date and time: ${text}` };
  if (until <= now) return { ok: false, why: 'the end of the pause has to be in the future' };
  const capped = until > now + MAX_PAUSE_MS;
  if (capped) until = now + MAX_PAUSE_MS;
  until = Math.round(until);
  // Written whole and renamed into place, so nobody reads half of it.
  const tmp = `${PAUSE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ until, since: now }) + '\n');
  fs.renameSync(tmp, PAUSE_FILE);
  return { ok: true, until, capped };
}

/** Ends the pause now, leaving one check owed. Nothing to end is fine: an
 *  automation can say "resume" without knowing. Answers whether there was one. */
function resume(now = Date.now()) {
  const was = pausedUntil(now) !== null;
  if (was) setOwed(true);
  fs.rmSync(PAUSE_FILE, { force: true });
  return was;
}

// ── The check that's owed ──

function isOwed() { return fs.existsSync(OWED_FILE); }
function setOwed(yes) {
  if (!yes) fs.rmSync(OWED_FILE, { force: true });
  else if (!isOwed()) fs.writeFileSync(OWED_FILE, JSON.stringify({ at: Date.now() }) + '\n');
}

/**
 * Once a minute, from the schedule: keeps track of the owed check, and answers
 * {quiet: state(), owed}. `checksHere` is false on a computer following
 * another: the other one does the checking, so nothing is owed here, and the
 * pause file is a copy that isn't this one's to clear.
 */
function follow(settings, now = Date.now(), checksHere = true) {
  const quiet = state(settings, now);
  if (!checksHere) {
    setOwed(false);
    return { quiet, owed: false };
  }
  // A pause that ran out leaves its file behind, also when it ran out while
  // the server was off, which is how that's noticed.
  const left = quiet.pausedUntil === null && readPauseFile();
  if (quiet.paused || left) setOwed(true);
  if (left) fs.rmSync(PAUSE_FILE, { force: true });
  return { quiet, owed: isOwed() };
}

module.exports = { PAUSE_FILE, OWED_FILE, MAX_PAUSE_MS, parseClock, quietHoursEnd, pausedUntil, state, nextChange, publicState, pause, resume, isOwed, setOwed, follow };
