// Bell schedules (Settings → Schedule → Bell times): Regular, Minimum day and
// the school's own, the rows that aren't classes (lunch, breaks), which one a
// date runs on (set by hand, a calendar title's words, a weekday, the
// calendar's minimum day, else Regular), /api/schedule, the Live Activity's
// times, and the page's tabs. Classes and events are made up.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Mon Jan 11 2027 … Fri Jan 15 2027.
const ics = (start, summary, group, meaning) => ({ start, end: start, summary, group, meaning });
const events = [
  ics('2027-01-14', 'Minimum Day - Made-up Assembly', 'minimum day - assembly', 'minimumDay'),
  ics('2027-01-15', 'Minimum Day', 'minimum day', 'minimumDay'),
];
// A weekday a week or so from now, a minimum day, for the page's "Coming up".
// Not a Wednesday: the weekly Late start set up below takes that day (it
// failed on every CI run that landed on one, 2026-12-08). Nor one of the days
// above, which have schedules of their own (it failed from 2027-01-01, when a
// week or so from now was Mon Jan 11).
const soon = new Date(); soon.setDate(soon.getDate() + 8);
while ([0, 3, 6].includes(soon.getDay()) || (key(soon) >= '2027-01-11' && key(soon) <= '2027-01-15')) soon.setDate(soon.getDate() + 1);
const soonKey = key(soon);

const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'a@b', canvas: '' },
  'classes.json': [{ name: 'Made-up Biology' }, { name: 'Made-up Math' }],
  'last-collection.json': [],
  'school-calendar.json': {
    overrides: { '2027-01-12': 'minimumDay', [soonKey]: 'minimumDay' },
    ics: { url: 'http://x', fetchedAt: new Date().toISOString(), events: events.map(({ meaning, ...e }) => e),
      groups: Object.fromEntries(events.map(e => [e.group, e.summary])), meanings: Object.fromEntries(events.map(e => [e.group, e.meaning])) },
  },
  // Saved before there were bell schedules: plain times per period.
  'school-schedule.json': { type: 'daily', classes: [{ class: 'Made-up Biology', period: 1, days: 'all' }, { class: 'Made-up Math', period: 2, days: 'all' }],
    bells: { 1: { start: '08:00', end: '08:50' }, 2: { start: '09:00', end: '09:50' } } },
});
process.chdir(proj);
const schedule = require(path.join(proj, '35-school-schedule.js'));
const actions = require(path.join(proj, '21-notifier-actions.js'));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const save = o => actions.main('saveSchedule', b64(o));

ok('an old save\'s bell times are Regular\'s', JSON.stringify(schedule.readSchedule().bells['1']) === '{"regular":{"start":"08:00","end":"08:50"}}',
  JSON.stringify(schedule.readSchedule().bells));
ok('...and a regular day still gets them', JSON.stringify(schedule.scheduleView(new Date(2027, 0, 11, 7)).today.classes.map(c => c.start)) === '["08:00","09:00"]');

// ── saving ──
ok('bad bell schedules are refused', save({ bellSchedules: [{ id: 'regular', name: 'X' }] }).ok === false &&
  save({ bellSchedules: [{ id: 's1', name: '' }] }).ok === false &&
  save({ bellSchedules: [{ id: 's1', name: 'X', weekdays: [6] }] }).ok === false &&
  save({ bellSchedules: [{ id: 's1', name: 'X' }, { id: 's1', name: 'Y' }] }).ok === false);
ok('...and bad breaks', save({ extras: [{ id: 'x1', kind: 'nap', name: 'Nap' }] }).ok === false && save({ extras: [{ id: '1', kind: 'lunch', name: 'Lunch' }] }).ok === false);
ok('times for a bell schedule that doesn\'t exist are refused', save({ bells: { 1: { s9: { start: '08:00', end: '08:30' } } } }).ok === false);
ok('the school\'s own schedules and a lunch are saved',
  save({ bellSchedules: [{ id: 's1', name: 'Assembly', words: [' ASSEMBLY '] }, { id: 's2', name: 'Late start', weekdays: [3] }],
    extras: [{ id: 'x1', kind: 'lunch', name: 'Lunch' }] }).ok &&
  JSON.stringify(schedule.readSchedule().bellSchedules[0].words) === '["assembly"]');
ok('times per schedule are saved; a row can be left off one',
  save({ bells: {
    1: { regular: { start: '08:00', end: '08:50' }, minimum: { start: '08:00', end: '08:35' }, s1: { start: '08:00', end: '08:30' }, s2: { start: '09:00', end: '09:40' } },
    2: { regular: { start: '09:00', end: '09:50' }, minimum: { start: '08:41', end: '09:16' }, s2: { start: '09:46', end: '10:26' } },
    x1: { regular: { start: '12:00', end: '12:35' }, minimum: { start: '09:16', end: '09:40' } },
  } }).ok, JSON.stringify(schedule.readSchedule().bells));

