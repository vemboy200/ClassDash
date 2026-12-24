// The workspace's PDFs between two computers (74-sync-worksheets.js), with two
// real servers on this one, one following the other: written on together and
// apart, removed, cut off halfway through a big one, and a master from before
// this existed. Made-up PDFs only.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process'), crypto = require('crypto');
const ok = (c, m, x = '') => { console.log(c ? 'PASS' : 'FAIL', m, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chunk = value => Buffer.from(JSON.stringify(value)).toString('base64url');

const settings = { language: 'en', email: 'student@school.test', classroomEnabled: false, canvasSsoEnabled: false };
const master = T.makeProject({ 'settings.json': settings });
const follower = T.makeProject({ 'settings.json': settings });
const servers = new Map();
process.on('exit', () => { for (const s of servers.values()) { try { s.kill('SIGKILL'); } catch {} } });

const act = (dir, action, arg = '') => JSON.parse(T.run(dir, '21-notifier-actions.js', [action, arg]).stdout.trim().split('\n').pop());
const call = (port, urlPath, { key, method = 'GET' } = {}) => new Promise(resolve => {
  const q = https.request({ host: '127.0.0.1', port, path: urlPath, method, rejectUnauthorized: false, headers: key ? { Authorization: 'Bearer ' + key } : {} }, res => {
    const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts) }));
  });
  q.on('error', e => resolve({ error: e.message }));
  q.end();
});
async function start(dir, port) {
  servers.set(dir, cp.spawn('node', ['17-api.js', '--port', String(port)], { cwd: dir, stdio: 'ignore' }));
  for (let i = 0; i < 100; i++) { if (!(await call(port, '/login')).error) return; await sleep(100); }
  throw new Error('server did not start');
}
const stop = dir => new Promise(resolve => { const s = servers.get(dir); s.once('exit', resolve); s.kill('SIGKILL'); servers.delete(dir); });
async function until(test, ms = 25000) {
  const started = Date.now();
  while (Date.now() - started < ms) { if (await test()) return true; await sleep(100); }
  return false;
}

const file = (dir, id, name) => path.join(dir, 'workspace', id, name);
const read = (...a) => { try { return fs.readFileSync(file(...a)); } catch { return null; } };
const ink = (dir, id) => { const d = read(dir, id, 'ink.json'); return d ? JSON.parse(d) : null; };
const words = (dir, id) => ((ink(dir, id) || { pages: {} }).pages[1] || []).map(i => i.text).join();
const docs = dir => act(dir, 'workspaceList').docs;
/** What the workspace page does: adds writing to what it has open, and saves it whole. */
function page(dir, id) {
  const session = crypto.randomBytes(4).toString('hex');
  const open = ink(dir, id) || { version: 1, pageCount: 1, seen: {}, pages: {} };
  return { write(text) {
    (open.pages[1] ||= []).push({ id: text, type: 'text', color: '#000', size: 12, x: 1, y: 1, text });
    open.seen ||= {};
    open.seen[session] = (open.seen[session] || 0) + 1;
    fs.writeFileSync(file(dir, id, 'ink.json'), JSON.stringify(open));
  } };
}
let pdfs = 0;
function addPdf(dir, name, bytes = 2000) {
  const from = path.join(T.tmpDir(), name + '.pdf');
  fs.writeFileSync(from, Buffer.concat([Buffer.from(`%PDF-1.4 made up ${++pdfs}\n`), crypto.randomBytes(bytes)]));
  return act(dir, 'workspaceImport', encodeURIComponent(from)).id;
}
const state = () => (act(follower, 'syncStatus').status || {}).state;

