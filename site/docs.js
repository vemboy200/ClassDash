// The docs pages' search box and the "On this page" highlight. The search
// index (docs/search.json, made by make-docs.js) is only loaded the first
// time the search box opens.
(() => {
  const root = document.body.dataset.root || '';
  const dialog = document.querySelector('dialog.search');
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('.search-results');
  let index = null, sel = 0;

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const words = (q) => q.toLowerCase().split(/\s+/).filter((w) => w.length > 1 || /\d/.test(w));

  function highlight(text, ws) {
    let html = esc(text);
    for (const w of ws) html = html.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
    return html;
  }

  // Every word has to appear somewhere; a word in the page title counts most.
  function search(q) {
    const ws = words(q);
    if (!ws.length) return [];
    const hits = [];
    for (const e of index) {
      const t = e.t.toLowerCase(), h = e.h.toLowerCase(), x = e.x.toLowerCase();
      let score = 0;
      for (const w of ws) {
        const s = (t.includes(w) ? 10 : 0) + (h.includes(w) ? 6 : 0) + (x.includes(w) ? 1 : 0);
        if (!s) { score = 0; break; }
        score += s;
      }
      if (score) hits.push({ e, score: score + (e.h ? 0 : 2) });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, 12).map(({ e }) => {
      const x = e.x.toLowerCase();
      const at = Math.max(0, Math.min(...ws.map((w) => (x.indexOf(w) + 1 || Infinity) - 1)) - 40);
      const snip = isFinite(at) ? (at > 0 ? '…' : '') + e.x.slice(at, at + 160) + '…' : e.x.slice(0, 160);
      return { href: root + 'docs/' + e.u, title: e.h || e.t, where: e.h ? e.t : '', snip: highlight(snip, ws), ws };
    });
  }

  function show() {
    const q = input.value.trim();
    if (!q) { list.innerHTML = ''; return; }
    if (!index) { list.innerHTML = '<li class="none">Loading…</li>'; return; }
    const res = search(q);
    sel = 0;
    list.innerHTML = res.length
      ? res.map((r, i) => `<li><a href="${esc(r.href)}"${i ? '' : ' class="sel"'}>${r.where ? `<span class="where">${esc(r.where)}</span>` : ''}<b>${highlight(r.title, r.ws)}</b><span class="snip">${r.snip}</span></a></li>`).join('')
      : `<li class="none">Nothing found for “${esc(q)}”.</li>`;
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    input.focus(); input.select();
    if (!index) {
      fetch(root + 'docs/search.json').then((r) => r.json()).then((j) => { index = j; show(); })
        .catch(() => { list.innerHTML = '<li class="none">The search couldn’t load. Try again in a moment.</li>'; });
    }
  }

  document.querySelectorAll('.search-open').forEach((b) => b.addEventListener('click', open));
  input.addEventListener('input', show);
  input.addEventListener('keydown', (ev) => {
    const links = [...list.querySelectorAll('a')];
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!links.length) return;
      links[sel]?.classList.remove('sel');
      sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links[sel].classList.add('sel');
      links[sel].scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (links[sel]) location.href = links[sel].href;
    }
  });
  list.addEventListener('click', (ev) => { if (ev.target.closest('a')) dialog.close(); });
  dialog.addEventListener('click', (ev) => { if (ev.target === dialog) dialog.close(); });
  document.addEventListener('keydown', (ev) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((ev.key === '/' && !typing) || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); open(); }
  });

  // "On this page": mark the section being read.
  const tocLinks = [...document.querySelectorAll('.toc a')];
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const heads = tocLinks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
    const mark = () => {
      let cur = heads[0];
      for (const h of heads) if (h.getBoundingClientRect().top < 120) cur = h;
      tocLinks.forEach((a) => a.classList.toggle('active', a.hash === '#' + cur.id));
    };
    new IntersectionObserver(mark, { rootMargin: '0px 0px -60% 0px' }).observe(document.querySelector('.doc'));
    heads.forEach((h) => new IntersectionObserver(mark, { rootMargin: '-80px 0px -70% 0px' }).observe(h));
    addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true });
    mark();
  }
})();
