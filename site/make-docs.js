// Builds the website's docs pages: every Markdown file in ../docs becomes an
// HTML page in site/docs/, laid out like Home Assistant's docs: sections with
// icons on the docs home, a sidebar that opens the current section,
// breadcrumbs, an "On this page" list, and for services and AIs an info box
// made from the page's Details table. Also writes search.json for the search
// box (docs.js). Links between docs go to the built pages; links to anything
// else in the repo (CONTRIBUTING.md, src/...) go to that file on GitHub.
// Run: npm install --prefix site && node site/make-docs.js
const fs = require('fs'), path = require('path');
const { Marked } = require('marked');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT = path.join(__dirname, 'docs');
const GITHUB = 'https://github.com/vemboy200/ClassDash';
const BRANCH = 'main';

// The sections, in the README's order. `icon` is one of site/img/icons. A page
// missing here still gets built and is listed at the end of its section, so a
// new doc never goes unlinked. Pages in a subfolder (services/, ai/) are shown
// under that section's first page.
const SECTIONS = [
  { name: 'Getting started', icon: 'app', pages: [
    ['getting-started.md', 'Installing, the first run, keeping it running, updates'],
    ['server.md', 'Linux and always-on computers: setup, pairing from the terminal, starting by itself'],
    ['dashboard.md', 'The page, keyboard shortcuts, assignments, reminders'],
  ] },
  { name: 'Services', icon: 'dashboard', pages: [
    ['services.md', 'Where ClassDash reads your schoolwork from, and how they compare'],
    ['services/google-classroom.md'], ['services/canvas.md'], ['services/edpuzzle.md'],
    ['services/aequitas-q.md'], ['services/calendar-feed.md'],
    ['custom-services.md', "Adding a service ClassDash doesn't have, as a folder of your own code"],
  ] },
  { name: 'Features', icon: 'calendar', pages: [
    ['calendar.md', 'Your school calendar and class schedule'],
    ['grades.md', 'Grades, their history and the Grades center'],
    ['workspace.md', 'PDFs, web pages and the AI pane'],
    ['sync.md', 'One computer does the checking, and the others show the results'],
  ] },
  { name: 'AI', icon: 'ai', pages: [
    ['ai.md', 'A page for each AI, setting one up, picking a model'],
    ['ai/ollama.md'], ['ai/lm-studio.md'], ['ai/foundry-local.md'], ['ai/apple-intelligence.md'],
    ['ai/claude-code.md'], ['ai/codex.md'],
    ['ai/anthropic-api.md'], ['ai/openai-api.md'], ['ai/gemini-api.md'],
    ['ai-use.md', "What the AI will and won't do, and advice about AI and school"],
  ] },
  { name: 'Developers', icon: 'api', pages: [
    ['api.md', 'Your schoolwork in a browser, on Home Assistant, or anything on your home network'],
    ['classroom-data-calls.md', "How ClassDash reads Classroom through the website's own data calls, and push"],
  ] },
  { name: 'More', icon: 'workspace', pages: [
    ['data-handling.md', "What's stored where, where ClassDash connects, and how it reads your school sites"],
    ['iphone.md', 'The iPhone and iPad app: getting it, connecting it, away from home'],
    ['troubleshooting.md', 'When something goes wrong'],
  ] },
];

