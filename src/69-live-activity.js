/**
 * The school day's Live Activity on a paired iPhone, started and moved on
 * by this computer.
 *
 * iOS doesn't let an app start a Live Activity by itself while it's closed,
 * only a push can (Apple's "push-to-start"). So the phone hands this computer
 * two kinds of token over the paired connection (POST /api/live):
 *   startToken   lets a push start a new one
 *   activity     the running one's own token, for that day, so a push can
 *                move it on or end it (each Live Activity gets its own)
 * plus its settings: whether to start it on its own (`auto`), how many
 * minutes before the first class (`lead`, 30 by default), and the two looks
 * (`minutesOnly`, `branded`). All kept with the device (23-api-security.js),
 * so removing the phone ends it.
 *
 * Every 20 seconds (tick) it looks at today's classes with bell times
 * (Settings → Schedule → Bell times, 35-school-schedule.js):
 *   - `lead` minutes before the first class, a phone without one running
 *     today gets one started. Before that, nothing shows. A computer that
 *     was asleep then starts it on waking, if the day isn't over.
 *   - At each bell (a class starting, a class ending), the running one moves
 *     on to what's on now or next.
 *   - After the last class it ends.
 * Once started today it isn't started again, so one swiped away stays away.
 *
 * What goes is numbers only: which period and when (Unix seconds). A Live
 * Activity push can't be sealed like a notification (68-push.js), since iOS
 * hands it straight to the Live Activity, so class names never go: the
 * phone fills them in from what it saved at its last sync. It goes through
 * the push relay's /v1/live (relay/push-relay.js), which builds Apple's
 * payload itself from those numbers.
 */
const security = require('./23-api-security.js');
const push = require('./68-push.js');
const schedule = require('./35-school-schedule.js');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// Push-to-start tokens are longer than a device's (128 bytes on iOS 27).
const TOKEN = /^[0-9a-f]{64,512}$/i;
const LEAD = 30;
const RELAY_LIVE = process.env.CLASSDASH_LIVE_RELAY || push.RELAY.replace(/\/v1\/push$/, '/v1/live');

/** "HH:MM" on a "YYYY-MM-DD", on this computer's clock, as a Date. */
function moment(date, hm) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = String(hm).split(':').map(Number);
  if (![y, m, d, h, min].every(Number.isInteger)) return null;
  return new Date(y, m - 1, d, h, min);
}

/** Today's classes with bell times, soonest first: [{period, start, end}]
 *  with Dates. Empty on a day without school or without bell times. */
function timeline(now = new Date(), view = schedule.scheduleView(now).today) {
  if (!view || view.schoolDay === false) return [];
  return (view.classes || []).map(c => {
    const start = c.start && moment(view.date, c.start), end = c.end && moment(view.date, c.end);
    const period = Number.isInteger(Number(c.period)) && c.period !== null && c.period !== '' ? Number(c.period) : null;
    return start && end && start < end ? { period, start, end } : null;
  }).filter(Boolean).sort((a, b) => a.start - b.start);
}

/** Where the day is at `now`, as the Live Activity's state (ClassDay.swift
 *  DayPlan.state, without names): the class on now, or the next one while
 *  waiting for it. Null once the last class is over. */
function stateAt(line, now = new Date()) {
  const i = line.findIndex(c => now < c.end);
  if (i < 0) return null;
  const c = line[i], next = line[i + 1];
  const secs = d => Math.floor(d.getTime() / 1000);
  return {
    period: c.period, start: secs(c.start), end: secs(c.end), inClass: now >= c.start,
    nextPeriod: next ? next.period : null, nextStart: next ? secs(next.start) : null,
  };
}

/** What an end shows as it goes (Apple wants a state with it): the last
 *  class, over, or on a day without one, a minute just gone. */
function finalState(line, now = new Date()) {
  const secs = d => Math.floor(d.getTime() / 1000);
  const last = line[line.length - 1];
  if (last && last.end <= now) return { period: last.period, start: secs(last.start), end: secs(last.end), inClass: true, nextPeriod: null, nextStart: null };
  return { period: null, start: secs(now) - 60, end: secs(now), inClass: true, nextPeriod: null, nextStart: null };
}

/** Which stretch of the day `state` is, so each bell sends once. */
const phaseOf = (date, state) => (state ? `${date}|${state.start}|${state.inClass ? 'in' : 'wait'}` : `${date}|over`);

/** What a phone sends, checked, merged onto what's saved. */
function cleanRegistration(body, saved = {}) {
  const out = { ...saved };
  if (body.startToken !== undefined) {
    if (body.startToken !== null && !TOKEN.test(String(body.startToken))) return { error: 'expected a hex push-to-start token' };
    out.startToken = body.startToken ? String(body.startToken).toLowerCase() : null;
  }
  if (body.activity !== undefined) {
    const a = body.activity;
    if (a !== null && (!a || !DAY.test(String(a.date)) || !TOKEN.test(String(a.token)))) return { error: 'expected {date, token} for the activity' };
    out.activity = a ? { date: a.date, token: String(a.token).toLowerCase() } : null;
  }
  if (body.sandbox !== undefined) out.sandbox = body.sandbox === true;
  if (body.auto !== undefined) out.auto = body.auto !== false;
  if (body.lead !== undefined) {
    const lead = Number(body.lead);
    if (!Number.isInteger(lead) || lead < 0 || lead > 240) return { error: 'lead is minutes, 0 to 240' };
    out.lead = lead;
  }
  for (const k of ['minutesOnly', 'branded']) if (body[k] !== undefined) out[k] = body[k] === true;
  return out;
}

