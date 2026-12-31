// The iPhone app's offline queue (mobile/ios/ClassDash/OfflineQueue.swift)
// against a real, throwaway ClassDash server: offline and back, the app closed
// in between, a lost answer, an item gone or changed, a refusal. The queue is
// the app's own file; the models, the HTTP client and the date reading are cut
// out of the app's source, so none of it is a copy that could drift.
const T = require('./helpers');
const fs = require('fs'), path = require('path'), cp = require('child_process'), https = require('https'), net = require('net');
const { X509Certificate } = require('crypto');
const { ok, eq } = T;

if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
  console.log('offline-queue: needs a Mac with swiftc, skipping');
  process.exit(0);
}

const APP = path.join(T.REPO, 'mobile', 'ios', 'ClassDash');
const source = name => fs.readFileSync(path.join(APP, name), 'utf8');
const cut = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  if (a === -1 || b === -1) throw new Error(`marker moved: ${from} … ${to}`);
  return text.slice(a, b);
};
const dir = T.tmpDir('offline-queue-');
const bin = path.join(dir, 'driver');
fs.writeFileSync(path.join(dir, 'models.swift'), cut(source('Live.swift'), 'import Foundation', '// MARK: - Keychain'));
fs.writeFileSync(path.join(dir, 'iso.swift'), 'import Foundation\n' + cut(source('Screens.swift'), 'enum ISO {', '/// "Synced from'));
const build = cp.spawnSync('swiftc', ['-swift-version', '6', '-parse-as-library', '-o', bin, path.join(dir, 'models.swift'), path.join(dir, 'iso.swift'),
  path.join(APP, 'CheckResults.swift'), path.join(APP, 'OfflineQueue.swift'), path.join(__dirname, 'offline-queue-driver.swift')], { encoding: 'utf8' });
if (build.status !== 0) { console.log('FAIL the queue compiles outside the app\n' + build.stderr); process.exit(1); }

const days = n => new Date(Date.now() + n * 864e5).toISOString();
const work = (id, due, extra = {}) => ({ platform: 'Canvas', class: 'Made-up Art', id, type: 'Assignment', title: 'Made-up ' + id, link: 'https://canvas.example.test/' + id, due_iso: due, due: null, posted: null, ...extra });
const ITEMS = [work('late1', days(-2)), work('late2', days(-3)), work('late3', days(-1)), work('soon1', days(2)), work('soon2', days(3)), work('undated', null)];
const proj = T.makeProject({
  'settings.json': { language: 'en', classroomEnabled: false, canvasSsoEnabled: false },
  'last-collection.json': ITEMS,
});
const json = name => { try { return JSON.parse(fs.readFileSync(path.join(proj, name), 'utf8')); } catch { return []; } };
const text = name => { try { return fs.readFileSync(path.join(proj, name), 'utf8'); } catch { return ''; } };
const onComputer = title => json('virtual-assignments.json').filter(v => v.title === title);
const collect = items => fs.writeFileSync(path.join(proj, 'last-collection.json'), JSON.stringify(items));

let server, port;
const children = new Set();
process.on('exit', () => { for (const c of children) { try { c.kill('SIGKILL'); } catch {} } });
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const answers = () => new Promise(r => https.get({ host: '127.0.0.1', port, path: '/login', rejectUnauthorized: false }, res => { res.resume(); r(true); }).on('error', () => r(false)));
async function online() {
  server = cp.spawn(process.execPath, ['17-api.js', '--port', String(port)], { cwd: proj, stdio: 'ignore' });
  children.add(server);
  for (let i = 0; i < 150; i++) { if (await answers()) return; await T.sleep(100); }
  throw new Error('the test server did not start');
}
const offline = () => new Promise(r => { children.delete(server); server.once('exit', r); server.kill('SIGKILL'); });

