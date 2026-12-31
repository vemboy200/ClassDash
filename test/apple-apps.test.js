// Schoolwork in Apple's Reminders and the schedule in Apple's Calendar
// (mobile/ios/ClassDash/AppleApps.swift). What's checked is the deciding: the
// app's own AppleAppsPlan.swift, compiled here with the app's own models cut
// out of its source, against lists kept in memory (apple-apps-driver.swift).
// EventKit itself needs a phone and someone's permission.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { ok } = T;

const IOS = path.join(T.REPO, 'mobile', 'ios'), APP = path.join(IOS, 'ClassDash');
const source = name => fs.readFileSync(path.join(APP, name), 'utf8');

const plist = fs.readFileSync(path.join(IOS, 'Info.plist'), 'utf8');
for (const key of ['NSRemindersFullAccessUsageDescription', 'NSCalendarsFullAccessUsageDescription']) {
  ok(new RegExp(`<key>${key}</key>\\s*<string>[^<]{40,}</string>`).test(plist), `${key} says why (without it iOS ends the app)`);
}
ok(!/import EventKit/.test(source('AppleAppsPlan.swift')), 'the planning has no EventKit in it');
const apps = source('AppleApps.swift');
ok((apps.match(/requestFullAccessTo/g) || []).length === 2 && apps.indexOf('requestFullAccessTo') > apps.indexOf('func turnOn(') && apps.lastIndexOf('requestFullAccessTo') < apps.indexOf('func turnOff('), 'permission is only asked for in turnOn');
ok(source('LiveDay.swift').includes('AppleApps.shared.synced(s)'), 'it runs after a sync');

if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
  console.log('apple-apps: needs a Mac with swiftc, skipping the compiled checks');
  process.exit(process.exitCode || 0);
}

const cut = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  if (a === -1 || b === -1) throw new Error(`marker moved: ${from} … ${to}`);
  return text.slice(a, b);
};
const dir = T.tmpDir('apple-apps-');
const bin = path.join(dir, 'driver');
fs.writeFileSync(path.join(dir, 'models.swift'), cut(source('Live.swift'), 'import Foundation', '// MARK: - Keychain'));
fs.writeFileSync(path.join(dir, 'iso.swift'), 'import Foundation\n' + cut(source('Screens.swift'), 'enum ISO {', '/// "Synced from'));
const build = cp.spawnSync('swiftc', ['-swift-version', '6', '-parse-as-library', '-o', bin, path.join(dir, 'models.swift'), path.join(dir, 'iso.swift'),
  path.join(APP, 'CheckResults.swift'), path.join(APP, 'OfflineQueue.swift'), path.join(APP, 'AppleAppsPlan.swift'), path.join(__dirname, 'apple-apps-driver.swift')], { encoding: 'utf8' });
ok(build.status === 0, 'the planning compiles outside the app', build.stderr);
if (build.status === 0) {
  const run = cp.spawnSync(bin, [], { encoding: 'utf8' });
  for (const line of run.stdout.split('\n')) {
    if (line.startsWith('PASS') || line.startsWith('FAIL')) ok(line.startsWith('PASS'), line.slice(5));
  }
  ok(run.status === 0 && run.stdout.includes('\nEND'), 'the driver ran to the end', run.stderr);
}
