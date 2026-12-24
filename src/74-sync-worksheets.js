/**
 * The workspace's PDFs (46-workspace.js) between a computer and the one that
 * follows it. Both can be written on, together or while apart, so unlike the
 * rest of sync (58-sync.js, where the master's copy replaces the follower's)
 * this goes both ways, and writing that would be replaced is kept as a copy.
 *
 * All the deciding is the follower's (syncRound below). The master lists what
 * it has, hands it out, and takes changes that say which version they were
 * made on; one made on an older version is turned down, never written over.
 *
 * ── Which writing is newer ──
 *
 * Dates can't say it: two clocks differ, and a workspace left open holds all
 * of a page's writing in memory and saves it whole, so it can save an old
 * version later than a new one. So the page counts its changes in the file
 * itself: `seen` in ink.json is {session: changes}, one session per time a PDF
 * was opened. One version has everything the other has when none of its counts
 * is lower; when each has something the other doesn't, both were written on,
 * and both are kept. For writing from before `seen`, the version the two
 * computers last agreed on (state.json) decides instead.
 *
 * ── Files ──
 *
 * workspace/removed.json    PDFs removed here, so the other computer can tell
 *                           "removed" from "never had it" and "lost it"
 * workspace/.sync/state.json  on a follower: the writing last agreed on
 * workspace/.sync/<hash>.part  a PDF partly here. It's named after its contents,
 *                           so a copy cut off halfway goes on where it stopped.
 *
 * AI chats, the desk's layout and bookmarks, and saved web pages aren't copied.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PROJECT_ROOT } = require('./00-project-root.js');

const DIR = path.join(PROJECT_ROOT, 'workspace');
const TEMP = path.join(DIR, '.sync');
const REMOVED_FILE = path.join(DIR, 'removed.json');
const STATE_FILE = path.join(TEMP, 'state.json');
const ROUTE = '/api/sync/worksheets';

const CHUNK = 2 * 1024 * 1024;
const MAX_PDF = 200 * 1024 * 1024;   // the same as opening one, 46-workspace.js
const MAX_INK = 64 * 1024 * 1024;
const MAX_REMOVED = 500;
const PART_DAYS = 14;

const isId = id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id);
const isHash = h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const fileOf = (id, name) => path.join(DIR, id, name);
const sizeOf = file => { try { return fs.statSync(file).size; } catch { return 0; } };

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

/** Written whole or not at all, beside the file and then moved over it. */
function writeWhole(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, data);
  fs.renameSync(temp, file);
}

// ── What's here ──

/** A file's hash, read a piece at a time (a PDF can be 200 MB). */
function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const piece = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try { for (let n; (n = fs.readSync(fd, piece, 0, piece.length, null)) > 0;) hash.update(piece.subarray(0, n)); } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

// Only what changed is read again: this is asked every few seconds.
const known = new Map();
function remembered(file, read) {
  const stat = fs.statSync(file);
  const was = known.get(file);
  if (was && was.size === stat.size && was.mtimeMs === stat.mtimeMs && was.ino === stat.ino) return was;
  const now = { size: stat.size, mtimeMs: stat.mtimeMs, ino: stat.ino, ...read(file) };
  known.set(file, now);
  return now;
}

function cleanSeen(seen) {
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) return null;
  return Object.fromEntries(Object.entries(seen).filter(([, n]) => Number.isFinite(n)));
}

function inkFacts(data) {
  let seen = null;
  try { seen = cleanSeen(JSON.parse(data.toString('utf8')).seen); } catch { /* unreadable: compared by its hash only */ }
  return { hash: sha(data), seen };
}

