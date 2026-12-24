// Drawing the page doesn't open the secrets store (16-secrets.js). On
// Windows each open starts PowerShell to decrypt, most of a second, and the
// server redraws in a new process after nearly every tap, sometimes waiting
// for it. settings.json's savedSecrets says which keys are saved.
const T = require('./helpers');
const fs = require('fs'), cp = require('child_process'), path = require('path');
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };

const proj = T.makeProject({ 'settings.json': { language: 'en', canvasEnabled: true, savedSecrets: { canvasToken: 'fp1', apiToken: 'fp2' } } });
const counter = path.join(proj, 'count-loads.js');
fs.writeFileSync(counter, `
const s = require(${JSON.stringify(path.join(proj, '16-secrets.js'))});
let n = 0;
s._setStore({ kind: 'count', load() { n++; return { canvasToken: 'c', apiToken: 'a' }; }, save() {} });
process.on('exit', () => require('fs').writeFileSync(${JSON.stringify(path.join(proj, 'loads.txt'))}, String(n)));
`);
cp.execFileSync(process.execPath, ['-r', counter, '05-playwright-draft.js', '--redraw'], { cwd: proj, stdio: 'ignore', env: { ...process.env, CLASSDASH_SECRETS_STORE: 'file' } });
ok(fs.readFileSync(path.join(proj, 'loads.txt'), 'utf8') === '0', 'a redraw never opens the secrets store');
const page = fs.readFileSync(path.join(proj, 'summary.html'), 'utf8');
ok(/data-key="canvasToken"[^>]*data-saved-key="1"/.test(page), 'the Canvas key still shows as saved');
ok(!/id="api-token-field"[^>]*\n?[^>]*Not generated/i.test(page), 'and so does the Home API key');

// A key not listed in savedSecrets is read as not there; reading a listed
// one still opens the store, once.
const settings = require(path.join(proj, '19-settings.js'));
const secrets = require(path.join(proj, '16-secrets.js'));
let n = 0;
secrets._setStore({ kind: 'count', load() { n++; return { canvasToken: 'c' }; }, save() {} });
process.chdir(proj);
const s = settings.read();
ok(s.aiOpenaiKey === '' && n === 0, 'an unlisted key is empty without asking the store');
ok(s.canvasToken === 'c' && s.canvasToken === 'c' && n === 1, 'a listed key comes from the store, read once');
s.canvasToken = 'typed';
ok(s.canvasToken === 'typed', 'and can still be set like any setting');

// Nor does anything load Playwright (7 MB of code) until a browser opens: the
// server and every redraw start from the same script.
const loaded = cp.execFileSync(process.execPath, ['-e', "require('./05-playwright-draft.js'); console.log(Object.keys(require.cache).filter(f => /playwright(-core)?[\\\\/]/.test(f)).length)"], { cwd: proj, encoding: 'utf8' });
ok(loaded.trim().split(/\s/).pop() === '0', 'loading the main script doesn\'t load Playwright');