// Service logos, by the folder name in src/services/.
const LOGOS = { classroom: 'classroom.png', canvas: 'canvas.png', edpuzzle: 'edpuzzle.png', q: 'q.png' };
// Each AI page's logo. Like HA's brands repo, a logo that doesn't read on a
// dark background has a name-dark.png beside it, picked by the browser.
const AI_LOGOS = {
  'ai/apple-intelligence.md': 'apple-intelligence.png', 'ai/ollama.md': 'ollama.png', 'ai/lm-studio.md': 'lm-studio.png',
  'ai/foundry-local.md': 'foundry-local.png', 'ai/codex.md': 'codex-cloud.png', 'ai/claude-code.md': 'claude-code.png',
  'ai/openai-api.md': 'openai-api.png', 'ai/anthropic-api.md': 'anthropic-api.png', 'ai/gemini-api.md': 'gemini.png',
};
// A page's logo as [file, class, dark file or ''] or null.
function logoOf(rel) {
  if (LOGOS[serviceOf[rel]]) return [LOGOS[serviceOf[rel]], '', ''];
  const ai = AI_LOGOS[rel];
  if (!ai) return null;
  const dark = ai.replace(/\.png$/, '-dark.png');
  return [`ai/${ai}`, ' brand', fs.existsSync(path.join(__dirname, 'img/brands/ai', dark)) ? `ai/${dark}` : ''];
}
// The logo's <img>, wrapped in a <picture> when it has a dark variant.
function logoImg(lg, up, cls, size) {
  const img = `<img${cls + lg[1] ? ` class="${(cls + lg[1]).trim()}"` : ''} src="${up}img/brands/${lg[0]}" alt="" width="${size}" height="${size}">`;
  return lg[2] ? `<picture><source srcset="${up}img/brands/${lg[2]}" media="(prefers-color-scheme: dark)">${img}</picture>` : img;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const plain = (html) => unesc(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function listDocs(dir = DOCS, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) return listDocs(path.join(dir, e.name), rel);
    return e.name.endsWith('.md') ? [rel] : [];
  }).sort();
}

const docs = listDocs();
const titleOf = {};
for (const rel of docs) {
  const m = fs.readFileSync(path.join(DOCS, rel), 'utf8').match(/^# (.+)$/m);
  titleOf[rel] = m ? m[1].trim() : rel.replace(/\.md$/, '');
}
const listed = new Set(SECTIONS.flatMap((s) => s.pages.map(([f]) => f)));
for (const rel of docs) {
  if (listed.has(rel)) continue;
  const name = rel.startsWith('services/') ? 'Services' : rel.startsWith('ai/') ? 'AI' : 'More';
  SECTIONS.find((s) => s.name === name).pages.push([rel]);
}
for (const s of SECTIONS) s.pages = s.pages.filter(([f]) => titleOf[f]);
const sectionOf = (rel) => SECTIONS.find((s) => s.pages.some(([f]) => f === rel));
const isSub = (rel) => rel.includes('/');
// The page a subfolder's pages sit under: services/x.md -> services.md.
const parentOf = (rel) => (isSub(rel) && titleOf[`${rel.split('/')[0]}.md`] ? `${rel.split('/')[0]}.md` : null);
const ORDER = SECTIONS.flatMap((s) => s.pages.map(([f]) => f));

// Which src/services/<folder> documents each service page.
const serviceOf = {};
for (const dir of fs.readdirSync(path.join(ROOT, 'src/services'))) {
  const mf = path.join(ROOT, 'src/services', dir, 'manifest.json');
  if (!fs.existsSync(mf)) continue;
  const doc = JSON.parse(fs.readFileSync(mf, 'utf8')).documentation;
  if (doc) serviceOf[doc.replace(/^docs\//, '')] = dir;
}

const htmlName = (rel) => rel.replace(/\.md$/, '.html');
const relLink = (from, to) => path.posix.relative(path.posix.dirname(from), to) || path.posix.basename(to);

// GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes,
// repeats numbered. The docs link to these, e.g. #1-download-and-install.
function slugger() {
  const seen = {};
  return (text) => {
    let s = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    if (seen[s] !== undefined) { seen[s]++; s = `${s}-${seen[s]}`; } else seen[s] = 0;
    return s;
  };
}

const ALERTS = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important', WARNING: 'Warning', CAUTION: 'Caution' };

// A link in docs/<rel>: other docs go to their built page, other repo files to
// GitHub, web links and #anchors stay as they are.
function fixHref(rel, href) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href)) return href;
  const [p, hash = ''] = href.split('#');
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), p));
  const anchor = hash ? `#${hash}` : '';
  if (!target.startsWith('../') && target.endsWith('.md') && titleOf[target]) return relLink(rel, htmlName(target)) + anchor;
  const repoPath = path.posix.normalize(path.posix.join('docs', target));
  const full = path.join(ROOT, repoPath);
  const kind = fs.existsSync(full) && fs.statSync(full).isDirectory() ? 'tree' : 'blob';
  return `${GITHUB}/${kind}/${BRANCH}/${repoPath}${anchor}`;
}

