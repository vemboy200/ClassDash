/**
 * How the workspace's study tools (the timer, the flashcards) keep a file.
 *
 * Every action from the page is a process of its own (runAction in
 * 16-summary.swift and electron/main.js), and two windows can act at the
 * same moment, so "read it, change it, write it back" needs a lock: without
 * one, the second write quietly drops the first one's change.
 *
 * A file that's there but can't be read is an error, never an empty start:
 * the next save would replace months of cards with nothing.
 */
const fs = require('fs');
const path = require('path');

const WAIT_MS = 5000;
// Holding it takes milliseconds, so one this old was left by a process that died.
const STALE_MS = 15000;

function pause(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** Runs fn while no other process is in here for the same file. */
function withLock(file, fn) {
  const lock = file + '.lock';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const until = Date.now() + WAIT_MS;
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
      // Windows answers EPERM for a file another process is just deleting.
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { /* let go of just now */ }
      if (age > STALE_MS) { try { fs.unlinkSync(lock); } catch { /* someone else did */ } continue; }
      if (Date.now() > until) throw new Error(`${path.basename(file)} is busy`);
      pause(20);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(lock); } catch { /* already gone */ } }
}

/** What's in the file, or `fallback` when there's no file yet. */
function read(file, fallback) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
  try { return JSON.parse(text); } catch { throw new Error(`${path.basename(file)} can't be read (it isn't valid JSON), so it was left alone`); }
}

/** Written whole or not at all. */
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 1), { mode: 0o600 });
  fs.renameSync(temp, file);
}

/** An action's argument: base64url JSON, or null when it isn't. */
function decode(arg) {
  try {
    const value = JSON.parse(Buffer.from(String(arg || ''), 'base64url').toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

module.exports = { withLock, read, write, decode };
