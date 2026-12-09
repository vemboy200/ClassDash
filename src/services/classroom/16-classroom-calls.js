/**
 * Reading Classroom's Classwork through the calls Classroom's own web app
 * makes (Google's private `batchexecute` endpoint), instead of reading the
 * rendered page. Every class in one go, from the tab that has just read the
 * class list: no page per class, no opening each assignment for its
 * instructions, and no "View more" button hiding older work.
 *
 * CREDIT. How these calls work comes from Felix3322's GoogleClassroomAPI
 * (https://github.com/Felix3322/GoogleClassroomAPI, MIT license), which
 * worked out and wrote down the call ids, the arguments and what each slot
 * of the answers means (its docs/private-classroom-protocol.md). The field
 * masks below are copied from its web/classroom.py:
 *
 *   Copyright (c) 2026 Felix3322
 *   Permission is hereby granted, free of charge, to any person obtaining a
 *   copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to
 *   the following conditions: The above copyright notice and this
 *   permission notice shall be included in all copies or substantial
 *   portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT
 *   WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
 *
 * ONLY READS. The same endpoint can turn work in; nothing here ever asks it
 * to. Only three calls are used: pONvgf (a class's published items) and
 * Zj93ge (your own submission of one item), both through batchexecute.
 *
 * NOT A DOCUMENTED API. Answers are arrays of numbered slots with no names,
 * so a change on Google's side could move a field without any error. Every
 * row is checked for the shape it was seen with (rowLooksRight); a class
 * whose answer doesn't look right throws, and index.js reads that class's
 * page instead, the way it always has. Checked live on 2026-12-09 against
 * the page reader's last check on a real student account: all 84 items it
 * had came back with the same ids, due dates, instructions and turned-in
 * state, plus the older work "View more" had hidden.
 */

// Field masks, as Classroom's web app sends them (see the credit above).
const STREAM = [1, 1, 1, 1, 1, null, null, [1, 1, 1, null, 1, 1, 1], 1, 1, 1, 1, 1, 1, null, null, null, null,
  1, null, null, null, 1, [1], 1, [null, null, 1, 1, 1, null, 1]];
const COURSEWORK = [1, 1, 1, 1, 1, 1, [1], 1, null, [1, 1], 1, 0, null, 0, [[1, 1, [], [null, 1]], 1, 1],
  null, null, null, 1];
const READ_MASKS = [[STREAM, COURSEWORK, [null, 1], null, [1, 1]], [STREAM], [STREAM, COURSEWORK, [1]],
  null, null, [STREAM]];
const SUBMISSION_MASK = [null, 1, null, 1, 1, null, 1, 1, 1, null, null, null, 1, null, [1], null, null, null,
  1, 1, 1, null, null, null, [[1, 1]], [[1, 1]], null, null, null, null, null, 1];

// Envelope tags of a listing row, and which slot of the row holds the item.
const KIND = { 2: 'Assignment', 5: 'Question', 7: 'Material' };
const PAYLOAD_SLOT = { 2: 1, 5: 3, 7: 5 };
// Submission states (slot 5 of a record): 2 turned in, 3 returned.
const DONE_STATES = [2, 3];
const PAGE_SIZE = 100, MAX_PAGES = 10;
const INSTRUCTIONS_LENGTH = 4000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Runs in a classroom.google.com tab: for each course id, its published
 * assignments, questions and materials (every page of them), and your own
 * submission of each assignment and question, batched into one request per
 * class. Returns raw answers; nothing is interpreted in the page.
 */
async function fetchInPage({ courses, account, masks, pageSize, maxPages }) {
  const W = window.WIZ_global_data || {};
  if (!W.SNlM0e || !W.FdrFJe || !W.cfb2h) return { error: 'no session tokens on the page' };
  const batch = async (calls) => {
    const q = new URLSearchParams({
      rpcids: [...new Set(calls.map(c => c[0]))].join(','), 'source-path': `/u/${account}/h`,
      'f.sid': W.FdrFJe, bl: W.cfb2h, hl: 'en', 'soc-app': '1', 'soc-platform': '1', 'soc-device': '1',
      _reqid: String(100000 + Math.floor(Math.random() * 900000)), rt: 'c',
    });
    const many = calls.length > 1;
    const freq = [calls.map((c, i) => [c[0], JSON.stringify(c[1]), null, many ? String(i + 1) : 'generic'])];
    const r = await fetch(`/u/${account}/_/ClassroomUi/data/batchexecute?${q}`, {
      method: 'POST', headers: { 'X-Same-Domain': '1' }, signal: AbortSignal.timeout(30000),
      body: new URLSearchParams({ 'f.req': JSON.stringify(freq), at: W.SNlM0e }),
    });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const out = new Array(calls.length).fill(undefined);
    for (const line of (await r.text()).replace(/^\)\]\}'/, '').split('\n')) {
      if (!line.trim().startsWith('[[')) continue;
      let entries; try { entries = JSON.parse(line); } catch { continue; }
      for (const e of entries) {
        if (!Array.isArray(e) || e[0] !== 'wrb.fr') continue;
        const i = many ? Number(e[6]) - 1 : 0;
        if (e[2] == null) throw new Error(`Classroom refused ${e[1]} (error ${JSON.stringify(e[5])})`);
        out[i] = JSON.parse(e[2]);
      }
    }
    if (out.some(x => x === undefined)) throw new Error('an answer was missing from the reply');
    return out;
  };
  const results = {};
  for (const course of courses) {
    try {
      const rows = [];
      let token = null;
      for (let p = 0; p < maxPages; p++) {
        const [answer] = await batch([['pONvgf', [[pageSize, token, 1, 0], masks.read, [[[2], [[Number(course)]], [2, 5, 7], [2]]]]]]);
        rows.push(...(answer[2] || []));
        const more = answer[1];
        token = more && more[0] && more[1] ? more[1][0] : null;
        if (!token) break;
      }
      const work = rows.filter(e => e[0] === 2 || e[0] === 5).map(e => e[e[0] === 2 ? 1 : 3][0][0][0]);
      const records = work.length
        ? await batch(work.map(id => ['Zj93ge', [[100, null, 1, 0], masks.submission, [null, [[Number(id), [Number(course)]]]], 0]]))
        : [];
      results[course] = { rows, submissions: Object.fromEntries(work.map((id, i) => [String(id), (records[i] && records[i][2] && records[i][2][0]) || null])) };
    } catch (e) {
      results[course] = { error: e.message };
    }
  }
  return { results };
}

