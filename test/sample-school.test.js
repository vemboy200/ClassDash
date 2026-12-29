// The iPhone app's sample data and the computer's demo project are one
// made-up school (mobile/ios/Shared/sample-school.json). They used to be two,
// which showed up as mismatched screens in the App Store screenshots.
//
// The computer's side is a real demo project (test/demo-project.js), asked
// through the home API's own handlers. The phone's side is the real
// SampleSchool.swift, compiled on its own where there's a Swift compiler
// (macOS); elsewhere the API is checked against the file.
//
// Both get the same made-up "now": a school day, and a Saturday with the
// clocks going back that night, when days aren't all 24 hours.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { ok, eq } = T;
const IOS = path.join(T.REPO, 'mobile', 'ios');
const FILE = path.join(IOS, 'Shared', 'sample-school.json');
const school = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const tmp = T.tmpDir('sample-school-');
const TZ = 'America/Los_Angeles';

// ── The file itself ──
const names = school.classes.map(c => c.name);
const work = school.assignments;
for (const x of [...work, ...school.reminders, ...school.announcements]) ok(`${x.id}: its class is one of the school's`, names.includes(x.class), x.class);
const ids = [...work, ...school.reminders, ...school.announcements, ...school.classes.flatMap(c => c.work)].map(x => x.id);
eq(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'no id is used twice');
ok('nothing is due 7 days out (due soon or not would depend on the time of day)', work.every(a => !a.due || a.due.days !== 7));
ok('what is due today is due at the end of it, so it is never already late', work.every(a => !a.due || a.due.days !== 0 || a.due.time === '23:59'));
ok('teachers are generic', school.announcements.every(p => p.author === 'Made-up Teacher'));
const addresses = [...fs.readFileSync(FILE, 'utf8').matchAll(/https?:\/\/([^/"\s]+)/g)].map(m => m[1]);
ok('no address in it can be a real one', addresses.every(h => h === 'example.com' || h.endsWith('.test')), addresses.join());

// ── The phone has no second copy ──
const swift = name => fs.readFileSync(path.join(IOS, name), 'utf8');
const titles = [...names.filter(n => n !== 'PE'), ...work.map(a => a.title), ...school.reminders.map(r => r.title)];
for (const f of ['ClassDash/Demo.swift', 'ClassDash/Screens.swift', 'ClassDash/WidgetFeed.swift', 'ClassLive/Widgets.swift', 'Watch/Pages.swift', 'WatchFaces/Faces.swift', 'Shared/SchoolTimeline.swift', 'Shared/ClassDay.swift', 'Shared/SampleSchool.swift']) {
  eq(titles.filter(t => swift(f).includes(`"${t}`)), [], `${f} takes the school from the file, nothing typed in`);
}
// The sample round of Guess my grade answers "did I beat the average?" itself.
const mean = (swift('ClassDash/GradeGame.swift').match(/static let mean = ([\d.]+)/) || [])[1];
eq(school.classes.flatMap(c => c.work).filter(w => w.toGuess).map(w => w.stats.mean), [Number(mean)], "the hidden test's class average is the one GradeGame.swift answers with");

const friend = (swift('ClassDash/GradeGame.swift').match(/friendPercent = ([\d.]+)[\s\S]*?friendOwner = \(guess: ([\d.]+), questions: (\d+)/) || []).slice(1).map(Number);
eq(school.classes.flatMap(c => c.work).filter(w => w.guess).map(w => [w.score / w.possible * 100, w.guess.percent, w.guess.questions]), [friend], 'the already guessed one is the one Let someone else guess plays with');

// ── The computer's side ──
const clock = path.join(tmp, 'clock.js');
fs.writeFileSync(clock, `const Real = Date, shift = Number(process.env.DEMO_NOW) - Real.now();
globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };`);
const ask = path.join(tmp, 'ask.js');
fs.writeFileSync(ask, `const { HANDLERS, gather } = require(process.argv[2] + '/17-api.js');
const out = {}, d = gather();
for (const p of ['due-soon', 'ahead', 'overdue', 'virtual', 'announcements', 'grades', 'grades/detail', 'schedule', 'calendar']) out[p] = HANDLERS['/api/' + p](d);
require('fs').writeFileSync(process.argv[3], JSON.stringify(out));`);

function computer(now) {
  const dir = path.join(tmp, `demo-${now}`);
  const env = { ...process.env, TZ, DEMO_NOW: String(now), NODE_OPTIONS: `--require ${JSON.stringify(clock)}`, CLASSDASH_SECRETS_STORE: 'file' };
  const made = cp.spawnSync(process.execPath, [path.join(__dirname, 'demo-project.js'), dir], { encoding: 'utf8', env });
  ok('the demo project is made, and its page drawn', made.status === 0 && !made.stderr.trim() && fs.existsSync(path.join(dir, 'summary.html')), made.stderr);
  const said = cp.spawnSync(process.execPath, [ask, dir, path.join(dir, 'said.json')], { cwd: dir, encoding: 'utf8', env });
  ok("the demo project's API answers", said.status === 0, said.stderr);
  return { dir, api: JSON.parse(fs.readFileSync(path.join(dir, 'said.json'), 'utf8')) };
}

// ── The phone's side ──
let phone = null;
if (cp.spawnSync('which', ['swiftc']).stdout?.toString().trim()) {
  fs.writeFileSync(path.join(tmp, 'main.swift'), `
import Foundation
let school = try SampleSchool.read(URL(fileURLWithPath: CommandLine.arguments[1]))
let now = Date(timeIntervalSince1970: Double(CommandLine.arguments[2])! / 1000)
func key(_ d: Date) -> String { let c = Calendar.current.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
func minute(_ d: Date) -> Int { Int(d.timeIntervalSince1970 / 60) }
func list(_ l: [SampleSchool.Dated]) -> [[Any]] { l.map { [$0.work.id, $0.work.title, $0.work.class, $0.work.platform, minute($0.due), $0.days, $0.undated, $0.work.closed != nil] } }
let labels = school.labels(now: now)
let out: [String: Any] = [
  "dueSoon": list(school.dueSoon(now: now)), "ahead": list(school.ahead(now: now)), "overdue": list(school.overdue(now: now)),
  "reminders": school.reminders.map { [$0.title, $0.class, $0.due.map { minute(SampleSchool.moment($0, now: now)) } as Any? ?? NSNull()] as [Any] },
  "posts": school.announcements.map { [$0.id, $0.class, $0.author, SampleSchool.postDate($0.daysAgo, now: now), $0.text, $0.fresh ?? false, ($0.attachments ?? []).map { [$0.kind, $0.title] }, ($0.scan?.steps ?? []).map { [$0.title, $0.outcome] }] as [Any] },
  "grades": school.classes.map { c in [c.name, c.percent, c.letter, c.history.map { [$0.percent, $0.letter] as [Any] },
    c.work.map { w in [w.title, w.score as Any? ?? NSNull(), w.possible, w.category, w.missing ?? false, w.late ?? false, w.stats.map { [$0.min, $0.max, $0.mean, $0.lowerQ ?? -1, $0.median ?? -1, $0.upperQ ?? -1] } ?? [], w.toGuess ?? false] as [Any] }] as [Any] },
  "schedule": [labels.today as Any? ?? NSNull(), key(school.nextSchoolDay(now: now)), labels.next, key(school.dayOff(now: now))] as [Any],
  "periods": school.classes.map { [$0.period, $0.name, $0.start, $0.end] as [Any] },
]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: out))
`);
  const bin = path.join(tmp, 'phone');
  const built = cp.spawnSync('swiftc', [path.join(IOS, 'Shared', 'SampleSchool.swift'), path.join(tmp, 'main.swift'), '-o', bin], { encoding: 'utf8' });
  ok('SampleSchool.swift compiles on its own', built.status === 0, built.stderr);
  if (built.status === 0) phone = now => {
    const r = cp.spawnSync(bin, [FILE, String(now)], { encoding: 'utf8', env: { ...process.env, TZ } });
    ok("the phone's side reads the file", r.status === 0, r.stderr);
    return JSON.parse(r.stdout);
  };
} else {
  console.log("sample-school: swiftc not found, only the computer's side is checked");
}

// ── Side by side ──
const minute = iso => (iso ? Math.floor(Date.parse(iso) / 60000) : null);
for (const [what, now, schoolDay] of [
  ['a Wednesday morning', Date.parse('2026-10-14T10:00:00-07:00'), true],
  ['the Saturday before the clocks go back', Date.parse('2026-10-31T14:30:00-07:00'), false],
]) {
  const { dir, api } = computer(now);
  const list = l => l.map(a => [a.id, a.title, a.class, a.platform, minute(a.due), a.daysUntilDue, a.noDueDate, !!a.locked && a.locked.why === 'closed']);
  const steps = p => (p.scan ? p.scan.steps.map(s => [s.title, s.outcome]) : []);
  const detail = new Map(api['grades/detail'].classes.map(c => [c.class, c]));

  // Every item of the file is on the computer's lists, whatever the phone does.
  eq([...api['due-soon'], ...api.ahead, ...api.overdue].map(a => a.id).sort(), work.filter(a => a.type !== 'Material').map(a => a.id).sort(), `${what}: every assignment is on one of the computer's lists`);
  eq(api.grades.classes.map(c => [c.class, c.guessing ? null : c.percent]), school.classes.map(c => [c.name, c.work.some(w => w.toGuess) ? null : c.percent]), `${what}: the grades list, with the class being guessed hidden`);
  eq(api.schedule.today.schoolDay, schoolDay, `${what}: school or not`);
  ok(`${what}: the worksheet is in the workspace`, fs.readdirSync(path.join(dir, 'workspace')).some(f => fs.existsSync(path.join(dir, 'workspace', f, 'ink.json'))));
  const gc = require(path.join(dir, 'services', 'q', '40-grades.js'));
  for (const c of JSON.parse(fs.readFileSync(path.join(dir, 'canvas-grades.json'), 'utf8')).classes) {
    const est = gc.estimateGrade(c);
    ok(`${what}: ${c.class}'s estimate agrees with its grade`, Math.abs(est.percent - c.percent) < 0.1, `${est.percent} / ${c.percent}`);
  }

  if (!phone) continue;
  const p = phone(now);
  eq(list(api['due-soon']), p.dueSoon, `${what}: due soon`);
  eq(list(api.ahead), p.ahead, `${what}: coming up`);
  eq(list(api.overdue), p.overdue, `${what}: missing work`);
  const byTitle = l => [...l].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  eq(byTitle(api.virtual.map(r => [r.title, r.class, minute(r.rawDue)])), byTitle(p.reminders), `${what}: reminders`);
  eq(api.announcements.map(a => [a.id, a.class, a.author, a.date, a.text, a.fresh, a.attachments.map(x => [x.kind, x.title]), steps(a)]), p.posts, `${what}: announcements`);
  eq(api.grades.classes.map(c => c.class), p.grades.map(c => c[0]), `${what}: the classes with grades, in order`);
  for (const [name, percent, letter, history, graded] of p.grades) {
    const c = detail.get(name), listed = api.grades.classes.find(x => x.class === name);
    const guessing = graded.some(w => w[7]);
    eq([!!c.guessing, listed.percent, listed.grade], [guessing, guessing ? null : percent, guessing ? null : letter], `${what}: ${name}'s grade`);
    // The phone hides the graph of a class being guessed, as the API does.
    eq(c.history.map(h => [h.percent, h.grade]), guessing ? [] : history, `${what}: ${name}'s grade history`);
    eq(c.assignments.map(w => [w.title, w.score, w.possible, w.category, w.missing, w.late, w.stats ? ['min', 'max', 'mean', 'lowerQ', 'median', 'upperQ'].map(k => w.stats[k] ?? -1) : [], !!w.guessing]),
      graded.map(w => [w[0], w[7] ? null : w[1], ...w.slice(2)]), `${what}: ${name}'s graded work`);
  }
  eq([api.schedule.today.label, api.schedule.nextSchoolDay.date, api.schedule.nextSchoolDay.label, api.calendar.upcoming.map(s => s.from).join()], p.schedule, `${what}: A/B days and the day off`);
  eq(api.schedule.nextSchoolDay.classes.map(c => [c.period, c.class, c.start, c.end]), p.periods, `${what}: periods and bell times`);
}

T.done('sample-school');
