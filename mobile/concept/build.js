// Builds index.html: a first look at ClassDash on iPhone. Not the app: a
// picture of it, drawn in HTML so it can change quickly. The frame (tab bar,
// buttons, sheets) stands in for Apple's Liquid Glass, which only SwiftUI
// can draw for real; everything inside it is ClassDash's pixel style, with
// the app's own icons and frames. All school data here is made up.
// Run: node mobile/concept/build.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');

// ── The app's stepped pixel frames (same shapes as site/make-frames.js) ──
const CORNERS = { large: [4, 2, 1, 1, 0], medium: [3, 1, 1, 0], pill: [2, 1, 0] };
const CELL = 2;
function sprite(size, edge, fill) {
  const ins = CORNERS[size], R = ins.length, N = 2 * R + 1;
  const shape = (x, y) => x >= 0 && y >= 0 && x < N && y < N && Math.min(x, N - 1 - x) >= (Math.min(y, N - 1 - y) < R ? ins[Math.min(y, N - 1 - y)] : 0);
  let body = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!shape(x, y)) continue;
    const isEdge = !shape(x - 1, y) || !shape(x + 1, y) || !shape(x, y - 1) || !shape(x, y + 1);
    body += `<rect x='${x * CELL}' y='${y * CELL}' width='${CELL}' height='${CELL}' fill='${isEdge ? edge : fill}'/>`;
  }
  const W = N * CELL;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${W}' shape-rendering='crispEdges'>${body}</svg>`)}")`;
}
const geo = s => { const n = CORNERS[s].length * CELL; return `border-style:solid;border-radius:0;background:transparent;border-image-slice:${n} fill;border-image-width:${n}px;border-image-repeat:stretch;`; };
const THEME = {
  light: { bg: '#f2f2f7', card: '#ffffff', ink: '#101018', new: '#0004ff', hot: '#d40000', hotbg: '#fff0f0', line: '#e5e7eb' },
  dark:  { bg: '#000000', card: '#1c1c1e', ink: '#66718a', new: '#00ffff', hot: '#ff6b6b', hotbg: '#2a1414', line: '#2f3338' },
};
const themed = t => `
.tile{border-image-source:${sprite('large', t.ink, t.card)}}
.tile.now{border-image-source:${sprite('large', t.new, t.card)}}
.tile.late{border-image-source:${sprite('large', t.hot, t.hotbg)}}
.btn{border-image-source:${sprite('medium', t.ink, t.card)}}
.btn.primary{border-image-source:${sprite('medium', t.ink, t.new)}}
.pill{border-image-source:${sprite('pill', t.ink, t.line)}}
.pill.on{border-image-source:${sprite('pill', t.ink, t.new)}}
.track{border-image-source:${sprite('pill', t.ink, t.bg)}}
.thumb{border-image-source:${sprite('pill', t.new, t.new)}}`;
const frames = `.tile{${geo('large')}}.btn{${geo('medium')}}.pill,.track,.thumb{${geo('pill')}}
${themed(THEME.light)}
@media (prefers-color-scheme: dark){${themed(THEME.dark)}}`;

// ── Icons, inlined so index.html works on its own ──
const b64 = f => 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, f)).toString('base64');
const ICONS = ['dashboard', 'dashboard-outline', 'grades', 'calendar', 'schedule', 'settings', 'cloud-ok', 'refresh', 'workspace', 'app', 'warning', 'server'];
const iconCss = ICONS.map(n => `.i-${n}{-webkit-mask-image:url(${b64(`src/icons/${n}-icon.png`)});mask-image:url(${b64(`src/icons/${n}-icon.png`)})}`).join('\n');
const brand = s => b64(`src/services/${s}/brand/icon.png`);
const appIcon = b64('assets/icon-source.png');
const ic = (n, cls = '') => `<span class="icon i-${n} ${cls}"></span>`;