/** One PDF as the other computer hears of it, or null when it isn't whole. */
function describe(id) {
  const meta = readJson(fileOf(id, 'meta.json'), null);
  if (!meta) return null;
  let pdf;
  try { pdf = remembered(fileOf(id, 'source.pdf'), f => ({ hash: hashFile(f) })); } catch { return null; }
  let ink = null;
  try { ink = remembered(fileOf(id, 'ink.json'), f => inkFacts(fs.readFileSync(f))); } catch { /* not written on */ }
  return {
    title: String(meta.title || id), fileName: String(meta.fileName || ''), addedAt: meta.addedAt || null,
    pdf: pdf.hash, size: pdf.size,
    ink: ink && ink.hash, seen: ink ? ink.seen : {}, editedAt: ink ? Math.round(ink.mtimeMs) : null,
  };
}

function readRemoved() {
  const saved = readJson(REMOVED_FILE, {});
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

/** {docs: {id: ...}, removed: {id: when}} */
function list() {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch { /* no workspace yet */ }
  const docs = {};
  for (const id of names.filter(isId).sort()) {
    const doc = describe(id);
    if (doc) docs[id] = doc;
  }
  return { docs, removed: readRemoved() };
}

/** Changes whenever something the other computer should hear about does. */
function version() {
  const { docs, removed } = list();
  return sha(JSON.stringify([Object.entries(docs).map(([id, d]) => [id, d.pdf, d.ink]), Object.keys(removed).sort()]));
}

/** Someone removed a PDF here (removeDoc in 46-workspace.js). */
function noteRemoved(id, now = new Date()) {
  const all = Object.entries({ ...readRemoved(), [id]: now.toISOString() })
    .sort((a, b) => String(a[1]).localeCompare(String(b[1]))).slice(-MAX_REMOVED);
  writeWhole(REMOVED_FILE, JSON.stringify(Object.fromEntries(all), null, 2));
}

function forgetRemoved(id) {
  const all = readRemoved();
  if (!(id in all)) return;
  delete all[id];
  writeWhole(REMOVED_FILE, JSON.stringify(all, null, 2));
}

// ── Putting things in place ──

/** The PDF with these contents, if it's in the workspace already. */
function pdfWith(hash) {
  for (const [id, doc] of Object.entries(list().docs)) if (doc.pdf === hash) return fileOf(id, 'source.pdf');
  return null;
}
const partFile = hash => path.join(TEMP, `${hash}.part`);
const isWholePart = hash => sizeOf(partFile(hash)) > 0 && hashFile(partFile(hash)) === hash;

/** Makes a PDF's folder: ready beside the others first, then moved into place,
 *  so one that's half made is never listed or opened. */
function putDoc(id, meta, pdfHash, ink) {
  const staged = path.join(TEMP, `new-${id}`);
  fs.rmSync(staged, { recursive: true, force: true });
  fs.mkdirSync(staged, { recursive: true });
  const here = pdfWith(pdfHash);
  if (here) fs.copyFileSync(here, path.join(staged, 'source.pdf'), fs.constants.COPYFILE_FICLONE);
  else fs.renameSync(partFile(pdfHash), path.join(staged, 'source.pdf'));
  fs.writeFileSync(path.join(staged, 'meta.json'), JSON.stringify({
    id, title: String(meta.title || id).slice(0, 300), fileName: String(meta.fileName || '').slice(0, 300), addedAt: meta.addedAt || new Date().toISOString(),
  }, null, 2));
  if (ink) {
    fs.writeFileSync(path.join(staged, 'ink.json'), ink);
    keepDate(path.join(staged, 'ink.json'), meta.editedAt);
  }
  // Something half there (its PDF gone, say) is moved aside, since it can have
  // writing in it. A whole one is never replaced: the rename below fails.
  if (fs.existsSync(path.join(DIR, id)) && !describe(id)) fs.renameSync(path.join(DIR, id), path.join(TEMP, `broken-${id}-${Date.now()}`));
  fs.renameSync(staged, path.join(DIR, id));
}

/** "edited …" in the list goes by the file's date. */
function keepDate(file, ms) {
  if (Number.isFinite(ms) && ms > 0) fs.utimesSync(file, new Date(ms), new Date(ms));
}

/** Replaces the writing, only if it's still the version expected. */
function putInk(id, expected, data, editedAt) {
  const now = describe(id);
  if (!now || now.ink !== expected) return false;
  writeWhole(fileOf(id, 'ink.json'), data);
  keepDate(fileOf(id, 'ink.json'), editedAt);
  return true;
}

/** Adds the next piece of a PDF. Answers how much of it is here. */
function addPart(hash, offset, data, size) {
  if (pdfWith(hash)) return size;
  const file = partFile(hash);
  const have = sizeOf(file);
  if (data.length && offset === have && have + data.length <= size) {
    fs.mkdirSync(TEMP, { recursive: true });
    fs.appendFileSync(file, data);
  }
  const now = sizeOf(file);
  if (now < size) return now;
  if (now === size && hashFile(file) === hash) return size;
  // Wrong all through: started over rather than kept wrong forever.
  fs.rmSync(file, { force: true });
  throw Object.assign(new Error('the PDF did not arrive whole'), { startOver: true });
}

/** Parts nobody came back for. */
function clearOldParts(now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(TEMP); } catch { return; }
  for (const name of names.filter(n => n.endsWith('.part'))) {
    try { if (now - fs.statSync(path.join(TEMP, name)).mtimeMs > PART_DAYS * 864e5) fs.unlinkSync(path.join(TEMP, name)); } catch { /* gone */ }
  }
}

