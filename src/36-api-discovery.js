/**
 * Announces the home API on the home network (mDNS / Bonjour), so Home
 * Assistant can find it without anyone typing an address, and follow it
 * when the computer's address changes.
 *
 * Only while the API is open to the network (--network): in "this computer
 * only" mode there's nothing another device could reach, so nothing is
 * announced. 17-api.js starts this once the server is listening and stops
 * it when the server stops.
 *
 * What goes out: the service `_classdash._tcp` named "ClassDash on <this
 * computer's name>", its port, the addresses, and in the TXT record the
 * certificate fingerprint (`fp`, the same value a client pins; not a
 * secret, any client is shown it on connecting), `api` (1), and `role`:
 * `master` (another ClassDash follows this one), `follower` (this one follows
 * another, so it can't be followed) or `standalone`. Never the token, and nothing about the student: the computer's name is already
 * announced by the system itself.
 *
 * Only addresses another device could reach (see reachable()): a VPN's
 * address would send Home Assistant somewhere it can't connect.
 *
 * The addresses are its own name (classdash-<computer>.local), not the
 * system's: the system's own mDNS answers for its name, and two answerers
 * for one name could disagree. A record holds the addresses from when it
 * was published, so a change of address (a new network, a new DHCP lease)
 * re-announces it with the new ones.
 *
 * The library (bonjour-service) is loaded only here and only when needed,
 * and anything going wrong just means no announcement: the API itself
 * never depends on it.
 */
const os = require('os');

const SERVICE_TYPE = 'classdash';
const ADDRESS_CHECK_MS = 60 * 1000;
// How long the name check before an announcement may take (it's under a second).
const PUBLISH_CHECK_MS = 10 * 1000;

/** This computer's name, short (no ".local", no domain). */
function computerName() {
  return os.hostname().replace(/\.local\.?$/i, '').split('.')[0] || 'computer';
}

/** The name the addresses are announced under: classdash-<computer>.local. */
function hostFor(name = computerName()) {
  const label = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `classdash-${label || 'computer'}.local`;
}

/**
 * Whether another device on the home network could reach this address.
 * Not 100.64.0.0/10: the address a VPN like Cloudflare WARP or Tailscale
 * gives the computer, which only works through that VPN (a home server
 * picking it would never connect). Not 169.254.x.x either: what a computer
 * gives itself when the network handed it nothing.
 */
function reachable(address) {
  const [a, b] = address.split('.').map(Number);
  return !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254);
}

/** The IPv4 addresses other devices could reach, as one comparable string. */
function addressKey() {
  return Object.values(os.networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal && reachable(i.address))
    .map(i => i.address).sort().join(',');
}

/**
 * Starts announcing. Returns { stop(callback) }; stop sends the "gone"
 * announcement before calling back. `log` gets one line per event.
 * `deps.Bonjour` is for tests.
 */
function advertise({ port, fingerprint, role = () => 'standalone', log = () => {} }, deps = {}) {
  let Bonjour = deps.Bonjour;
  if (!Bonjour) {
    try {
      ({ Bonjour } = require('bonjour-service'));
    } catch (e) {
      log(`not announcing on the network (bonjour-service missing: ${e.message})`);
      return { stop: cb => cb && cb() };
    }
  }

  const name = `ClassDash on ${computerName()}`;
  const host = hostFor();
  let bonjour = null;
  let lastAddresses = null;
  let lastRole = null;
  let stopped = false;
  // Set when an announcement didn't go out, so the next check tries again.
  let retry = false;

  const publish = () => {
    lastAddresses = addressKey();
    lastRole = role();
    try {
      bonjour = new Bonjour({}, (e) => log(`network announcement error: ${e.message}`));
      const service = bonjour.publish({
        name, host, port, type: SERVICE_TYPE, protocol: 'tcp', disableIPv6: true, probe: true,
        txt: { api: '1', role: lastRole, ...(fingerprint ? { fp: fingerprint } : {}) },
      });
      // The library announces every address the computer has; keep only the
      // reachable ones. Swapped in before the first announcement, which waits
      // for the name check (probe) to finish first.
      const records = service.records.bind(service);
      service.records = () => records().filter(r => r.type !== 'A' || reachable(r.data));
      service.on('error', e => log(`network announcement error: ${e.message}`));
      log(`announced on the network as "${name}" (_${SERVICE_TYPE}._tcp, ${host}:${port})`);
      // Before announcing, the library asks the network whether the name is
      // taken, and if something answers it gives up for good: it prints an
      // error but tells the caller nothing (bonjour-service 1.4,
      // registry.js). Seen 2026-11-28 right after the addresses changed:
      // "Service name is already in use", and no announcement for hours. So
      // check whether it went out, and if not, try again at the next check.
      const mine = bonjour;
      setTimeout(() => {
        if (stopped || bonjour !== mine || service.published !== false) return;
        log('the network announcement didn\'t go out (the name check got an answer); trying again in a minute');
        retry = true;
      }, deps.publishCheckMs || PUBLISH_CHECK_MS).unref();
    } catch (e) {
      log(`not announcing on the network: ${e.message}`);
      bonjour = null;
    }
  };

  const unpublish = (cb) => {
    const b = bonjour;
    bonjour = null;
    if (!b) return cb();
    let done = false;
    const finish = () => { if (done) return; done = true; try { b.destroy(); } catch {} cb(); };
    // The goodbye packet usually goes out at once; don't hang on it.
    setTimeout(finish, 1000).unref();
    try { b.unpublishAll(finish); } catch { finish(); }
  };

  publish();
  const timer = setInterval(() => {
    if (stopped || (!retry && addressKey() === lastAddresses && role() === lastRole)) return;
    if (!retry) log(addressKey() === lastAddresses ? `role is now ${role()}, announcing again` : 'network addresses changed, announcing again');
    retry = false;
    unpublish(() => { if (!stopped) publish(); });
  }, deps.addressCheckMs || ADDRESS_CHECK_MS);
  timer.unref();

  return {
    stop(cb) {
      stopped = true;
      clearInterval(timer);
      unpublish(() => cb && cb());
    },
  };
}

module.exports = { SERVICE_TYPE, advertise, computerName, hostFor, addressKey, reachable };