// ── Pieces ──
const status = (t = '9:41') => `<div class="sb"><b>${t}</b><span class="isl"></span><span class="sbr">▂▄▆ ◔ ▮</span></div>`;
const glassBtn = inner => `<span class="gbtn">${inner}</span>`;
const tabbar = active => {
  const tab = (id, icon, label) => `<span class="tab ${active === id ? 'on' : ''}">${ic(active === id || icon !== 'dashboard-outline' ? icon : icon)}<i>${label}</i></span>`;
  return `<div class="tabbar"><div class="glass tabs">
    ${tab('today', active === 'today' ? 'dashboard' : 'dashboard-outline', 'Today')}
    ${tab('grades', 'grades', 'Grades')}
    ${tab('schedule', 'schedule', 'Schedule')}
    ${tab('settings', 'settings', 'Settings')}
  </div></div>`;
};
const item = ({ svc, title, cls, due, late }) => `<div class="tile item ${late ? 'late' : ''}">
  <img class="brand" src="${brand(svc)}" alt="">
  <div class="grow"><b>${title}</b><small>${cls}</small></div>
  <span class="due ${late ? 'hot' : ''}">${due}</span></div>`;
const phone = (label, body, note) => `<figure><div class="phone"><div class="screen">${body}</div></div>
  <figcaption><b>${label}</b><span>${note}</span></figcaption></figure>`;
const bars = vals => `<span class="bars">${vals.map(v => `<i style="height:${v * 2}px"></i>`).join('')}</span>`;

// ── Screens ──
const today = phone('Today', `${status()}
  <div class="scroll">
    <div class="top"><div><small class="dim">Thursday · B day</small><h1>Today</h1></div>${glassBtn(ic('refresh'))}</div>
    <div class="sync">${ic('cloud-ok', 'sm')}<span>Synced from <b>Mac</b> · 4 min ago</span></div>
    <div class="tile now next">
      <small class="dim">NEXT CLASS · IN 12 MIN</small>
      <div class="row"><b class="big">Chemistry</b><span class="pill on">P4</span></div>
      <small>Room 214 · 10:52–11:40</small>
      <div class="track prog"><div class="thumb" style="width:70%"></div></div>
    </div>
    <h2>Due today <span class="pill count">3</span></h2>
    ${item({ svc: 'canvas', title: 'Lab report: reaction rates', cls: 'Chemistry', due: '11:59 PM' })}
    ${item({ svc: 'classroom', title: 'Chapter 7 vocab quiz', cls: 'Spanish II', due: '3:00 PM' })}
    ${item({ svc: 'edpuzzle', title: 'Video: causes of WWI', cls: 'US History', due: '11:59 PM' })}
    <h2>Missing</h2>
    ${item({ svc: 'canvas', title: 'Essay outline', cls: 'English 11', due: '2 days', late: true })}
    <h2>Tomorrow</h2>
    ${item({ svc: 'classroom', title: 'Worksheet 4.3', cls: 'Algebra II', due: '8:00 AM' })}
  </div>${tabbar('today')}`, 'Due today, the next class, and what slipped. Your pixel icons in a glass tab bar.');

const gradeRows = [
  ['Spanish II', '96.1', 'A', [9, 10, 10, 11, 11, 12]], ['English 11', '94.2', 'A', [11, 10, 11, 11, 12, 11]],
  ['Chemistry', '91.4', 'A-', [8, 9, 11, 10, 10, 11]], ['US History', '88.0', 'B+', [10, 9, 9, 8, 9, 9]],
  ['Algebra II', '79.5', 'C+', [10, 9, 8, 7, 8, 7]], ['PE', '100', 'A+', [12, 12, 12, 12, 12, 12]],
];
const grades = phone('Grades', `${status()}
  <div class="scroll">
    <div class="top"><div><small class="dim">Semester 1 · from Q</small><h1>Grades</h1></div>${glassBtn('<img class="brand sm" src="' + brand('q') + '" alt="">')}</div>
    <div class="seg"><span class="pill on">Classes</span><span class="pill">Recent</span><span class="pill">What if</span></div>
    ${gradeRows.map(([c, p, l, v]) => `<div class="tile grade">
      <div class="grow"><b>${c}</b><small>${p}%</small></div>${bars(v)}<span class="letter ${l[0] === 'C' ? 'hot' : ''}">${l}</span></div>`).join('')}
    <div class="tile new-grade"><small class="dim">NEW · 2 H AGO</small><b>Algebra II · Quiz 4.2</b><small>18 / 20 · class average up 0.6</small></div>
  </div>${tabbar('grades')}`, 'One line per class, the last six weeks as stepped bars. Same data the Grades center shows.');

