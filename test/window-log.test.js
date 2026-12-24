// What may be written to the logs: the Mac app's window-log.txt and the
// notifier's notifier-log.txt. Until 3.1.2 the Mac app logged the payload of
// every action that wasn't on a short list, and saving the Q password wasn't on
// it. Now an action's payload is logged only when the action is on a list, and a
// log an older version wrote is cleaned when the app starts.
//
// The Swift half compiles the real code out of mac/16-summary.swift, the way
// script-path-swift.test.js does. Every value here is made up.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
let failed = false;
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) failed = true; };
// Not process.exitCode here: an unknown action sets that itself.
process.on('exit', () => { process.exitCode = failed ? 1 : 0; });
const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');

const swift = fs.readFileSync(path.join(T.REPO, 'mac', '16-summary.swift'), 'utf8');
const actions = fs.readFileSync(path.join(T.REPO, 'src', '21-notifier-actions.js'), 'utf8');
const names = text => [...text.matchAll(/["']([A-Za-z]+)["']/g)].map(m => m[1]).sort();
const inSwift = names(/let LOGGED_WITH_ARG: Set<String> = \[([\s\S]*?)\]/.exec(swift)[1]);
const inNode = names(/const LOGGED_WITH_ARG = new Set\(\[([\s\S]*?)\]\)/.exec(actions)[1]);
ok('the Mac app and the notifier have the same list', inSwift.join() === inNode.join(), `${inSwift}\n${inNode}`);

// Named here too, so putting one of these on the list has to be a decision in
// two places: a password, a token, an address, or something a person wrote.
const PRIVATE = ['saveGradesPassword', 'config', 'gradesAsk', 'workspaceAsk', 'setCalendarIcs', 'syncPair', 'syncFollow', 'syncSetRemote',
  'aiPick', 'virtualCreate', 'virtualEdit', 'saveCalendar', 'saveSchedule', 'workspaceDeskSave', 'workspaceImport', 'importCalendarPdf', 'wsSave', 'wsExport', 'aiScan'];
for (const a of PRIVATE) ok(`${a} isn't on it`, !inSwift.includes(a) && !inNode.includes(a));

// Nothing writes an action's argument except through the list.
ok('the Mac app logs an argument only through actionForLog()', !swift.split('\n').some(l => /logWindow\(/.test(l) && /\\\((arg|raw|body)\)/.test(l)));

(async () => {
  // ── the notifier's log, on every system ──
  const proj = T.makeProject({ 'settings.json': { language: 'en' } });
  const notifier = require(path.join(proj, '21-notifier-actions.js'));
  const log = () => fs.readFileSync(path.join(proj, 'notifier-log.txt'), 'utf8');
  const feed = encodeURIComponent('http://127.0.0.1:9/made-up-private-feed.ics');
  const reminder = b64({ title: 'Made-up private reminder' });
  await notifier.main('setCalendarIcs', feed);
  await notifier.main('virtualCreate', reminder);
  await notifier.main('someFutureAction', 'made-up-future-secret');
  ok('the notifier logs that they ran, not with what', /setCalendarIcs \(payload not logged\)/.test(log()) && /virtualCreate \(payload not logged\)/.test(log()) && !log().includes(feed) && !log().includes('made-up-private-feed') && !log().includes(reminder));
  ok('...nor an action nobody put on the list', /someFutureAction \(payload not logged\)/.test(log()) && !log().includes('made-up-future-secret'));
  await notifier.main('hide', 'canvas-123');
  ok('an id still is logged', /  hide canvas-123\n/.test(log()));

  // JSON's own error quotes what it couldn't read.
  const broken = Buffer.from('made-up-pass').toString('base64url');
  const refused = await notifier.main('saveGradesPassword', broken);
  const unsaved = await notifier.main('config', broken);
  ok('a password or settings that didn\'t arrive whole aren\'t quoted in the error', !refused.ok && !unsaved.ok && !/made-up/.test(JSON.stringify([refused, unsaved])) && !/made-up/.test(log()), JSON.stringify([refused, unsaved]));
  let ran = 0;
  const store = require(path.join(proj, 'services', 'q', '40-grades.js')).keychainStore(() => { ran++; });
  let why = '';
  try { store.set('made-up-long-'.repeat(400)); } catch (e) { why = e.message; }
  ok('a password too long for the keychain command never reaches it', ran === 0 && why === 'the password is too long', why);

  // ── the Mac app's ──
  // GitHub's Linux machines have swiftc too, but not the Mac-only autoreleasepool.
  if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
    console.log('window-log: needs a Mac with swiftc, skipping the compiled checks');
    return;
  }
  const from = swift.indexOf('// BEGIN Window log'), to = swift.indexOf('// END Window log');
  ok('found the window log code', from !== -1 && to > from);
  const dir = T.tmpDir('window-log-');
  fs.writeFileSync(path.join(dir, 'main.swift'), `import Foundation
let args = CommandLine.arguments
var projectDir = args[2]
${swift.slice(from, to)}
switch args[1] {
case "log": for a in args.dropFirst(3) { logWindow("bridge: " + actionForLog(a, "made-up-secret")) }
case "clean":
    var done = args.count > 3
    cleanWindowLogOnce(projectDir, isDone: { done }, setDone: { done = true })
    print(done)
case "race":
    let group = DispatchGroup()
    DispatchQueue.global().async(group: group) { for i in 0..<3000 { logWindow("during \\(i)") } }
    for _ in 0..<20 { _ = try? cleanWindowLog(projectDir + "/window-log.txt") }
    group.wait()
default: break
}
`);
  const built = cp.spawnSync('swiftc', ['-O', '-o', path.join(dir, 'h'), path.join(dir, 'main.swift')], { encoding: 'utf8' });
  ok('it compiles on its own', built.status === 0, built.stderr);
  if (built.status !== 0) return;
  const run = (...args) => cp.spawnSync(path.join(dir, 'h'), args, { encoding: 'utf8' });
  const project = (text, mode) => {
    const p = T.tmpDir('window-log-project-');
    if (text !== undefined) { fs.writeFileSync(path.join(p, 'window-log.txt'), text); fs.chmodSync(path.join(p, 'window-log.txt'), mode); }
    return p;
  };
  const read = p => fs.readFileSync(path.join(p, 'window-log.txt'));
  const modeOf = p => fs.statSync(path.join(p, 'window-log.txt')).mode & 0o777;

  const fresh = project();
  run('log', fresh, ...PRIVATE, 'gradeGame', 'hide');
  const lines = read(fresh).toString().trim().split('\n');
  ok('no private action is logged with its payload', PRIVATE.every((a, i) => lines[i].endsWith(`Z  bridge: ${a} (payload not logged)`)), lines.join('\n'));
  ok('an id is', lines.length === PRIVATE.length + 2 && lines.at(-1).endsWith('bridge: hide made-up-secret'), lines.at(-1));
  ok('a new log is readable by its owner only', modeOf(fresh) === 0o600, modeOf(fresh).toString(8));

  // An old log: what's private goes, everything else stays byte for byte, a
  // line that isn't valid text and one with no end included.
  const at = '2026-10-10T08:00:00Z  ';
  const secret = b64('made-up-pass-1'), question = b64({ question: 'made-up question' });
  const make = (pass, ask, url, last) => Buffer.concat([
    `${at}bridge: hide canvas-1\n${at}bridge: saveGradesPassword${pass}\n`,
    `${at}  bridge action 'check' FAILED: Error: made-up\n    at made/up.js:1\n\n`,
    `${at}bridge: check \n${at}bridge: config (payload not logged)\n${at}bridge: gradesAsk${ask}\n`,
    `${at}bridge: message with an unexpected shape, ignored\n`,
    `${at}bridge: liveDebug {"run":null}\n${at}navigation: https type=0\n`,
    Buffer.from([0xff, 0xfe, 0x20, 0x0d, 0x0a]),
    `${at}napominalka:// (browser-tab fallback): setCalendarIcs${url}\n${at}napominalka:// (browser-tab fallback): hide canvas-2\n`,
    `${at}bridge: saveGradesPassword${last}`,
  ].map(x => Buffer.from(x)));
  const before = make(' ' + secret, ' ' + question, ' ' + feed, ' ' + secret);
  const gone = ' (payload removed)';
  const after = make(gone, gone, gone, gone + '\n');
  const old = project(before, 0o644);
  ok('cleaning says it\'s done', run('clean', old).stdout.trim() === 'true');
  const now = read(old);
  ok('the payloads are gone and every other byte is the same', now.subarray(0, after.length).equals(after), now.toString());
  ok('...and it\'s private now, with nothing left beside it', modeOf(old) === 0o600 && fs.readdirSync(old).join() === 'window-log.txt', fs.readdirSync(old).join());
  run('clean', old);
  ok('a second time changes nothing', read(old).equals(now));

  const already = project(before, 0o644);
  run('clean', already, 'done');
  ok('once done, the log isn\'t gone through again', read(already).equals(before));

  const harmless = project(`${at}bridge: hide canvas-1\n`, 0o644);
  run('clean', harmless);
  ok('a log with nothing private is only made private', read(harmless).toString() === `${at}bridge: hide canvas-1\n` && modeOf(harmless) === 0o600);
  const none = project();
  ok('no log at all is fine, and none is made', run('clean', none).status === 0 && fs.readdirSync(none).length === 0);

  // Bigger than the pieces it's read in, with one line longer than a piece.
  const row = `${at}bridge: hide canvas-1\n${at}bridge: gradesAsk ${question}\n`;
  const long = `${at}bridge: workspaceAsk ${'QUJD'.repeat(400000)}\n`;
  const big = project(row.repeat(20000) + long + row, 0o644);
  run('clean', big);
  const want = `${at}bridge: hide canvas-1\n${at}bridge: gradesAsk (payload removed)\n`;
  ok('a big log is cleaned whole', read(big).toString().startsWith(want.repeat(20000) + `${at}bridge: workspaceAsk (payload removed)\n` + want));

  // The folder can't be written to: the log stays as it was, the app goes on,
  // and it isn't called done.
  if (process.getuid && process.getuid() !== 0) {
    const stuck = project(before + '\n', 0o644);
    const was = read(stuck);
    fs.chmodSync(stuck, 0o500);
    const r = run('clean', stuck);
    fs.chmodSync(stuck, 0o700);
    ok('a clean that can\'t work leaves the log alone and is tried again', r.status === 0 && r.stdout.trim() === 'false' && read(stuck).subarray(0, was.length).equals(was) && /trying again at the next launch/.test(read(stuck).toString()), r.stdout + r.stderr);
  }

  // Lines written while it's being cleaned, over and over: none lost, in order.
  const busy = project(row.repeat(3000), 0o644);
  run('race', busy);
  const got = [...read(busy).toString().matchAll(/  during (\d+)\n/g)].map(m => +m[1]);
  ok('no line written meanwhile is lost', got.length === 3000 && got.every((n, i) => n === i), got.length);
  ok('...and the old ones are clean', !read(busy).includes(question));
})().catch(e => ok('the test ran to its end', false, e.stack));