// ── The master's answers ──

function readBody(req, most) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > most) { reject(new Error('too large')); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('cut off')));
  });
}

/**
 * The routes under /api/sync/worksheets (17-api.js), for a paired follower only:
 *   GET                            list()
 *   GET  /pdf?doc=&offset=         a piece of the PDF
 *   GET  /ink?doc=                 its writing
 *   POST /pdf?hash=&size=&offset=  a piece of one: {have}, how much is here
 *   POST /doc?doc=&pdf=&...        a new one, its PDF here already; body: its writing
 *   POST /ink?doc=&base=           new writing, made on `base`: 409 if that's not what's here
 *   POST /remove?doc=&base=        the same for removing it
 */
async function serve(req, res, respond) {
  const url = new URL(req.url, 'https://classdash.invalid');
  const what = `${req.method} ${url.pathname.slice(ROUTE.length)}`;
  const q = name => url.searchParams.get(name) || '';
  const sendRaw = data => { res.setHeader('Content-Type', 'application/octet-stream'); res.writeHead(200).end(data); };
  if (what === 'GET ') return respond(200, list());
  if (what === 'POST /pdf') {
    const size = Number(q('size')), offset = Number(q('offset'));
    if (!isHash(q('hash')) || !Number.isInteger(size) || size < 1 || size > MAX_PDF || !Number.isInteger(offset)) return respond(400, { error: 'expected hash, size and offset' });
    return respond(200, { have: addPart(q('hash'), offset, await readBody(req, CHUNK), size) });
  }
  const id = q('doc');
  if (!isId(id)) return respond(400, { error: 'expected a PDF id' });
  if (what === 'POST /doc') {
    const ink = await readBody(req, MAX_INK);
    if (!isHash(q('pdf'))) return respond(400, { error: 'expected the PDF hash' });
    if (describe(id)) return respond(409, { error: 'already here' });
    if (!pdfWith(q('pdf')) && !isWholePart(q('pdf'))) return respond(409, { error: 'its PDF is not here' });
    putDoc(id, { title: q('title'), fileName: q('fileName'), addedAt: q('addedAt'), editedAt: Number(q('editedAt')) }, q('pdf'), ink.length ? ink : null);
    forgetRemoved(id);
    return respond(200, { ok: true });
  }
  if (what === 'POST /ink') {
    const ink = await readBody(req, MAX_INK);
    if (!ink.length) return respond(400, { error: 'expected the writing' });
    return putInk(id, q('base') || null, ink, Number(q('editedAt'))) ? respond(200, { ok: true }) : respond(409, { error: 'changed here' });
  }
  const doc = describe(id);
  if (!doc) return respond(404, { error: 'not here' });
  if (what === 'POST /remove') {
    if (doc.ink !== (q('base') || null)) return respond(409, { error: 'changed here' });
    fs.rmSync(path.join(DIR, id), { recursive: true, force: true });
    noteRemoved(id);
    return respond(200, { ok: true });
  }
  if (what === 'GET /ink') return doc.ink ? sendRaw(fs.readFileSync(fileOf(id, 'ink.json'))) : respond(404, { error: 'not written on' });
  if (what === 'GET /pdf') {
    const offset = Number(q('offset'));
    if (!Number.isInteger(offset) || offset < 0) return respond(400, { error: 'expected offset' });
    const piece = Buffer.alloc(Math.max(0, Math.min(CHUNK, doc.size - offset)));
    const fd = fs.openSync(fileOf(id, 'source.pdf'), 'r');
    let n;
    try { n = fs.readSync(fd, piece, 0, piece.length, offset); } finally { fs.closeSync(fd); }
    return sendRaw(piece.subarray(0, n));
  }
  return respond(404, { error: 'no such route' });
}

