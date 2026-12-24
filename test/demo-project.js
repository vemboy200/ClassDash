// A ClassDash project full of made-up schoolwork, for trying things with a
// real AI app (or showing ClassDash off) without anyone's real data in it.
//
//   node test/demo-project.js <folder>
//
// The folder is made (or emptied of a previous demo) and gets this repo's
// scripts, a link to its node_modules, and made-up classes, assignments,
// announcements, grades, a schedule and a worksheet PDF in the workspace.
//
// The school is mobile/ios/Shared/sample-school.json, the one the iPhone
// app's sample data shows, so the two match in screenshots: change it there.
// Only what the phone has no place for is in here (the worksheet's pages and
// the video's transcript, both for assignments in that file). "Let other AI
// apps use ClassDash" is on, grades too, so an MCP app pointed at the
// folder's 48-mcp.js sees only this. Nothing here is a real person, class or
// school; the Canvas address is a .test one, which can't exist.
const fs = require('fs');
const path = require('path');
const REPO = path.resolve(__dirname, '..');

const target = process.argv[2];
if (!target) { console.error('Usage: node test/demo-project.js <folder>'); process.exit(1); }
const dir = path.resolve(target);
if (fs.existsSync(dir) && fs.readdirSync(dir).length && !fs.existsSync(path.join(dir, '.classdash-demo'))) {
  console.error(`${dir} isn't empty and isn't a demo project; pick another folder.`);
  process.exit(1);
}
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, '.classdash-demo'), 'Made by test/demo-project.js. Everything in here is made up.\n');

// The same files the apps ship as a project (see test/helpers.js).
fs.copyFileSync(path.join(REPO, 'package.json'), path.join(dir, 'package.json'));
for (const name of fs.readdirSync(path.join(REPO, 'src'))) {
  if (name.endsWith('.js') || name === 'settings.example.json') fs.copyFileSync(path.join(REPO, 'src', name), path.join(dir, name));
}
for (const folder of ['services', 'icons']) fs.cpSync(path.join(REPO, 'src', folder), path.join(dir, folder), { recursive: true });
fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'), 'dir');

const SCHOOL = JSON.parse(fs.readFileSync(path.join(REPO, 'mobile', 'ios', 'Shared', 'sample-school.json'), 'utf8'));
const day = 86400000, now = Date.now();
// By the calendar, not in steps of 24 hours, so a clock change in between
// doesn't move a date; the phone counts the same way (SampleSchool.swift).
const at = (days, hour = 23, minute = 59) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
const when = w => (w ? at(w.days, ...w.time.split(':').map(Number)) : null);
const write = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2));
const SITE = 'https://canvas.demo.test';

write('settings.json', {
  language: 'en', email: 'student@demo.test', canvas: SITE, canvasToken: 'demo', canvasApiEnabled: true, canvasSsoEnabled: false,
  classroomEnabled: true, edpuzzleEnabled: true, aiMcpExternal: true, aiMcpGrades: true,
  // On in the phone's sample data too: one new test is hidden until it's guessed.
  gradeGame: true,
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const classroomDue = iso => {
  if (!iso) return null;
  const d = new Date(iso);
  const h = d.getHours() % 12 || 12, ampm = d.getHours() < 12 ? 'AM' : 'PM';
  return `Due ${MONTHS[d.getMonth()]} ${d.getDate()}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
};
// Classroom shows a post's date as "Nov 18".
const shortDate = days => { const d = new Date(at(days, 12, 0)); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };

// Each platform's items as its reader saves them.
const PLATFORMS = {
  Canvas: a => ({
    platform: 'Canvas', class: a.class, id: a.id, type: 'Assignment', title: a.title,
    link: `${SITE}/courses/1/assignments/${a.id.replace('canvas-', '')}`,
    due_iso: when(a.due), due: null, posted: at(-5, 9, 0), description: a.instructions,
    ...(a.closed ? { lock: { lockAt: when(a.closed) } } : {}),
  }),
  // No platform field and a due date written the way Classroom shows it
  // ("Due Nov 21, 11:59 PM"), like the real collector.
  'Google Classroom': a => ({
    class: a.class, id: a.id, type: a.type || 'Assignment', title: a.title, link: `https://classroom.demo.test/c/${a.id}`,
    due: classroomDue(when(a.due)), posted: at(-4, 8, 30), description: a.instructions, descriptionAt: at(-1),
  }),
  Edpuzzle: a => ({
    platform: 'Edpuzzle', class: a.class, id: a.id, type: 'Assignment', title: a.title,
    link: `https://edpuzzle.demo.test/assignments/${a.id}/watch`, due_iso: when(a.due), due: null, posted: at(-3, 7, 45),
  }),
};
write('last-collection.json', SCHOOL.assignments.map(a => PLATFORMS[a.platform](a)));

