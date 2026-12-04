// The banner on a computer following another while it catches up after
// connecting (59-sync-follow.js's "syncing" state): what's shown may be out of
// date until the first copy is done. Gone once it's synced, and when it isn't
// following at all.
const T = require('./helpers');
const fs = require('fs'), cp = require('child_process');
const PROJ = T.makeProject(); process.chdir(PROJ);
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };

const render = () => {
  cp.spawnSync('node', ['05-playwright-draft.js', '--redraw'], { cwd: PROJ });
  return fs.readFileSync('summary.html', 'utf8');
};
const status = s => fs.writeFileSync('sync-status.json', JSON.stringify({ ...s, at: Date.now() }));

fs.writeFileSync('settings.json', JSON.stringify({ language: 'en' }));
let html = render();
ok(!/syncing-banner/.test(html), 'not following: no banner');

fs.writeFileSync('sync.json', JSON.stringify({ master: { name: 'Mac', fp: 'AA:BB', key: 'k', localUrl: 'https://127.0.0.1:1' } }));
status({ state: 'syncing', via: 'remote', url: 'https://x.example', lastSync: null });
html = render();
ok(/class="warn syncing-banner"><span>Syncing with Mac… Until it(?:&#39;|&#x27;|&#039;|')s done, what you see here may be out of date\.<\/span>/.test(html), 'syncing, never synced before: the banner, without a time');

const last = new Date(2026, 11, 3, 14, 5).getTime();
status({ state: 'syncing', via: 'remote', url: 'https://x.example', lastSync: last });
html = render();
ok(/Syncing with Mac… .*may be out of date \(last synced Dec 3, 0?2:05\s?PM\)/.test(html), 'syncing again: says when it last synced');

status({ state: 'synced', via: 'remote', url: 'https://x.example', lastSync: Date.now() });
html = render();
ok(!/syncing-banner/.test(html), 'synced: the banner is gone');

status({ state: 'cutOff', via: null, url: null, lastSync: last });
html = render();
ok(!/syncing-banner/.test(html), 'not connected: no syncing banner (the sidebar says it uses its own copy)');

fs.writeFileSync('settings.json', JSON.stringify({ language: 'ru' }));
status({ state: 'syncing', via: 'local', url: 'https://x.example', lastSync: null });
html = render();
ok(/Синхронизация с Mac…/.test(html), 'in Russian too');
