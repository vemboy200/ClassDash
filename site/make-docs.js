// Builds the website's docs pages: every Markdown file in ../docs becomes an
// HTML page in site/docs/, in the landing page's look, with a sidebar of all
// the pages. Links between docs go to the built pages; links to anything else
// in the repo (CONTRIBUTING.md, src/...) go to that file on GitHub.
// Run: npm install --prefix site && node site/make-docs.js
const fs = require('fs'), path = require('path');
const { Marked } = require('marked');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT = path.join(__dirname, 'docs');
const GITHUB = 'https://github.com/vemboy200/ClassDash';
const BRANCH = 'v3';

// The sidebar, in the README's order. A page missing here still gets built and
// is listed at the end of its group, so a new doc never goes unlinked.
const NAV = [
  ['Start', [
    ['getting-started.md', 'Installing, the first run, keeping it running, updates'],
    ['dashboard.md', 'The page, keyboard shortcuts, assignments, reminders'],
  ]],
  ['Services', [
    ['services.md', 'A page for each one, and how they compare'],
    ['services/google-classroom.md'], ['services/canvas.md'], ['services/edpuzzle.md'],
    ['services/aequitas-q.md'], ['services/calendar-feed.md'],
    ['custom-services.md', "Adding a service ClassDash doesn't have, as a folder of your own code"],
  ]],
  ['Features', [
    ['calendar.md', 'Your school calendar and class schedule'],
    ['grades.md', 'Grades, their history and the Grades center'],
    ['workspace.md', 'PDFs, web pages and the AI pane'],
  ]],
  ['AI', [
    ['ai.md', 'A page for each AI, setting one up, picking a model, announcements, other AI apps'],
    ['ai-use.md', "What the AI will and won't do, and advice about AI and school"],
    ['ai/ollama.md'], ['ai/lm-studio.md'], ['ai/foundry-local.md'], ['ai/apple-intelligence.md'],
    ['ai/claude-code.md'], ['ai/codex.md'],
    ['ai/anthropic-api.md'], ['ai/openai-api.md'], ['ai/gemini-api.md'],
  ]],
  ['More', [
    ['data-handling.md', "What's stored where, where ClassDash connects, and how it reads your school sites"],
    ['api.md', 'Your schoolwork in a browser, on Home Assistant, or anything on your home network'],
    ['troubleshooting.md', 'When something goes wrong'],
  ]],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Every .md file under docs/, as paths relative to it with forward slashes.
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
const listed = new Set(NAV.flatMap(([, items]) => items.map(([f]) => f)));
for (const rel of docs) {
  if (listed.has(rel)) continue;
  const group = rel.startsWith('services/') ? 'Services' : rel.startsWith('ai/') ? 'AI' : 'More';
  NAV.find(([g]) => g === group)[1].push([rel]);
}
for (const [, items] of NAV) for (let i = items.length - 1; i >= 0; i--) if (!titleOf[items[i][0]]) items.splice(i, 1);

const htmlName = (rel) => rel.replace(/\.md$/, '.html');
// From the page `from` (a docs-relative .md path) to `to` (another one).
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

function render(rel, md) {
  const slug = slugger();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const id = slug(unesc(inner.replace(/<[^>]+>/g, '')));
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
      },
      // GitHub alerts: "> [!WARNING]" on a quote's first line.
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const m = body.match(/^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
        if (!m) return `<blockquote>\n${body}</blockquote>\n`;
        const kind = m[1];
        const rest = body.slice(m[0].length).replace(/^<\/p>\s*/, '');
        return `<div class="tile alert${kind === 'WARNING' || kind === 'CAUTION' ? ' warn' : ''}"><p class="alert-title">${ALERTS[kind]}</p>\n<p>${rest}</div>\n`.replace('<p><p>', '<p>');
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
  return marked.parse(md);
}

// A link in docs/<rel>: other docs go to their built page, other repo files to
// GitHub, web links and #anchors stay as they are.
function fixHref(rel, href) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href)) return href;
  const [p, hash = ''] = href.split('#');
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), p));
  const anchor = hash ? `#${hash}` : '';
  if (!target.startsWith('../') && target.endsWith('.md') && titleOf[target]) return relLink(rel, htmlName(target)) + anchor;
  const repoPath = path.posix.normalize(path.posix.join('docs', target));
  const kind = fs.existsSync(path.join(ROOT, repoPath)) && fs.statSync(path.join(ROOT, repoPath)).isDirectory() ? 'tree' : 'blob';
  return `${GITHUB}/${kind}/${BRANCH}/${repoPath}${anchor}`;
}