// ── The follower's side ──

const hasAll = (a, b) => Object.entries(b).every(([session, n]) => (a[session] || 0) >= n);

/** What to do about writing that differs: 'take' the master's, 'send' this
 *  computer's, or keep 'both'. `base` is the hash last agreed on, if ever. */
function compareInk(mine, theirs, base) {
  if (!mine.ink) return 'take';
  if (!theirs.ink) return 'send';
  if (mine.seen && theirs.seen) {
    const older = hasAll(theirs.seen, mine.seen), newer = hasAll(mine.seen, theirs.seen);
    if (older !== newer) return older ? 'take' : 'send';
    if (!older) return 'both';
  }
  if (base !== undefined && mine.ink === base) return 'take';
  if (base !== undefined && theirs.ink === base) return 'send';
  return 'both';
}

/** Whether two versions have the same writing on them: opening a PDF saves it
 *  with nothing written, on each computer. */
function sameWriting(a, b) {
  const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
  const pages = data => JSON.stringify(sorted(Object.fromEntries(Object.entries(JSON.parse(data.toString('utf8')).pages || {}).filter(([, items]) => items && items.length))));
  try { return pages(a) === pages(b); } catch { return false; }
}

/** Keeps this computer's writing beside the master's, as a PDF of its own. Its
 *  id comes from what's in it, so being cut off right after doesn't make two. */
function keepCopy(id, doc, ink, computer) {
  const { t } = require('./18-language.js');
  const copyId = sha(`copy\n${id}\n${sha(ink)}`).slice(0, 16);
  if (describe(copyId)) return copyId;
  const titles = new Set(Object.values(list().docs).map(d => d.title));
  let title = t('wsCopyFrom', doc.title, computer);
  for (let n = 2; titles.has(title); n++) title = t('wsCopyFrom', doc.title, `${computer} ${n}`);
  putDoc(copyId, { title, fileName: doc.fileName, addedAt: new Date().toISOString(), editedAt: doc.editedAt }, doc.pdf, ink);
  return copyId;
}

/**
 * Brings the PDFs here and on the master in line, once. `request(path, options)`
 * asks the master and answers {status, body}; `alive()` turning false stops it
 * between steps. Answers {changed, again}: how much changed here, and whether to
 * go round again now (something moved underneath it, or a copy has to go across).
 */