// ── which schedule a date runs on ──
const on = d => { const b = schedule.bellScheduleOn(d); return `${b.id}/${b.why}`; };
ok('weekly days aren\'t listed as coming up (a Wednesday would fill it)', !schedule.bellScheduleUpcoming(new Date(2027, 0, 10), 7).some(u => u.why === 'weekday') &&
  schedule.bellScheduleUpcoming(new Date(2027, 0, 10), 7).some(u => u.date === '2027-01-12' && u.id === 'minimum'));
ok('a plain day: Regular', on('2027-01-11') === 'regular/null', on('2027-01-11'));
ok('a day the calendar marks a minimum day: Minimum day', on('2027-01-12') === 'minimum/minimumDay', on('2027-01-12'));
ok('a Wednesday: the weekly late start', on('2027-01-13') === 's2/weekday', on('2027-01-13'));
ok('a calendar title with a schedule\'s word picks it, over the minimum day it also is', on('2027-01-14') === 's1/calendar', on('2027-01-14'));
ok('a plain minimum day on the feed: Minimum day', on('2027-01-15') === 'minimum/minimumDay', on('2027-01-15'));
ok('a date set by hand wins over all of them', save({ bellDays: { '2027-01-14': 'regular' } }).ok && on('2027-01-14') === 'regular/set', on('2027-01-14'));
ok('a date set to a schedule that doesn\'t exist is refused', save({ bellDays: { '2027-01-14': 's7' } }).ok === false);

// ── the day ──
{
  const v = schedule.scheduleView(new Date(2027, 0, 12, 7)).today;
  ok('a minimum day\'s classes get its times', JSON.stringify(v.classes.map(c => [c.period, c.start, c.end])) === '[[1,"08:00","08:35"],[2,"08:41","09:16"]]', JSON.stringify(v.classes));
  ok('...and the lunch is in the day\'s blocks, in order', JSON.stringify(v.blocks.map(b => b.kind + ' ' + b.start)) === '["class 08:00","class 08:41","lunch 09:16"]',
    JSON.stringify(v.blocks));
  ok('...which says which schedule it is', v.bellSchedule.id === 'minimum' && v.bellSchedule.times === true, JSON.stringify(v.bellSchedule));
  const a = schedule.scheduleView(new Date(2027, 0, 13, 7)).today;
  ok('a row left off a schedule has no times that day (the lunch on the late start)', !a.blocks.some(b => b.kind === 'lunch') && a.classes[0].start === '09:00');
}
const api = require(path.join(proj, '17-api.js'));
{
  const v = api.HANDLERS['/api/schedule']({ ...api.gather(), now: new Date(2027, 0, 11, 7) });
  ok('/api/schedule names the day\'s bell schedule, built-in ones in the user\'s language', v.today.bellSchedule.name === 'Regular' && v.nextSchoolDay.bellSchedule.name === 'Minimum day' &&
    v.nextSchoolDay.classes[0].end === '08:35' && Array.isArray(v.today.blocks), JSON.stringify(v.nextSchoolDay.bellSchedule));
  const w = api.HANDLERS['/api/schedule']({ ...api.gather(), now: new Date(2027, 0, 12, 20) });
  ok('...and the school\'s own by their name', w.nextSchoolDay.bellSchedule.name === 'Late start', JSON.stringify(w.nextSchoolDay.bellSchedule));
}
{
  const live = require(path.join(proj, '69-live-activity.js'));
  const line = live.timeline(new Date(2027, 0, 12, 7));
  ok('the Live Activity runs on the day\'s times (a minimum day ends sooner)', line.length === 2 && line[1].end.getHours() === 9 && line[1].end.getMinutes() === 16,
    line.map(c => c.end.toTimeString().slice(0, 5)).join());
}
ok('a schedule with no times says so (no Live Activity that day)', save({ bellSchedules: [...schedule.readSchedule().bellSchedules, { id: 's3', name: 'Finals' }],
  bellDays: { '2027-01-11': 's3', '2027-01-14': 'regular' } }).ok && schedule.scheduleView(new Date(2027, 0, 11, 7)).today.bellSchedule.times === false &&
  schedule.scheduleView(new Date(2027, 0, 11, 7)).today.classes.every(c => !c.start));
ok('removing a schedule takes its times and days with it', save({ bellSchedules: schedule.readSchedule().bellSchedules.filter(b => b.id !== 's1' && b.id !== 's3') }).ok &&
  !schedule.readSchedule().bells['1'].s1 && !('2027-01-11' in schedule.readSchedule().bellDays) && schedule.readSchedule().bellDays['2027-01-14'] === 'regular');
ok('removing a break takes its times with it', save({ extras: [] }).ok && !('x1' in schedule.readSchedule().bells));

