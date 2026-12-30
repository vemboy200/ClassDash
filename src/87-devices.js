/**
 * Pairing from a terminal, for a server with no ClassDash app in front of it
 * (17-api.js --headless), where Settings → API → Pair a Device can't be used:
 *
 *   npm run pair                      a pairing code, once, for 10 minutes
 *   npm run devices                   the paired devices
 *   npm run devices -- remove <name>  removes one (its id works too)
 *
 * Making a code takes being able to run a command on the server, which is the
 * proof that it's yours: a paired device still can't make one (APP_ONLY_ACTIONS
 * in 17-api.js), so a lost phone can't make itself a second key. The code and
 * the devices are files (23-api-security.js), so a running server sees a new
 * code, and a removed device is signed out, right away.
 */
const security = require('./23-api-security.js');

function pair(log = console.log) {
  const { code } = security.makePairingCode();
  log(`\nPairing code: ${code}\n`);
  log(`Type it on ClassDash's sign-in page, or in the iPhone app. It works once, for ${security.PAIR_MINUTES} minutes.`);
  if (!security.isServerRunning()) log('The server isn\'t running, so nothing can use the code yet. Start it with: npm run server');
  return 0;
}

const day = ms => new Date(ms).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function list(log = console.log) {
  const devices = security.listDevices();
  if (!devices.length) { log('No paired devices yet. Make a code with: npm run pair'); return 0; }
  for (const d of devices) log(`${d.name}\n    id ${d.id} · paired ${day(d.created)}${d.lastUsed ? ` · last used ${day(d.lastUsed)}` : ''}`);
  log('\nTo remove one: npm run devices -- remove "<name or id>"');
  return 0;
}

function remove(which, log = console.log) {
  const wanted = String(which || '').trim().toLowerCase();
  if (!wanted) { log('Which one? npm run devices -- remove "<name or id>"'); return 1; }
  const devices = security.listDevices();
  const byId = devices.filter(d => d.id === wanted);
  const found = byId.length ? byId : devices.filter(d => d.name.toLowerCase() === wanted);
  if (!found.length) { log(`No paired device is called "${which}". See them with: npm run devices`); return 1; }
  // Two phones can both be "iPhone": never a guess at which one was lost.
  if (found.length > 1) {
    log(`${found.length} devices are called "${found[0].name}". Remove one by its id:`);
    for (const d of found) log(`    ${d.id} · paired ${day(d.created)}${d.lastUsed ? ` · last used ${day(d.lastUsed)}` : ''}`);
    return 1;
  }
  if (!security.revokeDevice(found[0].id)) { log('It was already removed.'); return 1; }
  log(`Removed "${found[0].name}". It's signed out, and needs a new code to pair again.`);
  return 0;
}

function main([command, ...rest]) {
  if (command === 'pair') return pair();
  if (command === 'remove') return remove(rest.join(' '));
  if (!command || command === 'list') return list();
  console.log('Use: npm run pair, npm run devices, or npm run devices -- remove "<name or id>"');
  return 1;
}

module.exports = { pair, list, remove };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
