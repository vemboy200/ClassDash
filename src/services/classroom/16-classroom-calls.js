/**
 * Reading Classroom's Classwork and announcements through the calls
 * Classroom's own web app makes (Google's private `batchexecute` endpoint),
 * instead of reading the rendered pages. Every class in one go, from the tab
 * that has just read the class list: no page per class, no opening each
 * assignment for its instructions, and no "View more" button hiding older
 * work.
 *
 * CREDIT. How these calls work comes from Felix3322's GoogleClassroomAPI
 * (https://github.com/Felix3322/GoogleClassroomAPI), a Python library that
 * worked out and wrote down the call ids, their arguments and what each slot
 * of the answers means. Its docs/private-classroom-protocol.md is the
 * reference to read before changing anything here; the field masks below
 * are the values Classroom's web app sends, as recorded there.
 *
 * ONLY READS. The same endpoint can turn work in; nothing here ever asks it
 * to. Only four calls are used, all through batchexecute: pONvgf (a class's
 * published items, and its announcements), Zj93ge (your own submission of
 * one item), t51ITc (one item's attachments) and UG41I (people's names, for
 * who posted an announcement).
 *
 * NOT A DOCUMENTED API. Answers are arrays of numbered slots with no names,
 * so a change on Google's side could move a field without any error. Every
 * row is checked for the shape it was seen with (rowLooksRight); a class
 * whose answer doesn't look right throws, and index.js reads that class's
 * page instead, the way it always has. Checked live on 2026-12-09 against
 * the page reader's last check on a real student account: all 84 items it
 * had came back with the same ids, due dates, instructions and turned-in
 * state, plus the older work "View more" had hidden. Announcements, the same
 * day against the 176 the Stream pages had saved: 173 came back with the
 * same ids (3 old ones didn't), every author and every attachment
 * link the same, 172 on the same day, and the text without the attachment
 * titles and labels older page reads had left in it.
 */

// Field masks, as Classroom's web app sends them (recorded by GoogleClassroomAPI, see above).
const STREAM = [1, 1, 1, 1, 1, null, null, [1, 1, 1, null, 1, 1, 1], 1, 1, 1, 1, 1, 1, null, null, null, null,
  1, null, null, null, 1, [1], 1, [null, null, 1, 1, 1, null, 1]];
const COURSEWORK = [1, 1, 1, 1, 1, 1, [1], 1, null, [1, 1], 1, 0, null, 0, [[1, 1, [], [null, 1]], 1, 1],
  null, null, null, 1];
const READ_MASKS = [[STREAM, COURSEWORK, [null, 1], null, [1, 1]], [STREAM], [STREAM, COURSEWORK, [1]],
  null, null, [STREAM]];
const SUBMISSION_MASK = [null, 1, null, 1, 1, null, 1, 1, 1, null, null, null, 1, null, [1], null, null, null,
  1, 1, 1, null, null, null, [[1, 1]], [[1, 1]], null, null, null, null, null, 1];
// t51ITc (one item's attachments) and UG41I (people by id), as the Stream page sends them (seen 2026-12-09).
const ATTACHMENT_MASK = [[null, 1, 1, 1, 1, 1, null, 1, 1, 1, 1, 1, 1, null, [[1, 1, 1, 1, 1], 1, 1, 1, 1, 1, 1],
  [[1, 1, 1, 1, 1], 1, 1, 1, [1, 1], 1], 1, null, 1, [[1, 1, 1, 1, 1], 1, 1], 1, [[1, 1, 1, 1, 1], 1]], 1];
const PERSON_MASK = [1, 1, null, 1, null, 1, null, null, 1, 1, 1, 1, null, null, 1];

