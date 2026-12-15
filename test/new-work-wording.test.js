// What a phone's notification calls new classwork: materials aren't assignments.
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const proj = T.makeProject({ 'settings.json': { language: 'en', email: 'student@school.test' } }); process.chdir(proj);
const { newWorkWording } = require(path.join(proj, '05-playwright-draft.js'));
const { t } = require(path.join(proj, '18-language.js'));
const say = (types, cls) => t(newWorkWording(types.map(type => ({ type }))), types.length, cls);
const is = (got, want) => ok(want, got === want, got);

is(say(['Material'], 'Bio'), 'New material from Bio');
is(say(['Material', 'Material'], ''), '2 new materials');
is(say(['Assignment'], 'Bio'), 'New assignment from Bio');
is(say(['Assignment', 'Quiz assignment'], 'Bio'), '2 new assignments from Bio');
is(say(['Question'], ''), 'New assignment');
is(say(['Assignment', 'Material', 'Material'], 'Bio'), '3 new items from Bio');

fs.writeFileSync('settings.json', JSON.stringify({ language: 'ru', email: 'student@school.test' }));
for (const key of Object.keys(require.cache)) if (key.startsWith(proj)) delete require.cache[key];
const ru = require(path.join(proj, '18-language.js')).t;
ok('Russian has both too', ru('pushNewMaterial', 2, 'Био') === '2 новых материала: Био' && ru('pushNewItems', 3, '') === '3 новых', `${ru('pushNewMaterial', 2, 'Био')} / ${ru('pushNewItems', 3, '')}`);
process.exit(process.exitCode || 0);