function sidebar(current) {
  // `current` is the .md path of the page, or '' for the docs home.
  const fromHtml = current ? htmlName(current) : 'index.html';
  const groups = NAV.map(([group, items]) => {
    const links = items.map(([f]) => {
      const here = f === current ? ' aria-current="page"' : '';
      const sub = f.includes('/') ? ' class="sub"' : '';
      return `<li${sub}><a href="${relLink(fromHtml, htmlName(f))}"${here}>${esc(titleOf[f])}</a></li>`;
    }).join('');
    return `<p class="nav-group">${group}</p><ul>${links}</ul>`;
  }).join('\n');
  const homeHere = current ? '' : ' aria-current="page"';
  return `<a class="nav-home" href="${relLink(fromHtml, 'index.html')}"${homeHere}>All docs</a>\n${groups}`;
}

function page({ current, title, description, body }) {
  const depth = current ? current.split('/').length - 1 : 0;
  const up = '../'.repeat(depth + 1); // from this page to the site's root
  const source = current ? `<p class="source"><a href="${GITHUB}/blob/${BRANCH}/docs/${current}">This page on GitHub</a></p>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ClassDash docs</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="${up}img/icons/app-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap">
<link rel="stylesheet" href="${up}frames.css">
<link rel="stylesheet" href="${up}style.css">
<link rel="stylesheet" href="${up}docs.css">
</head>
<body>

<header class="top">
  <div class="wrap">
    <a class="brand" href="${up}"><img class="px" src="${up}img/logo.png" alt="ClassDash" width="160" height="32"></a>
    <nav class="links">
      <a href="${up}docs/" aria-current="page">Docs</a>
      <a href="${GITHUB}">GitHub</a>
    </nav>
    <a class="btn primary" href="${up}#get">Download</a>
  </div>
</header>

<div class="wrap docs">
  <details class="docs-nav-toggle"><summary class="tile">All docs</summary><nav class="docs-nav">${sidebar(current)}</nav></details>
  <aside class="docs-side"><nav class="docs-nav">${sidebar(current)}</nav></aside>
  <main class="doc">
${body}
${source}
  </main>
</div>

<footer>
  <div class="wrap">
    <div>
      <p><b>ClassDash</b> is a personal project by a student, written with Claude (AI) and tested on real school accounts. Shared as-is, with no warranty: don't make it your only way of tracking deadlines.</p>
      <p>Not affiliated with Anthropic, Google, Instructure, Aequitas or Edpuzzle. Their names and logos belong to them.</p>
    </div>
    <div>
      <p>Licensed under AGPL-3.0</p>
      <p><a href="${GITHUB}">GitHub</a> · <a href="${GITHUB}/blob/main/CHANGELOG.md">Changelog</a></p>
    </div>
  </div>
</footer>

</body>
</html>
`;
}

// The first plain paragraph, for the page's description.
function summary(md) {
  const para = md.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^[#>|`\-*<]/.test(p));
  return (para || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').slice(0, 200);
}

fs.rmSync(OUT, { recursive: true, force: true });
for (const rel of docs) {
  const md = fs.readFileSync(path.join(DOCS, rel), 'utf8');
  const file = path.join(OUT, htmlName(rel));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, page({ current: rel, title: titleOf[rel], description: summary(md), body: render(rel, md) }));
}

// The docs home: every page with a line about it.
const home = NAV.map(([group, items]) => {
  const cards = items.filter(([, d]) => d).map(([f, d]) =>
    `<a class="tile doc-card" href="${htmlName(f)}"><b>${esc(titleOf[f])}</b><span>${esc(d)}</span></a>`).join('\n');
  const subs = items.filter(([, d]) => !d).map(([f]) => `<a href="${htmlName(f)}">${esc(titleOf[f])}</a>`).join(' · ');
  return `<h2 id="${group.toLowerCase()}">${group}</h2>\n<div class="doc-cards">${cards}</div>${subs ? `\n<p class="doc-subs">${subs}</p>` : ''}`;
}).join('\n');
fs.writeFileSync(path.join(OUT, 'index.html'), page({
  current: '', title: 'Docs', description: 'How to install, set up and use ClassDash.',
  body: `<h1>Docs</h1>\n<p class="lede-sm">How to install ClassDash, set it up, and use each part of it. New here? Start with <a href="getting-started.html">Getting started</a>.</p>\n${home}`,
}));

console.log(`Built ${docs.length + 1} pages in ${path.relative(ROOT, OUT)}/`);
