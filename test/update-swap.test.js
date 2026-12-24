// Installing a Mac update (swapInApp in mac/16-summary.swift, compiled out of
// it like window-log.test.js does): the installed app is only replaced once the
// new one is completely there.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const swift = fs.readFileSync(path.join(T.REPO, 'mac', '16-summary.swift'), 'utf8');
const from = swift.indexOf('// BEGIN Swap in app'), to = swift.indexOf('// END Swap in app');
ok('found the code', from !== -1 && to > from);
ok('the update installs with it', /try swapInApp\(from: mountedApp, to: destination\)/.test(swift));
if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
  console.log('update-swap: needs a Mac with swiftc, skipping the compiled checks');
} else {
  const dir = T.tmpDir('update-swap-');
  fs.writeFileSync(path.join(dir, 'main.swift'), `import Foundation
${swift.slice(from, to)}
do { try swapInApp(from: CommandLine.arguments[1], to: CommandLine.arguments[2]); print("done") } catch { print("failed") }
`);
  const built = cp.spawnSync('swiftc', ['-o', path.join(dir, 'h'), path.join(dir, 'main.swift')], { encoding: 'utf8' });
  ok('it compiles on its own', built.status === 0, built.stderr);
  const swap = (a, b) => cp.spawnSync(path.join(dir, 'h'), [a, b], { encoding: 'utf8' }).stdout.trim();
  const app = (p, version) => { fs.mkdirSync(path.join(p, 'Contents'), { recursive: true }); fs.writeFileSync(path.join(p, 'Contents', 'version'), version); return p; };
  const version = p => { try { return fs.readFileSync(path.join(p, 'Contents', 'version'), 'utf8'); } catch { return null; } };
  const place = path.join(dir, 'Applications'); fs.mkdirSync(place);
  const installed = app(path.join(place, 'ClassDash.app'), 'old'), update = app(path.join(dir, 'new.app'), 'new');

  // One file that can't be read breaks the copy off, like a full disk.
  const bad = app(path.join(dir, 'bad.app'), 'bad');
  fs.writeFileSync(path.join(bad, 'Contents', 'zz-locked'), 'x'); fs.chmodSync(path.join(bad, 'Contents', 'zz-locked'), 0);
  if (process.getuid() !== 0) ok('a copy that breaks off leaves the installed app', swap(bad, installed) === 'failed' && version(installed) === 'old', version(installed));
  ok('...and nothing beside it', fs.readdirSync(place).join() === 'ClassDash.app', fs.readdirSync(place).join());
  ok('an update replaces it', swap(update, installed) === 'done' && version(installed) === 'new');
  ok('...and nothing beside it', fs.readdirSync(place).join() === 'ClassDash.app', fs.readdirSync(place).join());
  fs.renameSync(installed, installed + '.old');
  ok('cut off halfway last time: the old one is put back when the next copy fails too', swap(path.join(dir, 'none.app'), installed) === 'failed' && version(installed) === 'new');
  fs.rmSync(installed, { recursive: true });
  ok('no app there yet: installed', swap(update, installed) === 'done' && version(installed) === 'new');
}