(async () => {
  // ---- which version wins, by itself ----
  const { compareInk } = require(path.join(master, '74-sync-worksheets.js'));
  const v = (hash, seen) => ({ ink: hash, seen });
  ok(compareInk(v(null, {}), v('b', { m: 1 }), undefined) === 'take', 'never written on here: the master\'s');
  ok(compareInk(v('a', { f: 2, m: 1 }), v('b', { m: 1 }), 'x') === 'send', 'here has everything the master has: sent');
  ok(compareInk(v('a', { f: 1 }), v('b', { m: 1 }), 'x') === 'both', 'each has something of its own: both');
  ok(compareInk(v('a', { f: 1 }), v('b', { m: 1 }), 'a') === 'both', 'even when only the master\'s file changed: a page left open there saved over this one\'s');
  ok(compareInk(v('a', null), v('b', { m: 1 }), 'a') === 'take' && compareInk(v('a', { f: 1 }), v('b', null), 'b') === 'send', 'writing from before the counts goes by what was last agreed on');
  ok(compareInk(v('a', null), v('b', null), undefined) === 'both', '...and with nothing agreed on, both');

  // ---- a page that's open when the file changes underneath it ----
  // Its script draws on a canvas, which jsdom hasn't got, so the part that looks
  // again is run by itself, on stand-ins for what's around it.
  {
    const html = require(path.join(master, '46-workspace.js'));
    html.writeWorkspacePage();
    const script = fs.readFileSync(html.PAGE, 'utf8');
    const part = script.slice(script.indexOf('// ── Written on somewhere else ──'), script.indexOf('// Closing the panel, or quitting'));
    let there = null;
    const box = { said: '', document: { addEventListener() {} }, fetch: async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(there)) }) };
    require('vm').runInNewContext(`let dirty = false, saving = null, editing = null, session = 's1', seen = { s1: 2, m: 1 }, ink = { 1: ['old'] };
      const docId = 'x', undoStack = [1], redoStack = [], pages = [], L = { wsSynced: 'synced', wsSyncedCopy: 'copy' };
      const newId = () => 's2', updateUndo = () => {}, drawInk = () => {}, status = text => { said = text; };
      ${part}; go = async d => { dirty = d; await lookAgain(); return JSON.stringify([ink, seen, session, undoStack.length]); };`, box);
    there = { pages: { 1: ['older'] }, seen: { m: 1 } };
    ok(await box.go(false) === '[{"1":["old"]},{"s1":2,"m":1},"s1",1]' && !box.said, 'an open page leaves a file with nothing new in it alone');
    there = { pages: { 1: ['new'] }, seen: { s1: 2, m: 2 } };
    ok(JSON.parse(await box.go(true))[0][1][0] === 'old', 'nor takes anything in while it has something to save');
    ok(await box.go(false) === '[{"1":["new"]},{"s1":2,"m":2},"s2",0]' && box.said === 'synced', 'then it shows the other computer\'s writing');
  }

  const port = 21300 + Math.floor(Math.random() * 300);
  const sheet = addPdf(master, 'Worksheet');
  page(master, sheet).write('from-master');
  const own = addPdf(follower, 'Mine');
  await start(master, port);
  await start(follower, port + 1);
  const made = act(master, 'pairCode');
  let r = act(follower, 'syncPair', chunk({ url: `127.0.0.1:${port}`, code: made.code }));
  ok(r.ok, 'paired', JSON.stringify(r).slice(0, 200));
  act(follower, 'syncFollow');

  // ---- together ----
  ok(await until(() => read(follower, sheet, 'source.pdf')), 'the master\'s PDF arrives');
  ok(read(follower, sheet, 'source.pdf').equals(read(master, sheet, 'source.pdf')) && words(follower, sheet) === 'from-master', '...whole, with its writing');
  ok(await until(() => read(master, own, 'source.pdf')), 'and this computer\'s goes to the master');
  ok(docs(master).some(d => d.id === own && d.title === 'Mine'), '...under its name');
  const open = page(follower, sheet);
  open.write('added-here');
  ok(await until(() => words(master, sheet) === 'from-master,added-here'), 'writing here gets to the master');
  page(master, sheet).write('and-there');
  ok(await until(() => words(follower, sheet) === 'from-master,added-here,and-there'), 'and writing there gets here');

  // ---- a page left open here with the old writing in it, saving over the new ----
  open.write('stale-page');
  ok(await until(() => docs(master).length === 3), 'a page that never saw the master\'s writing makes a copy...', JSON.stringify(docs(master)));
  ok(await until(() => words(follower, sheet) === 'from-master,added-here,and-there'), '...and the master\'s is still what the worksheet has');
  ok(words(master, sheet) === 'from-master,added-here,and-there', '...on both');
  const name = require(path.join(master, '36-api-discovery.js')).computerName();
  let copy = docs(master).find(d => d.title === `Worksheet (from ${name})`);
  ok(copy && words(master, copy.id) === 'from-master,added-here,stale-page', '...the copy says where it\'s from, with this computer\'s writing', JSON.stringify(docs(master)));

  // ---- who may ask ----
  const key = JSON.parse(fs.readFileSync(path.join(follower, 'sync.json'))).master.key;
  const listed = JSON.parse((await call(port, '/api/sync/worksheets', { key })).body);
  ok(Object.keys(listed.docs).length === 3, 'a follower can list them');
  ok((await call(port, '/api/sync/worksheets')).status === 401, 'nobody without a key');
  ok((await call(port, '/api/sync/worksheets', { key: T.apiKey(master) })).status === 403, 'nor another key: only a computer following it');
  ok((await call(port, `/api/sync/worksheets/pdf?doc=..%2F..%2Fsettings`, { key })).status === 400, 'only a PDF\'s id gets anything');

  // ---- apart ----
  const one = addPdf(master, 'Only one side'), gone = addPdf(master, 'Removed there'), kept = addPdf(master, 'Removed there but written on here'), mineGone = addPdf(master, 'Removed here');
  ok(await until(() => [one, gone, kept, mineGone].every(id => read(follower, id, 'source.pdf'))), 'four more arrive');
  // Copied isn't noted yet at that very moment.
  await sleep(1500);
  await stop(master);
  ok(await until(() => state() === 'cutOff'), 'cut off');
  page(master, sheet).write('master-apart');
  page(follower, sheet).write('follower-apart');
  page(follower, one).write('one-side');
  act(master, 'workspaceRemove', gone);
  act(master, 'workspaceRemove', kept);
  page(follower, kept).write('precious');
  act(follower, 'workspaceRemove', mineGone);
  const big = addPdf(follower, 'Big one', 30 * 1024 * 1024);
  await start(master, port);

  ok(await until(() => docs(master).filter(d => d.title.startsWith('Worksheet (from')).length === 2, 40000), 'written on both while apart: a second copy', JSON.stringify(docs(master)));
  copy = docs(master).find(d => d.title === `Worksheet (from ${name} 2)`);
  ok(copy && /follower-apart$/.test(words(master, copy.id)) && !/master-apart/.test(words(master, copy.id)), '...with this computer\'s version', JSON.stringify(docs(master)));
  ok(await until(() => /master-apart$/.test(words(follower, sheet))) && /master-apart$/.test(words(master, sheet)) && !/follower-apart/.test(words(master, sheet)), '...and the worksheet itself is the master\'s, on both');
  ok(await until(() => words(master, one) === 'one-side'), 'written on only here: it just goes across');
  ok(!docs(master).some(d => d.title.startsWith('Only one side (')), '...without a copy');
  ok(await until(() => !read(follower, gone, 'meta.json')), 'removed there, untouched here: removed here');
  ok(await until(() => words(master, kept) === 'precious'), 'removed there but written on here: it comes back there');
  ok(await until(() => !read(master, mineGone, 'meta.json')), 'removed here: removed there');

  // ---- a big one, cut off halfway ----
  const partOf = dir => { try { return fs.readdirSync(path.join(dir, 'workspace', '.sync')).filter(n => n.endsWith('.part')).map(n => fs.statSync(path.join(dir, 'workspace', '.sync', n)).size)[0] || 0; } catch { return 0; } };
  ok(await until(() => read(master, big, 'source.pdf')), 'the big PDF gets there');
  await stop(follower);
  await stop(master);
  // Half of another, as a connection lost partway leaves it: what's there is
  // marked, so the finished file shows it was gone on from, not started over.
  const huge = addPdf(master, 'Huge', 12 * 1024 * 1024);
  const whole = read(master, huge, 'source.pdf'), half = 5 * 1024 * 1024 + 17;
  const hash = crypto.createHash('sha256').update(whole).digest('hex');
  const part = path.join(follower, 'workspace', '.sync', `${hash}.part`);
  fs.writeFileSync(part, whole.subarray(0, half));
  const inode = fs.statSync(part).ino;
  await start(master, port);
  await start(follower, port + 1);
  ok(await until(() => read(follower, huge, 'meta.json')), 'one half here is finished');
  ok(read(follower, huge, 'source.pdf').equals(whole) && fs.statSync(file(follower, huge, 'source.pdf')).ino === inode, '...from where it stopped, whole');
  ok(partOf(follower) === 0, 'and nothing half done is left');

  // The other way, really cut off: the master killed with part of it there.
  const up = addPdf(follower, 'Up', 60 * 1024 * 1024);
  let at = 0;
  ok(await until(() => (at = partOf(master)) > 0), 'a big one starts going to the master');
  await stop(master);
  at = partOf(master);
  ok(!read(master, up, 'meta.json'), 'cut off partway, it isn\'t listed there', String(at));
  await start(master, port);
  ok(await until(() => read(master, up, 'meta.json'), 60000), 'and it\'s finished once connected again');
  ok(read(master, up, 'source.pdf').equals(read(follower, up, 'source.pdf')), '...whole');

  // ---- a master from before worksheets were copied ----
  await stop(master);
  await until(() => state() === 'cutOff');
  const script = path.join(master, '58-sync.js');
  const now58 = fs.readFileSync(script, 'utf8'), now17 = fs.readFileSync(path.join(master, '17-api.js'), 'utf8');
  fs.writeFileSync(script, now58.replace('return { version, files, settings, collectedWith, worksheets };', 'return { version, files, settings, collectedWith };'));
  fs.writeFileSync(path.join(master, '17-api.js'), now17.replace("urlPath === worksheets.ROUTE || urlPath.startsWith(worksheets.ROUTE + '/')", 'false'));
  page(follower, one).write('for-an-old-master');
  await start(master, port);
  ok(await until(() => state() === 'synced'), 'an older master still syncs');
  fs.writeFileSync(path.join(master, 'скрытые.txt'), 'made-up-1\n');
  ok(await until(() => { try { return fs.readFileSync(path.join(follower, 'скрытые.txt'), 'utf8').includes('made-up-1'); } catch { return false; } }), '...the rest of the data');
  ok(words(follower, one) === 'one-side,for-an-old-master' && docs(follower).length === docs(master).length, '...and leaves the worksheets on each computer alone');
  await stop(master);
  fs.writeFileSync(script, now58); fs.writeFileSync(path.join(master, '17-api.js'), now17);
  await start(master, port);
  ok(await until(() => words(master, one) === 'one-side,for-an-old-master', 40000), 'once it\'s updated, they go across');

  // ---- someone else's account ----
  const { mayMix } = require(path.join(follower, '74-sync-worksheets.js'));
  const sync = require(path.join(follower, '58-sync.js'));
  const theirs = sync.accountKey({ email: 'student@school.test' });
  ok(mayMix({ account: theirs }), 'the same account: they mix');
  fs.writeFileSync(path.join(follower, 'before-sync', 'settings.json'), JSON.stringify({ email: 'someone-else@school.test' }));
  ok(!mayMix({ account: theirs }), 'following a different account on purpose: this computer\'s PDFs stay on it');
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
