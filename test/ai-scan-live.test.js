// A running AI scan shows on its announcement's card on every open page and in
// the API, whoever started it (28-live-state.js setScan, dashboardView's
// `scanning`), never stays stuck, and one announcement is never read twice at
// once. Made-up announcements, no real AI.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), https = require('https'), cp = require('child_process');
const { JSDOM, VirtualConsole } = T.jsdom();
const { ok, sleep, until } = T;

const post = (id, text) => ({ platform: 'Classroom', type: 'announcement', class: 'Made-up Bio', id, author: 'Made-up Teacher', date: 'Oct 5', text, link: `https://classroom.example/${id}`, sortTime: Date.now() });
const proj = T.makeProject({
  'settings.json': { language: 'en', aiProvider: 'ollama', aiModel: 'made-up:1b', aiScanOnlyIdle: false, aiScanMinFreeGb: 0 },
  'messages.json': [post('p1', 'Finish the worksheet by Thursday.'), post('p2', 'Bring a notebook.'), post('p3', 'Great trip!')],
  'ai-scan.json': { known: ['p1', 'p2'], scanned: { p1: { at: '2026-10-05T16:00:00.000Z', found: 0, kept: 0, answer: '{"items":[]}', steps: [] } } },
});
process.chdir(proj);
const scanner = require(path.join(proj, '38-announcement-scan.js'));
const live = require(path.join(proj, '28-live-state.js'));
const file = () => JSON.parse(fs.readFileSync('live/ai-scan.json', 'utf8'));
const mark = o => { fs.mkdirSync('live', { recursive: true }); fs.writeFileSync('live/ai-scan.json', JSON.stringify(o)); };
// An AI that answers when told to.
const gate = () => {
  const g = { asked: 0, waiting: [] };
  g.complete = () => { g.asked++; return new Promise(r => g.waiting.push(() => r({ ok: true, text: '{"items":[]}' }))); };
  g.answer = () => g.waiting.shift()();
  return g;
};

