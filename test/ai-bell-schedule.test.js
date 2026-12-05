// The AI pane filling in bell times from a bell schedule (set_bell_schedule,
// get_bell_schedules in 47-ai-tools.js, setBellsFromAi in
// 35-school-schedule.js): only in the AI pane's own runs, times as schools
// write them, new schedules and breaks made by name, what it can't read
// skipped and said, and Settings → Schedule's notice with Undo and Keep.
// A stand-in plays the AI; the classes are made up.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'a@b', canvas: '', aiProvider: 'lmstudio', aiModel: 'm' },
  'last-collection.json': [],
  'school-schedule.json': { type: 'daily', classes: [{ class: 'Made-up Biology', period: 1, days: 'all' }, { class: 'Made-up Math', period: 2, days: 'all' }],
    bells: { 1: { regular: { start: '08:00', end: '08:50' } } } },
});
process.chdir(proj);
const tools = require(path.join(proj, '47-ai-tools.js'));
const side = require(path.join(proj, '49-ai-sidebar.js'));
const schedule = require(path.join(proj, '35-school-schedule.js'));
const actions = require(path.join(proj, '21-notifier-actions.js'));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const names = ctx => tools.toolsFor(ctx).map(t => t.name);

ok('the bell tools are only there when the run allows them', !names({}).includes('set_bell_schedule') && !names({ grades: true }).includes('get_bell_schedules') &&
  names({ schedule: true }).includes('set_bell_schedule') && names({ schedule: true }).includes('get_bell_schedules'));
{
  const mcp = require(path.join(proj, '48-mcp.js'));
  const code = mcp.issueRun({ schedule: true });
  const who = mcp.access({ CLASSDASH_MCP_RUN: code }, []);
  ok('...the AI pane\'s own Codex or Claude Code run gets them through MCP', who.internal && who.schedule === true);
  mcp.endRun(code);
  fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', aiProvider: 'lmstudio', aiModel: 'm', aiMcpExternal: true }));
  ok('...other AI apps never do', !mcp.access({}, []).schedule && !names(mcp.access({}, [])).includes('set_bell_schedule'));
  fs.writeFileSync('settings.json', JSON.stringify({ language: 'en', email: 'a@b', canvas: '', aiProvider: 'lmstudio', aiModel: 'm' }));
}