const periods = [
  ['1', 'Spanish II', '7:45', 'done'], ['2', 'Algebra II', '8:41', 'done'], ['3', 'US History', '9:37', 'done'],
  ['', 'Lunch', '10:23', 'done'], ['4', 'Chemistry', '10:52', 'next'], ['5', 'English 11', '11:46', ''], ['6', 'PE', '12:40', ''],
];
const schedule = phone('Schedule', `${status()}
  <div class="scroll">
    <div class="top"><div><small class="dim">November</small><h1>Schedule</h1></div>${glassBtn(ic('calendar'))}</div>
    <div class="week">${['M 23', 'T 24', 'W 25', 'T 26', 'F 27'].map((d, i) => `<span class="${i === 3 ? 'pill on' : 'pill'}"><small>${d.split(' ')[0]}</small><b>${d.split(' ')[1]}</b><i>${'ABABA'[i]}</i></span>`).join('')}</div>
    <div class="banner tile"><b>No school Friday</b><small>Thanksgiving break · from the school calendar</small></div>
    ${periods.map(([n, c, t, s]) => `<div class="tile period ${s === 'next' ? 'now' : ''} ${s}">
      <span class="pnum">${n || '·'}</span><div class="grow"><b>${c}</b><small>${t}</small></div>${c === 'Chemistry' ? '<span class="dot"></span><small>1 due</small>' : ''}</div>`).join('')}
  </div>${tabbar('schedule')}`, 'Your bell schedule with A/B days and breaks, as Settings → Schedule has it.');

const connect = phone('First launch', `${status()}
  <div class="scroll center">
    <img class="appicon" src="${appIcon}" alt="">
    <h1 class="title">Connect to ClassDash</h1>
    <p class="dim">The app on your computer does the checking. Your phone keeps a copy, so it still opens with no signal.</p>
    <div class="tile found">${ic('server')}<div class="grow"><b>MacBook</b><small>Found on this Wi-Fi</small></div><span class="btn primary">Connect</span></div>
    <small class="dim or">or type the code from Settings → Devices</small>
    <div class="code">${'472819'.split('').map((c, i) => (i === 3 ? '<span class="gap"></span>' : '') + `<span class="tile">${c}</span>`).join('')}</div>
    <div class="glass sheetbtn">Scan QR code instead</div>
  </div>`, 'Pairing reuses the codes the computers already use. Away from home it can go through your tunnel.');

const lock = phone('Lock Screen', `<div class="lock">
    ${status('')}
    <div class="ldate">Thursday, November 26</div><div class="ltime">10:40</div>
    <div class="widgets"><div class="glass w"><b>3</b><small>due today</small></div>
      <div class="glass w wide"><small>Next</small><b>Chemistry</b><small>Rm 214 · 10:52</small></div></div>
    <div class="spacer"></div>
    <div class="glass live"><img class="appicon sm" src="${appIcon}" alt=""><div class="grow"><b>Chemistry · Room 214</b>
      <div class="track prog"><div class="thumb" style="width:82%"></div></div></div><span class="mins">12<small>min</small></span></div>
    <div class="glass notif"><img class="appicon sm" src="${appIcon}" alt=""><div class="grow"><small class="dim">CLASSDASH · now</small>
      <b>New grade in Algebra II</b><small>Quiz 4.2: 18 / 20</small></div></div>
  </div>`, 'The parts only a phone has: widgets, a Live Activity for the next class, notifications.');

