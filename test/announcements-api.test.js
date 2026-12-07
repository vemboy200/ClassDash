// /api/announcements with what the page's card has besides the text, for
// the iPhone app's Announcements tab: whether the last check brought it,
// its attachments (a saved photo as an address on the server, the rest as
// web links only) and what the last AI scan of it did, without the AI's
// raw answer or thinking. /api/status says whether the scan button works.
const T = require('./helpers');
const path = require('path');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

const PHOTO = 'announcement-photos/0123456789abcdef0123.jpg';
const proj = T.makeProject({
  'settings.json': { language: 'en' },
  'messages.json': [
    { id: 'p1', class: 'Made-up Biology', author: 'Made-up Teacher', text: 'Lab Friday', date: 'Oct 5', sortTime: Date.now(), link: 'https://classroom.google.com/c/x/p/1',
      attachments: [
        { kind: 'image', title: 'board.jpg', link: 'https://drive.google.com/file/d/a/view', photo: PHOTO },
        { kind: 'pdf', title: 'Worksheet.pdf', link: 'https://drive.google.com/file/d/b/view' },
        { kind: 'link', title: 'Not a web link', link: 'javascript:alert(1)' },
        { kind: 'image', title: 'Bad photo path', photo: '../settings.json' },
      ] },
    { id: 'p2', class: 'Made-up Art', text: 'No class today', date: 'Oct 4', sortTime: Date.now() - 864e5, link: 'https://classroom.google.com/c/y/p/2' },
  ],
  'new.json': { assignments: [], announcements: ['p1'] },
  'ai-scan.json': { known: ['p1'], scanned: { p1: { at: '2026-10-05T12:00:00.000Z', found: 1, kept: 1, answer: 'raw answer', thinking: 'raw thinking',
    steps: [{ title: 'Lab report', due: '2026-10-09T15:00:00.000Z', outcome: 'kept' }] } } },
});
process.chdir(proj);
const api = require(path.join(proj, '17-api.js'));
const g = api.gather();
const list = api.HANDLERS['/api/announcements'](g);
const p1 = list.find(p => p.id === 'p1'), p2 = list.find(p => p.id === 'p2');

ok('fresh from the last check', p1.fresh === true && p2.fresh === false, JSON.stringify([p1.fresh, p2.fresh]));
ok('a saved photo is an address on the server', p1.attachments[0].photo === '/' + PHOTO && p1.attachments[0].link.startsWith('https://'), JSON.stringify(p1.attachments[0]));
ok('a file keeps its web link and kind', p1.attachments[1].kind === 'pdf' && p1.attachments[1].photo === null, JSON.stringify(p1.attachments[1]));
ok('no non-web links or odd photo paths', p1.attachments.length === 2, JSON.stringify(p1.attachments));
ok('no attachments is an empty list', Array.isArray(p2.attachments) && p2.attachments.length === 0);
ok('the scan says what it kept', p1.scan && p1.scan.kept === 1 && p1.scan.steps[0].title === 'Lab report' && p1.scan.steps[0].outcome === 'kept', JSON.stringify(p1.scan));
ok('...without the raw answer or thinking', !('answer' in p1.scan) && !('thinking' in p1.scan));
ok('unscanned is null', p2.scan === null);
ok('the old fields are still there', p1.class === 'Made-up Biology' && p1.text === 'Lab Friday' && p1.link.startsWith('https://'));
ok('/api/status: AI scan off without an AI', api.HANDLERS['/api/status'](g).aiScan === false);
