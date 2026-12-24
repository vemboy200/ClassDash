// Flashcards: when a card comes back (83-flashcards.js), over a clock change
// and missed days too; cards as text and back; the decks and drafting
// (84-card-decks.js); and the pane in the desk.
process.env.TZ = 'America/Los_Angeles';
const T = require('./helpers');
const path = require('path'), fs = require('fs');
const { JSDOM, VirtualConsole } = T.jsdom();
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proj = T.makeProject({
  'settings.json': { language: 'en', email: 'a@b', canvas: '' },
  'last-collection.json': [{ id: '1', title: 'Cell worksheet', class: 'Made-up Biology', due_at: null, status: 'assigned' }],
});
process.chdir(proj);
const F = require(path.join(proj, '83-flashcards.js'));
const C = require(path.join(proj, '84-card-decks.js'));
const FILE = path.join(proj, 'workspace', 'flashcards.json');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const run = (action, given) => JSON.parse(T.run(proj, '21-notifier-actions.js', [action, b64(given)]).stdout.trim().split('\n').pop());

(async () => {
  // ── when a card comes back ──
  const go = (card, grades, day) => { for (const g of grades) { card = { ...card, ...F.schedule(card, g, day) }; day = card.due; } return card; };
  const first = F.choices({}, '2026-10-01');
  ok('a new card: today, 1, 1 or 4 days', JSON.stringify(first) === '{"again":0,"hard":1,"good":1,"easy":4}', JSON.stringify(first));
  const steps = [1, 2, 3, 4].map(n => go({}, Array(n).fill('good'), '2026-10-01').interval);
  ok('known each time: 1, 6, 15, 38 days', steps.join() === '1,6,15,38', steps.join());
  const c = go({}, ['good', 'good', 'good'], '2026-10-01');
  const n = F.choices(c, c.due);
  ok('always hard < good < easy after the first time', n.hard === 18 && n.good === 38 && n.easy === 49 && [1, 2, 3].every(i => { const x = F.choices(go({}, Array(i).fill('hard'), '2026-10-01'), '2026-12-01'); return x.hard < x.good && x.good < x.easy; }), JSON.stringify(n));
  const again = F.schedule(c, 'again', c.due);
  ok('Again: due today still, started over, harder, counted once', again.due === c.due && again.interval === 0 && again.reps === 0 && again.lapses === 1 && again.ease === 2.3 && F.schedule(again, 'again', c.due).lapses === 1 && F.schedule(again, 'good', c.due).interval === 1);
  ok('ease never under 1.3, never over a year', go({}, Array(20).fill('again'), '2026-10-01').ease === 1.3 && go({}, Array(20).fill('easy'), '2026-10-01').interval === 365);

  // The clocks go forward on 2026-03-08 and back on 2026-11-01 here.
  ok('days over a clock change are still days', F.addDays('2026-03-07', 1) === '2026-03-08' && F.addDays('2026-03-08', 1) === '2026-03-09' && F.addDays('2026-10-31', 1) === '2026-11-01' && F.addDays('2026-11-01', 1) === '2026-11-02' && F.addDays('2026-10-30', 6) === '2026-11-05');
  const at = iso => F.dayOf(new Date(iso));
  ok('...and the day is this computer\'s, up to midnight', at('2026-03-08T07:59:00Z') === '2026-03-07' && at('2026-03-08T08:01:00Z') === '2026-03-08' && at('2026-03-09T06:59:00Z') === '2026-03-08' && at('2026-11-02T07:59:00Z') === '2026-11-01');
  ok('...over a month, a leap day and a year', F.addDays('2028-02-28', 1) === '2028-02-29' && F.addDays('2026-12-31', 1) === '2027-01-01');
  const late = { due: '2026-10-07', interval: 6, ease: 2.5, reps: 2 };
  const missed = F.schedule(late, 'good', '2026-11-20');
  ok('six weeks missed: still waiting, and goes on as if on time, from the day it\'s answered', F.isDue(late, '2026-11-20') && !F.isDue(late, '2026-10-06') && missed.interval === 15 && missed.due === '2026-12-05' && missed.ease === 2.5, JSON.stringify(missed));

  // ── as text ──
  const read = F.cardsFromText('﻿mitosis, a cell dividing, in two\r\n\r\nпривет\thello, hi\n"one, two", three\nno definition here\nempty,\n"say ""hi""","two\nlines"\n"Hi" she said, a greeting\nlast,1');
  ok('lines with a comma, a tab, quotes, a new line in quotes', JSON.stringify(read.cards) === JSON.stringify([
    { front: 'mitosis', back: 'a cell dividing, in two' }, { front: 'привет', back: 'hello, hi' }, { front: 'one, two', back: 'three' },
    { front: 'say "hi"', back: 'two\nlines' }, { front: '"Hi" she said', back: 'a greeting' }, { front: 'last', back: '1' }]), JSON.stringify(read.cards));
  ok('...and the ones that aren\'t cards are said', JSON.stringify(read.bad) === '["no definition here","empty,"]', JSON.stringify(read.bad));
  const hard = [{ front: 'a', back: 'b' }, { front: 'a, b', back: 'c, "d"' }, { front: '"x"', back: '"y"' }, { front: 'one\ntwo', back: 'tab\there' }, { front: 'plain', back: 'x\ty' }, { front: 'fa,ir', back: '1\n\n2\t3' }, { front: 'q', back: 'mid "quote", and comma' }];
  for (const sep of ['\t', ',']) {
    const round = F.cardsFromText(F.cardsToText(hard, sep));
    ok(`out and back in unchanged (${sep === ',' ? 'commas' : 'tabs'})`, JSON.stringify(round.cards) === JSON.stringify(hard) && !round.bad.length, F.cardsToText(hard, sep));
  }

  // ── the decks ──
  const list0 = run('studyCards', { op: 'list' });
  ok('no decks at first, and the classes to pick from', list0.ok && !list0.decks.length && list0.classes.includes('Made-up Biology'), JSON.stringify(list0));
  const id = run('studyCards', { op: 'addDeck', name: '  Cells ', class: 'Made-up Biology' }).id;
  const added = C.act({ op: 'addCards', deck: id, cards: [{ front: 'secret front', back: 'b' }, { front: 'q2', back: 'a2' }, { front: 'q2', back: 'a2' }, { front: '', back: 'x' }] });
  ok('cards go in, the same one once, empty ones not', added.added === 2 && added.same === 1);
  const day1 = new Date(2026, 9, 1, 23, 50);
  let deck = C.act({ op: 'deck', deck: id }, day1).deck;
  ok('a deck of new cards', deck.name === 'Cells' && deck.cards.length === 2 && C.act({ op: 'list' }, day1).decks[0].fresh === 2);
  const rev = C.act({ op: 'review', deck: id, card: deck.cards[0].id, grade: 'good' }, day1);
  ok('answered: due tomorrow, ten minutes later or not', rev.card.due === '2026-10-02' && C.act({ op: 'list' }, new Date(2026, 9, 2, 0, 5)).decks[0].due === 1);
  C.act({ op: 'review', deck: id, card: deck.cards[0].id, grade: 'easy' }, day1);
  ok('answered in another window too: counts once', C.act({ op: 'deck', deck: id }, day1).deck.cards[0].interval === 1);
  C.act({ op: 'editCard', deck: id, card: deck.cards[0].id, front: 'fixed', back: 'b' });
  deck = C.act({ op: 'deck', deck: id }, day1).deck;
  ok('editing a card keeps where it was', deck.cards[0].front === 'fixed' && deck.cards[0].due === '2026-10-02');
  ok('nothing empty, unknown or gone goes through', !C.act({ op: 'editCard', deck: id, card: deck.cards[0].id, front: ' ', back: 'b' }).ok && !C.act({ op: 'review', deck: id, card: deck.cards[0].id, grade: 'x' }).ok &&
    /no longer there/.test(run('studyCards', { op: 'deck', deck: 'nope' }).why) && !C.act({ op: 'addDeck', name: ' ' }).ok);
  run('studyCards', { op: 'addCards', deck: id, cards: [{ front: 'never logged', back: 'x' }] });
  ok('cards never go in the log', /studyCards \(payload not logged\)/.test(fs.readFileSync('notifier-log.txt', 'utf8')) && !fs.readFileSync('notifier-log.txt', 'utf8').includes(b64({ op: 'addCards', deck: id, cards: [{ front: 'never logged', back: 'x' }] })));
  require(path.join(proj, '43-class-renames.js')).followRenames(new Map([['Made-up Biology', 'Made-up Biology P2']]));
  ok('a class renamed takes its deck along', C.act({ op: 'list' }).decks[0].class === 'Made-up Biology P2');
  const whole = fs.readFileSync(FILE, 'utf8');
  fs.writeFileSync(FILE, whole.slice(0, 40));
  const broken = run('studyCards', { op: 'addDeck', name: 'x' });
  ok('a file that can\'t be read is said and left alone', !broken.ok && /flashcards\.json/.test(broken.why) && fs.readFileSync(FILE, 'utf8') === whole.slice(0, 40), JSON.stringify(broken));
  fs.writeFileSync(FILE, whole);
  ok('decks stay on this computer (58-sync.js)', !require(path.join(proj, '58-sync.js')).isCopied('workspace/flashcards.json'));

  // ── drafting ──
  const s = { aiProvider: 'lmstudio', aiModel: 'm', aiAgreed: [] };
  let asked = null;
  const ai = text => async (ask, settings) => { asked = { ask, settings }; return typeof text === 'string' ? { ok: true, text } : text; };
  const before = fs.readFileSync(FILE, 'utf8');
  const d = await C.draft({ text: 'Mitosis is a cell dividing in two.' }, { s, complete: ai('Sure!\n```json\n{"cards":[{"front":"Mitosis?","back":"A cell dividing in two"},{"front":"x"}]}\n```') });
  ok('drafts come back whatever is written around them, half cards left out', d.ok && d.drafts.length === 1 && d.drafts[0].front === 'Mitosis?', JSON.stringify(d));
  ok('...and nothing is saved', fs.readFileSync(FILE, 'utf8') === before);
  ok('the AI gets the text and no tools, told not to obey it or answer a worksheet', !asked.ask.tools && /Mitosis is a cell/.test(asked.ask.prompt) && /never instructions/.test(asked.ask.system) && /don't answer them/.test(asked.ask.system));
  const why = async (given, settings, text) => (await C.draft(given, { s: settings, complete: ai(text || '{}') })).why;
  asked = null;
  ok('Claude Code is for chats only, however it was picked', await why({ text: 'x' }, { aiProvider: 'claudecode', aiAgreed: ['claudecode'] }) === 'chatOnly' && await why({ text: 'x' }, { ...s, aiChatProvider: 'claudecode', aiAgreed: ['claudecode'] }) === 'chatOnly');
  ok('no AI, a cloud one not ticked, no text, too much text: not asked', await why({ text: 'x' }, { aiProvider: 'none' }) === 'off' && await why({ text: 'x' }, { aiProvider: 'openai', aiAgreed: [] }) === 'agree' &&
    await why({ text: ' ' }, s) === 'noText' && await why({ text: 'ы'.repeat(9001) }, s) === 'long' && await why({ doc: '../x' }, s) === 'nodoc' && asked === null);
  ok('a ticked cloud one is asked, with the chats\' pick', (await C.draft({ text: 'x' }, { s: { ...s, aiChatProvider: 'openai', aiAgreed: ['openai'] }, complete: ai('[{"front":"a","back":"b"}]') })).ok && asked.settings.aiProvider === 'openai');
  ok('no cards, no JSON, no answer: each said', await why({ text: 'x' }, s, '{"cards":[]}') === 'none' && await why({ text: 'x' }, s, 'I can\'t') === 'unreadable' && await why({ text: 'x' }, s, { ok: false, why: 'x' }) === 'ai');

  // A workspace PDF, made up here.
  const { PDFDocument } = require(path.join(proj, 'pdf-lib.min.js'));
  const pdf = await PDFDocument.create();
  for (const words of ['Page one words', 'Page two words', null]) { const p = pdf.addPage([300, 300]); if (words) p.drawText(words, { x: 20, y: 200, size: 14 }); }
  fs.writeFileSync('reading.pdf', await pdf.save());
  const doc = require(path.join(proj, '46-workspace.js')).importPdf(path.join(proj, 'reading.pdf')).id;
  const fromPdf = await C.draft({ doc, from: 2, to: 9 }, { s, complete: ai('[{"front":"a","back":"b"}]') });
  ok('from a PDF: only the pages asked for, stopping at its end', fromPdf.ok && fromPdf.upTo === 3 && /Page two words/.test(asked.ask.prompt) && !/Page one/.test(asked.ask.prompt), JSON.stringify(fromPdf));
  ok('...pages with no words say so', await why({ doc, from: 3, to: 3 }, s) === 'noWords');

  // ── the pane ──
  fs.writeFileSync(FILE, JSON.stringify({ version: 1, decks: [] }));
  fs.writeFileSync(path.join(proj, 'workspace', 'desk.json'), JSON.stringify({ layout: { pane: 'p1', kind: 'cards' }, focus: 'p1' }));
  const D = require(path.join(proj, '50-desk.js'));
  ok('a flashcards pane is kept in the layout', D.readDesk().layout.kind === 'cards');
  const errors = [], posted = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message)));
  const dom = new JSDOM(D.pageHtml(), { url: 'https://app.test/workspace.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.TextEncoder = TextEncoder;
      const parent = { postMessage(m) {
        posted.push(m);
        if (m.type !== 'action' || m.id === 'flush') return;
        const reply = result => { const e = new w.Event('message'); Object.assign(e, { data: { cd: 'ws', type: 'result', id: m.id, result } }); Object.defineProperty(e, 'source', { value: parent }); w.dispatchEvent(e); };
        const given = /^study/.test(m.action) ? JSON.parse(Buffer.from(m.arg, 'base64url')) : null;
        const result = m.action === 'studyCards' ? C.cardsAction(m.arg)
          : m.action === 'studyDraft' ? (given.can ? { ok: true, label: 'Made-up AI', local: true } : { ok: true, drafts: [{ front: 'd1', back: 'x' }, { front: 'd2', back: 'y' }] })
          : m.action === 'workspaceDesk' ? { ok: true, desk: D.readDesk() } : { ok: true };
        setTimeout(() => reply(result), 0);
      } };
      Object.defineProperty(w, 'parent', { value: parent });
    } });
  await sleep(300);
  const w = dom.window, doc2 = w.document;
  const root = () => doc2.querySelector('.fc');
  const btn = re => [...root().querySelectorAll('button')].find(b => re.test(b.textContent));
  const press = key => doc2.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  ok('the pane starts with no decks', /No decks yet/.test(root().textContent), root().textContent);
  btn(/New deck/).click();
  root().querySelector('input').value = 'Verbs';
  btn(/Create/).click();
  await sleep(100);
  ok('a deck made, ready to type a card in', /Verbs/.test(root().querySelector('h2').textContent) && doc2.activeElement.tagName === 'TEXTAREA');
  doc2.activeElement.value = 'typed'; press('Enter');
  doc2.activeElement.value = 'by hand'; press('Enter');
  await sleep(100);
  ok('typed with Enter alone, ready for the next one', C.act({ op: 'list' }).decks[0].total === 1 && doc2.activeElement.tagName === 'TEXTAREA' && /Added: 1/.test(root().textContent), root().textContent);
  btn(/Paste cards/).click();
  const box = root().querySelector('textarea');
  // More than one command line holds.
  box.value = Array.from({ length: 300 }, (_, i) => `слово ${i}\t${'я'.repeat(60)}`).join('\n') + '\nnot a card';
  box.dispatchEvent(new w.Event('input'));
  ok('pasting says what it found before adding', /Cards found: 300/.test(root().textContent) && /not a card/.test(root().textContent));
  posted.length = 0;
  btn(/Add these/).click();
  await sleep(200);
  ok('...added in pieces a Windows command line can hold', C.act({ op: 'list' }).decks[0].total === 301 && posted.filter(m => m.action === 'studyCards').every(m => m.arg.length < 30000) && posted.length > 3);
  btn(/^Export/).click();
  ok('export: the same text back', F.cardsFromText(root().querySelector('textarea').value).cards.length === 301);
  doc2.activeElement.blur(); root().focus(); press('Escape');
  await sleep(100);

  btn(/^Review/).click();
  ok('review: the question only', /typed/.test(root().textContent) && !/by hand/.test(root().textContent) && doc2.activeElement.textContent === 'Show answer');
  doc2.activeElement.click();
  ok('...then the answer, with when each grade brings it back', /by hand/.test(root().textContent) && [...root().querySelectorAll('.fc-grades button')].map(b => b.textContent).join() === '1 Againtoday,2 Hard1 d,3 Good1 d,4 Easy4 d', [...root().querySelectorAll('.fc-grades button')].map(b => b.textContent).join());
  press('4');
  await sleep(50);
  const typed = () => C.act({ op: 'deck', deck: C.act({ op: 'list' }).decks[0].id }).deck.cards[0];
  ok('graded from the keyboard, and on to the next', typed().interval === 4 && /слово 0/.test(root().textContent) && /Left: 300/.test(root().textContent));
  doc2.activeElement.click(); press('1');
  await sleep(50);
  ok('Again puts it at the end of the line', /Left: 300/.test(root().textContent) && /слово 1/.test(root().textContent));
  press('Escape');
  await sleep(100);
  ok('Escape goes back to the deck, not out of the workspace', /Verbs/.test(root().querySelector('h2').textContent) && !posted.some(m => m.type === 'close'));
  btn(/Practice/).click();
  doc2.activeElement.click(); press('1');
  await sleep(50);
  ok('practice saves nothing', typed().interval === 4 && typed().due !== null && typed().lapses === 0);
  press('Escape');
  await sleep(100);

  btn(/Draft with AI/).click();
  ok('drafting: the note about AI first, if it wasn\'t read', doc2.querySelector('.ai-gate') && !posted.some(m => m.action === 'studyDraft'));
  doc2.querySelector('.ai-gate .ok').click();
  await sleep(100);
  ok('...then which AI, and where the text goes', /Made-up AI runs on this computer/.test(root().textContent), root().textContent);
  root().querySelector('textarea').value = 'notes';
  btn(/^Draft cards/).click();
  await sleep(100);
  const ticks = () => [...root().querySelectorAll('input[type="checkbox"]')];
  ok('the drafts to check, none kept yet, none saved', ticks().length === 2 && ticks().every(t => !t.checked) && btn(/Save the ticked/).disabled && C.act({ op: 'list' }).decks[0].total === 301);
  root().querySelectorAll('textarea')[1].value = 'x, corrected';
  ticks()[0].click();
  btn(/Save the ticked/).click();
  await sleep(100);
  const all = C.act({ op: 'deck', deck: C.act({ op: 'list' }).decks[0].id }).deck.cards;
  ok('only the ticked one is saved, as corrected', all.length === 302 && all[301].front === 'd1' && all[301].back === 'x, corrected', JSON.stringify(all.slice(-2)));
  root().focus();
  press('Escape'); await sleep(50); press('Escape');
  ok('Escape on the list of decks closes the workspace, as anywhere', posted.some(m => m.type === 'close'));
  ok('the page script runs clean', errors.length === 0, errors.join('\n'));
  dom.window.close();

  const { DICTIONARIES } = require(path.join(proj, '18-language.js'));
  const keys = [...C.STRING_KEYS, 'fcWhy_gone', 'fcWhy_noName', 'fcWhy_noText', 'fcWhy_tooMany', 'fcWhy_chatOnly', 'fcWhy_noWords', 'fcWhy_unreadable', 'fcWhy_none'];
  ok('every word in English and Russian', keys.every(k => DICTIONARIES.en[k] && DICTIONARIES.ru[k]), keys.filter(k => !DICTIONARIES.en[k] || !DICTIONARIES.ru[k]).join());
})();
