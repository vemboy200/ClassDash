// Classwork only lists a class's newest 10 items, the rest behind "View
// more" (seen on 2026-12-09); the page reader clicks it until it's gone
// (clickViewMoreInPage in services/classroom/15-classroom.js), here on a
// made-up page in jsdom.
const T = require('./helpers');
const path = require('path');
const { JSDOM } = T.jsdom();
const proj = T.makeProject({ 'settings.json': { language: 'en' } }); process.chdir(proj);
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const { clickViewMoreInPage } = require(path.join(proj, 'services/classroom/15-classroom.js'));

// 25 items, shown ten at a time; the button goes away once all are shown.
const dom = new JSDOM('<main><ol id="list"></ol><div id="more"></div><div aria-hidden="true"><button>View more</button></div><button>View all topics</button></main>', { runScripts: 'outside-only' });
const d = dom.window.document;
let shown = 0;
const showTen = () => {
  for (let i = 0; i < 10 && shown < 25; i++, shown++) {
    const li = d.createElement('li'); li.setAttribute('data-stream-item-id', String(1000 + shown)); li.textContent = `Item ${shown}`;
    d.getElementById('list').appendChild(li);
  }
  d.getElementById('more').innerHTML = shown < 25 ? '<div role="button" tabindex="0"><span>View more</span></div>' : '';
  const b = d.querySelector('#more [role="button"]'); if (b) b.addEventListener('click', showTen);
};
showTen();
const run = () => dom.window.eval(`(${clickViewMoreInPage.toString()})()`);

ok('starts with the newest 10', d.querySelectorAll('li[data-stream-item-id]').length === 10);
ok('clicks the one visible View more, not a hidden copy or another button', run() === 1 && shown === 20, shown);
ok('...again while it\'s there', run() === 1 && shown === 25, shown);
ok('stops once it\'s gone: every item is on the page', run() === 0 && d.querySelectorAll('li[data-stream-item-id]').length === 25);
process.exit(process.exitCode || 0);