function markdown(rel) {
  const slug = slugger();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const id = slug(plain(inner));
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
      },
      // GitHub alerts: "> [!WARNING]" on a quote's first line.
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const m = body.match(/^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
        if (!m) return `<blockquote>\n${body}</blockquote>\n`;
        const kind = m[1];
        const rest = body.slice(m[0].length).replace(/^<\/p>\s*/, '');
        const warn = kind === 'WARNING' || kind === 'CAUTION';
        // Warnings get the app's own pixel warning sign (src/icons/warning-icon.png,
        // its blank bottom rows trimmed and a 1px clear border added, so rounding
        // on the screen only ever shaves off clear pixels), as tall as the title like HA's docs.
        const sign = warn ? `<img class="px alert-icon" src="${ICON_ROOT}img/icons/warning-sign.png" alt="">` : kind === 'TIP' ? pxIcon('bulb') : '';
        return `<div class="tile alert${warn ? ' warn' : kind === 'TIP' ? ' tip' : ''}"><p class="alert-title">${sign}${ALERTS[kind]}</p>\n<p>${rest}</div>\n`.replace('<p><p>', '<p>');
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const t = title ? ` title="${esc(title)}"` : '';
        const out = /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href) ? ' rel="noopener"' : '';
        return `<a href="${esc(fixHref(rel, href))}"${t}${out}>${text}</a>`;
      },
      // Tables can be wider than a phone, so they scroll on their own.
      table(token) {
        const cell = (c, tag) => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`;
        const head = `<tr>${token.header.map((c) => cell(c, 'th')).join('')}</tr>`;
        const rows = token.rows.map((r) => `<tr>${r.map((c) => cell(c, 'td')).join('')}</tr>`).join('\n');
        return `<div class="table-wrap"><table>\n<thead>${head}</thead>\n<tbody>${rows}</tbody>\n</table></div>\n`;
      },
    },
  });
  return marked;
}

// Splits a page's Markdown into its title, the paragraph under the title, the
// rest, and the rows of its "## Details" table (which becomes the info box).
function parse(rel, md) {
  const marked = markdown(rel);
  let details = null;
  md = md.replace(/^## Details[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m, (_, table) => {
    details = [...markdown(rel).parse(table).matchAll(/<tr><td[^>]*>([\s\S]*?)<\/td><td[^>]*>([\s\S]*?)<\/td><\/tr>/g)]
      .map(([, k, v]) => [plain(k), v]);
    return '';
  });
  const html = marked.parse(md.replace(/^# .+\n/m, ''));
  // The first paragraph is the page's lede, shown larger, like HA's.
  const lede = html.match(/^\s*(<p>[\s\S]*?<\/p>)/);
  const body = lede ? html.slice(lede[0].length) : html;
  return { html, lede: lede ? lede[1].replace('<p>', '<p class="lede">') : '', body, details };
}

// The app icon is in colour, so it's a picture; the rest are one-colour masks (style.css).
const icon = (name, cls = '') => (name === 'app'
  ? `<img class="px icon-img${cls ? ` ${cls}` : ''}" src="${ICON_ROOT}img/icons/app-icon.png" alt="" width="32" height="32">`
  : `<span class="icon i-${name}${cls ? ` ${cls}` : ''}" aria-hidden="true"></span>`);
let ICON_ROOT = '../'; // set per page before rendering

function sidebar(current, from) {
  const open = sectionOf(current);
  const rows = SECTIONS.map((s) => {
    const main = s.pages[0][0];
    const here = s === open;
    let pages = '';
    if (here) {
      pages = '<ul>' + s.pages.map(([f]) => {
        const cur = f === current ? ' aria-current="page"' : '';
        return `<li${isSub(f) ? ' class="sub"' : ''}><a href="${relLink(from, htmlName(f))}"${cur}>${esc(titleOf[f])}</a></li>`;
      }).join('') + '</ul>';
    }
    return `<li class="sec${here ? ' open' : ''}"><a class="sec-link" href="${relLink(from, htmlName(main))}">${icon(s.icon)}<span>${esc(s.name)}</span></a>${pages}</li>`;
  }).join('\n');
  const home = current ? '' : ' aria-current="page"';
  return `<p class="side-title">${icon('app', 'sm')}Documentation</p>
<a class="side-home" href="${relLink(from, 'index.html')}"${home}>Overview</a>
<ul class="secs">${rows}</ul>`;
}

// The info box: the page's Details table, with a logo, like an HA integration page.
function infoBox(rel, details, from) {
  if (!details) return '';
  const svc = serviceOf[rel];
  const up = '../'.repeat(from.split('/').length);
  const lg = logoOf(rel);
  const logo = lg
    ? logoImg(lg, up, 'info-logo', 64)
    : `<span class="pill info-badge">${icon(svc ? 'calendar' : 'ai')}</span>`;
  const rows = details.filter(([k]) => k !== 'Introduced' && k !== 'Code owners');
  const intro = details.find(([k]) => k === 'Introduced');
  const owners = details.find(([k]) => k === 'Code owners');
  const kind = svc ? 'service' : 'AI';
  const sentence = intro ? `<p class="info-row">${pxIcon('star')}<span>${esc(titleOf[rel])} was added in ClassDash ${intro[1]}.</span></p>` : '';
  const dl = rows.map(([k, v]) => `<dt>${pxIcon(ROW_ICONS[k] || 'dot')}${esc(k)}</dt><dd>${v}</dd>`).join('');
  const links = [
    svc ? `<a href="${GITHUB}/tree/${BRANCH}/src/services/${svc}">${pxIcon('code')}<span>View source on GitHub</span></a>` : '',
    `<a href="${GITHUB}/issues/new">${pxIcon('bug')}<span>Report a problem with this ${kind}</span></a>`,
  ].filter(Boolean).map((a) => `<li>${a}</li>`).join('');
  return `<section class="tile info" id="details" aria-label="Details">
<div class="info-head">${logo}<b>${esc(titleOf[rel])}</b></div>
${sentence}<dl>${dl}</dl>
<p class="info-title">Get help</p><ul class="info-links">${links}</ul>
</section>
${owners ? ownersBox(owners[1], kind) : ''}`;
}

// "Code owners", like HA's "Integration owners": each one's GitHub picture.
function ownersBox(value, kind) {
  const people = [...value.matchAll(/<a href="https:\/\/github\.com\/([A-Za-z0-9-]+)"[^>]*>@?[^<]*<\/a>/g)].map((m) => m[1]);
  const list = people.length
    ? `<p>Thanks to the people who look after this ${kind}:</p><ul class="owners">${people.map((p) => `<li><a href="https://github.com/${p}" rel="noopener"><img src="https://github.com/${p}.png?size=64" alt="" width="32" height="32" loading="lazy"><span>@${esc(p)}</span></a></li>`).join('')}</ul>`
    : `<p>Nobody looks after this ${kind} yet. ClassDash is open source, so <a href="${GITHUB}">you could</a>.</p>`;
  return `<section class="tile info owners-box" aria-label="Code owners">
<p class="info-title">${pxIcon('person')}Code owners</p>
${list}
</section>`;
}

// Small pixel icons for the info box, drawn here ('#' = a pixel) and turned
// into one-colour CSS masks in docs/icons.css, so they follow the theme.
const PX_ICONS = {
  star: ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.'],
  tag: ['######...', '#######..', '##..####.', '##..#####', '########.', '#######..', '######...'],
  cloud: ['....###....', '..#######..', '.#########.', '###########', '###########', '.#########.'],
  person: ['...###...', '..#####..', '..#####..', '...###...', '.........', '.#######.', '#########', '#########'],
  window: ['#########', '#.#.#.###', '#########', '#.......#', '#.......#', '#.......#', '#########'],
  key: ['.###.....', '#...#....', '#...#####', '#...#.#.#', '.###.....'],
  monitor: ['#########', '#.......#', '#.......#', '#.......#', '#########', '...###...', '.#######.'],
  coin: ['..#####..', '.#.....#.', '#...#...#', '#..###..#', '#...#...#', '.#.....#.', '..#####..'],
  eye: ['...###...', '.##...##.', '#...#...#', '#..###..#', '#...#...#', '.##...##.', '...###...'],
  bulb: ['..#####..', '.#.....#.', '#.......#', '#.......#', '.#.....#.', '..#...#..', '..#####..', '..#####..', '...###...'],
  search: ['.###.....', '#...#....', '#...#....', '#...#....', '.###.#...', '......#..', '.......#.'],
  shield: ['#########', '#.......#', '#.......#', '.#.....#.', '.#.....#.', '..#...#..', '...###...'],
  code: ['......#....', '..#...#.#..', '.#...#...#.', '#....#....#', '.#...#...#.', '..#.#...#..', '....#......'],
  bug: ['..#...#..', '...###...', '#.#####.#', '.##.#.##.', '#.#####.#', '.##.#.##.', '#.#####.#', '...###...'],
  dot: ['.###.', '#####', '#####', '#####', '.###.'],
};
const ROW_ICONS = {
  Categories: 'tag', 'Communication class': 'cloud', 'Browser class': 'window', 'Sign-in': 'key',
  Runs: 'monitor', Platforms: 'monitor', Cost: 'coin', 'Sees images': 'eye', Thinking: 'bulb',
  'Looks things up': 'search', 'Age rule': 'shield',
};
const pxIcon = (name) => `<span class="pxi pxi-${name}" aria-hidden="true"></span>`;
function iconsCss() {
  return '/* Made by make-docs.js from PX_ICONS. */\n' + Object.entries(PX_ICONS).map(([name, rows]) => {
    const w = rows[0].length, h = rows.length;
    let rects = '';
    rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') rects += `<rect x='${x}' y='${y}' width='1' height='1'/>`; }));
    const svg = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w * 2}' height='${h * 2}' shape-rendering='crispEdges'>${rects}</svg>`);
    return `.pxi-${name}::before { width: ${w * 2}px; height: ${h * 2}px; -webkit-mask-image: url("data:image/svg+xml,${svg}"); mask-image: url("data:image/svg+xml,${svg}"); }`;
  }).join('\n') + '\n';
}