async function syncRound({ request, fp, computer, alive = () => true, log = () => {} }) {
  const ask = async (urlPath, params = {}, options = {}) => {
    if (!alive()) throw new Error('stopped');
    const r = await request(`${ROUTE}${urlPath}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined))}`, options);
    if (r.status === 200 || r.status === 409) return r;
    throw Object.assign(new Error(`answered ${r.status}`), { answered: true });
  };
  const json = r => JSON.parse(r.body.toString('utf8'));
  const theirs = json(await ask(''));
  const mine = list();
  const saved = readJson(STATE_FILE, {});
  const agreed = saved.fp === fp && saved.docs ? saved.docs : {};
  const saveState = () => writeWhole(STATE_FILE, JSON.stringify({ fp, docs: agreed }));
  const agree = (id, ink) => { agreed[id] = ink; saveState(); };
  let changed = 0, again = false;
  clearOldParts();

  /** Gets the PDF with this hash here, going on from any part of it that is. */
  const fetchPdf = async (id, doc) => {
    if (doc.size > MAX_PDF) throw new Error('too large');
    for (let have = addPart(doc.pdf, 0, Buffer.alloc(0), doc.size); have < doc.size;) {
      const piece = (await ask('/pdf', { doc: id, offset: have }, { timeout: 60 * 1000 })).body;
      if (!piece.length) throw new Error('the PDF ended early');
      have = addPart(doc.pdf, have, piece, doc.size);
    }
  };
  const sendPdf = async (id, doc) => {
    const at = offset => ({ hash: doc.pdf, size: doc.size, offset });
    const fd = fs.openSync(fileOf(id, 'source.pdf'), 'r');
    try {
      let have = json(await ask('/pdf', at(0), { method: 'POST', body: Buffer.alloc(0) })).have;
      while (have < doc.size) {
        const piece = Buffer.alloc(Math.min(CHUNK, doc.size - have));
        fs.readSync(fd, piece, 0, piece.length, have);
        const next = json(await ask('/pdf', at(have), { method: 'POST', body: piece, timeout: 60 * 1000 })).have;
        if (!(next > have)) throw new Error('the PDF was not taken');
        have = next;
      }
    } finally { fs.closeSync(fd); }
  };
  /** Their writing, or null when it changed since they listed it. */
  const fetchInk = async (id, doc) => {
    const data = (await ask('/ink', { doc: id }, { timeout: 60 * 1000 })).body;
    return sha(data) === doc.ink ? data : null;
  };

  const one = async (id, here, there) => {
    if (here && there) {
      if (here.ink === there.ink) { if (agreed[id] !== here.ink) agree(id, here.ink); return; }
      let how = compareInk(here, there, agreed[id]);
      if (how === 'send') {
        const ink = fs.readFileSync(fileOf(id, 'ink.json'));
        if (sha(ink) !== here.ink) { again = true; return; }
        const r = await ask('/ink', { doc: id, base: there.ink, editedAt: here.editedAt }, { method: 'POST', body: ink, timeout: 60 * 1000 });
        if (r.status === 409) again = true; else agree(id, here.ink);
        return;
      }
      const ink = await fetchInk(id, there);
      if (!ink) { again = true; return; }
      if (how === 'both') {
        const own = fs.readFileSync(fileOf(id, 'ink.json'));
        if (sha(own) !== here.ink) { again = true; return; }
        if (!sameWriting(own, ink)) {
          keepCopy(id, here, own, computer);
          log('a worksheet was written on here and on the master: both are kept');
          again = true;
        }
      }
      if (putInk(id, here.ink, ink, there.editedAt)) { agree(id, there.ink); changed++; } else again = true;
      return;
    }
    if (there) {
      if (mine.removed[id] && id in agreed && there.ink === agreed[id]) {
        const r = await ask('/remove', { doc: id, base: there.ink }, { method: 'POST', body: Buffer.alloc(0) });
        if (r.status === 200) { delete agreed[id]; saveState(); forgetRemoved(id); return; }
        // Written on there since: it comes back.
      }
      await fetchPdf(id, there);
      const ink = there.ink ? await fetchInk(id, there) : null;
      if (there.ink && !ink) { again = true; return; }
      if (describe(id)) { again = true; return; }
      putDoc(id, there, there.pdf, ink);
      forgetRemoved(id);
      agree(id, there.ink);
      changed++;
      return;
    }
    if (theirs.removed[id] && id in agreed && here.ink === agreed[id]) {
      const now = describe(id);
      if (now && now.ink !== here.ink) { again = true; return; }
      fs.rmSync(path.join(DIR, id), { recursive: true, force: true });
      delete agreed[id];
      saveState();
      changed++;
      return;
    }
    await sendPdf(id, here);
    const ink = here.ink ? fs.readFileSync(fileOf(id, 'ink.json')) : Buffer.alloc(0);
    if (here.ink && sha(ink) !== here.ink) { again = true; return; }
    const r = await ask('/doc', { doc: id, pdf: here.pdf, title: here.title, fileName: here.fileName, addedAt: here.addedAt, editedAt: here.editedAt }, { method: 'POST', body: ink, timeout: 60 * 1000 });
    if (r.status === 409) again = true; else agree(id, here.ink);
  };

  // Writing first, whole PDFs after it and the small ones first, so a big one
  // never holds up the rest.
  const ids = [...new Set([...Object.keys(mine.docs), ...Object.keys(theirs.docs)])].filter(isId);
  const cost = id => (mine.docs[id] && theirs.docs[id] ? 0 : (mine.docs[id] || theirs.docs[id]).size);
  let failed = null;
  for (const id of ids.sort((a, b) => cost(a) - cost(b))) {
    try { await one(id, mine.docs[id], theirs.docs[id]); } catch (e) {
      // One that can't be copied isn't a reason to leave out the others; no
      // connection is.
      if (!e.answered && !e.startOver && !e.code) throw e;
      if (/^E(CONN|PIPE|HOST|NET|TIMEDOUT)/.test(e.code || '')) throw e;
      failed = e;
      log(`a worksheet was not copied: ${e.message}`);
    }
  }
  if (failed) throw failed;
  return { changed, again };
}

