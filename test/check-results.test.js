// What the iPhone app says about the computer's last checks
// (mobile/ios/ClassDash/CheckResults.swift), from what the computer really
// records for each kind of failure (25-check-status.js). The real file is
// compiled, so none of it is a copy that could drift.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { ok, eq } = T;

if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
  console.log('check-results: needs a Mac with swiftc, skipping');
  process.exit(0);
}
const bin = path.join(T.tmpDir('check-results-'), 'driver');
const build = cp.spawnSync('swiftc', ['-swift-version', '6', '-parse-as-library', '-o', bin,
  path.join(T.REPO, 'mobile', 'ios', 'ClassDash', 'CheckResults.swift'), path.join(__dirname, 'check-results-driver.swift')], { encoding: 'utf8' });
if (build.status !== 0) { console.log('FAIL it compiles outside the app\n' + build.stderr); process.exit(1); }
const ask = q => {
  const r = cp.spawnSync(bin, { input: JSON.stringify([q]), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout)[0];
};
const says = checks => ask({ checks }).problems;

const proj = T.makeProject({ 'settings.json': { language: 'en', email: 's@demo.test', canvas: 'https://canvas.demo.test' } });
const status = require(path.join(proj, '25-check-status.js'));
const { NO_INTERNET } = require(path.join(proj, '60-network-check.js'));
const recorded = (...all) => { fs.rmSync(status.FILE, { force: true }); for (const a of all) status.record(...a); return JSON.parse(fs.readFileSync(status.FILE, 'utf8')); };

eq(says(recorded(['classroom', true], ['canvas', true, 'read with the token', { fallback: true }])), [], 'nothing to say when everything was read, one of them the backup way');
eq(says({ classroom: { status: 'unknown', at: null, detail: null } }), [], '...or never checked');
eq(says(undefined), [], '...or the computer didn\'t say');
eq(says(recorded(['classroom', false, NO_INTERNET], ['canvas', false, NO_INTERNET])), ['Your computer had no internet at its last check.'], 'no internet, said once');
eq(says(recorded(['classroom', false, 'cookies expired'], ['canvas', true])), ['Google needs you to sign in again, on your computer.'], 'a Google sign-in that ran out');
eq(says(recorded(['classroom', true], ['canvas', false, 'HTTP 500'])), ['The last check couldn\'t read Canvas. Your computer says why.'], 'one that failed another way');
eq(says(recorded(['edpuzzle', false, 'x'], ['canvas', false, 'x'], ['classroom', false, 'x'])), ['The last check couldn\'t read Google Classroom, Canvas, and Edpuzzle. Your computer says why.'], 'several, always in the same order');
eq(says({ my_school: { status: 'problem', detail: 'x' } }), ['The last check couldn\'t read My School. Your computer says why.'], 'a custom service');

const before = { canvas: { status: 'ok', at: '2026-12-30T10:00:00.000Z' } }, after = { canvas: { status: 'problem', at: '2026-12-30T10:05:00.000Z' } };
ok('a check ended: a new time', ask({ before, checks: after }).ended === true);
ok('...the same time: not yet', ask({ before, checks: before }).ended === false);
ok('...a service checked for the first time', ask({ before: { canvas: { status: 'unknown', at: null } }, checks: after }).ended === true);
ok('...no telling without what was there before', ask({ checks: after }).ended === false);
T.done();