function toc(body) {
  const heads = [...body.matchAll(/<h([23]) id="([^"]+)">(?:<a class="anchor"[^>]*>#<\/a>)?([\s\S]*?)<\/h\1>/g)];
  if (heads.length < 2) return '';
  const items = heads.map(([, d, id, t]) => `<li class="l${d}"><a href="#${id}">${esc(plain(t))}</a></li>`).join('');
  return `<nav class="toc" aria-label="On this page"><p class="side-title">On this page</p><ul>${items}</ul></nav>`;
}

function header(up) {
  return `<header class="top">
  <div class="wrap">
    <a class="brand" href="${up}"><img class="px" src="${up}img/logo.png" alt="ClassDash" width="160" height="32"></a>
    <a class="pill docs-badge" href="${up}docs/">Docs</a>
    <nav class="links">
      <a class="hide-sm" href="${up}docs/getting-started.html">Getting started</a>
      <a class="hide-sm" href="${up}docs/services.html">Services</a>
      <a class="hide-sm" href="${GITHUB}">GitHub</a>
    </nav>
    <button type="button" class="btn search-open" aria-label="Search the docs"><span class="search-glass" aria-hidden="true"></span><span class="hide-sm">Search</span><kbd class="hide-sm">/</kbd></button>
    <a class="btn primary hide-xs" href="${up}#get">Download</a>
  </div>
</header>`;
}

