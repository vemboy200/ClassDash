// The iPhone's Live Activity, started and moved on by the computer
// (69-live-activity.js, /api/live) and the relay's /v1/live payloads
// (relay/push-relay.js livePayload). Against a made-up relay: nothing leaves
// this computer.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const proj = T.makeProject({ 'settings.json': { language: 'en' } }); process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

(async () => {
  const live = require(path.join(proj, '69-live-activity.js'));
  const security = require(path.join(proj, '23-api-security.js'));
  const relay = require(path.join(__dirname, '..', 'relay', 'push-relay.js'));

  // A school day: period 1 8:00–8:50, period 2 8:55–9:45, period 4 10:40–11:30.
  const view = { date: '2026-12-07', schoolDay: true, classes: [
    { class: 'Chemistry', period: 2, start: '08:55', end: '09:45' },
    { class: 'Algebra II', period: 1, start: '08:00', end: '08:50' },
    { class: 'Art', period: 4, start: '10:40', end: '11:30' },
    { class: 'Study hall', period: 3 },
  ] };
  const at = (h, m) => new Date(2026, 11, 7, h, m);
  const line = live.timeline(at(7, 0), view);
  ok('timeline: classes with bell times, soonest first', line.map(c => c.period).join() === '1,2,4', JSON.stringify(line));
  ok('...nothing on a day without school', live.timeline(at(7, 0), { ...view, schoolDay: false }).length === 0);
  let s = live.stateAt(line, at(7, 0));
  ok('before school: waiting for period 1, then 2', s.period === 1 && s.inClass === false && s.nextPeriod === 2 && s.start === at(8, 0) / 1000);
  s = live.stateAt(line, at(8, 20));
  ok('in period 1 until 8:50', s.period === 1 && s.inClass === true && s.end === at(8, 50) / 1000);
  s = live.stateAt(line, at(9, 50));
  ok('after period 2: waiting for period 4, nothing after it', s.period === 4 && s.inClass === false && s.nextPeriod === null && s.nextStart === null);
  ok('after the last class: over', live.stateAt(line, at(11, 31)) === null);
  ok('next bell: the first class starting', live.nextBell(+at(7, 0), line) === +at(8, 0));
  ok('...in class: its end', live.nextBell(+at(8, 20), line) === +at(8, 50));
  ok('...between classes: the next start', live.nextBell(+at(9, 50), line) === +at(10, 40));
  ok('...after the last bell: none', live.nextBell(+at(11, 31), line) === null);

  ok('registration: a bad token is refused', !!live.cleanRegistration({ startToken: 'nope' }).error);
  ok('...a lead over 4 hours is refused', !!live.cleanRegistration({ lead: 500 }).error);
  ok('...an activity needs a date and a token', !!live.cleanRegistration({ activity: { token: 'ab'.repeat(32) } }).error);

  // Two phones, written the way pairing does (only what tick reads matters).
  const devices = [{ id: 'phone1', name: 'iPhone A', hash: 'x' }, { id: 'phone2', name: 'iPhone B', hash: 'y' }];
  fs.writeFileSync(security.DEVICES_FILE, JSON.stringify(devices));
  const startA = 'aa'.repeat(128), startB = 'bb'.repeat(32), actA = 'cc'.repeat(32);
  let r = live.register('phone1', { startToken: startA.toUpperCase(), sandbox: true, lead: 30, branded: true });
  ok('phone A registers: on, starting on its own 30 minutes ahead', r.on === true && r.auto === true && r.lead === 30 && r.startToken === true, JSON.stringify(r));
  ok('...and what it shows has no token', !JSON.stringify(r).includes(startA));
  live.register('phone2', { startToken: startB, auto: false });
  ok('the device list doesn\'t show the tokens', !JSON.stringify(security.listDevices()).includes(startA));

  const sent = [];
  let answer = 200;
  const send = async body => { sent.push(body); return answer; };
  const tick = when => live.tick(when, { send, line });

  await tick(at(7, 0));
  ok('7:00, an hour before school: nothing shows', sent.length === 0, JSON.stringify(sent));
  await tick(at(7, 31));
  ok('7:31, inside the 30 minutes: phone A gets a start', sent.length === 1 && sent[0].event === 'start' && sent[0].token === startA, JSON.stringify(sent));
  ok('...for today, waiting for period 1, with its looks', sent[0].date === '2026-12-07' && sent[0].state.period === 1 && sent[0].state.inClass === false && sent[0].state.branded === true && sent[0].state.minutesOnly === true && sent[0].sandbox === true);
  ok('...phone B, with starting on its own off, gets nothing', !sent.some(b => b.token === startB));
  await tick(at(7, 40));
  ok('started once: not again on the next tick', sent.length === 1);

  // The phone tells the computer the new activity's own token.
  r = live.register('phone1', { activity: { date: '2026-12-07', token: actA } }, at(7, 32), line);
  ok('phone A says what\'s running', r.running === '2026-12-07');
  await tick(at(7, 45));
  ok('nothing new before the bell', sent.length === 1, JSON.stringify(sent.slice(1)));
  await tick(at(8, 0));
  ok('8:00, period 1 starts: an update to the activity\'s own token', sent.length === 2 && sent[1].event === 'update' && sent[1].token === actA && sent[1].state.inClass === true && sent[1].state.period === 1);
  await tick(at(8, 30));
  ok('...once', sent.length === 2);
  await tick(at(8, 50));
  ok('8:50, bell: waiting for period 2', sent.length === 3 && sent[2].state.period === 2 && sent[2].state.inClass === false);
  answer = 0;
  await tick(at(8, 55));
  ok('the relay not answering: tried…', sent.length === 4);
  answer = 200;
  await tick(at(8, 56));
  ok('...and tried again on the next tick', sent.length === 5 && sent[4].state.period === 2 && sent[4].state.inClass === true);
  await tick(at(11, 31));
  ok('after the last class: it ends', sent.length === 6 && sent[5].event === 'end' && sent[5].token === actA);
  ok('...with the last class as its final state (Apple wants one)', sent[5].state && sent[5].state.period === 4 && sent[5].state.end === at(11, 30) / 1000);
  await tick(at(11, 40));
  ok('...once, and not started again', sent.length === 6, JSON.stringify(sent.slice(6)));

  // Swiped away: Apple stops knowing the activity's token.
  fs.writeFileSync(security.DEVICES_FILE, JSON.stringify([{ id: 'phone1', name: 'iPhone A', hash: 'x' }]));
  live.register('phone1', { startToken: startA, lead: 30 });
  sent.length = 0;
  await tick(at(7, 50));
  live.register('phone1', { activity: { date: '2026-12-07', token: actA } }, at(7, 51), line);
  answer = 410;
  await tick(at(8, 0));
  answer = 200;
  await tick(at(8, 1));
  await tick(at(8, 50));
  ok('swiped away: one update tried, then nothing more that day', sent.map(b => b.event).join() === 'start,update', JSON.stringify(sent.map(b => b.event)));

  // Started from the phone on another day, this computer off at the last bell.
  live.register('phone1', { activity: { date: '2026-12-04', token: actA } }, at(6, 0), line);
  sent.length = 0;
  await tick(at(6, 0));
  ok('one left from an earlier day is ended', sent.length === 1 && sent[0].event === 'end' && !!sent[0].state);
  await tick(at(6, 1));
  ok('...once', sent.length === 1);

  // Started from the phone today: counts as started, and is up to date now.
  fs.writeFileSync(security.DEVICES_FILE, JSON.stringify([{ id: 'phone1', name: 'iPhone A', hash: 'x' }]));
  live.register('phone1', { startToken: startA });
  sent.length = 0;
  live.register('phone1', { activity: { date: '2026-12-07', token: actA } }, at(8, 10), line);
  await tick(at(8, 10));
  ok('started on the phone at 8:10: no start, no update until the bell', sent.length === 0, JSON.stringify(sent));
  await tick(at(8, 50));
  ok('...then the bell moves it on', sent.length === 1 && sent[0].event === 'update');

  live.register('phone1', { off: true });
  ok('turned off: gone from the device', !('live' in JSON.parse(fs.readFileSync(security.DEVICES_FILE, 'utf8'))[0]));

  // ---- the relay's payloads ----
  const now = at(7, 31).getTime(), secs = Math.floor(now / 1000);
  const state = { period: 1, start: secs + 1740, end: secs + 4740, inClass: false, nextPeriod: 2, nextStart: secs + 5040, minutesOnly: true, branded: false };
  let p = relay.livePayload({ event: 'start', date: '2026-12-07', state }, now);
  ok('relay start: attributes, content-state, an alert', p && p.aps.event === 'start' && p.aps['attributes-type'] === 'ClassDayAttributes' && p.aps.attributes.date === '2026-12-07' && p.aps['content-state'].period === 1 && !!p.aps.alert, JSON.stringify(p));
  ok('...out of date 2 minutes after period 1 should have started', p.aps['stale-date'] === state.start + 120);
  p = relay.livePayload({ event: 'update', state: { ...state, inClass: true } }, now);
  ok('relay update: no attributes, out of date 2 minutes after the bell', p && !p.aps.attributes && p.aps['stale-date'] === state.end + 120);
  p = relay.livePayload({ event: 'end', state: { ...state, inClass: true } }, now);
  ok('relay end: gone right away, with its final state', p.aps.event === 'end' && p.aps['dismissal-date'] === secs && p.aps['content-state'].period === 1);
  ok('...an end without a state is refused', relay.livePayload({ event: 'end' }, now) === null);
  ok('relay refuses text slipped into the state', relay.livePayload({ event: 'update', state: { ...state, name: 'Hi' } }, now).aps['content-state'].name === undefined);
  ok('...a period that isn\'t a number', relay.livePayload({ event: 'update', state: { ...state, period: 'Chemistry' } }, now) === null);
  ok('...times far from now', relay.livePayload({ event: 'update', state: { ...state, start: 1, end: 2 } }, now) === null);
  ok('...a start without a date', relay.livePayload({ event: 'start', state }, now) === null);
  ok('...an unknown event', relay.livePayload({ event: 'alert', state }, now) === null);
})();