// Envelope tags of a listing row, and which slot of the row holds the item.
const KIND = { 2: 'Assignment', 5: 'Question', 7: 'Material' };
const PAYLOAD_SLOT = { 2: 1, 5: 3, 7: 5 };
// Submission states (slot 5 of a record): 2 turned in, 3 returned.
const DONE_STATES = [2, 3];
const PAGE_SIZE = 100, MAX_PAGES = 10;
// Announcements: the newest 100 of a class, one page. The Stream page showed
// about ten; older ones are kept in memory once seen.
const POSTS_PAGE_SIZE = 100;
// Enough to notice something new in a skipped class: both lists come newest first.
const NEWEST_PAGE_SIZE = 20;
const INSTRUCTIONS_LENGTH = 4000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Runs in a classroom.google.com tab: for each course id, its published
 * assignments, questions and materials (every page of them), and your own
 * submission of each assignment and question, batched into one request per
 * class. With `posts`, also its newest announcements, the attachments of
 * those whose attachments aren't known yet (`posts.known`: item id → how
 * many it had), and at the end the names of everyone who posted them.
 * With `newestOnly`, just the first page of both lists, in one request.
 * Returns raw answers; nothing is interpreted in the page.
 */
async function fetchInPage({ courses, account, masks, pageSize, maxPages, posts, newestOnly }) {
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
    if (newestOnly) {
      try {
        const answers = await batch([[2, 5, 7], [3]].map(kinds =>
          ['pONvgf', [[pageSize, null, 1, 0], masks.read, [[[2], [[Number(course)]], kinds, [2]]]]]));
        results[course] = { rows: answers.flatMap(a => a[2] || []) };
      } catch (e) {
        results[course] = { error: e.message };
      }
      continue;
    }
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
    if (!posts) continue;
    // Announcements on their own: a failure here leaves the classwork read.
    try {
      const [answer] = await batch([['pONvgf', [[posts.pageSize, null, 1, 0], masks.read, [[[2], [[Number(course)]], [3], [2]]]]]]);
      const rows = answer[2] || [];
      // An item's attachments come one item per call (several items in one
      // call are refused), so they go as many calls in one request.
      const ids = r => (r[2] && r[2][0] && r[2][0][27] && r[2][0][27][0] && r[2][0][27][0][4]) || [];
      const ask = rows.filter(r => ids(r).length && posts.known[String(r[2][0][0][0])] !== ids(r).length).map(r => r[2][0][0]);
      const got = ask.length ? await batch(ask.map(ref => ['t51ITc', [[null, null, 1, 0], [ref], masks.attachment]])) : [];
      results[course].posts = { rows, attachments: Object.fromEntries(ask.map((ref, i) => [String(ref[0]), ((got[i] && got[i][1]) || []).map(w => w[0])])) };
    } catch (e) {
      results[course].posts = { error: e.message };
    }
  }
  const out = { results };
  if (posts) {
    const people = [...new Set(Object.values(results).flatMap(r => (r.posts && r.posts.rows) || [])
      .map(r => r[2] && r[2][0] && r[2][0][4] && r[2][0][4][0]).filter(Boolean))];
    try {
      const [answer] = people.length
        ? await batch([['UG41I', [[null, null, 1, 0], masks.person, [[null, people.map(p => [null, [p]])]]]]])
        : [[]];
      out.people = Object.fromEntries((answer[2] || []).filter(p => p && p[0] && typeof p[1] === 'string').map(p => [String(p[0][0]), p[1]]));
    } catch (e) {
      out.peopleError = e.message;
    }
  }
  return out;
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

/** What an announcement row has to look like to be trusted. */
function postLooksRight(r) {
  const s = Array.isArray(r) && r[0] === 3 && r[2] && r[2][0];
  if (!Array.isArray(s) || !Array.isArray(s[0]) || !/^\d+$/.test(String(s[0][0]))) return false;
  if (typeof (s[10] != null ? s[10] : s[1]) !== 'number' || (s[10] != null ? s[10] : s[1]) < 1e12) return false;
  if (!Array.isArray(s[4]) || !/^\d+$/.test(String(s[4][0]))) return false;
  return true;
}