function footer() {
  return `<footer>
  <div class="wrap">
    <div>
      <p><b>ClassDash</b> is a personal project by a student, written with Claude (AI) and tested on real school accounts. Shared as-is, with no warranty: don't make it your only way of tracking deadlines.</p>
      <p>Not affiliated with or endorsed by any company or product named on this site. Their names and logos belong to their owners.</p>
    </div>
    <div>
      <p class="made-by">Made by <a href="https://clottie.com">Clottie</a></p>
      <p>Licensed under AGPL-3.0</p>
      <p><a href="${GITHUB}">GitHub</a> · <a href="${GITHUB}/blob/main/CHANGELOG.md">Changelog</a></p>
    </div>
  </div>
</footer>`;
}

// A short fingerprint of each style and script, added to its address (?v=...).
// When a file changes its address changes, so browsers and Cloudflare fetch the
// new one instead of using a copy they kept.
const fingerprint = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
const VERSIONS = {};
const ver = (name) => VERSIONS[name] || (VERSIONS[name] = fingerprint(name === 'icons.css' ? iconsCss() : fs.readFileSync(path.join(__dirname, name))));

function shell({ from, title, description, main, side, right = '', wide = false }) {
  const up = '../'.repeat(from.split('/').length); // from this page to the site's root
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ClassDash">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="https://class.clottie.com/img/social-preview.png">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="ClassDash on a Mac and an iPhone, next to its logo and the words: Every class. Every assignment. One page.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}img/icons/app-icon.png">
<link rel="stylesheet" href="${up}frames.css?v=${ver('frames.css')}">
<link rel="stylesheet" href="${up}style.css?v=${ver('style.css')}">
<link rel="stylesheet" href="${up}docs.css?v=${ver('docs.css')}">
<link rel="stylesheet" href="${up}docs/icons.css?v=${ver('icons.css')}">
<script src="${up}docs.js?v=${ver('docs.js')}" defer></script>
</head>
<body data-root="${up}">

${header(up)}

<div class="wrap docs${wide ? ' wide' : ''}">
  <aside class="docs-side">
    <details class="side-toggle"><summary class="tile">All docs</summary><nav class="side-nav" aria-label="Docs">${side}</nav></details>
    <nav class="side-nav side-full" aria-label="Docs">${side}</nav>
  </aside>
  <main class="doc">
${main}
  </main>
  ${right ? `<aside class="docs-right">${right}</aside>` : ''}
</div>

<dialog class="search" aria-label="Search the docs">
  <form method="dialog" class="tile search-box">
    <span class="search-glass" aria-hidden="true"></span>
    <input type="search" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" spellcheck="false">
    <button class="btn" value="close" aria-label="Close">Esc</button>
  </form>
  <ol class="search-results"></ol>
</dialog>

${footer()}

<!-- Cloudflare Web Analytics for the website (not the app): counts page views
     without cookies. Added by hand, since auto-install is off for clottie.com. -->
<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "9f7ba8dd83614777824b70a85df74784"}'></script>
</body>
</html>
`;
}

function docPage(rel, md) {
  const from = htmlName(rel);
  ICON_ROOT = '../'.repeat(from.split('/').length);
  const { lede, body, details } = parse(rel, md);
  const sec = sectionOf(rel);
  const parent = parentOf(rel);
  const crumbs = [`<a href="${relLink(from, 'index.html')}">Docs</a>`, `<a href="${relLink(from, htmlName(sec.pages[0][0]))}">${esc(sec.name)}</a>`];
  if (parent && parent !== sec.pages[0][0]) crumbs.push(`<a href="${relLink(from, htmlName(parent))}">${esc(titleOf[parent])}</a>`);
  const i = ORDER.indexOf(rel);
  const near = (f, dir) => (f ? `<a class="tile pn ${dir}" href="${relLink(from, htmlName(f))}"><span>${dir === 'prev' ? '← Previous' : 'Next →'}</span><b>${esc(titleOf[f])}</b></a>` : '<span></span>');
  const box = infoBox(rel, details, from);
  const main = `<nav class="crumbs" aria-label="Breadcrumbs">${crumbs.join('<span aria-hidden="true">▸</span>')}</nav>