/** Classroom's own wording for a date, in this computer's time zone: "Dec 9" or "Dec 9, 2025". */
function shortDate(ms, now) {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}` + (d.getFullYear() !== now.getFullYear() ? `, ${d.getFullYear()}` : '');
}
function clock(ms) {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  // The narrow no-break space before AM/PM is what Chrome puts there on the page.
  return `${h}:${String(d.getMinutes()).padStart(2, '0')}\u202f${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

/** What a row has to look like to be trusted (see the header). */
function rowLooksRight(e) {
  if (!Array.isArray(e) || !(e[0] in KIND)) return false;
  const payload = e[PAYLOAD_SLOT[e[0]]];
  const s = payload && payload[0];
  if (!Array.isArray(s) || !Array.isArray(s[0]) || !/^\d+$/.test(String(s[0][0]))) return false;
  if (typeof s[5] !== 'string' || !s[5].trim()) return false;
  if (typeof s[1] !== 'number' || s[1] < 1e12) return false;
  const block = payload[1];
  if (e[0] !== 7 && block != null && !(Array.isArray(block) && (block[0] == null || typeof block[0] === 'number'))) return false;
  return true;
}

/** The instructions' plain text, if the item has any. */
function instructionsOf(s) {
  try {
    const body = s[27][0];
    for (const k of [6, 3]) if (body[k] && typeof body[k][1] === 'string' && body[k][1].trim()) return body[k][1].trim();
  } catch { /* none */ }
  return null;
}

/**
 * One class's answer as the page reader's items: the same fields, ids and
 * links, so memory, the dashboard and everything after can't tell which
 * way it was read. Throws if the answer doesn't look right.
 */
function itemsFromAnswer(answer, cls, { authuser, now = new Date() }) {
  if (answer.error) throw new Error(answer.error);
  const bad = answer.rows.filter(e => !rowLooksRight(e)).length;
  if (bad) throw new Error(`${bad} of ${answer.rows.length} items didn't look as expected`);
  return answer.rows.map(e => {
    const payload = e[PAYLOAD_SLOT[e[0]]];
    const s = payload[0];
    const block = e[0] !== 7 && Array.isArray(payload[1]) ? payload[1] : null;
    const id = String(s[0][0]);
    const record = answer.submissions[id];
    // Turned in, returned, or graded without anything turned in (a paper
    // assignment): the page calls all three "Completed".
    const done = !!record && (DONE_STATES.includes(record[5]) || record[8] != null);
    const dueMs = block && block[0] != null ? block[0] : null;
    const description = instructionsOf(s);
    return {
      class: cls.name,
      id,
      type: (e[0] !== 7 && done ? 'Completed ' : '') + KIND[e[0]],
      title: s[5].trim(),
      link: `https://classroom.google.com/c/${cls.id}/a/${Buffer.from(id).toString('base64')}/details` +
            `?authuser=${encodeURIComponent(authuser || '')}`,
      due: dueMs == null ? null : `Due ${shortDate(dueMs, now)}` + (block[2] ? `, ${clock(dueMs)}` : ''),
      posted: dueMs == null ? `Posted ${shortDate(s[1], now)}` : null,
      description: description && description.length > INSTRUCTIONS_LENGTH ? description.slice(0, INSTRUCTIONS_LENGTH) + '…' : description,
      descriptionAt: now.toISOString(),
    };
  });
}

/** Class ids in Classroom's links are the base64 of the course's number. */
function courseNumber(classId) {
  try {
    const n = Buffer.from(classId, 'base64').toString();
    return /^\d+$/.test(n) ? n : null;
  } catch { return null; }
}

/**
 * Reads every class's Classwork through the calls. `page` must be on a
 * classroom.google.com page of the signed-in account (the class list).
 * Returns Map(class id → items) of the classes that read fine; a class
 * that's missing from it is read from its page instead.
 */
async function readClasswork(page, classes, { account = 0, authuser, now = new Date(), log = () => {} } = {}) {
  const wanted = classes.map(c => ({ cls: c, course: courseNumber(c.id) })).filter(x => x.course);
  const out = new Map();
  if (!wanted.length) return out;
  const reply = await page.evaluate(fetchInPage, {
    courses: wanted.map(x => x.course), account,
    masks: { read: READ_MASKS, submission: SUBMISSION_MASK }, pageSize: PAGE_SIZE, maxPages: MAX_PAGES,
  });
  if (reply.error) throw new Error(reply.error);
  for (const { cls, course } of wanted) {
    try {
      out.set(cls.id, itemsFromAnswer(reply.results[course], cls, { authuser, now }));
    } catch (e) {
      log(`  ${cls.name}: Classroom's data calls didn't work (${e.message}), reading its page instead`);
    }
  }
  return out;
}

module.exports = { readClasswork, itemsFromAnswer, rowLooksRight, courseNumber, fetchInPage, READ_MASKS, SUBMISSION_MASK };