(async () => {
  const call = async (name, args) => JSON.parse((await tools.run(name, args, { schedule: true })).text);
  const seen = {};
  // The stand-in AI: does what a model reading a bell schedule PDF would.
  const fakeAi = steps => async a => {
    seen.a = a;
    seen.results = [];
    for (const [name, args] of steps) seen.results.push(JSON.parse((await a.tools.call(name, args)).text));
    return { ok: true, text: 'Saved your bell schedules.', used: steps.map(s => s[0]) };
  };
  const t0 = new Date(2026, 11, 4, 17, 0);
  let r = await side.ask('Fill in my bell schedule from this PDF', { doc: '', s: JSON.parse(fs.readFileSync('settings.json', 'utf8')), now: t0, complete: fakeAi([
    ['get_bell_schedules', {}],
    ['set_bell_schedule', { schedule: 'Regular', rows: [
      { period: 1, start: '8:00', end: '8:52' }, { name: 'Period 2', start: '8:58', end: '9:50' }, { name: 'Brunch', start: '9:50', end: '10:00' },
      { period: 3, start: '10:06', end: '10:58' }, { name: 'Lunch', start: '12:00 PM', end: '12:35 PM' }, { period: 4, start: '12:41', end: '1:33' },
      { period: 5, start: 'noon-ish', end: '2:00' },
    ] }],
    ['set_bell_schedule', { schedule: 'minimum day', rows: [{ period: 1, start: '8:00', end: '8:35' }, { period: 2, start: '8:41', end: '9:16' }] }],
    ['set_bell_schedule', { schedule: 'Late start', weekdays: [3], rows: [{ period: 1, start: '9:30', end: '10:10' }] }],
  ]) });
  ok('the AI pane offers the bell tools and says when to use them', seen.a.tools.list.some(t => t.name === 'set_bell_schedule') && /fill in their bell schedule/.test(seen.a.system) &&
    /Don't change it unless they asked/.test(seen.a.system));
  ok('get_bell_schedules shows the classes and what\'s saved', seen.results[0].classes.length === 2 && seen.results[0].schedules[0].name === 'Regular' &&
    seen.results[0].schedules[0].rows[0].start === '08:00', JSON.stringify(seen.results[0]));
  const sched = schedule.readSchedule();
  const reg = k => (sched.bells[k] || {}).regular;
  const lunch = sched.extras.find(x => x.name === 'Lunch'), brunch = sched.extras.find(x => x.name === 'Brunch');
  ok('Regular saved: periods by number or by name, times as written (1:33 is the afternoon)', reg('1').end === '08:52' && reg('2').start === '08:58' && reg('4').end === '13:33',
    JSON.stringify(sched.bells));
  ok('...breaks and lunch made by name, with their kind', lunch && lunch.kind === 'lunch' && brunch && brunch.kind === 'break' && reg(lunch.id).start === '12:00');
  ok('...a row it couldn\'t read skipped and said, the rest kept', /period 5: times not understood/.test((seen.results[1].warnings || []).join()) && !reg('5'),
    JSON.stringify(seen.results[1]));
  ok('...periods not on the class list saved, with a warning', /period 3, 4 isn't on the student's class list/.test((seen.results[1].warnings || []).join()), JSON.stringify(seen.results[1].warnings));
  ok('"minimum day" is Minimum day', sched.bells['2'].minimum.end === '09:16');
  const late = sched.bellSchedules.find(b => b.name === 'Late start');
  ok('a new name is a new schedule, with its weekday', late && JSON.stringify(late.weekdays) === '[3]' && sched.bells['1'][late.id].start === '09:30');
  ok('the answer comes back as usual', r.ok && r.answer === 'Saved your bell schedules.');

  {
    const r2 = await call('set_bell_schedule', { schedule: 'Rally', rows: ['Period 1 8:00 - 8:40', '2nd period 8:46 to 9:26', 'Made-up Rally 9:30 - 10:15', 'Period 1 8:00 - 8:52   Period 1 8:00 - 8:35', 'no times here'] });
    const now = schedule.readSchedule(), rally = now.bellSchedules.find(b => b.name === 'Rally');
    const pep = now.extras.find(x => x.name === 'Made-up Rally');
    ok('rows as lines of the schedule, the way small models copy them', rally && now.bells['1'][rally.id].end === '08:40' && now.bells['2'][rally.id].start === '08:46' &&
      pep && now.bells[pep.id][rally.id].start === '09:30', JSON.stringify(r2));
    ok('...a line with two schedules\' times, or none, is skipped and said', (r2.warnings || []).some(w => /more than one time/.test(w)) && (r2.warnings || []).some(w => /no start and end time/.test(w)));
    ok('...rows with neither a period nor a name say how to send them', /each row as its line from the schedule/.test((await call('set_bell_schedule', { schedule: 'Regular', rows: [{ start: '8:00', end: '8:52' }] })).error));
  }
  ok('saving again replaces that schedule\'s rows (left out = doesn\'t happen)', !(await call('set_bell_schedule', { schedule: 'Late start', rows: [{ period: 2, start: '10:16', end: '10:56' }] })).error &&
    !schedule.readSchedule().bells['1'][late.id] && schedule.readSchedule().bells['2'][late.id].start === '10:16');
  ok('nothing to save is an error it can act on', /No rows/.test((await call('set_bell_schedule', { schedule: 'Regular', rows: [] })).error) &&
    /Say which schedule/.test((await call('set_bell_schedule', { rows: [{ period: 1, start: '8:00', end: '9:00' }] })).error));

  // ── Settings → Schedule: what the AI did, with Undo ──
  const payload = schedule.schedulePayload();
  ok('the page is told the AI changed them, not what they were', payload.saved.aiChanged && !('aiUndo' in payload.saved));
  T.redraw(proj);
  const errors = [], sent = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) errors.push(String(e.message)); });
  const dom = await JSDOM.fromFile(path.join(proj, 'summary.html'), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.Element.prototype.scrollIntoView = function () {}; w.scrollTo = () => {}; w.confirm = () => true; w.webkit = { messageHandlers: { classdash: { postMessage: m => sent.push(m) } } }; } });
  await sleep(300);
  const w = dom.window, d = w.document;
  const note = () => d.querySelector('#schedule-settings .schedule-bell-ai');
  ok('Bell times says the AI filled them in', note() && /The AI filled in these bell times/.test(note().textContent), note() && note().textContent);
  note().querySelector('.schedule-bell-ai-undo').click();
  const last = sent.filter(m => m.action === 'saveSchedule').pop();
  w.classdashBridgeResult(last.id, actions.main('saveSchedule', last.arg));
  const back = schedule.readSchedule();
  ok('Undo puts every change of that answer back (all made within minutes)', JSON.stringify(back.bells) === '{"1":{"regular":{"start":"08:00","end":"08:50"}}}' &&
    !back.bellSchedules.length && !back.extras.length && !back.aiUndo, JSON.stringify(back.bells));
  ok('...and the notice goes', !note());

  await call('set_bell_schedule', { schedule: 'Regular', rows: [{ period: 1, start: '8:05', end: '8:55' }] });
  ok('Keep forgets the old times, keeping the new', actions.main('saveSchedule', b64({ aiUndo: 'keep' })).ok && !schedule.readSchedule().aiUndo &&
    schedule.readSchedule().bells['1'].regular.start === '08:05');
  ok('the page script runs clean', errors.length === 0, errors.join('\n'));
  dom.window.close();
})();