// ── special days on the school calendar ──
{
  const calendar = require(path.join(proj, '33-school-calendar.js'));
  const cal = o => actions.main('saveCalendar', b64(o));
  save({ bellSchedules: [...schedule.readSchedule().bellSchedules, { id: 's4', name: 'Rally' }], bellDays: {} });
  ok('a kind of event can be a special day on a bell schedule', cal({ icsMeanings: { 'minimum day - assembly': 'special:s4' } }).ok &&
    on('2027-01-14') === 's4/special' && calendar.dayInfo('2027-01-14').kind === null, on('2027-01-14'));
  ok('...and so can a day changed by hand; "normal" by hand is Regular', cal({ overrides: { '2027-01-11': 'special:s4', '2027-01-15': 'normal' } }).ok &&
    on('2027-01-11') === 's4/special' && on('2027-01-15') === 'regular/null', on('2027-01-11') + ' ' + on('2027-01-15'));
  ok('...a date set in Schedule still wins', save({ bellDays: { '2027-01-11': 'minimum' } }).ok && on('2027-01-11') === 'minimum/set');
  save({ bellDays: {} });
  ok('something that isn\'t a special day isn\'t taken', cal({ icsMeanings: { 'minimum day': 'special:x' }, overrides: { '2027-01-11': 'special:s4', '2027-01-13': 'special:' } }).ok &&
    calendar.readCalendar().ics.meanings['minimum day'] === 'minimumDay' && !('2027-01-13' in calendar.readCalendar().overrides));
  ok('removing the bell schedule forgets its special days on the calendar', save({ bellSchedules: schedule.readSchedule().bellSchedules.filter(b => b.id !== 's4') }).ok &&
    calendar.readCalendar().ics.meanings['minimum day - assembly'] === 'event' && !('2027-01-11' in calendar.readCalendar().overrides) && on('2027-01-14') === 'regular/null',
    JSON.stringify(calendar.readCalendar().ics.meanings) + on('2027-01-14'));
  cal({ icsMeanings: { 'minimum day - assembly': 'minimumDay' }, overrides: { [soonKey]: 'minimumDay', '2027-01-12': 'minimumDay' } });
}

