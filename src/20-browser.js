/**
 * Installs a separate, dedicated Brave for login and collection — not the
 * browser a person actually uses every day.
 *
 * ── Why a separate browser at all ──
 *
 * This used to be plain Playwright Chromium — Google cuts off login through
 * it as a "not secure" browser. Real Chrome via channel: 'chrome' fixes
 * that, but drags along either a system install of Google Chrome, or (if
 * someone already has a different Chromium fork installed, like Arc) the
 * risk of running the automation on top of THEIR real profile.
 *
 * That's exactly what happened once: Arc doesn't respect --user-data-dir,
 * silently used the real user profile instead, and after launching with
 * Playwright's automation flags (--use-mock-keychain and so on), the real
 * cookies and extensions didn't survive the next normal Arc launch.
 * Recovery wasn't possible — there was no backup.
 *
 * Brave doesn't do this: it respects --user-data-dir like an ordinary
 * Chromium build. But rather than rely on luck with ANY browser someone
 * happens to have installed, this file installs its OWN Brave — into
 * .browser/ inside this project, not into /Applications. It doesn't open
 * as a normal app, doesn't participate in "default browser," and has
 * nothing to conflict with: only this project ever touches it.
 *
 * Real Google Chrome gives the exact same safety guarantee Arc didn't —
 * it also respects --user-data-dir correctly. So if Chrome is already on
 * the system, this skips the download entirely: there's nothing to fix
 * that isn't already fine.
 *
 * ── Why just a copy of the .app, not a real install ──
 *
 * A .app on macOS is a self-contained folder. It doesn't need to live in
 * /Applications to work. Copy it out of the .dmg — done. No Launch Services
 * registration, no Dock icon, no auto-updates.
 */

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const os = require('os');
const { execFileSync } = require('child_process');

const DIR = path.join(PROJECT_ROOT, '.browser');
const APP = path.join(DIR, 'Brave Browser.app');
const BINARY = path.join(APP, 'Contents/MacOS/Brave Browser');

// Brave's official download endpoints, different for Apple Silicon and Intel.
const URLS = {
  arm64: 'https://laptop-updates.brave.com/latest/osxarm64',
  x64: 'https://laptop-updates.brave.com/latest/osx',
};

function isInstalled() {
  return fs.existsSync(BINARY);
}

// Google Chrome, unlike Arc, respects --user-data-dir like any well-behaved
// Chromium build: launching it with this project's own profile folder never
// touches a person's real, everyday Chrome profile, cookies, or extensions.
// That's the same guarantee the bundled Brave gives — so if Chrome is
// already installed, there's nothing this needs to do at all. This is only
// about the download, not the runtime fallback: 05-playwright-draft.js
// already falls back to channel: 'chrome' on its own regardless of what
// this function reports.
const SYSTEM_CHROME = '/Applications/Google Chrome.app';

function hasSystemChrome() {
  return fs.existsSync(SYSTEM_CHROME);
}

function extractVolumeFromOutput(output) {
  // hdiutil attach prints one line per partition; only the one that
  // actually mounted has a volume path.
  const line = output.split('\n').reverse().find(l => l.includes('/Volumes/'));
  if (!line) throw new Error('could not find a mount point in hdiutil output');
  return line.split('\t').pop().trim();
}

// Linux: where Google Chrome's own package puts it (the only place
// channel: 'chrome' looks), then Brave's (the last one is Arch's brave-bin).
// Not Chromium (see the top: Google refused Playwright's), and not a snap or
// Flatpak, which is shut out of most folders.
const LINUX_CHROME = '/opt/google/chrome/chrome';
const LINUX_BRAVE = ['/usr/bin/brave-browser', '/usr/bin/brave-browser-stable', '/opt/brave.com/brave/brave', '/opt/brave-bin/brave'];

/** Brave's path on a Linux computer that has it and not Chrome, or null. */
function linuxBrave(platform = process.platform, exists = fs.existsSync) {
  if (platform !== 'linux' || exists(LINUX_CHROME)) return null;
  return LINUX_BRAVE.find(p => exists(p)) || null;
}

/** Why a browser window can't open on this Linux computer, in words for the
 *  person at its terminal, or null when nothing's known to be missing. */