const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ATTACHED = { slides: 'https://docs.demo.test/presentation/', doc: 'https://docs.demo.test/document/', pdf: 'https://drive.demo.test/file/', link: 'https://links.demo.test/' };
write('messages.json', SCHOOL.announcements.map(p => ({
  platform: 'Classroom', type: 'announcement', id: p.id, class: p.class, author: p.author, date: shortDate(-p.daysAgo),
  sortTime: now - (p.daysAgo + 0.1) * day, title: p.text.split('\n')[0].slice(0, 80), text: p.text, link: `https://classroom.demo.test/p/${p.id}`,
  attachments: (p.attachments || []).map(a => ({ kind: a.kind, title: a.title, link: ATTACHED[a.kind] + slug(a.title) })),
})));
// What the AI scan did with them. All of them known, so an AI switched on in
// the demo doesn't start by scanning old posts.
write('ai-scan.json', {
  known: SCHOOL.announcements.map(p => p.id),
  scanned: Object.fromEntries(SCHOOL.announcements.filter(p => p.scan).map(p => [p.id, {
    at: new Date(now - p.scan.hoursAgo * 3600000).toISOString(), kept: p.scan.steps.filter(s => s.outcome === 'kept').length,
    steps: p.scan.steps.map(s => ({ title: s.title, due: when(s.due), outcome: s.outcome })),
  }])),
});
// Marked new since the last check, like a real collection would.
write('new.json', { assignments: [], announcements: SCHOOL.announcements.filter(p => p.fresh).map(p => p.id) });

// Grades, all from Canvas: the only one with class statistics. The weights
// add up to about each class's own percent, so the Grades center's estimate
// agrees with it.
const graded = w => ({
  id: w.id, title: w.title, due: at(-w.daysAgo), assigned: at(-w.daysAgo - 7), possible: w.possible, score: w.score, scoreText: null,
  percent: w.score === null ? null : Math.round(w.score / w.possible * 1000) / 10, comment: w.comment || null,
  missing: !!w.missing, late: !!w.late, excused: false, link: `${SITE}/grades`, group: w.category, omitted: false, ...(w.stats ? { stats: w.stats } : {}),
});
const writeGrades = work => write('canvas-grades.json', {
  checkedAt: new Date(now - 3600000).toISOString(),
  classes: SCHOOL.classes.map(c => ({
    class: c.name, grade: c.letter, percent: c.percent, assignments: c.work.filter(work).map(graded),
    weighting: { weighted: true, groups: Object.entries(c.weights).map(([name, weight]) => ({ id: name, name, weight, dropLowest: 0, dropHighest: 0, neverDrop: [] })) },
  })),
});
// Guess my grade hides only grades that come in once it's on: read them
// without the new test first, then with it, through the app's own code.
const { gradesView } = require(path.join(dir, 'services', 'q', '40-grades.js'));
writeGrades(w => !w.toGuess);
gradesView();
writeGrades(() => true);
gradesView();
// One the student has guessed already, for Let someone else guess.
const { keyOf } = require(path.join(dir, '70-grade-game.js'));
const game = JSON.parse(fs.readFileSync(path.join(dir, 'grade-game.json'), 'utf8'));
for (const c of SCHOOL.classes) for (const w of c.work.filter(x => x.guess)) {
  const key = keyOf({ source: 'canvas', class: c.name }, { id: w.id });
  game.done[key] = { guess: w.guess.percent, off: Math.abs(w.guess.percent - w.score / w.possible * 100), questions: w.guess.questions, skipped: false, at: at(-w.daysAgo + 1) };
}
write('grade-game.json', game);

