// The file the workspace's study tools keep (81-study-store.js): processes
// changing it at once lose nothing, and a broken file is never replaced.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const proj = T.makeProject({});
process.chdir(proj);
const store = require(path.join(proj, '81-study-store.js'));
const file = path.join(proj, 'counter.json');
(async () => {
  await Promise.all(Array.from({ length: 5 }, () => new Promise(done => cp.spawn(process.execPath, ['-e',
    `const s=require('./81-study-store.js');for(let i=0;i<20;i++)s.withLock('counter.json',()=>s.write('counter.json',{n:s.read('counter.json',{n:0}).n+1}))`], { stdio: 'inherit' }).on('close', done))));
  ok('five processes at once: no change lost, no lock left', store.read(file).n === 100 && !fs.existsSync(file + '.lock'), JSON.stringify(store.read(file)));
  fs.writeFileSync(file + '.lock', '');
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(file + '.lock', old, old);
  ok('a lock left by a process that died is cleared', store.withLock(file, () => 1) === 1);
  let threw = false;
  try { store.withLock(file, () => { throw new Error('x'); }); } catch { threw = true; }
  ok('something going wrong inside lets go of the lock', threw && !fs.existsSync(file + '.lock'));
  fs.writeFileSync(file, '{broken');
  let why = '';
  try { store.read(file, {}); } catch (e) { why = e.message; }
  ok('a file that can\'t be read is an error, not an empty start', /counter\.json/.test(why));
  ok('no file yet is the fallback', store.read(path.join(proj, 'none.json'), 7) === 7);
  ok('an argument that isn\'t an object is refused', store.decode('x') === null && store.decode(Buffer.from('[1]').toString('base64url')) === null);
})();