// ── the page ──
(async () => {
  save({ extras: [{ id: 'x1', kind: 'lunch', name: 'Lunch' }], bellDays: {} });
  T.redraw(proj);
  const errors = [], sent = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) errors.push(String(e.message)); });
  const dom = await JSDOM.fromFile(path.join(proj, 'summary.html'), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.Element.prototype.scrollIntoView = function () {}; w.scrollTo = () => {}; w.confirm = () => true; w.webkit = { messageHandlers: { classdash: { postMessage: m => sent.push(m) } } }; } });
  await sleep(300);
  const w = dom.window, d = w.document;
  const box = () => d.getElementById('schedule-settings');
  const decoded = m => JSON.parse(Buffer.from(m.arg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
  const last = () => sent.filter(m => m.action === 'saveSchedule').pop();
  const reply = m => w.classdashBridgeResult(m.id, actions.main('saveSchedule', m.arg));
  const tabs = () => [...box().querySelectorAll('.schedule-bell-tab')];
  const row = k => box().querySelector(`.schedule-bell[data-period="${k}"]`);

  ok('a tab per bell schedule, Regular picked', tabs().map(t => t.textContent).join() === 'Regular,Minimum day,Late start' &&
    tabs()[0].getAttribute('aria-pressed') === 'true', tabs().map(t => t.textContent).join());
  ok('...the periods and the lunch as rows', [...box().querySelectorAll('.schedule-bell')].map(r => r.getAttribute('data-period')).join() === '1,2,x1' &&
    row('x1').querySelector('.schedule-bell-extra-name').value === 'Lunch');
  tabs()[1].click();
  ok('the Minimum day tab shows its own times', row(1).querySelector('.schedule-bell-end').value === '08:35' && row('x1').querySelector('.schedule-bell-start').value === '');
  row('x1').querySelector('.schedule-bell-start').value = '09:20';
  row('x1').querySelector('.schedule-bell-end').value = '09:45';
  row('x1').querySelector('.schedule-bell-end').onchange();
  const b = decoded(last()).bells;
  ok('...typing in it saves Minimum day\'s, leaving Regular\'s alone', b.x1.minimum.start === '09:20' && b['1'].regular.end === '08:50' && b['1'].minimum.end === '08:35' && b['2'].s2,
    JSON.stringify(b));
  reply(last());
  ok('...and stays on that tab', tabs()[1].getAttribute('aria-pressed') === 'true');
  const coming = [...box().querySelectorAll('.schedule-bell-day')];
  ok('Coming up: the next minimum day, from the calendar', coming.some(r => r.getAttribute('data-date') === soonKey && /Minimum day \(school calendar\)/.test(r.textContent)),
    coming.map(r => r.textContent).join(' | '));
  box().querySelector('.schedule-bell-add').click();
  ok('another schedule can be added, and opens', decoded(last()).bellSchedules.length === 2 && decoded(last()).bellSchedules[1].id === 's3');
  reply(last());
  ok('...with its name and words to fill in, and Regular\'s times to start from', tabs()[3].getAttribute('aria-pressed') === 'true' &&
    box().querySelector('.schedule-bell-words') && box().querySelector('.schedule-bell-copy'));
  box().querySelector('.schedule-bell-words').value = 'rally, pep';
  box().querySelector('.schedule-bell-words').onchange();
  ok('...the words are saved', JSON.stringify(decoded(last()).bellSchedules[1].words) === '["rally","pep"]');
  reply(last());
  box().querySelector('.schedule-bell-weekday[data-weekday="3"]').click();
  ok('...a weekday is a button that saves it', JSON.stringify(decoded(last()).bellSchedules[1].weekdays) === '[3]');
  reply(last());
  ok('...and stays pressed', box().querySelector('.schedule-bell-weekday[data-weekday="3"]').getAttribute('aria-pressed') === 'true');
  box().querySelector('.schedule-bell-weekday[data-weekday="3"]').click();
  ok('...pressed again, it\'s off', JSON.stringify(decoded(last()).bellSchedules[1].weekdays) === '[]');
  reply(last());
  box().querySelector('.schedule-bell-copy').click();
  ok('...Regular\'s times copied over', decoded(last()).bells['1'].s3.start === '08:00' && decoded(last()).bells['2'].s3.start === '09:00' && !decoded(last()).bells.x1.s3);
  reply(last());
  box().querySelector('.schedule-bell-day-date').value = '2027-02-01';
  box().querySelector('.schedule-bell-day-schedule').value = 's3';
  box().querySelector('.schedule-bell-day-add button').click();
  ok('a date can be set by hand', decoded(last()).bellDays['2027-02-01'] === 's3');
  reply(last());
  box().querySelector('.schedule-bell-remove').click();
  ok('the school\'s own schedule can be removed', decoded(last()).bellSchedules.length === 1);
  reply(last());
  ok('...back on Regular', tabs()[0].getAttribute('aria-pressed') === 'true' && tabs().length === 3);
  // Settings → Calendar: a kind of event can be a special day.
  const feedSelect = () => d.querySelector('#calendar-settings-feed select[data-group="minimum day"]');
  const calSent = () => sent.filter(m => m.action === 'saveCalendar').pop();
  ok('the calendar offers each special day and a new one', feedSelect() && [...feedSelect().options].some(o => o.value === 'special:s2' && o.textContent === 'Special: Late start') &&
    [...feedSelect().options].some(o => o.value === 'newSpecial'), feedSelect() && [...feedSelect().options].map(o => o.value).join());
  feedSelect().value = 'newSpecial'; feedSelect().onchange();
  const made = decoded(last()).bellSchedules;
  ok('..."New special day…" makes a bell schedule named after the event', made.length === 2 && made[1].name === 'Minimum Day' && made[1].id === 's3', JSON.stringify(made));
  reply(last());
  ok('...and makes those events that special day', calSent() && decoded(calSent()).icsMeanings['minimum day'] === 'special:s3', calSent() && JSON.stringify(decoded(calSent()).icsMeanings));
  w.classdashBridgeResult(calSent().id, actions.main('saveCalendar', calSent().arg));
  ok('...and the computer agrees', schedule.bellScheduleOn('2027-01-15').id === 's3');
  // Clicking a plain day goes through the special days too.
  const plain = d.querySelector('#calendar-view .calendar-day.day-normal');
  const date = plain.getAttribute('data-date');
  const kinds = [];
  for (let i = 0; i < 4; i++) {
    d.querySelector(`#calendar-view .calendar-day[data-date="${date}"]`).click();
    kinds.push(decoded(calSent()).overrides[date] || 'normal');
  }
  ok('clicking a day: no school, minimum day, each special day, normal', kinds.join() === 'noSchool,minimumDay,special:s2,special:s3', kinds.join());
  ok('...drawn as a special day', d.querySelector(`#calendar-view .calendar-day[data-date="${date}"]`).classList.contains('day-special'));
  const section = id => d.querySelector(`.settings-section[data-section="${id}"]`);
  section('schedule').querySelector('.settings-swap').click();
  ok('Schedule\'s header button goes to Calendar', !section('calendar').hidden && section('schedule').hidden);
  section('calendar').querySelector('.settings-swap').click();
  ok('...and Calendar\'s back to Schedule', !section('schedule').hidden && section('calendar').hidden);
  ok('the page script runs clean', errors.length === 0, errors.join('\n'));
  dom.window.close();
})();