<h1>${esc(titleOf[rel])}</h1>
${lede}
${box ? `<div class="info-inline">${box}</div>` : ''}
${body}
<div class="pager">${near(ORDER[i - 1], 'prev')}${near(ORDER[i + 1], 'next')}</div>
<section class="tile improve">
  <p class="improve-title">Help improve these docs</p>
  <p>Something wrong, missing or hard to follow? <a href="${GITHUB}/edit/${BRANCH}/docs/${rel}">Edit this page on GitHub</a> or <a href="${GITHUB}/issues/new">tell us what's wrong</a>.</p>
</section>`;
  const side = (box ? `<div class="info-side">${box.replace(' id="details"', '')}</div>` : '') + sidebar(rel, from);
  return shell({ from, title: `${titleOf[rel]} · ClassDash docs`, description: plain(lede).slice(0, 200), main, side, right: toc(body) });
}

function homePage() {
  const from = 'index.html';
  ICON_ROOT = '../';
  const blocks = SECTIONS.map((s) => {
    const main = s.pages[0][0];
    const tops = s.pages.filter(([f]) => !isSub(f));
    const cols = tops.map(([f, d]) =>
      `<div class="hub-item"><a class="hub-link" href="${htmlName(f)}">${esc(titleOf[f])}</a>${d ? `<p>${esc(d)}</p>` : ''}</div>`).join('\n');
    // Pages in a subfolder (each service, each AI) get a full-width row of
    // small tiles under the panel's items, services with their logo.
    const subs = s.pages.filter(([g]) => isSub(g));
    const subRow = subs.length ? `<div class="hub-subs">${subs.map(([g]) => {
      const lg = logoOf(g);
      const pic = lg ? logoImg(lg, '../', '', 24) : icon(g.startsWith('ai/') ? 'ai' : 'calendar', 'sub-icon');
      return `<a class="pill hub-sub" href="${htmlName(g)}">${pic}<span>${esc(titleOf[g])}</span></a>`;
    }).join('')}</div>` : '';
    return `<section class="hub">
