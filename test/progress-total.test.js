// The check's progress bar: no total until Classroom has listed its classes,
// so a source finishing before that can't show 100% and then fall back.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const manifest = { domain: 'quick_one', name: 'Quick one', categories: ['assignments'], introduced: '3.0.0', communication_class: 'cloud_polling',
  browser_class: 'none', sign_in: ['fields'], codeowners: [], documentation: 'README.md', version: '1.0.0' };
const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'student@school.test', canvas: '', classroomEnabled: true, edpuzzleEnabled: false, browserPath: '/nonexistent/browser' },
  'custom_services/quick_one/manifest.json': manifest,
  'custom_services/quick_one/index.js': 'module.exports = { read: async () => ({ items: [{ id: "1", title: "Worksheet", type: "Assignment" }] }) };',
});
// Classroom made up: it lists its classes only once the other service is done.
const classroom = path.join(proj, 'services/classroom/index.js');
fs.renameSync(classroom, path.join(proj, 'services/classroom/real.js'));
fs.writeFileSync(classroom, `
const fs = require('fs'), path = require('path');
const ROOT = ${JSON.stringify(proj)};
const bar = () => { const r = JSON.parse(fs.readFileSync(path.join(ROOT, 'live/check-run.json'), 'utf8')); return [r.done, r.total]; };
const page = () => { const m = fs.readFileSync(path.join(ROOT, 'summary.html'), 'utf8').match(/<div class="(check-progress[^"]*)" id="check-progress"[^>]*>/); return m && m[1]; };
const note = (step, v) => fs.appendFileSync(path.join(ROOT, 'seen.jsonl'), JSON.stringify([step, v]) + '\\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports = { ...require('./real.js'), read: async bridge => {
  await sleep(1500);
  note('before', bar()); note('page', page());
  if (fs.existsSync(path.join(ROOT, 'fail'))) throw new Error('made-up failure');
  bridge.started([{ id: 'a', name: 'Made-up Biology' }, { id: 'b', name: 'Made-up History' }]);
  note('listed', bar());
  const part = (id, name) => ({ id, name, ok: true, items: [], announcements: [] });
  bridge.done(part('a', 'Made-up Biology')); note('one', bar());
  bridge.done(part('b', 'Made-up History')); note('two', bar());
  return { items: [], announcements: [], status: { ok: true, detail: null }, sources: [part('a', 'Made-up Biology'), part('b', 'Made-up History')] };
} };`);
const run = () => {
  fs.rmSync(path.join(proj, 'seen.jsonl'), { force: true });
  const r = cp.spawnSync(process.execPath, ['05-playwright-draft.js'], { cwd: proj, encoding: 'utf8', timeout: 90000, env: { ...process.env, CLASSDASH_NOTIFY_TO: path.join(proj, 'notified.jsonl') } });
  const seen = fs.existsSync(path.join(proj, 'seen.jsonl')) ? Object.fromEntries(fs.readFileSync(path.join(proj, 'seen.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))) : {};
  if (!fs.existsSync(path.join(proj, 'live/check-run.json'))) { console.log('FAIL the check never started', r.status, (r.stdout + r.stderr).slice(-1500)); process.exit(1); }
  const end = JSON.parse(fs.readFileSync(path.join(proj, 'live/check-run.json'), 'utf8'));
  return { seen, end, code: r.status, out: (r.stdout + r.stderr).slice(-500) };
};
let r = run();
ok(r.code === 0 && r.seen.two, `the check runs: ${r.code} ${r.seen.two ? '' : r.out}`);
ok(String(r.seen.before) === '0,0', `another service is done, the classes aren't listed: no total yet (${r.seen.before})`);
ok(/indeterminate/.test(r.seen.page || ''), `the page written meanwhile says so too (${r.seen.page})`);
ok(String(r.seen.listed) === '1,3', `listed: what finished meanwhile counts, out of everything (${r.seen.listed})`);
ok(String(r.seen.one) === '2,3' && String(r.seen.two) === '3,3', `then it only goes up (${r.seen.one} / ${r.seen.two})`);
fs.writeFileSync(path.join(proj, 'fail'), '');
r = run();
ok(r.code === 0 && r.end.done === 1 && r.end.total === 1, `Classroom failing before the list: the rest still counts (${r.end.done} of ${r.end.total}) ${r.code === 0 ? '' : r.out}`);