/**
 * An attachment entry (t51ITc) as the feed reader's attachment. Entry slots:
 * 0 title, 2 Drive id or address, 3 kind (2 Drive file, 3 YouTube, 4 link,
 * 7 form), 4 the Drive file's type, 5 its thumbnail, 6 the address it opens.
 */
function attachmentOf(e) {
  const mime = String(e[4] || '');
  const kind = e[3] === 3 || /^video\//.test(mime) ? 'video'
    : e[3] === 7 || mime === 'application/vnd.google-apps.form' ? 'form'
    : e[3] !== 2 ? 'link'
    : /^image\//.test(mime) ? 'image'
    : mime === 'application/pdf' ? 'pdf'
    : /google-apps\.(document|kix)|wordprocessingml|msword/.test(mime) ? 'doc'
    : /google-apps\.(presentation|punch)|presentationml|powerpoint/.test(mime) ? 'slides'
    : /google-apps\.(spreadsheet|ritz)|spreadsheetml|ms-excel/.test(mime) ? 'sheet'
    : 'file';
  const link = typeof e[6] === 'string' ? e[6] : typeof e[2] === 'string' && /^https?:/.test(e[2]) ? e[2] : null;
  const fileId = e[3] === 2 && typeof e[2] === 'string' && !/^https?:/.test(e[2]) ? e[2] : null;
  return {
    kind,
    title: String(e[0] || link || '').slice(0, 200),
    link,
    fileId,
    // Only for downloading the photo (39-announcement-photos.js), which drops it.
    preview: kind === 'image' && typeof e[5] === 'string' && /^https:\/\/[^/]*google/.test(e[5]) ? e[5] : null,
  };
}

/**
 * One class's announcements as the feed reader's posts (12-feed.js), newest
 * first. `people` is user id → name; `remembered` is post id → the
 * attachments memory has for it, used for posts whose attachments weren't
 * asked for again. Throws if the answer doesn't look right.
 */
function postsFromAnswer(answer, cls, { authuser, people = {}, remembered = new Map(), now = new Date() }) {
  if (!answer) throw new Error('no announcements in the answer');
  if (answer.error) throw new Error(answer.error);
  const bad = answer.rows.filter(r => !postLooksRight(r)).length;
  if (bad) throw new Error(`${bad} of ${answer.rows.length} announcements didn't look as expected`);
  return answer.rows.map(r => {
    const s = r[2][0];
    const id = String(s[0][0]);
    const at = s[10] != null ? s[10] : s[1];
    const body = s[27] && s[27][0];
    const raw = body && body[6] && typeof body[6][1] === 'string' ? body[6][1]
      : body && body[3] && typeof body[3][1] === 'string' ? body[3][1] : '';
    const lines = raw.split('\n').map(x => x.trim()).filter(Boolean);
    const fetched = answer.attachments[id];
    const attachments = fetched ? fetched.map(attachmentOf).filter(a => a.link) : (remembered.get(`post-${id}`) || []).map(a => ({ ...a }));
    const author = people[String(s[4][0])];
    if (!author) throw new Error('an announcement\'s author has no name');
    const day = new Date(at);
    return {
      platform: 'Classroom',
      type: 'announcement',
      class: cls.name,
      id: `post-${id}`,
      author,
      // The page's wording: the time for today's posts, the date otherwise.
      date: day.toDateString() === now.toDateString() ? clock(at) : shortDate(at, now),
      title: lines[0] || (attachments[0] && attachments[0].title) || 'Announcement',
      text: lines.join('\n'),
      attachments,
      // The class's main page, where the stream is (see 12-feed.js).
      link: `https://classroom.google.com/c/${cls.id}?authuser=${encodeURIComponent(authuser || '')}`,
      sortTime: at,
    };
  }).sort((a, b) => b.sortTime - a.sortTime);
}

/** Class ids in Classroom's links are the base64 of the course's number. */
function courseNumber(classId) {
  try {
    const n = Buffer.from(classId, 'base64').toString();
    return /^\d+$/.test(n) ? n : null;
  } catch { return null; }
}