<h2><a href="${htmlName(main)}"><span class="pill hub-badge">${icon(s.icon)}</span>${esc(s.name)}<span class="hub-arrow" aria-hidden="true">▸</span></a></h2>
<div class="tile hub-panel"><div class="hub-items">${cols}</div>${subRow}</div>
</section>`;
  }).join('\n');
  const main = `<h1>Documentation</h1>
<p class="lede">ClassDash puts every assignment and grade from your school's sites on one page, on your own computer. These pages cover everything from installing it to setting up each service and the AI helper. You don't need to know how to code for any of it.</p>
<button type="button" class="tile search-hero search-open"><span class="search-glass" aria-hidden="true"></span>Search the docs<kbd>/</kbd></button>
<p class="start-here">New here? <a href="getting-started.html">Start with Getting started</a>: it takes about ten minutes.</p>
${blocks}`;
  return shell({ from, title: 'ClassDash docs', description: 'How to install, set up and use ClassDash.', main, side: sidebar('', from), wide: true });
}

// search.json: one entry per page section (title, heading, address, text).
function searchEntries(rel, html) {
  const from = htmlName(rel);
  const out = [];
  const parts = html.split(/(<h[23] id="[^"]+">[\s\S]*?<\/h[23]>)/);
  let head = '', id = '';
  for (const part of parts) {
    const h = part.match(/^<h[23] id="([^"]+)">([\s\S]*)<\/h[23]>$/);
    if (h) { id = h[1]; head = plain(h[2]).replace(/^#\s*/, ''); continue; }
    const text = plain(part);
    if (!text && !head) continue;
    out.push({ t: titleOf[rel], h: head, u: from + (id ? `#${id}` : ''), x: text.slice(0, 1500) });
  }
  return out;
}

fs.rmSync(OUT, { recursive: true, force: true });
const index = [];
for (const rel of docs) {
  const md = fs.readFileSync(path.join(DOCS, rel), 'utf8');
  const file = path.join(OUT, htmlName(rel));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, docPage(rel, md));
  index.push(...searchEntries(rel, parse(rel, md).html));
}
fs.writeFileSync(path.join(OUT, 'index.html'), homePage());
fs.writeFileSync(path.join(OUT, 'search.json'), JSON.stringify(index));
fs.writeFileSync(path.join(OUT, 'icons.css'), iconsCss());
console.log(`Built ${docs.length + 1} pages and ${index.length} search entries in ${path.relative(ROOT, OUT)}/`);
