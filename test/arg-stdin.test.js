// What the apps hand to 21-notifier-actions.js goes through standard input, not
// the command line, where other programs could read a password. Made-up data only.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), cp = require('child_process');
const ok = (c, m, x = '') => { console.log(c ? 'PASS' : 'FAIL', m, c ? '' : x); if (!c) process.exitCode = 1; };
const chunk = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const proj = T.makeProject({ 'settings.json': { language: 'en', email: 'student@school.test' } });
const run = (args, input) => JSON.parse(cp.spawnSync(process.execPath, ['21-notifier-actions.js', ...args], { cwd: proj, input, encoding: 'utf8' }).stdout.trim().split('\n').pop());
const saved = () => JSON.parse(fs.readFileSync(path.join(proj, 'settings.json'), 'utf8'));

ok(run(['config', '', '--arg-stdin'], chunk({ summaryHours: [7] })).ok && saved().summaryHours.join() === '7', 'read from standard input');
ok(run(['config', chunk({ summaryHours: [8] })]).ok && saved().summaryHours.join() === '8', 'as an argument still works');
const big = 'я'.repeat(300000);
const made = run(['studyCards', '', '--arg-stdin'], chunk({ op: 'addDeck', name: 'Made-up' }));
run(['studyCards', '', '--arg-stdin'], chunk({ op: 'addCards', deck: made.id, cards: [{ front: 'a', back: 'b' }], extra: big }));
ok(run(['studyCards', '', '--arg-stdin'], chunk({ op: 'list' })).decks[0].total === 1, 'a big one arrives whole');
ok(!!run(['workspaceDesk', '', '--arg-stdin'], '').desk, 'an action with nothing to send');

// Windows: the real function, against the real script.
const src = fs.readFileSync(path.join(T.REPO || path.resolve(__dirname, '..'), 'electron', 'main.js'), 'utf8');
const body = src.match(/function runAction\(action, arg\) \{[\s\S]*?\n\}\n/)[0];
let seen = null;
const spawn = (exe, args, options) => { seen = args; return cp.spawn(exe, args, options); };
const runAction = new Function('spawn', 'scriptPath', 'projectDir', 'nodeEnv', body + 'return runAction;')(spawn, (name, dir) => path.join(dir, name), proj, () => process.env);
const secret = chunk({ summaryHours: [9] });
runAction('config', secret).then(answer => {
  ok(answer.ok && saved().summaryHours.join() === '9', 'Windows app: saved', JSON.stringify(answer));
  ok(!seen.some(a => a.includes(secret)), 'Windows app: not on the command line');
  const swift = fs.readFileSync(path.join(__dirname, '..', 'mac', '16-summary.swift'), 'utf8');
  ok(!/21-notifier-actions\.js", in: projectDir\), action, arg/.test(swift) && /action, "", "--arg-stdin"\]/.test(swift), 'Mac app: not on the command line');
});