function cantOpenWindow(settings, platform = process.platform, exists = fs.existsSync, env = process.env) {
  if (platform !== 'linux') return null;
  if (settings.browserPath) {
    if (!exists(path.resolve(PROJECT_ROOT, settings.browserPath))) return `There's no browser at ${settings.browserPath} (browserPath in settings.json).`;
  } else if (!exists(LINUX_CHROME) && !linuxBrave(platform, exists)) {
    return 'No browser found. Install Google Chrome or Brave from its own website (not a snap or Flatpak), or put the path of one in browserPath in settings.json.';
  }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return 'Signing in opens a browser window, and there\'s no screen here to show it on. Run this from the computer\'s own desktop, not over SSH.';
  return null;
}

/**
 * The sign-in window on Linux: the browser started the ordinary way on
 * ClassDash's profile, not through Playwright. Google turned a sign-in away
 * there in a window Playwright had opened ("This browser or app may not be
 * secure") and accepted the same person in the same Brave opened plainly
 * (2026-12-29, Debian in a container). Checks then use what it saved.
 *
 * Resolves once the window is closed; `finished()` turning true closes it.
 * --password-store=basic is what checks run with (see launchOptions): cookies
 * saved with another one couldn't be read by them.
 */
async function plainWindow(profileDir, pages, settings, { finished = () => false, spawn = require('child_process').spawn, quickly = 3000 } = {}) {
  await waitUntilClosed(profileDir).catch(() => { throw new Error('ClassDash\'s browser is in use, probably by a check. Try again in a minute.'); });
  const child = spawn(launchOptions(settings).executablePath || LINUX_CHROME, [
    `--user-data-dir=${profileDir}`, '--password-store=basic', '--no-first-run', '--no-default-browser-check', ...pages,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  child.stderr.on('data', d => { said = (said + d).slice(-20000); });
  const started = Date.now();
  // The browser itself, not the script Linux packages start it with.
  const close = () => {
    try { process.kill(Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(profileDir, 'SingletonLock')))[1]), 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  };
  let asked = false;
  const poll = setInterval(() => { if (finished()) { asked = true; close(); } }, 500);
  try {
    await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  } finally { clearInterval(poll); }
  // Nobody signs in and closes the window that fast: it never opened.
  if (!asked && Date.now() - started < quickly) {
    const why = said.split('\n').find(l => /FATAL|Missing X server|cannot open display/i.test(l));
    throw new Error(`the browser closed right away${why ? `: ${why.trim().slice(0, 300)}` : ''}`);
  }
}

function install() {
  if (process.platform === 'linux') {
    const brave = linuxBrave();
    if (fs.existsSync(LINUX_CHROME) || brave) {
      console.log(`Found ${brave ? 'Brave' : 'Google Chrome'}, nothing to download. ClassDash uses it with a profile folder of its own.`);
    } else {
      console.error(cantOpenWindow({}));
      process.exitCode = 1;
    }
    return;
  }
  if (process.platform !== 'darwin') {
    console.error('Automatic browser install only works on macOS so far.');
    process.exitCode = 1;
    return;
  }
  if (isInstalled()) {
    console.log('Brave is already installed:', APP);
    return;
  }
  if (hasSystemChrome()) {
    console.log('Found Google Chrome already installed — nothing to download.');
    console.log('This project will automatically use it with its own isolated');
    console.log('profile folder, never your everyday Chrome profile.');
    console.log(`(Run this again with --force to install Brave anyway: ${SYSTEM_CHROME} would be ignored.)`);
    if (!process.argv.includes('--force')) return;
  }
  const url = URLS[process.arch];
  if (!url) {
    console.error(`Unknown processor architecture: ${process.arch}`);
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(DIR, { recursive: true });
  const dmg = path.join(os.tmpdir(), `brave-${Date.now()}.dmg`);
  let volume;

  try {
    console.log('Downloading Brave (about 150 MB, one time only)...');
    execFileSync('curl', ['-L', '-o', dmg, url], { stdio: 'inherit' });

    console.log('Extracting...');
    const output = execFileSync('hdiutil', ['attach', dmg, '-nobrowse', '-readonly'], { encoding: 'utf8' });
    volume = extractVolumeFromOutput(output);

    // ditto, not cp -R: cp drags along Finder resource forks that later
    // make codesign --verify --strict fail.
    execFileSync('ditto', [path.join(volume, 'Brave Browser.app'), APP]);
    execFileSync('xattr', ['-cr', APP]);
    execFileSync('codesign', ['--verify', '--deep', '--strict', APP]);
  } finally {
    if (volume) { try { execFileSync('hdiutil', ['detach', volume]); } catch {} }
    try { fs.unlinkSync(dmg); } catch {}
  }

  console.log('Done:', APP);
  console.log('Nothing to set in settings.json — it gets picked up automatically.');
}

/**
 * Whether a running browser has the profile open, going by its SingletonLock.
 *
 * SingletonLock on a Mac (a link, there only while it runs); on Windows
 * the open browser holds its files, so they can't be removed anyway.
 * The link names the browser ("host-pid"); one killed mid-check leaves it
 * behind, so it only counts while that browser is still running.
 */
function lockHeld(profileDir) {
  let lock = null;
  try { lock = fs.readlinkSync(path.join(profileDir, 'SingletonLock')); } catch { return false; /* not in use */ }
  const pid = Number((/-(\d+)$/.exec(lock) || [])[1]);
  if (!pid) return true; // can't tell: treat it as running
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/**
 * Waits until no browser has the profile open, before a second one is
 * started on it in the same check. Throws if one still does after `limitMs`:
 * two browsers on one profile can damage it, sign-ins included.
 *
 * Windows has no SingletonLock. Chromium keeps a file called "lockfile" open
 * there instead, one nobody else can write to while it runs (from Chromium's
 * source, not tried on a real Windows computer).
 */
async function waitUntilClosed(profileDir, limitMs = 15000) {
  const inUse = () => {
    if (process.platform !== 'win32') return lockHeld(profileDir);
    try { fs.closeSync(fs.openSync(path.join(profileDir, 'lockfile'), 'r+')); return false; } catch (e) { return e.code !== 'ENOENT'; }
  };
  for (const start = Date.now(); inUse();) {
    if (Date.now() - start > limitMs) throw new Error('the browser from the first part of the check is still closing');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * Forgets the tabs the profile had open last time, before it's started.
 *
 * A check cut off for taking too long has its browser killed, and the
 * browser then counts the last run as a crash and brings back every tab it
 * had open the next time it starts. Run after run, those piled up: the
 * sign-in window once opened with dozens of old tabs beside the one it
 * asked for, and a headless check would load them too, unseen.
 *
 * Only the saved tabs and windows go (Sessions/, and the older Current/
 * Last Session and Tabs files). Cookies, so every sign-in, are elsewhere
 * in the profile and stay. Nothing is touched while a browser has the
 * profile open: it's in use, and it would
 * write them again anyway.
 */
function forgetOpenTabs(profileDir) {
  const fs = require('fs'), path = require('path');
  if (lockHeld(profileDir)) return false;
  const dir = path.join(profileDir, 'Default');
  let forgot = false;
  for (const name of ['Sessions', 'Current Session', 'Current Tabs', 'Last Session', 'Last Tabs']) {
    try { fs.rmSync(path.join(dir, name), { recursive: true, force: false }); forgot = true; } catch { /* not there */ }
  }
  return forgot;
}

/** What the project's browser is started with, whoever starts it: a check, the
 *  sign-in window, or the push listener (services/classroom/17-classroom-push.js). */
function launchOptions(settings) {
  return {
    ...(settings.browserPath
      ? { executablePath: path.resolve(PROJECT_ROOT, settings.browserPath) }
      : isInstalled()
      ? { executablePath: BINARY }
      : linuxBrave()
      ? { executablePath: linuxBrave() }
      : { channel: 'chrome' }),
    // The sign-ins encrypted with the real keychain, like a normal browser's.
    // Playwright starts browsers with --use-mock-keychain, which on a Mac
    // encrypts the profile's cookies with a stand-in key that isn't the
    // person's own, so a copy of browser-profile was the school sign-ins.
    // Without it the browser uses its "… Safe Storage" keychain item, with no
    // prompt (tested: the item trusts the browser that made it). The flag
    // only exists on a Mac; --password-store=basic, Linux's, stays: a server
    // with no keyring would hang on it.
    ignoreDefaultArgs: ['--use-mock-keychain'],
  };
}

module.exports = { plainWindow, linuxBrave, cantOpenWindow, isInstalled, hasSystemChrome, forgetOpenTabs, waitUntilClosed, lockHeld, launchOptions, APP, BINARY };

if (require.main === module) {
  install();
}
