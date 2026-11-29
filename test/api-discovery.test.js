// The home API announced on the network (mDNS), so Home Assistant finds it:
// only with --network, with the fingerprint and never the token, announced
// again when the addresses change, gone when the server stops, and never a
// reason for the API itself to fail. A fake Bonjour stands in for the
// network; a real announcement was checked by hand with dns-sd.
const T = require('./helpers');
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proj = T.makeProject({ 'settings.json': { language: 'en', email: 'a@b', canvas: '', apiPort: 18995 } });
process.chdir(proj);
const discovery = require(path.join(proj, '36-api-discovery.js'));

// A Bonjour that records what it was asked to do.
const events = [];
let lastService = null;
class FakeBonjour {
  constructor() { events.push('new'); }
  publish(opts) {
    events.push({ publish: opts });
    // What the real library's service announces: an A record per address.
    const addrs = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal);
    const service = { on() {}, records: () => [{ type: 'PTR', data: 'x' }, ...addrs.map(i => ({ type: 'A', data: i.address }))] };
    lastService = service;
    return service;
  }
  unpublishAll(cb) { events.push('unpublish'); setImmediate(cb); }
  destroy() { events.push('destroy'); }
}
const published = () => events.filter(e => e.publish).map(e => e.publish);

(async () => {
  // ── the role ──
  {
    let now = 'standalone';
    const before = published().length;
    const running = discovery.advertise({ port: 1, fingerprint: 'AA', role: () => now }, { Bonjour: FakeBonjour, addressCheckMs: 10 });
    await new Promise(r => setTimeout(r, 30));
    ok('the role goes in the announcement', published()[before].txt.role === 'standalone', JSON.stringify(published()[before]));
    now = 'follower';
    await new Promise(r => setTimeout(r, 40));
    ok('a new role is announced again', published().at(-1).txt.role === 'follower', JSON.stringify(published().at(-1)));
    await new Promise(r => running.stop(r));
    events.length = 0;
  }
  // ── an announcement that didn't go out is tried again ──
  // The real library gives up quietly when its name check gets an answer:
  // the service just stays unpublished.
  {
    class NeverOut extends FakeBonjour {
      publish(opts) { const s = super.publish(opts); s.published = false; return s; }
    }
    const said = [];
    const before = published().length;
    const running = discovery.advertise({ port: 1, fingerprint: 'AA', log: l => said.push(l) }, { Bonjour: NeverOut, addressCheckMs: 30, publishCheckMs: 10 });
    await sleep(80);
    ok('an announcement that never went out is made again', published().length - before >= 2, String(published().length - before));
    ok('...and says why in the log', said.some(l => /didn't go out/.test(l)), JSON.stringify(said));
    await new Promise(r => running.stop(r));
    class GoesOut extends FakeBonjour {
      publish(opts) { const s = super.publish(opts); s.published = false; setTimeout(() => { s.published = true; }, 2); return s; }
    }
    const fine = published().length;
    const ok2 = discovery.advertise({ port: 1, fingerprint: 'AA' }, { Bonjour: GoesOut, addressCheckMs: 30, publishCheckMs: 10 });
    await sleep(80);
    ok('one that went out isn\'t made again', published().length - fine === 1, String(published().length - fine));
    await new Promise(r => ok2.stop(r));
    events.length = 0;
  }

  // ── names ──
  ok('the computer\'s name, short', discovery.computerName() === os.hostname().replace(/\.local\.?$/i, '').split('.')[0]);
  ok('addresses under its own .local name', discovery.hostFor('Some PC_2') === 'classdash-some-pc-2.local', discovery.hostFor('Some PC_2'));
  ok('...and something even for a strange name', discovery.hostFor('...') === 'classdash-computer.local');

  // ── what goes out ──
  const lines = [];
  const realIfaces = os.networkInterfaces;
  let addr = '192.168.1.20';
  os.networkInterfaces = () => ({ en0: [{ family: 'IPv4', internal: false, address: addr }], lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }] });
  const a = discovery.advertise({ port: 18995, fingerprint: 'AA:BB', log: l => lines.push(l) }, { Bonjour: FakeBonjour, addressCheckMs: 50 });
  const first = published()[0];
  ok('announced as _classdash._tcp on the port', first && first.type === 'classdash' && first.protocol === 'tcp' && first.port === 18995, JSON.stringify(first));
  ok('named for the computer', first && first.name === 'ClassDash on ' + discovery.computerName());
  ok('the TXT record has the fingerprint, api 1 and the role, nothing else', first && JSON.stringify(first.txt) === JSON.stringify({ api: '1', role: 'standalone', fp: 'AA:BB' }), JSON.stringify(first && first.txt));
  ok('IPv4 only', first && first.disableIPv6 === true);

  // ── the address changes ──
  await sleep(120);
  ok('same addresses: not announced again', published().length === 1);
  addr = '10.0.0.7';
  await sleep(150);
  ok('new addresses: the old announcement is withdrawn, a new one made', published().length === 2 && events.includes('unpublish') && events.includes('destroy'), JSON.stringify(events));
  ok('...and it says so in the log', lines.some(l => /addresses changed/.test(l)));

  // ── stopping ──
  events.length = 0;
  let stopped = false;
  a.stop(() => { stopped = true; });
  await sleep(50);
  ok('stop withdraws it (the "gone" announcement) and calls back', stopped && events[0] === 'unpublish' && events.includes('destroy'), JSON.stringify(events));
  addr = '10.0.0.8';
  await sleep(150);
  ok('...and nothing is announced after', published().length === 0);
  os.networkInterfaces = realIfaces;

  // ── addresses a VPN or a missing network gives ──
  ok('home addresses count', discovery.reachable('192.168.1.147') && discovery.reachable('10.0.0.7') && discovery.reachable('100.63.255.1') && discovery.reachable('100.128.0.1'));
  ok('a VPN\'s (WARP, Tailscale: 100.64.0.0/10) and a self-given 169.254 don\'t', !discovery.reachable('100.96.0.1') && !discovery.reachable('100.64.0.1') && !discovery.reachable('100.127.255.254') && !discovery.reachable('169.254.3.4'));
  {
    const real = os.networkInterfaces;
    os.networkInterfaces = () => ({ wifi: [{ family: 'IPv4', internal: false, address: '192.168.1.147' }], warp: [{ family: 'IPv4', internal: false, address: '100.96.0.1' }] });
    const v = discovery.advertise({ port: 1 }, { Bonjour: FakeBonjour });
    const a4 = lastService.records().filter(r => r.type === 'A').map(r => r.data);
    ok('with WARP on, only the home address is announced', JSON.stringify(a4) === '["192.168.1.147"]', JSON.stringify(a4));
    ok('...and other records are left as they are', lastService.records().some(r => r.type === 'PTR'));
    ok('...and turning the VPN on or off isn\'t an address change', (() => { const k = discovery.addressKey(); os.networkInterfaces = () => ({ wifi: [{ family: 'IPv4', internal: false, address: '192.168.1.147' }] }); return discovery.addressKey() === k; })());
    v.stop();
    os.networkInterfaces = real;
  }

  // ── stuck goodbye, broken library ──
  class Silent extends FakeBonjour { unpublishAll() {} }
  const s = discovery.advertise({ port: 1, fingerprint: null }, { Bonjour: Silent });
  ok('no fingerprint yet: no fp', JSON.stringify(published().pop().txt) === JSON.stringify({ api: '1', role: 'standalone' }));
  const t0 = Date.now(); let late = false;
  s.stop(() => { late = true; });
  await sleep(1200);
  ok('a goodbye that never finishes doesn\'t hold the server up past a second', late && Date.now() - t0 < 1500);
  class Throws { constructor() { throw new Error('no network'); } }
  const broken = [];
  const b = discovery.advertise({ port: 1, log: l => broken.push(l) }, { Bonjour: Throws });
  ok('a library that throws: no announcement, a line in the log, no crash', broken.some(l => /not announcing/.test(l)));
  let bStopped = false; b.stop(() => { bStopped = true; });
  await sleep(10);
  ok('...and stopping still calls back', bStopped);

  // ── the server: localhost mode announces nothing ──
  const local = cp.spawn(process.execPath, ['17-api.js', '--port', '18995'], { cwd: proj, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  local.stdout.on('data', d => { out += d; });
  for (let i = 0; i < 40 && !/listening/.test(out); i++) await sleep(100);
  await sleep(200);
  local.kill('SIGTERM');
  await new Promise(r => local.on('exit', r));
  ok('this-computer-only mode: listening, and not announced', /listening/.test(out) && !/announced on the network/.test(out), out.slice(0, 300));
  ok('the server starts the announcement only inside its --network branch',
    /if \(onNetwork\) \{[\s\S]{0,700}discovery\.advertise\(/.test(fs.readFileSync(path.join(T.REPO, 'src/17-api.js'), 'utf8')));
})();