// ── Page ──
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ClassDash iPhone concept</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap">
<style>
${frames}
${iconCss}
:root{--bg:#f2f2f7;--card:#fff;--text:#1a1c1e;--dim:#6b7280;--ink:#101018;--new:#0004ff;--on-new:#fff;--hot:#d40000;
  --glass:rgba(255,255,255,.72);--glass-edge:rgba(255,255,255,.9);--wall:linear-gradient(160deg,#1e3c72,#2a5298 50%,#1b7f8f)}
@media (prefers-color-scheme: dark){:root{--bg:#000;--card:#1c1c1e;--text:#e8eaed;--dim:#9aa0a6;--ink:#66718a;--new:#00ffff;--on-new:#101018;--hot:#ff6b6b;
  --glass:rgba(36,36,40,.74);--glass-edge:rgba(255,255,255,.18);--wall:linear-gradient(160deg,#0b1a3a,#0a3d5c 55%,#0f6b6b)}}
*{box-sizing:border-box}
body{margin:0;font:14px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;color:var(--text)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:28px 20px;justify-items:center;padding:4px 0}
figure{margin:0;width:300px}
figcaption{margin-top:10px;font-size:13px;color:var(--dim)}figcaption b{display:block;color:var(--text);font-size:14px}
.phone{width:300px;height:650px;border-radius:52px;padding:10px;background:#1b1b1f;box-shadow:0 0 0 2px #3a3a40 inset}
.screen{position:relative;width:100%;height:100%;border-radius:43px;overflow:hidden;background:var(--bg)}
.sb{position:absolute;top:0;left:0;right:0;height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 26px;font-size:13px;z-index:5}
.isl{position:absolute;left:50%;top:10px;width:90px;height:26px;margin-left:-45px;border-radius:14px;background:#000}
.sbr{font-size:10px;letter-spacing:1px}
.scroll{position:absolute;inset:0;overflow:hidden;padding:52px 14px 100px}
.top{display:flex;align-items:flex-end;justify-content:space-between;margin:4px 2px 10px}
h1{font-family:"Press Start 2P",monospace;font-weight:400;font-size:20px;margin:6px 0 0;letter-spacing:0}
h2{font-size:15px;margin:16px 2px 6px;display:flex;align-items:center;gap:6px}
small{display:block;font-size:11.5px;color:var(--dim)}.dim{color:var(--dim)}
.icon{display:inline-block;width:32px;height:32px;flex:none;background:currentColor;-webkit-mask-size:32px 32px;mask-size:32px 32px;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat}
.icon.sm{width:16px;height:16px;-webkit-mask-size:16px 16px;mask-size:16px 16px}
.grow{flex:1;min-width:0}.grow b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile{border-width:10px;padding:2px 4px;margin:0 0 6px}
.item,.grade,.period,.found{display:flex;align-items:center;gap:10px}
.brand{width:24px;height:24px;flex:none;border-radius:5px}.brand.sm{width:22px;height:22px}
.due{font-size:12px;font-weight:600;color:var(--dim);white-space:nowrap}.hot{color:var(--hot)!important}
.sync{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dim);margin:0 2px 10px}
.next .row{display:flex;align-items:center;justify-content:space-between;margin:2px 0}
.big{font-size:19px}
.pill{border-width:6px;padding:0 6px;font-size:11px;font-weight:700;color:var(--text)}.pill.on{color:var(--on-new)}
.count{padding:0 4px}
.track{position:relative;display:block;height:14px;border-width:6px;margin:8px 0 2px}
.prog .thumb{position:absolute;left:-6px;top:-6px;height:14px;border-width:6px}
.gbtn{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:22px;background:var(--glass);
  -webkit-backdrop-filter:blur(14px) saturate(1.6);backdrop-filter:blur(14px) saturate(1.6);box-shadow:inset 0 1px 0 var(--glass-edge),0 2px 10px rgba(0,0,0,.12)}
.gbtn .icon{transform:scale(.75)}
.glass{background:var(--glass);-webkit-backdrop-filter:blur(20px) saturate(1.8);backdrop-filter:blur(20px) saturate(1.8);
  box-shadow:inset 0 1px 0 var(--glass-edge),inset 0 -1px 0 rgba(0,0,0,.06),0 6px 22px rgba(0,0,0,.18)}
.tabbar{position:absolute;left:12px;right:12px;bottom:18px;display:flex;gap:8px;z-index:6}
.tabs{flex:1;display:flex;justify-content:space-around;border-radius:32px;height:62px;align-items:center;padding:0 4px}
.tab{display:flex;flex-direction:column;align-items:center;font-size:10px;font-style:normal;color:var(--text);padding:2px 8px;border-radius:24px}
.tab i{font-style:normal;margin-top:-2px}
.tab.on{color:var(--new);background:rgba(127,127,127,.16)}
.round{width:62px;height:62px;border-radius:31px;display:flex;align-items:center;justify-content:center}
.seg{display:flex;gap:6px;margin:0 0 10px}
.bars{display:flex;align-items:flex-end;gap:2px;height:26px}.bars i{width:4px;background:var(--new)}
.letter{font-family:"Press Start 2P",monospace;font-size:13px;width:34px;text-align:right}
.new-grade{margin-top:12px}
.week{display:flex;gap:4px;margin:0 0 10px}.week span{flex:1;text-align:center;padding:2px 0}.week b{display:block;font-size:14px}.week small{color:inherit;opacity:.8}.week i{font-style:normal;font-size:10px}
.banner b{display:block}
.pnum{font-family:"Press Start 2P",monospace;font-size:12px;width:20px;text-align:center}
.period.done{opacity:.5}
.dot{width:8px;height:8px;background:var(--hot)}
.center{text-align:center;padding-left:22px;padding-right:22px}
.appicon{width:96px;height:96px;image-rendering:pixelated;margin:30px auto 8px;display:block}
.appicon.sm{width:32px;height:32px;margin:0;border-radius:7px}
.title{font-size:15px;line-height:1.5;margin:6px 0 10px}
.center p{font-size:13px;margin:0 0 18px}
.found{text-align:left}.btn{border-width:8px;padding:0 4px;font-weight:700;font-size:12px}.btn.primary{color:var(--on-new)}
.or{margin:14px 0 8px}
.code .gap{width:8px}.code{display:flex;gap:6px;justify-content:center}.code .tile{width:38px;height:46px;display:flex;align-items:center;justify-content:center;font-family:"Press Start 2P",monospace;font-size:14px;padding:0}
.sheetbtn{margin:20px auto 0;border-radius:22px;padding:12px;font-weight:600;color:var(--new)}
.lock{position:absolute;inset:0;background:var(--wall);color:#fff;display:flex;flex-direction:column;padding:52px 12px 30px}
.lock small{color:rgba(255,255,255,.75)}
.lock .glass{--glass:rgba(255,255,255,.18);--glass-edge:rgba(255,255,255,.4);color:#fff}
.ldate{text-align:center;font-weight:600;font-size:15px;margin-top:8px}
.ltime{text-align:center;font-family:"Press Start 2P",monospace;font-size:46px;margin:8px 0 14px}
.widgets{display:flex;gap:8px;justify-content:center}
.w{border-radius:18px;padding:8px 12px;min-width:72px;text-align:center}.w b{font-family:"Press Start 2P",monospace;font-size:18px;display:block;margin:2px 0}
.w.wide{text-align:left;min-width:140px}.w.wide b{font-family:inherit;font-size:15px;margin:0}
.spacer{flex:1}
.live,.notif{display:flex;align-items:center;gap:10px;border-radius:24px;padding:12px 14px;margin-top:8px}
.live .track{--x:0;border-image-source:${sprite('pill', '#ffffff', 'rgba(0,0,0,0.25)')}}
.live .thumb{border-image-source:${sprite('pill', '#ffffff', '#4efefe')}}
.mins{font-family:"Press Start 2P",monospace;font-size:18px;text-align:center}.mins small{font-family:-apple-system,system-ui,sans-serif;font-size:10px}
.notif b{display:block}.notif .dim{color:rgba(255,255,255,.7)}
.foot{margin:24px 0 4px;font-size:12.5px;color:var(--dim);max-width:640px}
</style></head><body>
<div class="grid">${connect}${today}${grades}${schedule}${lock}</div>
<p class="foot">Concept only, with made-up classes. The glass stands in for Apple's Liquid Glass, which only the real SwiftUI app can draw; the pixel frames and icons are ClassDash's own.</p>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('wrote mobile/concept/index.html', (html.length / 1024).toFixed(0) + ' KB');