// Grade history, so the Grades center draws its graphs: each class's grade
// as it changed, ending at the grade above. Only changes are kept (see
// 45-grade-history.js).
write('grade-history.json', { series: Object.fromEntries(SCHOOL.classes.map(c => [`canvas:${c.name}`, {
  class: c.name, source: 'canvas',
  points: c.history.map(p => ({ at: new Date(now - p.daysAgo * day - 3600000).toISOString(), percent: p.percent, grade: p.letter })),
}])) });

// The school calendar and the class schedule with its bell times, saved
// through the app's own code. The day off is a mark on a made-up calendar
// PDF, always the same number of weekdays away.
const saved = (what, r) => { if (!r.ok) throw new Error(`the demo's ${what} wasn't saved: ${r.why}`); };
const calendar = require(path.join(dir, '33-school-calendar.js'));
const off = new Date(at(0, 12, 0));
for (let left = SCHOOL.noSchool.weekdaysAhead; left > 0;) { off.setDate(off.getDate() + 1); if (off.getDay() % 6) left--; }
calendar.importRead({ selected: [1], pages: [{
  page: 1, name: 'Made-up school year', months: [...new Set([calendar.dayKey(new Date(now)), calendar.dayKey(off)].map(d => d.slice(0, 7)))],
  marks: { [calendar.dayKey(off)]: ['circle'] }, legend: [{ mark: 'circle', text: SCHOOL.noSchool.label }], warnings: [],
}] }, 'Made-up school calendar.pdf');
const schedule = require(path.join(dir, '35-school-schedule.js'));
const today = new Date(now);
const extras = SCHOOL.breaks.map((b, i) => ({ id: `x${i + 1}`, kind: b.kind, name: b.name }));
saved('schedule', schedule.saveSchedule({
  type: 'ab', ab: { anchor: calendar.dayKey(calendar.isSchoolDay(today) ? today : calendar.nextSchoolDay(today)), anchorDay: SCHOOL.firstDay },
  classes: SCHOOL.classes.map(c => ({ class: c.name, period: c.period, days: 'all' })), extras,
  bells: Object.fromEntries([...SCHOOL.classes.map(c => [c.period, c]), ...SCHOOL.breaks.map((b, i) => [extras[i].id, b])]
    .map(([row, b]) => [row, { regular: { start: b.start, end: b.end } }])),
}));

// Reminders typed in by hand (and one the AI scan made), through the app's
// own code so they're stored exactly like real ones.
const reminders = require(path.join(dir, '24-virtual-assignments.js'));
for (const r of SCHOOL.reminders) {
  saved(`reminder "${r.title}"`, reminders.create({ title: r.title, class: r.class, due: when(r.due),
    ...(r.fromAnnouncement ? { from: { announcement: r.fromAnnouncement, link: `https://classroom.demo.test/p/${r.fromAnnouncement}` } } : {}) }));
}

// An Edpuzzle transcript page (the dashboard's Transcripts card isn't wired
// up yet, so this is the page on its own): transcripts/causes-of-wwi.html.
const VIDEO = SCHOOL.assignments.find(a => a.platform === 'Edpuzzle');
const vtt = ['WEBVTT', '',
  ['00:00:00.000', '00:00:06.000', 'In the summer of 1914, one assassination pulled most of Europe into a war.'],
  ['00:00:06.000', '00:00:13.500', "Today we're looking at why: the long-term causes of World War I."],
  ['00:00:13.500', '00:00:21.000', 'First, militarism. The great powers had spent years building up their armies and navies.'],
  ['00:00:21.000', '00:00:30.000', 'Second, alliances. Countries had promised to defend each other, so a fight between two could become a fight between many.'],
  ['00:00:30.000', '00:00:38.500', 'Third, imperialism: the competition for colonies, and the resources that came with them.'],
  ['00:00:38.500', '00:00:47.000', 'And fourth, nationalism. In the Balkans, many people wanted to be free of Austria-Hungary.'],
  ['00:00:47.000', '00:00:53.000', 'An easy way to remember them: MAIN. Militarism, alliances, imperialism, nationalism.'],
].map(x => Array.isArray(x) ? `${x[0]} --> ${x[1]}\n${x[2]}\n` : x).join('\n');
fs.mkdirSync(path.join(dir, 'transcripts'), { recursive: true });
require(path.join(dir, 'services', 'edpuzzle', '14-transcript-page.js')).writeTranscript({
  title: VIDEO.title, className: VIDEO.class, platform: 'Edpuzzle',
  link: `https://edpuzzle.demo.test/assignments/${VIDEO.id}/watch`, source: 'machine', duration: '0:53',
  text: vtt.split('\n').filter(l => l && !l.includes('-->') && l !== 'WEBVTT').join(' '),
  timed: vtt, questions: [22, 48],
}, path.join(dir, 'transcripts', 'causes-of-wwi.html'));