(async () => {
  // ── the live state, and scanning once ──
  const api = require(path.join(proj, '17-api.js'));
  const posts = () => Object.fromEntries(api.HANDLERS['/api/announcements'](api.gather()).map(p => [p.id, p.scanning]));
  ok('nothing scanning to begin with', live.readScan(proj).length === 0 && Object.values(posts()).every(x => x === false));
  const g = gate();
  const one = scanner.scan({ ids: ['p1'] }, { complete: g.complete });
  await until(() => g.asked === 1);
  ok('a scan says which announcement it reads', JSON.stringify(live.readScan(proj)) === '["p1"]', JSON.stringify(file()));
  ok('...in /api/announcements too, on that one only', posts().p1 === true && posts().p2 === false);
  const again = scanner.scan({ ids: ['p1'] }, { complete: g.complete });
  const other = scanner.scan({ ids: ['p2'] }, { complete: g.complete });
  await sleep(50);
  ok('the same one again joins it, and another one waits', g.asked === 1);
  g.answer();
  const [r1, r2] = [await one, await again];
  ok('...both askers get the answer', r1.ok && r1.scanned === 1 && r2 === r1);
  await until(() => g.asked === 2);
  ok('then the next one is read', JSON.stringify(live.readScan(proj)) === '["p2"]');
  g.answer(); await other;
  const saved = scanner.readState().scanned;
  ok('...and neither record is lost', saved.p2 && saved.p1.at !== '2026-10-05T16:00:00.000Z' && g.asked === 2);
  ok('over: nothing is scanning', live.readScan(proj).length === 0 && file().running === false);
  await scanner.scan({ ids: ['p1'] }, { complete: () => Promise.reject(new Error('made-up crash')) }).catch(() => {});
  ok('a scan that throws is over too', live.readScan(proj).length === 0 && !fs.existsSync('ai-scan.lock'));
  const auto = gate();
  const run = scanner.scan({ newOnly: true }, { complete: auto.complete });
  await until(() => auto.asked === 1);
  ok('the automatic scan shows the one it reads', JSON.stringify(live.readScan(proj)) === '["p3"]');
  auto.answer(); await run;

  // ── another process has it ──
  const sleeper = cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  process.on('exit', () => sleeper.kill());
  fs.writeFileSync('ai-scan.lock', String(sleeper.pid));
  mark({ running: true, ids: ['p1'], at: Date.now(), pid: sleeper.pid });
  const refused = await scanner.scan({ ids: ['p1'] }, { complete: () => { throw new Error('asked'); } });
  ok('being read by another process: refused, saying so', refused.ok === false && refused.busy === true && /already being read/.test(refused.why), JSON.stringify(refused));
  ok('...without ending the other one', live.readScan(proj).length === 1 && fs.existsSync('ai-scan.lock'));
  live.clearDeadScan(proj);
  ok('a server starting leaves a scan that\'s still going alone', live.readScan(proj).length === 1);
  sleeper.kill(); await new Promise(r => sleeper.once('exit', r));
  fs.unlinkSync('ai-scan.lock');
  mark({ running: true, ids: ['p1'], at: Date.now() - live.STALE_MS - 1, pid: sleeper.pid });
  ok('a heartbeat that stopped is a scan that\'s over', live.readScan(proj).length === 0 && posts().p1 === false);

  // ── the page on disk: told by the app ──
  const open = (html, options = {}) => new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://classdash.localhost/summary.html', virtualConsole: new VirtualConsole(), ...options,
    beforeParse(w) { w.Element.prototype.scrollIntoView = () => {}; if (options.before) options.before(w); },
  });
  const card = (w, id) => {
    const row = w.document.querySelector(`.post-row[data-id="${id}"]`);
    const b = row.querySelector('.ai-scan-btn'), s = row.querySelector('.ai-post-status'), last = row.querySelector('.ai-result');
    return { busy: b.disabled && b.textContent === 'Scanning…' && !s.hidden && /Reading it/.test(s.textContent), idle: !b.disabled && b.textContent === 'AI scan' && s.hidden, last };
  };
  T.redraw(proj);
  ok('the page\'s own script for it is there before any scan', fs.existsSync('live/ai-scan.js'));
  const disk = open(fs.readFileSync('summary.html', 'utf8'), { before: w => { w.webkit = { messageHandlers: { classdash: { postMessage() {} } } }; } });
  let w = disk.window;
  ok('nobody scanning: the cards are as usual', card(w, 'p1').idle && !card(w, 'p1').last.hidden);
  w.classdashLiveChanged({ run: null, version: null, scan: { running: true, ids: ['p1'], at: Date.now() } });
  ok('a scan started elsewhere shows on its card', card(w, 'p1').busy && card(w, 'p1').last.hidden && card(w, 'p2').idle);
  w.classdashLiveChanged({ run: null, version: null, scan: { running: false, ids: [], at: Date.now() } });
  ok('...and goes when it\'s over', card(w, 'p1').idle && !card(w, 'p1').last.hidden);
  w.classdashLiveChanged({ run: null, version: null, scan: { running: true, ids: ['p1'], at: Date.now() } });
  const was = w.Date.now;
  w.Date.now = () => was() + live.STALE_MS + 1;
  w.classdashLiveChanged({ run: null, version: null });
  ok('...or when its heartbeat stops', card(w, 'p1').idle);
  w.close();

  // ── the served page and a real server ──
  mark({ running: true, ids: ['p2'], at: Date.now(), pid: sleeper.pid });   // that process is gone
  const port = 19800 + Math.floor(Math.random() * 100);
  const srv = cp.spawn(process.execPath, ['17-api.js', '--port', String(port)], { cwd: proj, stdio: 'ignore' });
  process.on('exit', () => { try { srv.kill('SIGKILL'); } catch {} });
  const get = urlPath => new Promise((resolve, reject) => https.get({ host: '127.0.0.1', port, path: urlPath, rejectUnauthorized: false, headers: { Authorization: `Bearer ${T.apiKey()}` } }, (res) => {
    let text = ''; res.on('data', c => { text += c; }); res.on('end', () => resolve(text));
  }).on('error', reject));
  let first = null;
  for (let i = 0; i < 100 && !first; i++) { await sleep(150); first = await get('/api/dashboard').then(JSON.parse).catch(() => null); }
  ok('a server restarted midway doesn\'t keep it', first && first.view.scanning.length === 0 && file().running === false, first && JSON.stringify(first.view.scanning));
  const events = [];
  const stream = https.get({ host: '127.0.0.1', port, path: '/api/stream?view=dashboard', rejectUnauthorized: false, headers: { Authorization: `Bearer ${T.apiKey()}` } }, (res) => {
    let buffer = ''; res.setEncoding('utf8');
    res.on('data', (c) => {
      buffer += c; let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (/^event: dash/.test(block)) events.push(JSON.parse(/^data: (.*)$/m.exec(block)[1]));
      }
    });
  });
  stream.on('error', () => {});
  await until(() => events.length > 0);
  await T.afterStartRedraw(proj, { dropShell: false });
  first = JSON.parse(await get('/api/dashboard'));
  events.length = 0;
  live.setScan(proj, ['p2']);
  await until(() => events.some(e => e.values && e.values.scanning), 5000);
  const told = events.find(e => e.values && e.values.scanning);
  ok('an open page is told over the stream', told && JSON.stringify(told.values.scanning) === '["p2"]', JSON.stringify(events));
  ok('...without its card being sent again', told && !told.lists.announcements);
  live.setScan(proj, []);
  await until(() => events.some(e => e.values && e.values.scanning && !e.values.scanning.length), 5000);
  ok('...and told when it ends', events.some(e => e.values && e.values.scanning && !e.values.scanning.length));
  stream.destroy(); srv.kill();

  const served = open(fs.readFileSync('page-shell.html', 'utf8'), { url: 'https://classdash.localhost/', before: (win) => {
    win.fetch = url => (String(url).includes('/api/dashboard') ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(first) }) : new Promise(() => {}));
  } });
  w = served.window;
  await until(() => w.document.querySelector('.post-row[data-id="p2"]'));
  w.dashHeard({ from: first.rev, rev: 'r2', values: { scanning: ['p2'] } });
  ok('the served page shows it', card(w, 'p2').busy && card(w, 'p1').idle);
  const list = first.view.lists.announcements;
  w.dashHeard({ from: 'r2', rev: 'r3', lists: { announcements: { order: list.map(x => x.id), set: [{ ...list.find(x => x.id === 'p2'), fresh: true }] } } });
  ok('...still, after the card is redrawn', card(w, 'p2').busy);
  w.showConnection(true); w.showScans();
  ok('...not while the server can\'t be reached', card(w, 'p2').idle);
  w.showConnection(false); w.showScans();
  w.dashHeard({ from: 'r3', rev: 'r4', values: { scanning: [] } });
  ok('...and clears it at the end', card(w, 'p2').idle);

  // ── this page's own scan, turned down because someone else's is running ──
  let answer = null;
  w.dispatchAction = (action, arg, done) => { answer = done; };
  // Called, not clicked: jsdom doesn't run inline handlers on nodes that came
  // out of a <template>, which is how a served page makes its cards.
  w.scanPost(w.document.querySelector('.post-row[data-id="p1"] .ai-scan-btn'));
  ok('pressing the button shows it at once', card(w, 'p1').busy);
  w.dashHeard({ from: 'r4', rev: 'r5', values: { scanning: ['p1'] } });
  answer({ ok: false, busy: true, why: 'this announcement is already being read' });
  ok('refused because it\'s already being read: the card just keeps saying so', card(w, 'p1').busy);
  w.dashHeard({ from: 'r5', rev: 'r6', values: { scanning: [] } });
  ok('...until that one ends', card(w, 'p1').idle);
  w.close();
  T.done('ai-scan-live');
})();
