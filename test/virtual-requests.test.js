// A reminder create asked for twice with the same requestId (the iPhone app,
// when the first answer got lost) makes one reminder. Without one, each create
// makes its own, as always. Made-up data only.
const T = require('./helpers');
const fs = require('fs'), path = require('path');
const { ok, eq } = T;

const proj = T.makeProject({ 'settings.json': { language: 'en' } });
process.chdir(proj);
const api = require(path.join(proj, '17-api.js'));
const va = require(path.join(proj, '24-virtual-assignments.js'));
const create = body => api.WRITE_HANDLERS['/api/virtual/create'](body);
const requestId = '6F9619FF-8B86-D011-B42D-00C04FC964FF';

const first = create({ title: 'Made-up reading', requestId });
ok('made', first.status === 200 && first.body.ok && !first.body.repeated, JSON.stringify(first));
const again = create({ title: 'Made-up reading', requestId });
ok('asked again: the same one, saying so', again.status === 200 && again.body.repeated === true && again.body.entry.id === first.body.entry.id, JSON.stringify(again));
eq(va.readAll().length, 1, 'only one was made');

create({ title: 'Made-up reading', requestId: requestId.replace('6F', '7F') });
create({ title: 'Made-up reading' });
create({ title: 'Made-up reading' });
eq(va.readAll().length, 4, 'another id, or none, makes another');

va.remove(first.body.entry.id);
const gone = create({ title: 'Made-up reading', requestId });
ok('deleted since: not brought back', gone.status === 200 && gone.body.repeated === true && gone.body.entry === null && va.readAll().length === 3, JSON.stringify(gone));

ok('a bad requestId is refused, not ignored', create({ title: 'x', requestId: 'a b' }).status === 400 && create({ title: 'x', requestId: 5 }).status === 400);

// Remembered for a while, not forever.
const list = JSON.parse(fs.readFileSync(va.REQUESTS_FILE, 'utf8'));
fs.writeFileSync(va.REQUESTS_FILE, JSON.stringify(list.map(r => ({ ...r, at: Date.now() - 61 * 864e5 }))));
ok('forgotten after 60 days', !create({ title: 'Made-up reading', requestId }).body.repeated);
eq(JSON.parse(fs.readFileSync(va.REQUESTS_FILE, 'utf8')).length, 1, '...and the old ones leave the file');
T.done();