// The assignment "Reaction Rates Worksheet" says it's in the workspace.
const WORKSHEET = 'Reaction Rates Worksheet';
(async () => {
  const { PDFDocument, StandardFonts } = require(path.join(dir, 'pdf-lib.min.js'));
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page1 = pdf.addPage([612, 792]);
  const lines = [
    [bold, 18, WORKSHEET], [font, 11, 'Name: ____________________   Period: ____'], [font, 11, ''],
    [bold, 12, 'Answer each question in a full sentence.'], [font, 11, ''],
    [font, 12, '1. What does the rate of a reaction measure?'], [font, 11, ''], [font, 11, ''],
    [font, 12, '2. Why does a higher temperature speed up most reactions?'], [font, 11, ''], [font, 11, ''],
    [font, 12, '3. What has to happen for a collision to lead to a reaction?'], [font, 11, ''], [font, 11, ''],
    [font, 12, '4. Name two other ways to speed up a reaction.'], [font, 11, ''], [font, 11, ''],
    [font, 12, '5. What is activation energy?'], [font, 11, ''], [font, 11, ''],
    [font, 12, '6. How is a catalyst like a tunnel through a mountain?'],
  ];
  let y = 740;
  for (const [f, size, text] of lines) { if (text) page1.drawText(text, { x: 54, y, font: f, size }); y -= size + 10; }
  const page2 = pdf.addPage([612, 792]);
  page2.drawText('Diagram: label the energy diagram', { x: 54, y: 740, font: bold, size: 16 });
  const line = (x1, y1, x2, y2) => page2.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 2 });
  line(110, 290, 110, 600); line(110, 290, 500, 290);
  line(110, 400, 190, 400); line(190, 400, 290, 560); line(290, 560, 390, 340); line(390, 340, 490, 340);
  page2.drawText('Energy', { x: 60, y: 440, font, size: 10 });
  page2.drawText('Progress of the reaction', { x: 240, y: 270, font, size: 10 });
  page2.drawText('Word bank: reactants, products, activation energy, transition state, energy released', { x: 54, y: 200, font, size: 10 });
  const pdfFile = path.join(dir, `${WORKSHEET}.pdf`);
  fs.writeFileSync(pdfFile, await pdf.save());
  const W = require(path.join(dir, '46-workspace.js'));
  const doc = W.importPdf(pdfFile);
  fs.unlinkSync(pdfFile);
  fs.writeFileSync(path.join(W.DIR, doc.id, 'ink.json'), JSON.stringify({ version: 1, pageCount: 2, pages: { 1: [
    { id: 'd1', type: 'text', color: '#1d4ed8', size: 14, x: 70, y: 175, text: 'How fast the reactants turn into products.' },
    { id: 'd2', type: 'text', color: '#1d4ed8', size: 14, x: 70, y: 245, text: 'The particles move faster and hit harder.' },
    { id: 'd3', type: 'hl', color: '#facc15', width: 16, points: [[54, 302], [380, 302]] },
  ] } }));

  const run = require('child_process').spawnSync(process.execPath, [path.join(dir, '05-playwright-draft.js'), '--redraw'], { cwd: dir, encoding: 'utf8' });
  if (run.status !== 0) console.error('(the page wasn\'t drawn: ' + (run.stderr || run.stdout).trim().split('\n').pop() + ')');
  const { launch } = require(path.join(dir, '48-mcp.js'));
  const l = launch();
  console.log(`Demo project in ${dir}\nA transcript page: ${path.join(dir, 'transcripts', 'causes-of-wwi.html')}\nIts MCP server: ${[l.command, ...l.args].map(a => /\s/.test(a) ? JSON.stringify(a) : a).join(' ')}`);
})();