/**
 * Whether the two computers' PDFs may mix: not when this one was set to follow
 * a different account on purpose (it can be someone else's), since following
 * otherwise only ever copies the master's things here, not the other way. The
 * account it had is the one set aside: the shared settings are the master's now.
 */
function mayMix(m, sync = require('./58-sync.js')) {
  const own = readJson(path.join(sync.ASIDE_DIR, 'settings.json'), null);
  return sync.sameAccount(m.account, own ? sync.accountKey(own) : undefined);
}

/**
 * Keeps the PDFs in line while connected (59-sync-follow.js). Beside the rest of
 * the copying, not in it: a big PDF takes a while, and hiding a card shouldn't
 * wait for it. `heard(version)` after every copy, with the master's version (none
 * from an older one, which has no worksheets to give).
 */
const LOOK_EVERY_MS = 5000;
const RETRY_MS = 30 * 1000;
function follow({ request, m, log = () => {} }) {
  const { computerName } = require('./36-api-discovery.js');
  let stopped = false, running = false, theirs = null, done = '', retryAt = 0;
  const look = async () => {
    if (stopped || running || !theirs || Date.now() < retryAt) return;
    if (`${theirs} ${version()}` === done) return;
    running = true;
    try {
      if (!mayMix(m)) { theirs = null; return; }
      for (let rounds = 0; rounds < 5 && !stopped; rounds++) {
        const asked = theirs;
        const result = await syncRound({ request, fp: m.fp, computer: computerName(), alive: () => !stopped, log: line => log(`sync: ${line}`) });
        if (result.changed) log(`sync: ${result.changed} worksheets changed`);
        // What it sent makes the master's version this one's; anything else
        // there is heard about, and looked at then.
        if (!result.again) { done = `${asked} ${version()}`; break; }
      }
    } catch (e) {
      if (!stopped) log(`sync: worksheets not finished, trying again: ${e.message}`);
      retryAt = Date.now() + RETRY_MS;
    } finally { running = false; }
  };
  const timer = setInterval(look, LOOK_EVERY_MS);
  timer.unref();
  return {
    heard(version) { theirs = version || null; look(); },
    stop() { stopped = true; clearInterval(timer); },
  };
}

module.exports = { ROUTE, CHUNK, STATE_FILE, REMOVED_FILE, list, version, noteRemoved, serve, compareInk, syncRound, mayMix, follow };