let app, buffered, asked;
const queueFile = path.join(dir, 'phone', 'waiting-changes.json');
function openApp() {
  const print = new X509Certificate(fs.readFileSync(path.join(proj, 'api-cert.pem'))).fingerprint256;
  app = cp.spawn(bin, [queueFile, `https://127.0.0.1:${port}`, T.apiKey(proj), print], { stdio: ['pipe', 'pipe', 'inherit'] });
  children.add(app);
  buffered = ''; asked = [];
  app.stdout.on('data', d => {
    buffered += d;
    for (let i; (i = buffered.indexOf('\n')) !== -1; buffered = buffered.slice(i + 1)) asked.shift()(JSON.parse(buffered.slice(0, i)));
  });
}
const tell = c => new Promise(r => { asked.push(r); app.stdin.write(JSON.stringify(c) + '\n'); });
const closeApp = () => new Promise(r => { children.delete(app); app.once('exit', r); app.kill('SIGKILL'); });
const act = (p, body, extra = {}) => tell({ do: 'act', path: p, body, ...extra });
const sync = (extra = {}) => tell({ do: 'sync', ...extra });
const ids = list => list.map(x => x.id);
const named = (s, title) => s.reminders.filter(r => r.title === title);

(async () => {
  port = await freePort();
  await online();
  openApp();
  let s = await sync();
  eq(s.error, null, 'reads the lists');
  ok('has the made-up work', ids(s.overdue).length === 3 && ids(s.dueSoon).includes('undated'), JSON.stringify(s));

  // ── With the computer there ──
  s = await act('/api/hide', { id: 'late1' });
  ok('online: sent right away, nothing left', s.changes === 0 && text('скрытые.txt').includes('late1'), JSON.stringify(s));
  ok('...and shown before any sync', s.overdue.find(x => x.id === 'late1').tags.includes('hidden'));
  s = await act('/api/check', {});
  eq(s.error, 'cannot wait', 'a check never goes in the queue');
  s = await act('/api/virtual/done', { id: 'v-0000000000000000' });
  ok('a refusal is said at once, not queued or listed as dropped', /isn't on your computer/.test(s.error) && s.changes === 0 && s.dropped.length === 0, JSON.stringify(s));
  s = await act('/api/delete', { id: 'late2' });
  ok('...with the computer\'s own words', /Only closed work/.test(s.error), s.error);
  ok('...and the row stays', ids(s.overdue).includes('late2'));

  // A sync asked for before a change went out arrives after it.
  await tell({ do: 'remember' });
  await act('/api/hide', { id: 'late3' });
  s = await tell({ do: 'stale' });
  ok('a sync older than the change doesn\'t undo it on screen', s.overdue.find(x => x.id === 'late3').tags.includes('hidden'));

  // Settled in this order: the made reminder is what later parts change.
  await act('/api/virtual/create', { title: 'Made-up from computer', class: 'Made-up Art', due: null });
  await act('/api/virtual/create', { title: 'Made-up will vanish', class: null, due: null });
  await act('/api/virtual/create', { title: 'Made-up will change', class: null, due: null });
  s = await sync();
  const id = title => named(s, title)[0].id;
  const kept = id('Made-up from computer'), vanish = id('Made-up will vanish'), change = id('Made-up will change');

  // ── No signal ──
  await offline();
  s = await act('/api/virtual/create', { title: 'Made-up new', class: null, due: '2030-01-02T21:00:00Z' });
  eq(s.waiting, ['New reminder: Made-up new'], 'offline: a new reminder waits');
  const temp = id('Made-up new');
  ok('...under a made-up id, marked pending', temp.startsWith('local-') && named(s, 'Made-up new')[0].pending);
  await act('/api/virtual/edit', { id: temp, title: 'Made-up new, edited', class: 'Made-up Art', due: '2030-01-03T21:00:00Z' });
  await act('/api/unhide', { id: 'late1' });
  await act('/api/mute', { id: 'undated' });
  await act('/api/link', { ids: ['soon1', 'soon2'] });
  s = await act('/api/virtual/done', { id: kept });
  eq(s.changes, 6, 'offline: they all wait');
  ok('...and all show', named(s, 'Made-up new, edited').length === 1 && !s.overdue.find(x => x.id === 'late1').tags.includes('hidden')
    && ids(s.notUrgent).includes('undated') && !ids(s.dueSoon).includes('undated') && !ids(s.dueSoon).includes('soon2')
    && s.dueSoon.find(x => x.id === 'soon1').linked && named(s, 'Made-up from computer')[0].tags.includes('done'), JSON.stringify(s));

  // ── The app closed and opened, still offline ──
  await closeApp(); openApp();
  s = await sync();
  ok('after a restart, everything still waits', s.error && s.waiting.length === 6, JSON.stringify(s.waiting));

  // ── Back ──
  await online();
  s = await sync({ hold: true });
  ok('a sync before the queue is sent doesn\'t undo anything on screen', s.changes === 6 && named(s, 'Made-up new, edited').length === 1
    && ids(s.notUrgent).includes('undated') && !ids(s.dueSoon).includes('soon2') && named(s, 'Made-up from computer')[0].tags.includes('done'), JSON.stringify(s));
  s = await sync();
  eq([s.changes, s.dropped], [0, []], 'back online: all sent, none dropped');
  ok('...the computer has the reminder once, as edited', onComputer('Made-up new, edited').length === 1 && onComputer('Made-up new').length === 0
    && onComputer('Made-up new, edited')[0].due === '2030-01-03T21:00:00.000Z', JSON.stringify(json('virtual-assignments.json')));
  ok('...and the rest', !text('скрытые.txt').includes('late1') && text('не-срочно.txt').includes('undated') && json('assignment-links.json').length === 1
    && onComputer('Made-up from computer')[0].done === true);
  const real = onComputer('Made-up new, edited')[0].id;
  ok('...shown under its real id', named(s, 'Made-up new, edited')[0].id === real);
  s = await sync();
  ok('the next sync shows the same', ids(s.notUrgent).includes('undated') && named(s, 'Made-up new, edited').length === 1 && s.dueSoon.find(x => x.id === 'soon1').linked);
  s = await act('/api/unlink', { id: 'soon1' });
  ok('unlink goes through', s.error === null && json('assignment-links.json').length === 0, s.error);

  // ── Lost answers ──
  s = await act('/api/virtual/create', { title: 'Made-up lost answer', class: null, due: null }, { loseReply: true });
  ok('a create whose answer is lost waits, though the computer made it', s.waiting.length === 1 && onComputer('Made-up lost answer').length === 1);
  await closeApp(); openApp();
  s = await sync({ hold: true });
  eq(named(s, 'Made-up lost answer').length, 1, '...shows once, not twice');
  s = await sync();
  ok('...and isn\'t made again', s.changes === 0 && s.dropped.length === 0 && onComputer('Made-up lost answer').length === 1, JSON.stringify(s.dropped));
  s = await act('/api/virtual/create', { title: 'Made-up lost, edited there', class: null, due: null }, { loseReply: true });
  // Reads differently now, so only the request id can tell.
  fs.writeFileSync(path.join(proj, 'virtual-assignments.json'), JSON.stringify(json('virtual-assignments.json').map(v => (v.title === 'Made-up lost, edited there' ? { ...v, title: 'Made-up renamed there' } : v))));
  s = await sync(); s = await sync();
  ok('...even when it was edited on the computer first', onComputer('Made-up lost, edited there').length === 0 && named(s, 'Made-up renamed there').length === 1 && s.changes === 0, JSON.stringify(s));
  await act('/api/virtual/edit', { id: change, title: 'Made-up will change 2', class: null, due: null }, { loseReply: true });
  s = await sync();
  eq([s.changes, s.dropped], [0, []], 'an edit whose answer was lost finishes without a word');
  s = await act('/api/hide', { id: 'late1' }, { loseReply: true });
  eq(s.waiting, ['Hide: Made-up late1'], 'a hide whose answer is lost waits');
  s = await sync();
  eq([s.changes, s.dropped], [0, []], '...and finishes without a word');

  // ── The computer wins ──
  await offline();
  await act('/api/virtual/edit', { id: vanish, title: 'Made-up edit of a gone one', class: null, due: null });
  await act('/api/virtual/done', { id: vanish });
  await act('/api/virtual/edit', { id: change, title: 'Made-up phone edit', class: null, due: null });
  await act('/api/hide', { id: 'late2' });
  s = await act('/api/hide', { id: 'soon2' });
  fs.writeFileSync(path.join(proj, 'virtual-assignments.json'), JSON.stringify(json('virtual-assignments.json')
    .filter(v => v.id !== vanish).map(v => (v.id === change ? { ...v, title: 'Made-up computer edit' } : v))));
  collect(ITEMS.filter(x => x.id !== 'late2'));
  await online();
  s = await sync();
  eq(s.changes, 0, 'nothing is left waiting');
  ok('gone and changed ones are dropped, each one named', s.dropped.length === 4
    && /will vanish.*isn't in your lists/.test(s.dropped[0]) && /edit of a gone one.*earlier change/.test(s.dropped[1])
    && /will change 2.*changed on the computer/.test(s.dropped[2]) && /late2.*isn't in your lists/.test(s.dropped[3]), s.dropped.join('\n'));
  ok('...the computer\'s edit stands, and the untouched one after them still went', onComputer('Made-up computer edit').length === 1 && text('скрытые.txt').includes('soon2'));
  await closeApp(); openApp();
  s = await sync();
  eq(s.dropped.length, 4, 'they stay listed after a restart, until cleared');
  s = await tell({ do: 'clearDropped' });
  eq(s.dropped, [], '...and clear');

  // ── A refusal after waiting ──
  await act('/api/delete', { id: 'late3' }, { offline: true });
  s = await sync();
  ok('a refusal of one that waited is listed with the computer\'s words', s.changes === 0 && s.dropped.length === 1 && /late3.*Only closed work/.test(s.dropped[0]), JSON.stringify(s.dropped));
  ok('...and the row is back', ids(s.overdue).includes('late3'));
  await tell({ do: 'clearDropped' });

  // ── Cancelling ──
  s = await act('/api/virtual/create', { title: 'Made-up cancelled', class: null, due: null }, { offline: true });
  await act('/api/virtual/done', { id: named(s, 'Made-up cancelled')[0].id }, { offline: true });
  s = await tell({ do: 'cancel', title: 'Made-up cancelled', what: 'New reminder' });
  eq(s.changes, 0, 'cancelling a new reminder takes its later changes along');
  await act('/api/virtual/edit', { id: change, title: 'Made-up unwanted edit', class: null, due: null }, { offline: true });
  await act('/api/virtual/done', { id: change }, { offline: true });
  s = await tell({ do: 'cancel', title: 'Made-up computer edit', what: 'Edit' });
  ok('cancelling an edit keeps the Done after it', s.changes === 1 && named(s, 'Made-up computer edit')[0].tags.includes('done'), JSON.stringify(s));
  s = await sync();
  ok('...which still goes through', s.changes === 0 && s.dropped.length === 0 && onComputer('Made-up computer edit')[0].done === true, JSON.stringify(s.dropped));

  // ── Whose changes they are ──
  await act('/api/unhide', { id: 'soon2' }, { offline: true });
  ok('the file is there while one waits', fs.existsSync(queueFile));
  s = await tell({ do: 'otherComputer' });
  eq(s.changes, 0, 'another computer\'s changes are thrown away');
  await closeApp(); openApp();
  await sync();
  await act('/api/unhide', { id: 'soon2' }, { offline: true });
  s = await tell({ do: 'clear' });
  ok('unpairing clears them, on disk too', s.changes === 0 && !fs.existsSync(queueFile));

  await closeApp();
  await offline();
  T.done();
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
