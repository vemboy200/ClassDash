// settings.json with a slip in it isn't replaced by the defaults, and a time
// limit can't be emptied into 0.
const T = require('./helpers');
const fs = require('fs'), path = require('path');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const proj = T.makeProject({ 'settings.json': { language: 'en', email: 'student@school.test', exclusions: ['Made-up PE'] } });
process.chdir(proj);
const S = require(path.join(proj, '19-settings.js')), security = require(path.join(proj, '23-api-security.js'));
const chunk = v => Buffer.from(JSON.stringify(v)).toString('base64url');

const good = fs.readFileSync('settings.json', 'utf8');
const slip = '{\n  "language": "en",\n  "email": "student@school.test",,\n  "exclusions": ["Made-up PE"]\n}';
fs.writeFileSync('settings.json', slip);
const w = S.write('navCollapsed', true);
ok('a save is refused while the file has a mistake', w.ok === false && /settings\.json has a mistake in it \(line 3\)/.test(w.why), w.why);
ok('...without quoting the file', !/student|school/.test(w.why));
const b = S.applyBatch(chunk({ quietHours: true }));
ok('...from the Settings page too', b.ok === false && /mistake/.test(b.why), JSON.stringify(b));
let threw = '';
try { S.saveSecret('apiToken', 'made-up'); } catch (e) { threw = e.message; }
ok('...and a key', /mistake/.test(threw));
security.ensureToken(); security.ensureAppKey();
ok('starting the server isn\'t stopped by it', true);
ok('nothing in it changed', fs.readFileSync('settings.json', 'utf8') === slip);

fs.writeFileSync('settings.json', good);
ok('fixed, saving works again', S.write('navCollapsed', true).ok && S.read().email === 'student@school.test' && S.read().exclusions[0] === 'Made-up PE' && S.read().navCollapsed === true);
fs.writeFileSync('settings.json', '');
ok('an empty file has nothing to lose', S.write('language', 'en').ok && S.read().language === 'en');
fs.unlinkSync('settings.json');
ok('nor does a missing one', S.write('language', 'en').ok);
if (process.platform !== 'win32') ok('only this user can read it', (fs.statSync('settings.json').mode & 0o777) === 0o600);
ok('no half-written file is left', !fs.readdirSync('.').some(f => /^settings\.json\..*tmp$/.test(f)));

for (const [key, usual] of [['passLimitMs', 300000], ['classTimeoutMs', 60000], ['emptyTimeoutMs', 8000]]) {
  S.write(key, String(usual + 1000));
  ok(`${key} emptied goes back to the usual`, S.write(key, '').value === usual && S.read()[key] === usual);
  ok('...and one too short is refused', S.write(key, '0').ok === false && S.write(key, '5').ok === false && S.read()[key] === usual);
  fs.writeFileSync('settings.json', JSON.stringify({ [key]: 0 }));
  ok('...and a 0 saved before counts as the usual', S.read()[key] === usual);
}
