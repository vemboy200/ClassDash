// Settings → Swipes in the iPhone app (mobile/ios/ClassDash/SwipeChoice.swift):
// the normal layout is what the app did before there was a choice, a full
// swipe never runs something else than was chosen, nothing gets out of reach,
// and a saved choice survives other versions of the app. The real file is
// compiled, so none of it is a copy that could drift.
const T = require('./helpers');
const path = require('path'), cp = require('child_process');
const { ok, eq } = T;

if (process.platform !== 'darwin' || !cp.spawnSync('which', ['swiftc']).stdout.toString().trim()) {
  console.log('swipe-choice: needs a Mac with swiftc, skipping');
  process.exit(0);
}
const bin = path.join(T.tmpDir('swipe-choice-'), 'driver');
const build = cp.spawnSync('swiftc', ['-swift-version', '6', '-parse-as-library', '-o', bin,
  path.join(T.REPO, 'mobile', 'ios', 'ClassDash', 'SwipeChoice.swift'), path.join(__dirname, 'swipe-choice-driver.swift')], { encoding: 'utf8' });
if (build.status !== 0) { console.log('FAIL the choices compile outside the app\n' + build.stderr); process.exit(1); }

const ask = q => {
  const r = cp.spawnSync(bin, { input: JSON.stringify([q]), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout)[0];
};
/** [right buttons, right full swipe, left buttons, left full swipe, left over], from the edge inwards. */
const card = (kind, offers, more = {}) => { const s = ask({ kind, offers, ...more }).shown; return [s.right, s.rightFull, s.left, s.leftFull, s.rest].map(String); };
const add = (verb, side) => ({ do: 'add', verb, side }), remove = verb => ({ do: 'remove', verb }), full = (side, verb) => ({ do: 'full', side, verb });

// ── Nothing chosen: as before ──
eq(card('due', ['open', 'link']), ['open,link', 'open', '', '', ''], 'due work: Open and Link, nothing to the left');
eq(card('due', ['open', 'link', 'urgent']), ['open,link', 'open', 'urgent', 'urgent', ''], '...with no due date: Not urgent');
eq(card('due', ['open', 'link!', 'urgent!']), ['open,link', 'open', 'urgent', 'urgent', ''], '...marked and linked: Urgent, with its full swipe');
eq(card('due', ['link']), ['link', 'link', '', '', ''], '...with no page to open: Link takes the edge');
eq(card('missing', ['open', 'link', 'hide']), ['open,link', 'open', 'hide', 'hide', ''], 'missing work: Hide');
eq(card('missing', ['open', 'link', 'hide', 'delete']), ['open,link', 'open', 'hide,delete', 'hide', ''], '...closed: Delete too, Hide still at the edge');
eq(card('missing', ['open', 'link', 'hide!']), ['open,link', 'open', 'hide', 'hide', ''], '...hidden: Restore, with its full swipe');
eq(card('reminder', ['done', 'edit', 'hide', 'delete']), ['done,edit', 'done', 'delete,hide', 'delete', ''], 'reminders: Done and Edit, Delete at the edge and Hide');
eq(card('post', ['open', 'scan']), ['open', 'open', 'scan', 'scan', ''], 'posts: Open, Scan');
eq(card('post', ['open']), ['open', 'open', '', '', ''], '...with the AI off');

// ── A full swipe runs what was chosen, or nothing ──
const open = { edits: [remove('link')] };
eq(card('missing', ['open', 'link', 'hide'], open), ['open', 'open', 'hide', 'hide', 'link'], 'Link taken off: still offered another way');
const deleteFull = { edits: [full('left', 'delete')] };
eq(card('missing', ['open', 'link', 'hide', 'delete'], deleteFull)[3], 'delete', 'Delete chosen for the full swipe, though Hide is at the edge');
eq(card('missing', ['open', 'link', 'hide'], deleteFull).slice(2, 4), ['hide', ''], '...on work that can\'t be deleted: the buttons, and no full swipe onto Hide');
const linkFull = { edits: [full('right', 'link')] };
eq(card('due', ['open', 'link'], linkFull)[1], 'link', 'Link chosen for the full swipe');
eq(card('due', ['open', 'link!'], linkFull).slice(0, 2), ['open,link', ''], '...on linked work: Unlink is in its place, but no full swipe runs it');
const hideRight = { edits: [remove('link'), add('hide', 'right'), full('right', 'hide')] };
eq(card('missing', ['open', 'link', 'hide!', 'delete'], hideRight), ['open,hide', '', 'delete', '', 'link'], 'Hide chosen, on hidden work: Restore in its place, no full swipe');
eq(card('due', ['open', 'link'], { edits: [full('right', null)] }).slice(0, 2), ['open,link', ''], 'none chosen: only the buttons');
eq(card('missing', ['open', 'link', 'hide!'], open).slice(2, 4), ['hide', 'hide'], 'changing one side leaves the other as it was');

// ── Editing ──
let a = ask({ kind: 'reminder', edits: [add('hide', 'right')] });
eq([a.right.actions, a.left.actions], [['done', 'edit', 'hide'], ['delete']], 'adding to one side takes it off the other');
a = ask({ kind: 'reminder', edits: [add('hide', 'right'), add('delete', 'right')] });
eq([a.right.actions, a.left.actions], [['done', 'edit', 'hide'], ['delete']], 'a fourth on a side isn\'t added, and doesn\'t vanish from the other');
a = ask({ kind: 'reminder', edits: [remove('done')] });
eq(a.right, { actions: ['edit'], full: '' }, 'taking off the full swipe\'s action doesn\'t pass it on to the next');
a = ask({ kind: 'reminder', edits: [{ do: 'out', verb: 'edit' }, { do: 'out', verb: 'edit' }, { do: 'in', verb: 'hide' }] });
eq([a.right, a.left.actions], [{ actions: ['edit', 'done'], full: 'done' }, ['delete', 'hide']], 'moving keeps the full swipe on its action, and stops at the ends');
eq(card('reminder', ['done', 'edit', 'hide', 'delete'], { edits: ['done', 'edit', 'hide', 'delete'].map(remove) }), ['', '', '', '', 'done,edit,hide,delete'], 'both sides emptied stays empty, with everything left over');

// ── Saving ──
const kept = ask({ kind: 'reminder', edits: [remove('edit')] }).saved;
const two = ask({ kind: 'post', saved: kept, edits: [remove('scan')] }).saved;
eq(ask({ kind: 'reminder', saved: two }).right.actions, ['done'], 'one kind\'s choice doesn\'t touch another\'s');
eq(ask({ kind: 'post', saved: two, edits: [{ do: 'normal' }] }).saved, kept, 'back to normal forgets that kind only');
eq(ask({ kind: 'reminder', saved: kept, edits: [{ do: 'normal' }] }).saved, '', '...and leaves nothing behind after the last');

const newer = JSON.stringify({
  missing: { right: { actions: ['teleport', 'open', 'open', 'done'], full: 'teleport' }, left: { actions: ['open', 'hide'], full: 'hide' } },
  reminder: { right: { actions: ['teleport'], full: 'teleport' }, left: { actions: ['done', 'delete'], full: 'delete' } },
  someday: { right: { actions: ['teleport'] } },
});
a = ask({ kind: 'missing', saved: newer });
eq([a.right, a.left], [{ actions: ['open'], full: '' }, { actions: ['hide'], full: 'hide' }], 'saved by another version: unknown, doubled and out-of-place actions are skipped');
a = ask({ kind: 'reminder', saved: newer });
eq([a.right, a.left], [{ actions: ['edit'], full: '' }, { actions: ['done', 'delete'], full: 'delete' }], '...a side with nothing known goes back to normal, without doubles');
ok('...and another kind\'s edit keeps what this version can\'t read', JSON.parse(ask({ kind: 'post', saved: newer, edits: [remove('scan')] }).saved).someday.right.actions[0] === 'teleport');
for (const bad of ['{', '[]', '{"missing":3}', '{"missing":{"right":{"actions":"open"},"left":{}}}']) {
  eq(ask({ kind: 'missing', saved: bad }).left, { actions: ['hide', 'delete'], full: 'hide' }, `unreadable (${bad}): the normal layout`);
}
T.done();
