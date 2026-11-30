// "Not urgent" through the home API, as the phone uses it: an assignment with
// no due date says so (noDueDate), /api/mute moves it out of due soon into
// /api/not-urgent, and /api/unmute brings it back. Every class is made up.
const T = require('./helpers');
const path = require('path');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };

const soon = new Date(Date.now() + 86400000).toISOString();
const item = (id, due) => ({ platform: 'Canvas', class: 'Made-up Art', id, type: 'Assignment', title: `Made-up ${id}`, link: `https://canvas.example.test/${id}`, due_iso: due, due: null, posted: null });
const proj = T.makeProject({
  'settings.json': { language: 'en' },
  'last-collection.json': [item('dated', soon), item('undated', null)],
});
process.chdir(proj);
const api = require(path.join(proj, '17-api.js'));
const due = () => api.HANDLERS['/api/due-soon'](api.gather());
const later = () => api.HANDLERS['/api/not-urgent'](api.gather());

const u = due().find(x => x.id === 'undated');
ok('an assignment with no due date is due soon, saying so', u && u.noDueDate === true, JSON.stringify(u));
ok('...one with a date doesn\'t', due().find(x => x.id === 'dated').noDueDate === false);
ok('nothing is not urgent yet', later().length === 0);

api.WRITE_HANDLERS['/api/mute']({ id: 'undated' });
ok('muted: out of due soon', !due().some(x => x.id === 'undated'));
const m = later().find(x => x.id === 'undated');
ok('...and in /api/not-urgent, tagged muted', m && m.tags.includes('muted') && m.noDueDate === false, JSON.stringify(m));

api.WRITE_HANDLERS['/api/unmute']({ id: 'undated' });
ok('unmuted: back in due soon', due().some(x => x.id === 'undated') && later().length === 0);