/** POST /api/live from a phone: saves its tokens and settings. A new
 *  activity token counts as up to date for now (the phone just drew it). */
function register(deviceId, body, now = new Date(), line = null) {
  if (body && body.off === true) { security.setDeviceLive(deviceId, null); return { on: false }; }
  let error = null, saved = null;
  security.setDeviceLive(deviceId, live => {
    const next = cleanRegistration(body || {}, live || {});
    if (next.error) { error = next.error; return live; }
    if (body.activity) {
      const today = dayKey(now);
      next.sent = body.activity.date === today ? phaseOf(today, stateAt(line || timeline(now), now)) : null;
      if (body.activity.date === today) next.started = today;
    }
    saved = next;
    return next;
  });
  return error ? { error } : view(saved);
}

/** What GET /api/live shows a phone: its settings, not its tokens. */
function view(live) {
  if (!live) return { on: false };
  return { on: true, auto: live.auto !== false, lead: Number.isInteger(live.lead) ? live.lead : LEAD, startToken: !!live.startToken, running: live.activity ? live.activity.date : null };
}

function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The state with the phone's two looks. */
const withLooks = (state, live) => ({ ...state, minutesOnly: live.minutesOnly !== false, branded: live.branded === true });

/**
 * One look at the day for every phone (see the top). `send` posts to the
 * relay and resolves its status (tests pass a stand-in). Never throws.
 * Resolves what was sent, for tests: [{id, event}].
 */
async function tick(now = new Date(), { send = body => push.post(body, RELAY_LIVE), line = null } = {}) {
  const done = [];
  let phones;
  try { phones = security.liveDevices(); } catch { return done; }
  if (!phones.length) return done;
  const today = dayKey(now);
  let day;
  try { day = line || timeline(now); } catch { day = []; }
  const state = stateAt(day, now);
  const phase = phaseOf(today, state);

  for (const { id, name, live } of phones) {
    const sandbox = live.sandbox === true;
    const act = live.activity;
    let event = null, body = null, token = null;
    if (act && act.date !== today) {
      // Left from an earlier day (this computer was off at the last bell).
      event = 'end'; token = act.token; body = { event, state: withLooks(finalState(day, now), live) };
    } else if (act) {
      if (live.sent === phase) continue;
      token = act.token;
      event = state ? 'update' : 'end';
      body = { event, state: withLooks(state || finalState(day, now), live) };
    } else if (live.auto !== false && live.startToken && state && live.started !== today) {
      const lead = (Number.isInteger(live.lead) ? live.lead : LEAD) * 60000;
      if (now.getTime() < day[0].start.getTime() - lead) continue;
      token = live.startToken; event = 'start';
      body = { event, date: today, state: withLooks(state, live) };
    } else continue;

    let status = 0;
    try { status = await send({ token, sandbox, ...body }); } catch { status = 0; }
    done.push({ id, event, status });
    if (status !== 200 && status !== 410) { console.warn(`live activity ${event} for ${name} not sent (${status || 'no answer'})`); continue; }
    try {
      security.setDeviceLive(id, cur => {
        if (!cur) return cur;
        const next = { ...cur };
        if (event === 'start') {
          if (status === 410) next.startToken = null;
          else { next.started = today; next.sent = phase; }
        } else if (status === 410 || event === 'end') {
          // Ended, or gone (swiped away, the phone restarted it): wait for the
          // phone to say what's running.
          if (next.activity && next.activity.token === token) next.activity = null;
          if (event === 'end' && act.date === today) next.sent = phase;
        } else next.sent = phase;
        return next;
      });
    } catch { /* next tick */ }
  }
  return done;
}

/** When today's next bell rings after `now` (ms), or null. */
function nextBell(now = Date.now(), line = timeline(new Date(now))) {
  const times = line.flatMap(c => [c.start.getTime(), c.end.getTime()]).filter(t => t > now);
  return times.length ? Math.min(...times) : null;
}

let running = false, again = false, bellTimer = null;
/** Ticks every 20 seconds while the server runs, and right at each bell:
 *  with only the 20 seconds, an update left up to 20 seconds after the bell
 *  (Apple then delivers it within a second or two). */
function startTicking(every = 20000) {
  const aim = () => {
    clearTimeout(bellTimer);
    let at = null;
    try { at = nextBell(); } catch { /* the 20 seconds still cover it */ }
    if (at === null) return;
    bellTimer = setTimeout(go, at - Date.now() + 200);
    bellTimer.unref();
  };
  const go = () => {
    // A bell during a slow tick still gets its own look right after.
    if (running) { again = true; return; }
    running = true;
    tick().catch(() => {}).finally(() => {
      running = false;
      if (again) { again = false; go(); } else aim();
    });
  };
  go();
  setInterval(go, every).unref();
}

module.exports = { LEAD, RELAY_LIVE, timeline, stateAt, phaseOf, nextBell, cleanRegistration, register, view, tick, startTicking };