/**
 * Reads every class's Classwork and announcements through the calls.
 * `page` must be on a classroom.google.com page of the signed-in account
 * (the class list). `rememberedPosts` is the announcements memory has, so
 * attachments already known aren't asked for again. Returns
 * { classwork: Map(class id → items), announcements: Map(class id → posts) }
 * of the classes that read fine; a class missing from one is read from its
 * page instead, for that part.
 */
async function readClassroom(page, classes, { account = 0, authuser, now = new Date(), log = () => {}, rememberedPosts = [] } = {}) {
  const wanted = classes.map(c => ({ cls: c, course: courseNumber(c.id) })).filter(x => x.course);
  const classwork = new Map(), announcements = new Map();
  if (!wanted.length) return { classwork, announcements };
  const remembered = new Map(rememberedPosts.filter(p => p && p.id && Array.isArray(p.attachments)).map(p => [p.id, p.attachments]));
  // A post whose attachments were saved with links and no photo preview
  // left to fetch is known; one saved before attachments were read has none.
  const known = {};
  for (const [id, atts] of remembered) {
    if (atts.length && !atts.some(a => a.kind === 'image' && !a.photo)) known[id.replace(/^post-/, '')] = atts.length;
  }
  const reply = await page.evaluate(fetchInPage, {
    courses: wanted.map(x => x.course), account,
    masks: { read: READ_MASKS, submission: SUBMISSION_MASK, attachment: ATTACHMENT_MASK, person: PERSON_MASK },
    pageSize: PAGE_SIZE, maxPages: MAX_PAGES, posts: { pageSize: POSTS_PAGE_SIZE, known },
  });
  if (reply.error) throw new Error(reply.error);
  for (const { cls, course } of wanted) {
    const answer = reply.results[course];
    try {
      classwork.set(cls.id, itemsFromAnswer(answer, cls, { authuser, now }));
    } catch (e) {
      log(`  ${cls.name}: Classroom's data calls didn't work (${e.message}), reading its page instead`);
    }
    try {
      if (reply.peopleError) throw new Error(`names: ${reply.peopleError}`);
      announcements.set(cls.id, postsFromAnswer(answer && answer.posts, cls, { authuser, people: reply.people, remembered, now }));
    } catch (e) {
      log(`  ${cls.name}: announcements through the data calls didn't work (${e.message}), reading its Stream page instead`);
    }
  }
  return { classwork, announcements };
}

/**
 * What each class has published, without reading it: class id → [{ id, at }],
 * ids as the items and posts of readClassroom have them. For classes that are
 * skipped as stale, to notice one that's active again (22-class-activity.js).
 * A class whose answer doesn't look right is left out.
 */
async function publishedIn(page, classes, { account = 0 } = {}) {
  const wanted = classes.map(c => ({ cls: c, course: courseNumber(c.id) })).filter(x => x.course);
  const out = new Map();
  if (!wanted.length) return out;
  const reply = await page.evaluate(fetchInPage, {
    courses: wanted.map(x => x.course), account, masks: { read: READ_MASKS }, pageSize: NEWEST_PAGE_SIZE, newestOnly: true,
  });
  if (reply.error) throw new Error(reply.error);
  for (const { cls, course } of wanted) {
    const { rows } = reply.results[course];
    if (!rows || !rows.every(r => rowLooksRight(r) || postLooksRight(r))) continue;
    out.set(cls.id, rows.map(r => {
      const post = r[0] === 3;
      const s = (post ? r[2] : r[PAYLOAD_SLOT[r[0]]])[0];
      // Slot 10 is when it was published, slot 1 when its draft was started.
      return { id: (post ? 'post-' : '') + s[0][0], at: s[10] != null ? s[10] : s[1] };
    }));
  }
  return out;
}

module.exports = {
  readClassroom, publishedIn, itemsFromAnswer, postsFromAnswer, attachmentOf, rowLooksRight, postLooksRight, courseNumber, fetchInPage,
  READ_MASKS, SUBMISSION_MASK, ATTACHMENT_MASK, PERSON_MASK,
};
