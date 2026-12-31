/**
 * Builds the summary page.
 *
 * The page is written WHOLE AND AT THE END of a pass, never appended to
 * one assignment at a time. If it were appended along the way, crashing
 * halfway through would leave half a page that looks like a real summary.
 * This way the file is either old-and-correct or new-and-correct, never
 * a half-finished draft.
 *
 * There's no model here. This is an ordinary program that prints HTML.
 * Opened by clicking the notification popup.
 */

const fs = require('fs');
const { t, locale, currentLanguage, pluralizeRu, DICTIONARIES } = require('./18-language.js');
const crypto = require('crypto');
const makeDashRender = require('./55-dash-render.js');
const { read: readSettings, appliedFetchSettings, pendingFetchKeys, secretSaved } = require('./19-settings.js');
const secrets = require('./16-secrets.js');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const trends = require('./85-trends.js');
// The API's token/fingerprint aren't settings — nothing here writes
// them, 23-api-security.js is the only writer — just values this page
// reads at redraw time to show in the panel. See that file's own
// comment on why it exists separately from 17-api.js.
const { hasToken, certFingerprint, isServerRunning, headlessServer } = require('./23-api-security.js');
const virtualAssignments = require('./24-virtual-assignments.js');
const { isClassStale, classLastActivity } = require('./22-class-activity.js');
const { checkStatus } = require('./25-check-status.js');
const { isNetworkProblem } = require('./60-network-check.js');
const { publishPageVersion } = require('./28-live-state.js');
const { readUpdateStatus } = require('./26-update-check.js');
const classLinks = require('./29-class-links.js');
const schoolCalendar = require('./33-school-calendar.js');
const schoolSchedule = require('./35-school-schedule.js');

// THE HEADER ICONS ARE PIXEL ART, NOT TEXT CHARACTERS.
//
// Refresh, Fresh check and Settings used to be a Unicode arrow, an SF
// Symbol render and a Unicode gear — three different styles, none of them
// pixel art. They're now three 32x32 PNGs drawn to match the app icon,
// committed next to AppIcon.icns. (The gear was drawn twice: the first,
// with 1px gaps between its teeth, turned into a sunburst at 16px, where
// those gaps merge — it had to be drawn for the size it's shown at. It was
// 31x31, padded here to 32 so it scales by a whole 2:1 like the others.)
// Each is used only as a stencil (see
// .pixel-icon): the page ignores its colour and paints the shape with the
// button's own text colour, so one file serves dark and light mode and
// every hover and spinning state. Drawn at 32px and shown at exactly 16 —
// a whole 2:1 — so every art pixel lands on a whole device pixel on a
// Retina display and stays crisp. Read once at module load, not per page
// render: they're static assets.
const readIcon = name => fs.readFileSync(path.join(__dirname, 'icons', name)).toString('base64');
const ICON_REFRESH_B64 = readIcon('refresh-icon.png');
const ICON_FRESHCHECK_B64 = readIcon('freshcheck-icon.png');
// A filled circle, drawn at 16x16 and stored here upscaled 2x
// (nearest-neighbor, lossless for a plain solid shape like this one) to
// match the other header icons' own 32-drawn-shown-at-16 convention —
// same stencil treatment as the rest either way.
const ICON_STOP_B64 = readIcon('stop-icon.png');
const ICON_SETTINGS_B64 = readIcon('settings-icon.png');
// The sidebar's items (the user's own drawings): Dashboard in outline,
// filled in while it's the page showing; Workspace a page being written; the Grades
// center an A+.
const ICON_WORKSPACE_B64 = readIcon('workspace-icon.png');
const ICON_DASHBOARD_B64 = readIcon('dashboard-icon.png');
const ICON_DASHBOARD_OUTLINE_B64 = readIcon('dashboard-outline-icon.png');
const ICON_GRADES_B64 = readIcon('grades-icon.png');
// Each platform's check status at the bottom of the sidebar (the user's
// clouds): worked, worked the backup way, failed, not checked yet.
const ICON_CLOUD_OK_B64 = readIcon('cloud-ok-icon.png');
const ICON_CLOUD_ATTENTION_B64 = readIcon('cloud-attention-icon.png');
const ICON_CLOUD_BAD_B64 = readIcon('cloud-bad-icon.png');
const ICON_CLOUD_B64 = readIcon('cloud-icon.png');
const ICON_BACK_B64 = readIcon('back-icon.png');
const ICON_CLOUD_POLLING_B64 = readIcon('cloud-polling-icon.png');
const ICON_CLOUD_PUSH_B64 = readIcon('cloud-push-icon.png');
const ICON_CLOUD_MIXED_B64 = readIcon('cloud-mixed-icon.png');
const ICON_BROWSER_B64 = readIcon('browser-icon.png');
const ICON_BROWSER_HEAD_B64 = readIcon('browser-head-icon.png');
const ICON_BROWSER_QUESTION_B64 = readIcon('browser-question-icon.png');
const ICON_EDIT_B64 = readIcon('edit-icon.png');
// The Settings menu's rows (the user's drawings): Services a filled cloud,
// AI Clawd, Claude's mascot, Classes a classroom, Schedule a clock, Calendar a calendar
// (redrawn one column wider and one row shorter so it's an even 28x30 and
// sits exactly in the middle), Checking a magnifying glass, Display a
// monitor, the Home API a computer on a network. Grades and System reuse the
// Grades center's A+ and the gear. Clawd was redrawn with 2-3px
// blocks instead of 2px ones (30x22, was 24x16) so it isn't the smallest,
// the monitor moved up a row to sit in the middle, and the classroom got a
// room around it.
const ICON_CLOUD_FILLED_B64 = readIcon('cloud-filled-icon.png');
const ICON_AI_B64 = readIcon('ai-icon.png');
// The docs site's trimmed copy of warning-icon.png (site/img/icons), for a warning's title.
const WARNING_SIGN_B64 = readIcon('warning-sign.png');
const ICON_API_B64 = readIcon('api-icon.png');
const ICON_CLASSES_B64 = readIcon('classes-icon.png');
const ICON_FETCHING_B64 = readIcon('fetching-icon.png');
const ICON_CALENDAR_B64 = readIcon('calendar-icon.png');
// The sidebar's fold (three bars and a thin arrow: out to open it, back in
// to close it) and the user's own sign-in icon for Settings → Sign-ins' row.
const ICON_NAV_OPEN_B64 = readIcon('nav-open-icon.png');
const ICON_NAV_CLOSE_B64 = readIcon('nav-close-icon.png');
const ICON_SIGN_IN_B64 = readIcon('sign-in-icon.png');
// The app's own icon, in colour: the Updates card's row for ClassDash.
const ICON_APP_B64 = readIcon('app-icon.png');
const ICON_SCHEDULE_B64 = readIcon('schedule-icon.png');
const ICON_DISPLAY_B64 = readIcon('display-icon.png');
// The connection bar (watchConnection): this computer's monitor, a line, and
// the server, the line broken while it can't be reached (the user's own
// drawings).
const ICON_SERVER_B64 = readIcon('server-icon.png');
const ICON_LINE_B64 = readIcon('line-icon.png');
const ICON_LINE_BROKEN_B64 = readIcon('line-broken-icon.png');
// Two 32x32 frames side by side (64x32): the app icon, then the same with its
// speed-dashes swapped long-for-short. Flipped between while a check runs —
// see .loading-icon. Full colour, so a background image, not a stencil.
// The dashes are drawn white, which is invisible on the light theme's near-
// white page, so there are two copies: loading-icon.png as drawn (dark theme)
// and loading-icon-light.png, identical except that the dashes — and only the
// dashes — are the light theme's ink colour.
const ICON_LOADING_B64 = readIcon('loading-icon.png');
const ICON_LOADING_LIGHT_B64 = readIcon('loading-icon-light.png');

// Substituted when an assignment has no platform of its own — that's how
// Classroom assignments arrive. Canvas and Edpuzzle have their own field.
const DEFAULT_PLATFORM = 'Google Classroom';

// The dashboard's cards are drawn by 55-dash-render.js, here and on the page.
const dashRender = makeDashRender({ t, locale });

// What a served page gets from /api/dashboard instead. pageShell() takes
// everything between these out, so the page itself stays the same when only
// the data changes (see writePage).
const PAGE_SHELL = 'page-shell.html';
const LIVE_OPEN = '<!--dash-->';
const LIVE_CLOSE = '<!--/dash-->';
const liveData = html => LIVE_OPEN + html + LIVE_CLOSE;
const liveSpan = (name, html) => `<span class="dash-pieces" data-piece="${name}">${liveData(html)}</span>`;
const livePiece = (name, html, placeholder = '') => `<div class="dash-pieces" data-piece="${name}">${placeholder}${liveData(html)}</div>`;

// What the page shows if its data takes a moment: the shape of what's coming,
// in the page's own chunky frames. Only the served page has these (writePage
// strips them from the copy on disk), and only CSS decides when they appear
// (.dash-skeleton), so they work before any script has arrived.
const skeleton = html => `<!--skel-->${html}<!--/skel-->`;
const bone = (width, cls = '') => `<span class="bone${cls}" style="width: ${width}"></span>`;
const skeletonCard = (a, b) => `<div class="item"><div class="title">${bone(a)}</div><div class="meta">${bone('64px')}${bone(b)}</div></div>`;
const SKELETONS = {
  filters: skeleton([['72%', '58%', '66%'], ['48%'], ['62%', '44%', '54%']].map(rows => `<div class="filter-group dash-skeleton"><div class="group-name">${bone('56px')}</div>${rows.map(w => `<div class="check-row">${bone(w)}</div>`).join('')}</div>`).join('')),
  cards: skeleton(`<div class="dash-skeleton dash-skeleton-section"><h2>${bone('96px')}</h2>${skeletonCard('62%', '34%')}${skeletonCard('48%', '42%')}${skeletonCard('70%', '28%')}</div>`),
  posts: skeleton(`<div class="dash-skeleton">${['92%', '78%'].map(w => `<div class="post"><div class="post-top">${bone('104px')}</div><div class="text">${bone(w)}${bone('84%')}${bone('46%')}</div></div>`).join('')}</div>`),
  grades: skeleton(`<div class="dash-skeleton"><h2>${bone('72px')}</h2>${['58%', '48%', '64%'].map(w => `<div class="check-row">${bone(w)}</div>`).join('')}</div>`),
  status: skeleton(`<div class="dash-skeleton nav-updated">${bone('80%')}</div>`),
};

const escapeHtml = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/**
 * Difference in CALENDAR days, not in hour-counted 24-hour periods.
 *
 * This used to be `Math.round((due - now) / 864e5)` everywhere — divide
 * by a day's worth of milliseconds and round. That asks the wrong
 * question: "how many hours are left" instead of "which day is this".
 *
 * What that produced (caught on August 24th at 21:25): an assignment due
 * TOMORROW at 8am was labeled "today" — ten hours away, less than half a
 * day, and rounding gave zero. The same way, one due the day after
 * tomorrow at 8:30 was called "tomorrow". In the evening, exactly when you
 * sit down to do homework, every morning-due card was wrong.
 *
 * Fixed by shifting both dates to midnight: then the difference is between
 * DAYS, not between instants. Rounding is kept for daylight saving time —
 * some days there have 23 or 25 hours.
 */
function daysUntil(from, to) {
  const d0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const d1 = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((d1 - d0) / 864e5);
}


/** A schedule heads-up in words, for the banner and the notification. */
function headsUpText(h) {
  const type = schoolSchedule.readSchedule().type;
  const word = day => (type === 'oddEven' ? t(day === 'A' ? 'scheduleOddWord' : 'scheduleEvenWord') : day);
  const date = key => new Date(key + 'T12:00:00').toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });
  if (h.kind === 'flip' && h.previous) return t('headsUpFlipRepeat', date(h.date), word(h.day), word(h.day === 'A' ? 'B' : 'A'), date(h.previous));
  return h.kind === 'flip'
    ? t('headsUpFlip', date(h.date), word(h.day), word(h.day === 'A' ? 'B' : 'A'))
    : t('headsUpRepeat', date(h.date), word(h.day), date(h.previous));
}



/**
 * Reminders — virtual assignments the user typed in themselves. See
 * 24-virtual-assignments.js's own header comment for what these are.
 *
 * Its own section, not folded into Due Soon/Ahead/Overdue: those three
 * are built around Classroom/Canvas/Edpuzzle assumptions (freshness
 * badges keyed to a diff against last collection, "hide" only existing
 * for overdue items) that don't fit something the user fully owns the
 * lifecycle of. One flat list instead — overdue-and-soonest-first,
 * undated ones last — with all three actions (done, hide, delete)
 * available on every card, since none of the due-date-bucket-specific
 * rules apply here.
 */
/** The reminders shown in the Reminders section right now: not done, not
 *  hidden — the same set remindersSection() renders as active cards.
 *  Separate so filtersPanel() can count them too. */
function activeReminderItems(now) {
  const { burning, later, overdue, undated } =
    virtualAssignments.bucketed(now, readSettings().treatUndatedAsUrgent);
  return classLinks.linkItems([...overdue, ...burning, ...later, ...undated].filter(x => !x.hidden));
}

/**
 * The dashboard's cards as plain data: what /api/dashboard sends, and what
 * this page is drawn from too (55-dash-render.js draws both), so the served
 * page and the copy on disk can't come out different.
 *
 * Everything in here is JSON-safe. `data` is what sortIntoBuckets gave, with
 * class names already linked, plus freshIds and freshAnnouncements.
 */
function dashboardView(data) {
  const { now, freshIds } = data;
  const settings = readSettings();
  const links = classLinks.linkMap();
  const teachers = classLinks.linkedTeachers(classTeachers(), links);

  // Which classes meet on the next school day (Settings → Schedule), for the
  // pill on their cards.
  const nextView = schoolSchedule.scheduleView(now).next;
  const tomorrowKey = schoolCalendar.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const nextNames = new Set(nextView.classes.map(c => c.class));
  const nextLabel = nextView.date === tomorrowKey ? t('classTomorrow')
    : t('classNextOn', new Date(nextView.date + 'T12:00:00').toLocaleDateString(locale(), { weekday: 'short' }));

  const iso = d => (d instanceof Date ? d.toISOString() : d || null);
  const card = x => ({
    id: x.id, title: x.title, class: x.class, type: x.type || null,
    platform: x.platform || null, link: x.link || null, due: x.due || null,
    dueAt: iso(x.due_at), note: x.note || null, noteText: x.note ? t(x.note) : null,
    muted: !!x.muted, hidden: !!x.hidden, removed: !!x.removed, fresh: freshIds.has(x.id),
    teacher: teachers.get(x.class) || null,
    nextClass: nextNames.has(x.class) ? nextLabel : null,
    description: typeof x.description === 'string' && x.description.trim() ? x.description : null,
    locked: x.locked ? { why: x.locked.why, at: iso(x.locked.at), module: x.locked.module || null } : null,
    parts: x.parts || null, partsDone: x.partsDone || 0, partsTotal: x.partsTotal || 0,
    suggestion: x.suggestion || null,
  });

  // Materials only show new ones: old ones are already read.
  const newMaterials = data.undated.filter(x => freshIds.has(x.id));
  const overdue = data.overdue || [];

  const rem = virtualAssignments.bucketed(now, settings.treatUndatedAsUrgent);
  const allReminders = classLinks.linkItems([...rem.overdue, ...rem.burning, ...rem.later, ...rem.undated], links);
  const reminder = x => ({
    id: x.id, title: x.title, class: x.class || null, type: x.type || null,
    rawDue: x.rawDue || null, dueAt: iso(x.due_at), noteText: x.note ? t(x.note) : null,
    fromLink: x.fromLink === undefined ? null : x.fromLink,
  });
  const activeReminders = allReminders.filter(x => !x.hidden)
    .sort((a, b) => {
      if (!a.due_at && !b.due_at) return 0;
      if (!a.due_at) return 1;
      if (!b.due_at) return -1;
      return a.due_at - b.due_at;
    });

  // With AI on, a scanned announcement carries what the AI did.
  const aiOn = !!settings.aiProvider && settings.aiProvider !== 'none' && require('./37-ai.js').scanAllowed(settings.aiProvider);
  const scanned = aiOn ? require('./38-announcement-scan.js').readState().scanned : {};
  const freshPosts = data.freshAnnouncements || new Set();
  const { PHOTO_PATH } = require('./services/classroom/39-announcement-photos.js');
  const web = u => /^https?:\/\//i.test(String(u || ''));
  const post = p => {
    // Only a photo path the collector would write is used, and only web links.
    const list = Array.isArray(p.attachments) ? p.attachments : [];
    const photos = list.filter(a => a && a.photo && PHOTO_PATH.test(a.photo));
    const chips = list.filter(a => a && !photos.includes(a) && web(a.link));
    return {
      id: p.id, class: p.class, platform: p.platform === 'Canvas' ? 'Canvas' : 'Classroom', author: p.author || null, date: p.date || null,
      title: p.title || null, text: p.text || null, link: p.link || '',
      fresh: freshPosts.has(p.id), hadAttachments: list.length > 0,
      photos: photos.map(a => ({ photo: a.photo, title: a.title || null, link: web(a.link) ? a.link : null })),
      chips: chips.map(a => ({ link: a.link, title: a.title || null, kind: a.kind || null })),
      scan: scanned[p.id] || null,
    };
  };

  return {
    lists: {
      remindersActive: activeReminders.map(reminder),
      remindersHidden: allReminders.filter(x => x.hidden).map(reminder),
      remindersDone: classLinks.linkItems(rem.done, links).map(reminder),
      // Visible first, then the hidden ones at the bottom of the section.
      overdue: [...overdue.filter(x => !x.hidden), ...overdue.filter(x => x.hidden)].map(card),
      dueSoon: data.burning.map(card),
      ahead: data.later.map(card),
      materials: newMaterials.map(card),
      muted: (data.deferred || []).map(card),
      removed: (data.gone || []).map(card),
      announcements: (data.announcements || []).map(post),
    },
    filters: filterChoicesData(data, newMaterials, now),
    filterOff: settings.filterUnchecked || {},
    filterToggles: { hidden: !!settings.filterShowHidden, removed: !!settings.filterShowRemoved },
    // "You can relax" is a verdict; the page holds it back while a check runs.
    nothingDue: !data.burning.length && !data.later.length && !newMaterials.length,
    aiOn,
    // The announcements an AI scan is reading right now, whoever started it.
    // Not on the cards themselves, so one starting doesn't redraw its card.
    scanning: require('./28-live-state.js').readScan(PROJECT_ROOT),
    reminderClasses: reminderClassChoices(settings),
    nextMeetings: schoolSchedule.nextMeetings(now),
    pieces: dashPieces(data.updatedAt || now, now),
  };
}

/** Settings → Aequitas Q: how the last read of the grades went, and when. */
function qStatusLine(s = readSettings()) {
  const view = require('./services/q/40-grades.js').gradesView(s);
  const when = iso => new Date(iso).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const status = s.gradesProvider !== 'q' ? ''
    : view.newPassword ? t('gradesNewPassword', view.why)
    : view.rejected ? t('gradesRejected')
    : view.ok === false ? t('gradesFailed', when(view.triedAt), view.why || '')
    : view.checkedAt ? t('gradesLastRead', when(view.checkedAt), view.classes.length)
    : t('gradesNotYet');
  return `<span class="field-hint" id="grades-check-status">${escapeHtml(status)}</span>`;
}

/** Each service card's status line: how it went, and when. Changes with every check. */
/** Sign In…, or on a server with no app the command that does it: the button
 *  needs the app (data-native-only). */
function signInButton(id, then = '') {
  if (headlessServer()) return `<span class="api-commands"><code>npm run login -- ${escapeHtml(id)}</code></span>`;
  return `<span data-native-only><button type="button" class="mini-btn" onclick="setupSignIn(this, '${escapeHtml(id)}')${then}">${escapeHtml(t('settingsSetupSignInButton'))}</button></span>`;
}

/** Settings → Sign-ins' rows: one per sign-in done in ClassDash's browser. */
function signInsBody(settings, field) {
  const signIns = require('./64-sign-ins.js');
  const rows = signIns.list(settings, currentLanguage());
  const status = checkStatus();
  if (!rows.length) return `
      <p class="hint">${escapeHtml(t('signInsNone'))}</p>`;
  // Which of the browser's Google accounts is the school one: part of the
  // Google sign-in, not of one service, and a plain setting a follower shares.
  const account = rows.some(r => r.id === 'google') && field ? `
${field('account', t('settingsAccount'), String(settings.account), t('settingsAccountHint'))}` : '';
  return `
      <p class="hint">${escapeHtml(t('signInsHint'))}</p>${headlessServer() ? `
      <p class="hint">${escapeHtml(t('signInsServer'))}</p>` : ''}${masterOnly(`
      <div class="setting-row">
        <span class="field-name">${escapeHtml(t('signInsLookAgain'))}</span>
        <span class="field-with-value"><button type="button" class="mini-btn" onclick="lookAgain(this)">${escapeHtml(t('signInsLookAgainButton'))}</button></span>
        <span class="field-hint">${escapeHtml(t('signInsLookAgainHint'))}</span>
      </div>
${rows.map(r => {
    return `      <div class="setting-row" data-sign-in="${escapeHtml(r.id)}">
        <span class="field-name">${brandIcon(logoOf(r.id), r.id)}${escapeHtml(r.name)}</span>
        <span class="field-with-value">
          ${signInButton(r.id)}
        </span>
        <span class="field-hint">${liveSpan(`signin-${r.id}`, signInStateWords(signIns.state(r.id, status)))} · ${escapeHtml(r.usedBy.length ? t('signInUsedBy', r.usedBy.join(', ')) : t('signInUsedByNone'))}</span>
      </div>`;
  }).join('\n')}`)}${account}`;
}

/** The logo of a service by its domain. Google's sign-in row isn't a
 *  service: its G is icons/google-logo.png (Home Assistant's brands repo,
 *  core_brands/google). */
function logoOf(domain) {
  if (domain === 'google') { try { return readIcon('google-logo.png'); } catch { return null; } }
  const bridge = require('./61-services.js');
  const m = bridge.list().find(x => x.domain === domain);
  return m ? bridge.iconOf(m) : null;
}

/** A service's logo (61-services.js iconOf), or nothing when it has none.
 *  The calendar isn't a brand: it gets the app's own calendar icon, painted
 *  in the text's colour like the other pixel icons. */
const STENCIL_LOGOS = { calendar: 'icon-calendar' };
function brandIcon(base64, domain) {
  if (base64) return `<img class="svc-logo" src="data:image/png;base64,${base64}" alt="" aria-hidden="true">`;
  return STENCIL_LOGOS[domain] ? `<span class="svc-logo pixel-icon ${STENCIL_LOGOS[domain]}" aria-hidden="true"></span>` : '';
}

/** A sign-in's state as the last checks saw it (64-sign-ins.js state()). */
function signInStateWords(state) {
  return state === 'out' ? `<b class="sign-in-out">${escapeHtml(t('signInOut'))}</b>`
    : state === 'in' ? escapeHtml(t('signInIn')) : escapeHtml(t('signInUnknown'));
}

/** Every browser sign-in's state, as live pieces (signin-<id>): it changes
 *  with a check, so it's sent with the data rather than drawn into the page,
 *  which would have to reload for it. */
function signInStatePieces() {
  const signIns = require('./64-sign-ins.js');
  const ids = new Set(require('./61-services.js').list().flatMap(m => signIns.stepsFor(m).map(st => st.id)));
  const status = checkStatus();
  return Object.fromEntries([...ids].map(id => [`signin-${id}`, signInStateWords(signIns.state(id, status))]));
}

/** The master's name when this computer follows another (58-sync.js), or ''. */
function masterName() {
  const m = require('./58-sync.js').master();
  return m ? (m.name || '?') : '';
}

/**
 * On a follower, what only the computer that checks can do (its browser
 * sign-ins, the Canvas token, Q's username and password, the browser it uses)
 * is shown greyed out and can't be used, under a line saying where to do it.
 * Settings that sync shares (58-sync.js SHARED_SETTINGS) stay editable and are
 * sent to the master. Anywhere else, the HTML as it is.
 */
function masterOnly(html, noteKey = 'onMasterNote') {
  const name = masterName();
  if (!name) return html;
  return `
      <p class="hint on-master-note">${escapeHtml(t(noteKey, name))}</p>
      <fieldset class="on-master" disabled>${html}
      </fieldset>`;
}

/**
 * The sign-in step at the top of a service's page: a row for each browser
 * sign-in it uses (64-sign-ins.js stepsFor), with its state and Sign In….
 * Added with + Add service, the page starts "setting up" (addService): what
 * comes after the step (.svc-after-sign-in) stays hidden until Sign In… is
 * clicked, or "Already signed in" for someone who is. Turn off stays out of it,
 * so a service added by mistake can be taken back without signing in.
 */
function signInStep(domain) {
  const bridge = require('./61-services.js');
  const signIns = require('./64-sign-ins.js');
  const manifest = bridge.list().find(m => m.domain === domain);
  const steps = manifest ? signIns.stepsFor(manifest, currentLanguage()) : [];
  if (!steps.length) return '';
  const status = checkStatus();
  return masterOnly(`
      <div class="svc-sign-in-step">
        <p class="hint svc-setup-note">${escapeHtml(t('svcSetupSignInFirst'))}</p>
${steps.map(st => `        <div class="setting-row" data-sign-in-step="${escapeHtml(st.id)}">
          <span class="field-name">${escapeHtml(t('svcSignInRow', st.name))}</span>
          <span class="field-with-value">
            ${signInButton(st.id, '; continueSetup(this)')}
            <button type="button" class="mini-btn svc-continue" onclick="continueSetup(this)">${escapeHtml(t('svcSignInContinue'))}</button>
          </span>
          <span class="field-hint">${liveSpan(`signin-${st.id}`, signInStateWords(signIns.state(st.id, status)))}</span>
        </div>`).join('\n')}
      </div>`);
}

function serviceStatusLines() {
  const status = checkStatus();
  const ics = (c => (c.ics && c.ics.url ? c.ics : null))(schoolCalendar.readCalendar());
  const icsWhen = ics && ics.fetchedAt ? new Date(ics.fetchedAt).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const line = st => `<span class="svc-status status-${st ? st.status : 'unknown'}">${escapeHtml(st ? st.text : '')}</span>`;
  const forService = (key) => {
    const st = shownStatus(status[key]);
    return line(st.status === 'unknown' ? { status: 'unknown', text: t('checkSummaryNone') }
      : { status: st.status, text: `${st.word || checkStatusWord(st.status)} · ${checkStatusWhen(st)}` });
  };
  return {
    classroom: forService('classroom'), canvas: forService('canvas'), edpuzzle: forService('edpuzzle'), q: forService('q'),
    ...Object.fromEntries(Object.keys(status).filter(k => !['classroom', 'canvas', 'edpuzzle', 'q'].includes(k)).map(k => [k, forService(k)])),
    calendar: line(!ics ? null
      : ics.error ? { status: 'problem', text: ics.error }
      : ics.fetchedAt ? { status: 'ok', text: t('calendarIcsStatus', (ics.events || []).length, icsWhen) }
      : { status: 'unknown', text: t('checkSummaryNone') }),
  };
}

/**
 * The parts of the page that are still drawn here as HTML rather than from
 * data, sent as they are: they change with a check, and without this each of
 * them would mean reloading the whole page. Each can become data of its own
 * later, one at a time.
 */
/** The sidebar's line on a computer following another: which, how, and whether
 *  it's connected. No times in it, so it only changes when the state does. */
function syncIndicator() {
  const status = require('./58-sync.js').readStatus();
  if (!status) return '';
  const fill = (key, value) => t(key).split(/\{\w+\}/).join(value);
  const name = status.name;
  // Short in the sidebar, in full in its tooltip and in Settings → Sync.
  const say = (long, short) => ({ long, short: short || long });
  const remote = status.via === 'remote';
  const line = {
    synced: say(fill(remote ? 'syncNavRemote' : 'syncNavSynced', name), t(remote ? 'syncNavRemoteShort' : 'syncNavSyncedShort')),
    syncing: say(t('syncNavSyncing')),
    removed: say(fill('syncNavRemoved', name)),
    otherAccount: say(fill('syncNavOtherAccount', name)),
  }[status.state] || say(t('syncNavCutOff'), t('syncNavCutOffShort'));
  const connected = status.state === 'synced' || status.state === 'syncing';
  const title = line.long + (status.waiting ? ` · ${fill('syncNavWaiting', status.waiting)}` : '');
  const text = line.short + (status.waiting ? ` (${status.waiting})` : '');
  return `<button type="button" class="check-status sync-status" id="sync-status" data-state="${escapeHtml(status.state)}" title="${escapeHtml(title)}" onclick="openSyncSettings()"><span class="nav-icon pixel-icon ${connected ? 'icon-line' : 'icon-line-broken'}" aria-hidden="true"></span><span class="reload-label">${escapeHtml(text)}</span></button>`;
}

/** While a follower is copying what changed on the computer it follows (after
 *  connecting, until the first copy is done): what's shown is its own copy,
 *  which may be behind. The sidebar says Syncing… too, but it's easy to miss. */
function syncingBanner() {
  const status = require('./58-sync.js').readStatus();
  if (!status || status.state !== 'syncing') return '';
  const when = status.lastSync
    ? new Date(status.lastSync).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
  const text = t(when ? 'syncingBanner' : 'syncingBannerFirst').split('{name}').join(status.name).split('{when}').join(when);
  return `  <div class="warn syncing-banner"><span>${escapeHtml(text)}</span></div>`;
}

/** What was done here while cut off and not applied on the computer this one
 *  follows, because it was changed there too (75-sync-conflicts.js). */
function notAppliedBanner() {
  const conflicts = require('./75-sync-conflicts.js');
  const name = masterName();
  const list = name ? conflicts.readRefused() : [];
  if (!list.length) return '';
  const MOST = 5;
  const lines = [...new Set(list.map(conflicts.describeRefused))];
  if (lines.length > MOST) lines.splice(MOST - 1, lines.length, t('syncNotAppliedMore', lines.length - MOST + 1));
  return `  <div class="warn not-applied-banner" id="not-applied-banner">
       <div><span>${escapeHtml(t('syncNotApplied', name))}</span>
         <ul>${lines.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul></div>
       <button type="button" class="update-dismiss" onclick="dismissNotApplied()" title="${escapeHtml(t('updateDismiss'))}">&times;</button>
     </div>`;
}

/** The other computer asking this one to follow it. */
function syncOfferBanner() {
  const proposal = require('./58-sync.js').readProposal();
  if (!proposal) return '';
  return `  <div class="warn sync-offer-banner">
       <span>${escapeHtml(t('syncOfferBanner').split('{name}').join(proposal.name))}</span>
       <a href="#" onclick="openSyncSettings(); return false;">${escapeHtml(t('syncOfferOpen'))}</a>
     </div>`;
}

/**
 * The top of Settings, like Home Assistant's: a Repairs card (67-repairs.js:
 * what's broken that only you can fix, each opening where to fix it) and an
 * Updates card (a newer ClassDash, from 26-update-check.js, with its
 * release and Skip). Neither shows when it has nothing.
 */
function appUpdate() {
  const u = readUpdateStatus();
  return u && u.updateAvailable && u.latestVersion !== u.dismissedVersion ? u : null;
}
function settingsNotices() {
  const repairs = require('./67-repairs.js').list({ language: currentLanguage() });
  const update = appUpdate();
  const settings = readSettings();
  const signIns = require('./64-sign-ins.js');
  const bridge = require('./61-services.js');
  const logo = domain => {
    const m = bridge.list().find(x => x.domain === domain);
    return m ? brandIcon(bridge.iconOf(m), domain) : '';
  };
  const title = r => r.kind === 'signedOut' ? t('repairSignedOut', r.name)
    : r.kind === 'qRejected' ? t('repairQRejected')
    : r.kind === 'qNewPassword' ? t('repairQNewPassword') : t('repairCanvasToken');
  const repairRow = r => {
    const icon = r.kind === 'signedOut' && r.domain === 'google'
      ? '<span class="svc-logo pixel-icon icon-sign-in" aria-hidden="true"></span>' : logo(r.domain);
    // The check that would show it fixed, when one would: while that runs,
    // "Checking…" stands in for Error (applyRunState sets checking-quick and
    // checking-full on the page). Q's are checked by saving the password.
    const proof = r.kind === 'signedOut' ? signIns.checkAfter(r.domain, settings) : r.kind === 'canvasToken' ? 'quick' : null;
    const word = `<span class="notice-${r.severity} repair-word">${escapeHtml(t(r.severity === 'error' ? 'repairError' : 'repairWarning'))}</span>` +
      (proof ? `<span class="repair-checking">${escapeHtml(t('repairChecking'))}</span>` : '');
    const sub = [`<span class="repair-state"${proof ? ` data-proof="${proof}"` : ''}>${word}</span>`,
      r.at ? escapeHtml(checkStatusWhen({ at: r.at })) : '',
      r.by.length ? escapeHtml(t('repairBy', r.by.join(', '))) : ''].filter(Boolean).join(' · ');
    return `        <button type="button" class="notice-row" data-repair="${escapeHtml(r.id)}" onclick="openRepair(this.getAttribute('data-repair'))">` +
      `<span class="notice-icon">${icon}</span><span class="settings-row-text"><span class="notice-title">${escapeHtml(title(r))}</span>` +
      `<span class="settings-row-desc">${sub}</span></span><span class="settings-row-go" aria-hidden="true">›</span></button>` +
      repairBody(r, icon, title(r), sub);
  };
  const repairsCard = !repairs.length ? '' : `      <div class="notice-card" id="repairs-card">
        <div class="notice-head">${escapeHtml(t('repairsCount', repairs.length))}</div>
${repairs.map(repairRow).join('\n')}
      </div>`;
  const updatesCard = !update ? '' : `      <div class="notice-card" id="updates-card">
        <div class="notice-head">${escapeHtml(t('updatesCount', 1))}</div>
        <button type="button" class="notice-row" data-update="${escapeHtml(update.latestVersion)}" onclick="showSettingsSection('update')"><span class="notice-icon"><img class="svc-logo app-logo" src="data:image/png;base64,${ICON_APP_B64}" alt="" aria-hidden="true"></span>` +
        `<span class="settings-row-text"><span class="notice-title">${escapeHtml(t('updateAppName'))}</span>` +
        `<span class="settings-row-desc">v${escapeHtml(update.latestVersion)}${update.currentVersion ? ` · ${escapeHtml(t('updateRunning', update.currentVersion))}` : ''}</span></span><span class="settings-row-go" aria-hidden="true">›</span></button>
      </div>`;
  return repairsCard + updatesCard;
}

/**
 * What a repair's popup says, like Home Assistant's: what happened, in full
 * (with the service's own words when it gave some), and the button that
 * fixes it. Kept in a <template> beside its row, so it changes with the
 * notices piece, and copied into the one popup (repairDialogShell) on a click.
 */
function repairBody(r, icon, title, sub) {
  const go = (label, call) => `<button type="button" class="mini-btn" onclick="closeRepair(); ${call}">${escapeHtml(label)}</button>`;
  const said = r.said ? `<p class="repair-said">${escapeHtml(t('repairSaid', r.said))}</p>` : '';
  let text = '', buttons = '';
  if (r.kind === 'signedOut') {
    text = t('repairSignedOutBody', r.name);
    buttons = (masterName() ? '' : signInButton(r.domain)) +
      go(t('repairOpen', t('settingsSectionSignIns')), "showSettingsSection('sign-ins')");
  } else if (r.kind === 'qRejected' || r.kind === 'qNewPassword') {
    const grades = require('./services/q/40-grades.js');
    const portal = r.kind === 'qNewPassword' && grades.portalBase(readSettings().gradesAddress);
    text = r.kind === 'qNewPassword' ? t('gradesNewPassword', r.said) : t('gradesRejected');
    buttons = (portal ? `<a class="mini-btn" href="${escapeHtml(portal.base + '/')}" target="_blank" rel="noopener">${escapeHtml(t('gradesOpenQ'))}</a>` : '') +
      go(t('repairOpen', r.name), 'openGradesSettings()');
    return repairTemplate(r, icon, title, sub, `<p>${escapeHtml(text)}</p>`, buttons);
  } else {
    text = t('repairCanvasTokenBody');
    buttons = go(t('repairOpen', r.name), `showSettingsSection('${escapeHtml(r.open)}')`);
  }
  return repairTemplate(r, icon, title, sub, `<p>${escapeHtml(text)}</p>${said}`, buttons);
}
function repairTemplate(r, icon, title, sub, body, buttons) {
  return `<template data-repair-body="${escapeHtml(r.id)}"><div class="repair-head"><span class="notice-icon">${icon}</span>` +
    `<span class="settings-row-text"><span class="repair-title" id="repair-title">${escapeHtml(title)}</span><span class="settings-row-desc">${sub}</span></span></div>` +
    `<div class="repair-text">${body}</div><div class="repair-actions"><button type="button" class="mini-btn" onclick="closeRepair()">${escapeHtml(t('repairClose'))}</button>${buttons}</div></template>`;
}
/** The one popup a repair opens in (openRepair fills it). Outside <main>:
 *  on the Settings page everything else in there is hidden, this with it. */
function repairDialogShell() {
  return `  <div class="repair-dialog" id="repair-dialog" hidden onclick="if (event.target === this) closeRepair()">
    <div class="repair-box" id="repair-box" role="dialog" aria-modal="true" aria-labelledby="repair-title"></div>
  </div>`;
}

/**
 * A release's notes, as GitHub has them (Markdown), drawn simply: headings,
 * bullet lists, paragraphs, **bold**, `code` and links. Everything is
 * escaped first, so nothing in them can be HTML of its own.
 */
function releaseNotesHtml(md) {
  const inline = text => escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = [];
  let list = false, para = [];
  const flush = () => {
    if (para.length) { out.push(`<p>${para.map(inline).join(' ')}</p>`); para = []; }
    if (list) { out.push('</ul>'); list = false; }
  };
  for (const raw of String(md || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (!line) { flush(); continue; }
    if (head) { flush(); out.push(`<h4>${inline(head[2])}</h4>`); continue; }
    if (item) {
      if (para.length) { out.push(`<p>${para.map(inline).join(' ')}</p>`); para = []; }
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    if (list) { out.push('</ul>'); list = false; }
    para.push(line);
  }
  flush();
  return out.join('\n');
}

/**
 * The update's own page in Settings, opened from the Updates card, like
 * Home Assistant's update dialog: what's new, Install, the release on
 * GitHub, and Skip. Install hands over to the app (installUpdate in
 * 16-summary.swift and electron/main.js): its download with progress, then
 * its own "Install & Relaunch?", which only the app can say yes to.
 */
function updatePage() {
  const update = appUpdate();
  if (!update) return `<p class="hint">${escapeHtml(t('updateNone'))}</p>`;
  const notes = String(update.notes || '').trim();
  return `<div class="update-page">
        <div class="update-head"><img class="svc-logo app-logo" src="data:image/png;base64,${ICON_APP_B64}" alt="" aria-hidden="true">
          <span class="settings-row-text"><span class="notice-title">ClassDash v${escapeHtml(update.latestVersion)}${/-/.test(update.latestVersion) ? ` <span class="update-beta">${escapeHtml(t('updateBeta'))}</span>` : ''}</span>
          <span class="settings-row-desc">${update.currentVersion ? escapeHtml(t('updateRunning', update.currentVersion)) : ''}</span></span></div>
        <div class="update-notes">${notes ? releaseNotesHtml(notes) : `<p class="hint">${escapeHtml(t('updateNoNotes'))}</p>`}</div>
        <div class="update-actions">
          <button type="button" class="mini-btn update-install" id="update-install" onclick="installUpdate(this)">${escapeHtml(t('updateInstall'))}</button>
          ${update.url ? `<a class="mini-btn" href="${escapeHtml(update.url)}" target="_blank" rel="noopener">${escapeHtml(t('updateReleaseNotes'))}</a>` : ''}
          <button type="button" class="mini-btn" data-version="${escapeHtml(update.latestVersion)}" onclick="skipUpdate(this)">${escapeHtml(t('updateSkip'))}</button>
        </div>
        <p class="hint" id="update-install-note" hidden></p>
      </div>`;
}

/** How many there are, on the sidebar's Settings, like Home Assistant's. */
function settingsBadge() {
  const n = require('./67-repairs.js').list({ language: currentLanguage() }).length + (appUpdate() ? 1 : 0);
  return n ? `<span class="nav-badge">${n}</span>` : '';
}

/**
 * Automatic checks stopped on purpose (71-check-pause.js): the line that says
 * so, and until when, with Resume for a pause. Plain words in the ordinary
 * color, since nothing is wrong. Empty when they aren't stopped, and for
 * quiet hours when there are no automatic checks to hold back.
 */
function checksPausedLine(now = new Date()) {
  const s = readSettings();
  const quiet = require('./71-check-pause.js').state(s, now.getTime());
  if (!quiet.paused || (quiet.reason === 'hours' && !checksByItself(s))) return '';
  // Under a day away, the time alone can only mean one moment.
  const when = ms => new Date(ms).toLocaleString(locale(), { ...(ms - now.getTime() >= 24 * 3600e3 ? { weekday: 'short' } : {}), hour: 'numeric', minute: '2-digit' });
  const text = quiet.reason === 'hours' ? t('checksQuietHours', when(quiet.until))
    : quiet.until > quiet.pausedUntil ? t('checksPausedThenHours', when(quiet.pausedUntil), when(quiet.until))
    : t('checksPaused', when(quiet.until));
  return `<div class="checks-paused"><span>${escapeHtml(text)}</span>${quiet.pausedUntil
    ? ` <button type="button" class="mini-btn" onclick="resumeChecks(this)">${escapeHtml(t('checksResume'))}</button>` : ''}<span class="result checks-paused-result"></span></div>`;
}
function checksByItself(s) {
  const { clampMinutes } = require('./52-check-schedule.js');
  return (s.classroomPush === true && s.classroomEnabled !== false) || clampMinutes(s.freshCheckAwakeMinutes) > 0 || clampMinutes(s.freshCheckAsleepMinutes) > 0;
}
/** The line above, or the buttons that start a pause: in the status panel and
 *  in Settings → Checking. Nothing when there are no automatic checks. */
function checksPauseControls(now) {
  const line = checksPausedLine(now);
  if (/resumeChecks/.test(line) || !checksByItself(readSettings())) return line;
  return `${line}<div class="checks-pause"><span>${escapeHtml(t('checksPauseFor'))}</span>${[1, 3, 8, 24].map(h =>
    ` <button type="button" class="mini-btn" onclick="pauseChecks(this, ${h * 60})">${escapeHtml(t('checksPauseHours', h))}</button>`).join('')}<span class="result checks-paused-result"></span></div>`;
}

/** Settings → Services → Google Classroom, under the push switch: how it's going
 *  (17-classroom-push.js). Empty while it's off. */
function classroomPushLine(now) {
  const s = require('./services/classroom/17-classroom-push.js').readState(readSettings());
  if (!s) return '';
  const at = ms => new Date(ms).toLocaleString(locale(), { ...(now.getTime() - ms >= 20 * 3600e3 ? { weekday: 'short' } : {}), hour: 'numeric', minute: '2-digit' });
  const text = s.state === 'waiting' ? t('classroomPushWaiting_' + s.why) : t('classroomPush_' + s.state);
  return `<strong style="display:block">${escapeHtml(text)}${s.lastChange ? ` · ${escapeHtml(t('classroomPushLast', at(s.lastChange)))}` : ''}</strong>`;
}

function dashPieces(updatedAt, now) {
  const time = updatedAt.toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return {
    sync: syncIndicator(),
    status: checkStatusIndicator(),
    statusPanel: checkStatusPanel(now),
    updated: `<div class="nav-updated">${escapeHtml(t('updated'))} ${escapeHtml(time)}${checksPausedLine(now)}</div>`,
    checksPause: checksPauseControls(now),
    classroomPush: classroomPushLine(now),
    bannersTop: setupAndSignInBanners(),
    bannersBelow: pendingScheduleAndUpdateBanners(now),
    notices: settingsNotices(),
    updatePage: updatePage(),
    settingsBadge: settingsBadge(),
    grades: gradesSection(),
    qStatus: qStatusLine(),
    ...Object.fromEntries(Object.entries(serviceStatusLines()).map(([id, html]) => [`svc-${id}`, html])),
    ...signInStatePieces(),
  };
}

// <datalist> for the reminder form's class field: suggests, doesn't apply, so
// anything typed still works. An excluded class isn't shown anywhere else on
// the page, so it isn't suggested here. appliedFetchSettings, not the file: a
// class excluded a moment ago stays until the next collection purges it.
function reminderClassChoices(settings) {
  const excludedClasses = new Set(appliedFetchSettings(settings).exclusions);
  return classLinks.linkedClassNames(allKnownClasses().filter(name => !excludedClasses.has(name)));
}

/**
 * Reminders: virtual assignments the user typed in themselves
 * (24-virtual-assignments.js). Its own section, not folded into Due
 * Soon/Ahead/Overdue: those are built around platform assumptions that don't
 * fit something the user fully owns. Not data-has-items: the add form stays
 * even with no reminders. The form's own values come with the data.
 */
function remindersSection(view, now) {
  const rows = (list) => view.lists[list].map(x => dashRender.row(list, x, now, view)).join('\n');
  const addForm = `      <div class="reminder-add">
        <input type="hidden" id="reminder-editing-id" value="">
        <input type="text" id="reminder-title" placeholder="${escapeHtml(t('reminderTitlePlaceholder'))}">
        <input type="text" id="reminder-class" list="reminder-class-list" placeholder="${escapeHtml(t('reminderClassPlaceholder'))}"
               oninput="suggestNextClassDue()">
        <datalist id="reminder-class-list">${liveData(view.reminderClasses.map(name => `<option value="${escapeHtml(name)}">`).join(''))}</datalist>
        <span class="reminder-due-field">
          <input type="datetime-local" id="reminder-due" title="${escapeHtml(t('reminderDueHint'))}"
                 oninput="document.getElementById('reminder-due-clear').hidden = !this.value; if (this.value !== reminderDueFromClass) showNextClassNote(null)">
          <button type="button" class="mini-btn" id="reminder-due-clear" hidden
                  onclick="clearReminderDue()" title="${escapeHtml(t('reminderDueClear'))}">✕</button>
        </span>
        <button type="button" id="reminder-save-btn" onclick="saveReminder()">${escapeHtml(t('reminderAdd'))}</button>
        <button type="button" class="mini-btn" id="reminder-cancel-edit-btn" hidden
                onclick="cancelEditReminder()">${escapeHtml(t('reminderCancelEdit'))}</button>
        <span class="result" id="reminders-result"></span>
      </div>
      <p class="hint reminder-next-class" id="reminder-next-class" hidden></p>
      ${liveData(`<script type="application/json" id="reminder-next-meetings">${jsonForScript(view.nextMeetings)}</script>`)}
      <p class="hint">${escapeHtml(t('reminderCaption'))}</p>`;

  // Own class, not .show-hidden-btn: applyFilters() sweeps that one up across
  // the whole page and it counts .row.hidden-row, which these never use. Their
  // words and whether they show are set by syncReminderButtons().
  return `    <section>
      <h2>${escapeHtml(t('reminders'))} <span class="count" id="reminders-count">${liveData(view.lists.remindersActive.length)}</span></h2>
${addForm}
      <div class="dash-rows" data-rows="remindersActive">${liveData(rows('remindersActive'))}</div>
      <div id="reminders-hidden" class="dash-rows" data-rows="remindersHidden" hidden>${liveData(rows('remindersHidden'))}</div>
      <button class="reminder-toggle-btn" hidden id="reminders-hidden-btn" onclick="toggleReminderGroup('reminders-hidden')"></button>
      <div id="reminders-done" class="dash-rows" data-rows="remindersDone" hidden>${liveData(rows('remindersDone'))}</div>
      <button class="reminder-toggle-btn" hidden id="reminders-done-btn" onclick="toggleReminderGroup('reminders-done')"></button>
    </section>`;
}

/**
 * The assignment sections, always all of them: recount() hides a section with
 * nothing to show (data-has-items), so a card arriving later has somewhere to
 * go. Overdue's "show hidden" button is always there too, and refreshSection()
 * fills it in.
 */
function assignmentSections(view, now) {
  return dashRender.SECTIONS.map((s) => {
    const items = view.lists[s.list];
    const visible = items.filter(x => !x.hidden).length;
    return `    <section data-has-items="yes" data-list="${s.list}" hidden>
      <h2>${escapeHtml(s.heading())} <span class="count">${liveData(visible)}</span></h2>
      ${s.caption ? `<p class="hint">${escapeHtml(s.caption())}</p>` : ''}
      <div class="dash-rows" data-rows="${s.list}">${liveData(items.map(x => dashRender.row(s.list, x, now, view)).join('\n'))}</div>
${s.list === 'overdue' ? `      <button class="show-hidden-btn" hidden onclick="toggleHiddenRows(this)"></button>` : ''}
    </section>`;
  }).join('\n');
}

/**
 * Right column: announcements from Classroom streams. ALL of them, not just new
 * ones: an announcement stays relevant for weeks. Its own scroll area, and its
 * own checkboxes: the general filters don't apply to it.
 */
function announcementsSection(view, now) {
  const posts = view.lists.announcements;
  return `    <section id="announcements-section">
      <h2>${escapeHtml(t('announcements'))} <span class="count announcements-count">${liveData(posts.length || '')}</span></h2>
      <p class="hint" id="announcements-caption">${escapeHtml(t('announcementsCaption'))}</p>
      <p class="hint" id="announcements-empty" hidden>${escapeHtml(t('noAnnouncements'))}</p>
      <div id="announcement-filter-box">${liveData(dashRender.announcementFilters(posts))}</div>
      <div class="feed" data-rows="announcements">${SKELETONS.posts}${liveData(posts.map(p => dashRender.row('announcements', p, now, view)).join('\n'))}</div>
    </section>`;
}

/**
 * The settings panel under the gear icon.
 *
 * Hidden until clicked. Values shown are the current ones — from
 * settings.json, not made up: otherwise someone who opens it sees empty
 * fields and assumes there are no settings at all.
 *
 * Saving doesn't happen from here — the page can't write to disk. The
 * button collects everything into one chunk and hands it to
 * dispatchAction('config', ...), the same as every other action on this
 * page — see saveSettings() for the actual save button's logic.
 */
/**
 * Every class known across all three platforms, deduplicated.
 *
 * Each platform's collector persists its own last-successfully-read list
 * (classes.json for Classroom, canvas-classes.json, edpuzzle-classes.json)
 * for exactly this: the settings page has no other way to know what
 * classes exist without re-reading a source itself.
 *
 * edpuzzle-classes.json is skipped outright when edpuzzleEnabled is
 * off. Turning Edpuzzle off stops it from being fetched, but the file
 * itself doesn't go anywhere — it just sits there frozen, and without
 * this check its classes would keep showing up in the class filter, the
 * exclusions picker, and the reminder autocomplete forever, for a
 * platform that's no longer actually being read. Not the same case as a
 * merely-stale Classroom/Canvas class (still worth surfacing, still
 * being checked) — Edpuzzle here isn't stale, it's turned off on
 * purpose, same distinction EXCLUSIONS already makes in
 * diffWithPrevious for an excluded class.
 *
 * last-collection.json's own class names are folded in too, on top of
 * the three class-listing files above — not a fourth "known" source,
 * a fallback for a class that's fallen out of ALL of them. A real
 * class transfer (moved to a different section, dropped a class) makes
 * Classroom stop listing the old one entirely: it's gone from
 * classes.json, but its old assignments are still sitting in
 * last-collection.json marked removed:true (three misses in a row —
 * see diffWithPrevious), still showing real "gone" cards on the page.
 * Without this, that class couldn't be picked from the exclusions
 * checkbox list at all — it fell out of every list the picker reads
 * from, even though it still has real content on the page someone
 * might want to hide. Caught live: exactly this case, a class the user
 * had genuinely left.
 */
function allKnownClasses() {
  return [...knownClassStatus().keys()];
}

/**
 * Same merge as allKnownClasses(), but keeping WHERE each name came
 * from — a platform's own current listing ("known"), or only from
 * last-collection.json's leftover items ("orphaned"). allKnownClasses()
 * itself only ever needed the names (the class filter, the exclusions
 * picker, the reminder autocomplete don't care which); classRoster() in
 * 17-api.js needs the distinction, so a consumer like a Home Assistant
 * integration can tell "this is a real, currently-listed class" apart
 * from "this fell off the platform's own listing, ClassDash just still
 * remembers it had data" — instead of both looking identical in the
 * roster and a client having no way to filter one out. Caught live: an
 * orphaned class (hidden on Classroom's own side, per that platform's
 * "hide this class from me" feature — a real class transfer with no way
 * to actually leave) flooded an HA integration with an entity it had no
 * way to distinguish from a real one.
 */
/**
 * Each class's teacher, by class name: { name -> "Ms. Someone" }, for the
 * classes whose platform said. The class files carry it next to the name
 * ({name, teacher}) — Canvas writes it today — so a platform that learns to
 * report teachers only has to write the field, and the page and the API
 * both pick it up. Same edpuzzleEnabled carve-out as knownClassStatus().
 */
function classTeachers() {
  const files = ['classes.json', 'canvas-classes.json',
    ...(readSettings().edpuzzleEnabled ? ['edpuzzle-classes.json'] : [])];
  const teachers = new Map();
  for (const file of files) {
    try {
      for (const c of JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8'))) {
        if (c && c.name && c.teacher && !teachers.has(c.name)) teachers.set(c.name, c.teacher);
      }
    } catch { /* not written yet, or unreadable: no teachers from this file */ }
  }
  return teachers;
}

/**
 * Each class's platform, by class name: { name -> ["Canvas"] }, with the same
 * strings assignments carry ("Google Classroom", "Canvas", "Edpuzzle"). From
 * each platform's own class file first, then, for a class no file lists any
 * more, from its leftover items (where knownClassStatus finds it). A list,
 * since two platforms can have a class with the same name. Same
 * edpuzzleEnabled carve-out as knownClassStatus().
 */
function classPlatforms() {
  const settings = readSettings();
  const out = new Map();
  const add = (name, platform) => {
    if (!name) return;
    if (!out.has(name)) out.set(name, []);
    if (!out.get(name).includes(platform)) out.get(name).push(platform);
  };
  const files = [['classes.json', 'Google Classroom'], ['canvas-classes.json', 'Canvas'],
    ...(settings.edpuzzleEnabled ? [['edpuzzle-classes.json', 'Edpuzzle']] : [])];
  for (const [file, platform] of files) {
    try {
      for (const c of JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8'))) add(c && c.name, platform);
    } catch { /* not written yet, or unreadable: nothing from this file */ }
  }
  // Items without a platform are Classroom's; the API says the same.
  const listed = new Set(out.keys());
  try {
    for (const x of JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'last-collection.json'), 'utf8'))) {
      if (!x || !x.class || listed.has(x.class)) continue;
      if (x.platform === 'Edpuzzle' && !settings.edpuzzleEnabled) continue;
      add(x.class, x.platform || 'Google Classroom');
    }
  } catch { /* not written yet, or unreadable */ }
  return out;
}

function knownClassStatus() {
  const readNames = (file) => {
    try {
      if (!fs.existsSync(file)) return [];
      return JSON.parse(fs.readFileSync(file, 'utf8')).map(c => c.name).filter(Boolean);
    } catch { return []; }
  };
  const settings = readSettings();
  const readItemClasses = (file) => {
    try {
      if (!fs.existsSync(file)) return [];
      // Same edpuzzleEnabled carve-out as edpuzzle-classes.json below —
      // an old Edpuzzle item can sit here frozen forever once disabled
      // (diffWithPrevious treats a disabled platform as permanently
      // "unread", never dropping it), and without this check it would
      // sneak Edpuzzle classes back into the list through a side door
      // this same function otherwise deliberately blocks.
      return JSON.parse(fs.readFileSync(file, 'utf8'))
        .filter(x => settings.edpuzzleEnabled || x.platform !== 'Edpuzzle')
        .map(x => x.class).filter(Boolean);
    } catch { return []; }
  };

  const known = new Set([
    ...readNames(path.join(PROJECT_ROOT, 'classes.json')),
    ...readNames(path.join(PROJECT_ROOT, 'canvas-classes.json')),
    ...(settings.edpuzzleEnabled ? readNames(path.join(PROJECT_ROOT, 'edpuzzle-classes.json')) : []),
  ]);
  const fromItems = readItemClasses(path.join(PROJECT_ROOT, 'last-collection.json'));

  const status = new Map();
  for (const name of known) status.set(name, 'known');
  for (const name of fromItems) if (!status.has(name)) status.set(name, 'orphaned');
  return status;
}

/**
 * Excluded classes — as CHECKBOXES, not a text field.
 *
 * The user's request, and a fair one: names like "AP World Hist 1 Per 2 -
 * 6255D-1 (S1)" can't be typed by hand without a typo, and a typo means
 * the exclusion just silently doesn't work. The list comes from every
 * platform's own last-read class list — that is, from what the system
 * actually sees, not just Classroom's.
 *
 * Names no longer in that list (the class closed, but the exclusion
 * stayed) are still shown checked: otherwise saving would silently lose
 * them.
 *
 * If classes have never been read yet, a plain text field is used instead,
 * to type in by hand. An empty checkbox list would be a dead end.
 */
function exclusionsField(selected) {
  let classes = allKnownClasses();

  // Checked but no longer known — goes to the bottom of the list, so it
  // doesn't disappear.
  for (const name of selected) if (!classes.includes(name)) classes.push(name);

  if (!classes.length) {
    return `      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsExclusions'))}</span>
        <input type="text" data-key="exclusions" value="${escapeHtml(selected.join(', '))}">
        <span class="field-hint">${escapeHtml(t('settingsExclusionsHint'))}</span>
      </label>`;
  }

  const rows = classes.map(name =>
    `          <label class="check-row"><input type="checkbox" data-key="exclusions"` +
    ` onchange="updateSelectionCount()"` +
    ` value="${escapeHtml(name)}"${selected.includes(name) ? ' checked' : ''}>` +
    `<span class="label-text">${escapeHtml(name)}</span></label>`).join('\n');

  // <details> — the BROWSER'S OWN COLLAPSIBLE MENU.
  //
  // The user's request: a checkbox list that's always expanded took up
  // half the panel. Writing a custom JavaScript menu is pointless —
  // <details> already does this, works with zero lines of code, and
  // doesn't break if the script crashes.
  //
  // The summary shows how many are checked, so you don't have to expand
  // it just to check.
  const checkedCount = classes.filter(c => selected.includes(c)).length;
  return `      <div class="setting-row wide">
        <span class="field-name">${escapeHtml(t('settingsExclusions'))}</span>
        <details class="class-picker">
          <summary><span class="picker-summary">${checkedCount}</span> ${escapeHtml(t('settingsOf'))} ${classes.length}</summary>
          <div class="class-list">
${rows}
          </div>
        </details>
        <span class="field-hint">${escapeHtml(t('settingsExclusionsCheckboxHint'))}</span>
      </div>`;
}

// ── School calendar (33-school-calendar.js) ──

/**
 * The Calendar section, at the top of the right-hand column: the month,
 * with any day clickable to change it. Everything that sets the calendar up
 * (reading a PDF, which page, what each mark means) is in Settings →
 * Calendar (calendarSettings). The page script draws both from the saved
 * calendar, which rides along here as JSON, and saves every change as it's
 * made (renderCalendar).
 */
function calendarSection(now) {
  const cal = schoolCalendar.readCalendar();
  const pdf = cal.pdf;
  const saved = { read: pdf || null, ics: cal.ics || null, overrides: cal.overrides || {} };
  // The class schedule rides along: today's and the next school day's
  // classes go above the month, and each day's A/B in its corner.
  const schedule = { ...schoolSchedule.schedulePayload(now), classes: scheduleClassChoices() };
  return `    <section class="calendar-section" id="calendar-section">
      <h2>${escapeHtml(t('calendarTitle'))}</h2>
      <div class="schedule-line" id="schedule-line" hidden></div>
      <script type="application/json" id="schedule-saved">${jsonForScript(schedule)}</script>
      <p class="hint" id="calendar-empty"${schoolCalendar.hasCalendar(cal) ? ' hidden' : ''}>${escapeHtml(t('calendarEmpty'))}</p>
      <div id="calendar-view"></div>
      <span class="hint calendar-save-state"></span>
      <script type="application/json" id="calendar-saved">${jsonForScript(saved)}</script>
    </section>`;
}

/**
 * The classes Settings → Schedule offers, by linked name, each with the
 * period its name gives away (periodFromName): only classes a platform
 * still lists, not excluded, and not gone quiet for longer than the
 * staleness setting's months (whether or not skipping stale classes is on:
 * last year's classes shouldn't be offered for this year's schedule). Any
 * other name can be typed in, for a class with nothing online.
 */
function scheduleClassChoices() {
  const settings = readSettings();
  const excluded = new Set(appliedFetchSettings(settings).exclusions);
  const staleBefore = Date.now() - (settings.staleMonths || 6) * 30 * 864e5;
  const links = classLinks.linkMap();
  const out = new Map();
  for (const [name, status] of knownClassStatus()) {
    if (status !== 'known' || excluded.has(name)) continue;
    const last = classLastActivity(name);
    if (last !== null && last < staleBefore) continue;
    const shown = classLinks.linkedName(name, links);
    const period = schoolSchedule.periodFromName(shown) ?? schoolSchedule.periodFromName(name);
    if (!out.has(shown) || (out.get(shown) === null && period !== null)) out.set(shown, period);
  }
  return [...out].sort((a, b) => a[0].localeCompare(b[0])).map(([name, period]) => ({ name, period }));
}

/**
 * Settings → Calendar: reading a PDF (through the app's own file picker,
 * pickCalendarPdf, so inside the app only), which PDF is in use, and
 * (drawn by the page script into #calendar-settings-view) which page and
 * what each mark means.
 */
function calendarSettings() {
  const cal = schoolCalendar.readCalendar();
  const pdf = cal.pdf;
  const source = pdf
    ? t('calendarStatus', pdf.file || 'PDF', new Date(pdf.importedAt).toLocaleDateString(locale()),
        Object.keys(pdf.marks || {}).filter(date => schoolCalendar.dayInfo(date, cal).kind).length)
    : t('calendarNone');
  return `
      <div class="setting-row stacked calendar-settings">
        <span class="field-name">${escapeHtml(t('calendarPdf'))}</span>
        <span class="field-with-value calendar-buttons">
          <span class="calendar-source" id="calendar-source">${escapeHtml(source)}</span>
          <button type="button" class="mini-btn" data-native-only onclick="importCalendarPdf(this)">${escapeHtml(t(pdf ? 'calendarReadAnother' : 'calendarImport'))}</button>
          <button type="button" class="mini-btn" id="calendar-remove"${pdf ? '' : ' hidden'} onclick="clearCalendar()">${escapeHtml(t('calendarRemove'))}</button>
          <span class="hint calendar-save-state"></span>
        </span>
        <span class="field-hint">${escapeHtml(t('calendarPdfHint'))}</span>
        <span class="field-hint calendar-error" id="calendar-error" hidden></span>
      </div>
      <div id="calendar-settings-view"></div>
      <div class="setting-row stacked calendar-settings">
        <span class="field-name">${escapeHtml(t('calendarIcs'))}</span>
        <span class="field-with-value calendar-buttons">
          <input type="url" class="calendar-ics-url" id="calendar-ics-url" value="${escapeHtml((cal.ics && cal.ics.url) || '')}" placeholder="https://… / webcal://…" spellcheck="false">
          <button type="button" class="mini-btn" onclick="saveCalendarIcs(this)">${escapeHtml(t('calendarIcsSave'))}</button>
          <button type="button" class="mini-btn" id="calendar-ics-refresh"${cal.ics ? '' : ' hidden'} onclick="refreshCalendarIcs(this)">${escapeHtml(t('calendarIcsRefresh'))}</button>
        </span>
        <span class="field-hint${cal.ics && cal.ics.error ? ' calendar-error' : ''}" id="calendar-ics-status">${escapeHtml(icsStatus(cal.ics))}</span>
        <span class="field-hint">${escapeHtml(t('calendarIcsHint'))}</span>
      </div>
      <div id="calendar-settings-feed"></div>`;
}

/** "42 events, read Oct 1", or why the last read failed. */
function icsStatus(ics) {
  if (!ics) return '';
  const read = ics.fetchedAt ? t('calendarIcsStatus', ics.events.length, new Date(ics.fetchedAt).toLocaleDateString(locale())) : '';
  if (ics.error && (!ics.fetchedAt || ics.failedAt > ics.fetchedAt)) return `${t('calendarIcsFailed')} ${ics.error}${read ? ` (${read})` : ''}`;
  return read;
}

/** JSON that's safe inside a <script> element (no "</script>" can end it early). */
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * Settings → Classes: class links (see 29-class-links.js). Each link is a
 * row — a name and a dropdown of every known class, real names, the same
 * <details> picker as the exclusions — and the page script keeps one hidden
 * data-key="classLinks" field holding them all as JSON, so collectSettings(),
 * dirty tracking and save-on-close treat it like any other setting. The row
 * checkboxes deliberately have no data-key of their own.
 */
function classLinksField(links) {
  // Not the classes the page's class filter hides: excluded, gone quiet,
  // never active (canvasHiddenTest, the same rules for every platform);
  // nor ones no platform lists any more (orphaned), only old data.
  const hidden = require('./services/q/40-grades.js').canvasHiddenTest(readSettings(), classLinks.linkMap(links), classLinks);
  const status = knownClassStatus();
  const classes = [...status.keys()].filter(name => status.get(name) === 'known' && !hidden(name));
  // Q's classes too (Settings → Services → Aequitas Q), marked as Q's: linked to their
  // Classroom or Canvas class, their grade goes with it (40-grades.js
  // gradesView, the API's classRoster).
  const grades = require('./services/q/40-grades.js');
  const qClasses = readSettings().gradesProvider === 'q'
    ? (grades.readGrades().classes || []).map(c => c.class).filter(c => c && !classes.includes(c)) : [];
  classes.push(...qClasses);
  // Each class's assignments, for the name an unnamed link will get
  // (defaultName), shown in its name box as you tick.
  const counts = classLinks.assignmentCounts();
  // A member no longer listed anywhere stays in the list, ticked, so saving
  // doesn't silently drop it — same as exclusionsField().
  for (const link of links) for (const c of link.classes) if (!classes.includes(c)) classes.push(c);

  const row = (link) => {
    const members = link ? link.classes : [];
    const boxes = classes.map(name =>
      `            <label class="check-row"><input type="checkbox" class="class-link-member"` +
      ` onchange="updateClassLinks()" value="${escapeHtml(name)}" data-count="${counts.get(name) || 0}"${members.includes(name) ? ' checked' : ''}>` +
      `<span class="label-text">${escapeHtml(name)}${qClasses.includes(name) ? ' <span class="grade-source">Q</span>' : ''}</span></label>`).join('\n');
    return `        <div class="class-link">
          <input type="text" class="class-link-name" placeholder="${escapeHtml(t('classLinkName'))}" value="${escapeHtml(link ? link.name : '')}" oninput="updateClassLinks()">
          <details class="class-picker link-picker">
            <summary><span class="link-summary">${escapeHtml(members.length ? members.join(', ') : t('classLinkNone'))}</span></summary>
            <div class="class-list">
${boxes}
            </div>
          </details>
          <button type="button" class="mini-btn" onclick="removeClassLink(this)">${escapeHtml(t('classLinkRemove'))}</button>
        </div>`;
  };

  return `      <div class="setting-row stacked">
        <span class="field-name">${escapeHtml(t('settingsClassLinks'))}</span>
        <input type="hidden" data-key="classLinks" id="class-links-value" value="${escapeHtml(JSON.stringify(links))}">
        <div class="class-links-box">
          <div id="class-links">
${links.map(row).join('\n')}
          </div>
          <template id="class-link-template">
${row(null)}
          </template>
          ${classes.length
            ? `<button type="button" class="mini-btn" onclick="addClassLink()">${escapeHtml(t('classLinkAdd'))}</button>`
            : `<span class="field-hint">${escapeHtml(t('settingsClassLinksEmpty'))}</span>`}
        </div>
        <span class="field-hint">${escapeHtml(t('settingsClassLinksHint'))}</span>
      </div>`;
}

/**
 * Read-only version info row for the Advanced section — CFBundleShort-
 * VersionString (see build.sh), plus whatever the last update check
 * found. Never a data-key: saveSettings() walks [data-key]/
 * [data-bool-key], and there's nothing here to save, just to read.
 */
function versionRow() {
  const status = readUpdateStatus();
  const current = status ? status.currentVersion : null;
  const versionText = current ? `v${current}` : t('checkStatusNeverChecked');
  const updateNote = status && status.updateAvailable
    ? ` — ${t('updateAvailable')} <b>v${escapeHtml(status.latestVersion)}</b>` +
      ` (<a href="${escapeHtml(status.url)}" target="_blank" rel="noopener">${escapeHtml(t('updateViewRelease'))}</a>)`
    : '';
  // A failed check/download used to be completely invisible on the
  // page — recordCheckError() in 16-summary.swift and downloadUpdate()
  // in 26-update-check.js both now actually record why, so this is the
  // one place a person looking at Settings (not just an API client
  // watching `status`) finds out too.
  // 'rateLimited' is GitHub's hourly limit, recorded by the apps with when
  // it resets: said in words, since GitHub's own message only says to
  // "check out the documentation".
  const retryTime = status && status.retryAt && !isNaN(new Date(status.retryAt))
    ? new Date(status.retryAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : '';
  const errorNote = status && status.error
    ? ` <span class="update-error-note">— ${status.error === 'rateLimited'
      ? escapeHtml(t('updateRateLimited', retryTime))
      : `${escapeHtml(t('updateCheckFailed'))}: ${escapeHtml(status.error)}`}</span>`
    : '';
  // Empty middle span deliberately kept — .setting-row is a fixed
  // 3-column grid (name / value / hint), and every other row has
  // something in that middle slot (an input, a checkbox). Without it,
  // grid auto-placement puts the hint in column 2 instead of 3,
  // sitting right next to the name instead of where every other row's
  // hint actually lands.
  return `      <label class="setting-row">
        <span class="field-name">ClassDash</span>
        <span></span>
        <span class="field-hint">${escapeHtml(versionText)}${updateNote}${errorNote}</span>
      </label>`;
}

// The name of the browser a browserPath points at, for showing to a person:
// "Brave Browser" out of a macOS .../Brave Browser.app/Contents/MacOS/...,
// "brave" out of a Windows ...\brave.exe. (The page has a copy of this for
// updating the label after a pick — see browserNameFromPath in its script.)
function browserNameFromPath(p) {
  const parts = String(p).split(/[\\/]/);
  const app = parts.find(x => /\.app$/i.test(x));
  if (app) return app.replace(/\.app$/i, '');
  return (parts[parts.length - 1] || '').replace(/\.exe$/i, '');
}

// Is this project's own Brave (.browser/, from the setup step) installed?
// It's what runs when browserPath is empty and it's there.
function ownBraveInstalled() {
  try { return !!require('./20-browser.js').isInstalled(); } catch { return false; }
}

// Which browser ClassDash will actually use, in words.
function browserLabelFor(browserPath) {
  if (browserPath) return browserNameFromPath(browserPath);
  if (ownBraveInstalled()) return t('browserOwnBrave');
  return require('./20-browser.js').linuxBrave() ? 'Brave' : t('browserSystemChrome');
}

/**
 * Settings → Services → Aequitas Q: which system (only Aequitas Q so far), its address,
 * the username, and the password, which has a button of its own: it goes
 * to the keychain through its own action (saveGradesPassword), never into
 * settings.json, so the field is never filled in from anything saved and
 * has no data-key for saveSettings to pick up. Check now reads right away.
 */
/** Aequitas Q's page under Settings → Services: its address, sign-in and
 *  Check now. gradesProvider stays the setting that says Q is on; Add
 *  service and Turn off set it, so its select is hidden. */
function qSettings(s, field) {
  const grades = require('./services/q/40-grades.js');
  const on = s.gradesProvider === 'q';
  const hidden = on ? '' : ' hidden';
  const base = grades.portalBase(s.gradesAddress);
  const view = grades.gradesView(s);
  const saved = on && grades.hasPassword();
  return `
      <p class="hint">${escapeHtml(t('svcQHint'))}</p>
      <select data-key="gradesProvider" onchange="updateGradesRows()" hidden>
        <option value="none"${on ? '' : ' selected'}>${escapeHtml(t('gradesOff'))}</option>
        <option value="q"${on ? ' selected' : ''}>Aequitas Q (StudentConnection)</option>
      </select>
      <div data-grades-for="q"${hidden}>
${field('gradesAddress', t('gradesAddress'), s.gradesAddress, t('gradesAddressHint'))}
        <p class="field-hint calendar-error" id="grades-bare"${base && base.bare ? '' : ' hidden'}>${escapeHtml(t('gradesAddressBare'))}</p>
${masterOnly(`
${field('gradesUsername', t('gradesUsername'), s.gradesUsername, t('gradesUsernameHint'))}
        <div class="setting-row">
          <span class="field-name">${escapeHtml(t('gradesPassword'))}</span>
          <span class="field-with-value">
            <span class="field-with-toggle" style="flex:1 1 auto;min-width:0;">
              <input type="password" id="grades-password" autocomplete="off" placeholder="${escapeHtml(t(saved ? 'gradesPasswordSaved' : 'gradesPasswordNone'))}">
              <button type="button" class="reveal-btn" onclick="toggleReveal(this)" title="${escapeHtml(t('settingsReveal'))}">👁</button>
            </span>
            <button type="button" class="mini-btn" onclick="saveGradesPassword(this)">${escapeHtml(t('gradesPasswordSave'))}</button>
          </span>
          <span class="field-hint">${escapeHtml(t(process.platform === 'darwin' ? 'gradesPasswordHintMac' : 'gradesPasswordHintOther'))} <span id="grades-password-status"></span></span>
        </div>`)}
        <div class="setting-row">
          <span class="field-name">${escapeHtml(t('gradesCheck'))}</span>
          <span class="field-with-value">
            <button type="button" class="mini-btn" onclick="checkGradesNow(this)">${escapeHtml(t('gradesCheckNow'))}</button>
          </span>
          ${liveSpan('qStatus', qStatusLine(s))}
        </div>
      </div>`;
}

/** Settings → Grades: what's left once Q's sign-in moved to its Services
 *  page (qSettings above): the alerts, and where the grades come from. */
function gradesSettings(s) {
  return `
      <p class="hint">${escapeHtml(t('gradesIntro'))}</p>
      <p class="hint">${escapeHtml(t('gradesFromServices'))} <button type="button" class="mini-btn" onclick="showSettingsSection('services')">${escapeHtml(t('settingsSectionAccount'))}</button></p>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeAlerts'))}</span>
        <select data-key="gradeAlerts">
${['all', 'drops', 'off'].map(m => `          <option value="${m}"${(s.gradeAlerts || 'all') === m ? ' selected' : ''}>${escapeHtml(t('gradeAlerts_' + m))}</option>`).join('\n')}
        </select>
        <span class="field-hint">${escapeHtml(t(process.platform === 'darwin' ? 'gradeAlertsHintMac' : 'gradeAlertsHintOther'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeGraphBig'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradeGraphBig"${s.gradeGraphBig !== false ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('gradeGraphBigHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeGuess'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradeGuess"${s.gradeGuess !== false ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('gradeGuessHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeColors'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradeColors"${s.gradeColors ? ' checked' : ''} onchange="var r = document.getElementById('grade-colors-row'); if (r) r.hidden = !this.checked">
        <span class="field-hint">${escapeHtml(t('gradeColorsHint'))}</span>
      </label>
      <div class="setting-row" id="grade-colors-row"${s.gradeColors ? '' : ' hidden'}>
        <span class="field-name">${escapeHtml(t('gradeColorsPick'))}</span>
        <span class="field-with-value grade-colors">${['A', 'B', 'C', 'D', 'F'].map(L => {
    const c = /^#[0-9a-f]{6}$/i.test(String(s['gradeColor' + L])) ? s['gradeColor' + L] : '#000000';
    return `<label class="grade-color"><input type="color" data-key="gradeColor${L}" value="${escapeHtml(c)}" aria-label="${escapeHtml(t('gradeColorFor', L))}"><b>${L}</b></label>`;
  }).join('')}</span>
      </div>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradesAiHidden'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradesAiHidden"${s.gradesAiHidden ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('gradesAiHiddenHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeGame'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradeGame"${s.gradeGame ? ' checked' : ''} onchange="var r = document.getElementById('grade-game-more'); if (r) r.hidden = !this.checked">
        <span class="field-hint">${escapeHtml(t('gradeGameHint'))}</span>
      </label>
      <div id="grade-game-more"${s.gradeGame ? '' : ' hidden'}>
      <label class="setting-row wide">
        <span class="field-name">${escapeHtml(t('gradeGameWords'))}</span>
        <input type="text" data-key="gradeGameWords" value="${escapeHtml(s.gradeGameWords)}" spellcheck="false">
        <span class="field-hint">${escapeHtml(t('gradeGameWordsHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('gradeGameAi'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="gradeGameAi"${s.gradeGameAi ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('gradeGameAiHint'))}</span>
      </label>
      </div>`;
}

/** The grades list on the page: the current grade per class, from Q (as of
 *  the last time it was read) and Canvas (as of the last check). Nothing at
 *  all while neither has any. */
/** A class's grade for the Grades list and the Grades center: the letter
 *  and percent the school shows, or, where the teacher hides the percent,
 *  ClassDash's estimate from the assignments, marked with a ~. */
function gradeMark(c) {
  // Guess my grade (70-grade-game.js): a new grade in it is being guessed.
  if (c.guessing) return `<span class="hint gg-masked" title="${escapeHtml(t('ggMaskedTitle'))}">${escapeHtml(t('ggMasked'))}</span>`;
  const pct = n => escapeHtml(n.toLocaleString(locale(), { maximumFractionDigits: 2 }));
  const estimate = c.percent === null && c.estimate ? ` <span class="grade-percent grade-estimate" title="${escapeHtml(t('gradesEstimateTitle'))}">~${pct(c.estimate.percent)}%</span>` : '';
  if (!c.grade && c.percent === null) return estimate ? estimate.trim() : `<span class="hint">${escapeHtml(t('gradesHidden'))}</span>`;
  const L = gradeLetter(c);
  const base = L && 'ABCDF'.includes(L.text.trim().charAt(0).toUpperCase()) && L.text.trim() ? L.text.trim().charAt(0).toUpperCase() : '';
  const letter = !L ? '<b></b>' : `<b${base ? ` data-grade="${base}"` : ''}${L.guessed ? ` class="grade-guessed" title="${escapeHtml(t('gradeGuessedTitle'))}"` : ''}>${escapeHtml(L.text)}${L.guessed ? '*' : ''}</b>`;
  return `${letter}${c.percent !== null ? ` <span class="grade-percent">${pct(c.percent)}%</span>` : estimate}`;
}

/** The letter a class shows: the school's own, or, where it gives only a
 *  percent, one guessed on the plain scale (90+ A, 80+ B, 70+ C, 60+ D),
 *  never a + or − since schools split those differently. Shown with a *.
 *  A guess is always drawn; Settings → Grades → Guess letters off hides it
 *  (gradeLook), so the switch works without a redraw. */
function gradeLetter(c) {
  if (c.grade) return { text: String(c.grade), guessed: false };
  if (typeof c.percent !== 'number') return null;
  return { text: require('./79-final-grade.js').letterFor(c.percent), guessed: true };
}

/** How grades look (Settings → Grades), as classes and color variables on
 *  <body>, so the page's own script can change them the moment a switch or
 *  color does (applyGradeLook) instead of waiting for a redraw. Each letter
 *  carries its base letter (data-grade: A+ and A− are A), and CSS colors it
 *  by --grade-a … --grade-f. Colors are checked again here, since
 *  settings.json can be hand-edited and they land in an attribute. */
function gradeLook(s) {
  const cls = [s.navCollapsed && 'nav-collapsed', s.gradeGraphBig === false && 'gc-small-graphs', s.gradeGuess === false && 'grade-guess-off',
    s.gradeColors && 'grade-colors-on', s.gradesAiHidden && 'gc-no-ai'].filter(Boolean);
  const vars = ['A', 'B', 'C', 'D', 'F'].filter(L => /^#[0-9a-f]{6}$/i.test(String(s['gradeColor' + L]))).map(L => `--grade-${L.toLowerCase()}: ${s['gradeColor' + L]}`);
  return (cls.length ? ` class="${cls.join(' ')}"` : '') + (vars.length ? ` style="${vars.join('; ')}"` : '');
}

const SOURCE_LABEL = { q: 'Q', canvas: 'Canvas', classroom: 'Classroom' };

/** ▲ or ▼ and by how much, next to a grade that changed in the last week
 *  (45-grade-history.js). Inside .grade-mark, so Hide masks it too. */
const TREND_DAYS = 7;
function gradeTrend(points, now = Date.now()) {
  if (!points || points.length < 2) return '';
  const a = points[points.length - 2], b = points[points.length - 1];
  if (a.percent === null || b.percent === null || now - Date.parse(b.at) > TREND_DAYS * 864e5) return '';
  const diff = Math.round((b.percent - a.percent) * 100) / 100;
  if (!diff) return '';
  const num = n => n.toLocaleString(locale(), { maximumFractionDigits: 2 });
  const day = new Date(b.at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
  return ` <span class="grade-trend ${diff < 0 ? 'grade-down' : 'grade-up'}" title="${escapeHtml(t('gradeTrendTitle', num(a.percent), day))}">${diff < 0 ? '▼' : '▲'}${escapeHtml(num(Math.abs(diff)))}</span>`;
}

/**
 * A class's grade over time in the Grades center: a step line (a grade
 * stays put until it changes), from its first kept point to now, with a
 * line under it saying where it started and where it is. One point is just
 * where the history starts.
 */
function gradeHistoryChart(points, now = new Date(), past = false) {
  const pts = (points || []).filter(p => p.percent !== null);
  const day = iso => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
  const num = n => n.toLocaleString(locale(), { maximumFractionDigits: 2 });
  if (!pts.length) return '';
  if (pts.length < 2) return past ? '' : `          <p class="hint gc-history-note">${escapeHtml(t('gcHistoryStart', day(pts[0].at)))}</p>\n`;
  const W = 260, H = 56, PAD = 4;
  // To the end of today, not this moment: the chart is part of the page itself,
  // and one that moved every minute would make every open page reload.
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const t0 = Date.parse(pts[0].at), t1 = Math.max(endOfToday, Date.parse(pts[pts.length - 1].at) + 1);
  let lo = Math.min(...pts.map(p => p.percent)), hi = Math.max(...pts.map(p => p.percent));
  if (hi - lo < 2) { const mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
  const x = at => PAD + (Date.parse(at) - t0) / (t1 - t0) * (W - 2 * PAD);
  const y = pct => PAD + (hi - pct) / (hi - lo) * (H - 2 * PAD);
  let d = `M${x(pts[0].at).toFixed(1)},${y(pts[0].percent).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].at).toFixed(1)} V${y(pts[i].percent).toFixed(1)}`;
  d += ` H${(W - PAD).toFixed(1)}`;
  // Square dots on whole pixels, drawn without smoothing, like the rest of
  // the page's pixel look.
  //
  // Each dot carries its own words (data-tip) for the hover readout
  // (showGradeTip): hovering ANYWHERE over the chart shows, at once, the
  // grade in effect there, the last dot at or left of the pointer, since a
  // grade holds until it changes. The browser's own <title> tooltip used to
  // do this, and only right on a 5px dot, after its built-in delay.
  const dots = pts.map(p => `<rect x="${Math.round(x(p.at)) - 2}" y="${Math.round(y(p.percent)) - 2}" width="5" height="5" data-tip="${escapeHtml(`${day(p.at)}: ${p.est ? '~' : ''}${num(p.percent)}%${p.grade ? ` (${p.grade})` : ''}`)}"></rect>`).join('');
  const first = pts[0], last = pts[pts.length - 1];
  return `          <div class="gc-history">
            <span class="gc-history-frame" onclick="event.preventDefault()"><span class="gc-tip" hidden></span><svg class="gc-history-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escapeHtml(t('gcHistoryLabel'))}"><path d="${d}" /><g>${dots}</g></svg></span>
            <span class="hint">${escapeHtml(t('gcHistory', day(first.at), num(first.percent), num(last.percent), pts.length - 1))}</span>
          </div>
`;
}

function gradesSection() {
  const grades = require('./services/q/40-grades.js');
  const s = readSettings();
  const view = grades.gradesView(s);
  const qOn = view.provider === 'q';
  if (!qOn && !view.classes.length) return '';
  const ready = qOn ? grades.readiness(s) : { ready: true };
  const when = iso => new Date(iso).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  // One grade a class: the one it goes by (Q's first, see ranked in
  // 40-grades.js). Where each one's from, only when there's more than one place.
  const shown = view.classes.filter(c => !c.superseded);
  const mixed = new Set(shown.map(c => c.source)).size > 1;
  const history = require('./45-grade-history.js').historyByClass(view);
  const rows = shown.map(c => `        <li class="grade-row">
          <span class="grade-period">${c.period ? escapeHtml(c.period) : ''}</span>
          <span class="grade-class">${escapeHtml(c.class)}${mixed ? ` <span class="grade-source">${SOURCE_LABEL[c.source]}</span>` : ''}</span>
          <span class="grade-mark">${gradeMark(c)}${c.guessing ? '' : gradeTrend(history[c.class])}</span>
        </li>`).join('\n');
  // How old the grades shown are: one time when they're from one place, each
  // place's own when from several (Q can be days behind Canvas when it
  // stopped working), and only the places with a grade shown.
  const readAt = { q: view.checkedAt, canvas: view.canvasCheckedAt, classroom: view.classroomCheckedAt };
  const from = [...new Set(shown.map(c => c.source))].filter(src => readAt[src]);
  const asOf = from.length > 1 ? from.map(src => t('gradesAsOfFrom', SOURCE_LABEL[src], when(readAt[src]))).join(' · ')
    : from.length ? t('gradesAsOf', when(readAt[from[0]])) : '';
  const note = qOn && !ready.ready ? t('gradesSetUp')
    // A read that didn't work is a repair (Settings) or in the status cloud,
    // not text here.
    : asOf || (!qOn || view.ok === false ? '' : t('gradesNotYet'));
  const hidden = !!s.gradesHidden;
  return `    <section class="grades-section${hidden ? ' grades-hidden' : ''}" id="grades-section">
      <h2 class="grades-title">${escapeHtml(t('gradesTitle'))}
        <span class="grades-buttons">
          <button type="button" class="mini-btn grades-center-open" onclick="toggleGradesCenter(true)">${escapeHtml(t('gcOpen'))}</button>
          <button type="button" class="mini-btn grades-toggle" aria-pressed="${hidden}" onclick="toggleGradesHidden(this)">${escapeHtml(t(hidden ? 'gradesShow' : 'gradesHide'))}</button>
        </span></h2>
${note ? `      <p class="hint">${escapeHtml(note)}</p>` : ''}
${view.noClasses && shown.some(c => c.source === 'q') ? `      <p class="hint grades-between">${escapeHtml(t('gradesBetween'))}</p>` : ''}
${require('./86-past-grades.js').suggestions(s).map(x => `      <div class="tip link-move" data-to="${escapeHtml(x.to)}"><span class="link-move-text">${escapeHtml(t('linkMoveAsk', x.to, x.from, x.link))}</span>
        <button type="button" class="mini-btn" onclick="moveClassLink(this, true)">${escapeHtml(t('linkMoveYes'))}</button> <button type="button" class="mini-btn" onclick="moveClassLink(this, false)">${escapeHtml(t('linkMoveNo'))}</button></div>`).join('\n')}
${rows ? `      <ul class="grades-list">\n${rows}\n      </ul>` : ''}
    </section>`;
}

/**
 * "F students are inventors" (a school TikTok trend): at the bottom of the
 * Grades center, only while a class shows an F, a pixel Chromebook and a
 * stick of graphite (a pencil's "lead") the mouse can drag. Graphite in the port makes it smoke, and
 * after 30 s of smoke it blows up (inventorInsert in the page's script).
 * Only a guessed F (gradeLetter's *) marks it data-guessed-only, so
 * Settings → Grades → Guess letters off hides it with the guess.
 * Drawn here as SVG on a 6px grid, like the app's other pixel art.
 */
const INVENTOR_PX = 6;
function pixelRects(rects) {
  return rects.map(([x, y, w, h, fill, cls]) => `<rect x="${x * INVENTOR_PX}" y="${y * INVENTOR_PX}" width="${w * INVENTOR_PX}" height="${h * INVENTOR_PX}" fill="${fill}"${cls ? ` class="${cls}"` : ''}/>`).join('');
}
// 3x5 letters for the Chromebook's school-filter screen, a row a string.
const BLOCK_FONT = {
  G: ['111', '100', '101', '101', '111'], A: ['010', '101', '111', '101', '101'], M: ['101', '111', '111', '101', '101'],
  E: ['111', '100', '110', '100', '111'], B: ['110', '101', '110', '101', '110'], L: ['100', '100', '100', '100', '111'],
  O: ['111', '101', '101', '101', '111'], C: ['111', '100', '100', '100', '111'], K: ['101', '101', '110', '101', '101'],
  D: ['110', '101', '101', '101', '110'],
};
// A word in BLOCK_FONT on the half grid (3px squares), its top left at
// half-grid x, y.
function blockWord(word, x, y, fill) {
  const out = [];
  [...word].forEach((ch, i) => BLOCK_FONT[ch].forEach((row, r) => [...row].forEach((on, c) => {
    if (on === '1') out.push([(x + i * 4 + c) / 2, (y + r) / 2, 0.5, 0.5, fill, 'gc-cb-text']);
  })));
  return out;
}
// The F student was playing a game in class: the school's filter blocked it.
function chromebookSvg() {
  const frame = '#2b2f36', screen = '#e8eaed', red = '#d0312d', deck = '#c9ccd2', shade = '#8d929b';
  const keys = Array.from({ length: 12 }, (_, i) => [3 + i * 2, 16, 1, 1, shade]);
  return `<svg class="gc-cb-art" width="${30 * INVENTOR_PX}" height="${20 * INVENTOR_PX}" viewBox="0 0 ${30 * INVENTOR_PX} ${20 * INVENTOR_PX}" shape-rendering="crispEdges" aria-hidden="true">${pixelRects([
    [3, 0, 24, 14, frame], [4, 1, 22, 12, screen, 'gc-cb-screen'], [4, 1, 22, 1, red, 'gc-cb-text'],
    ...blockWord('GAME', 22, 7, red), ...blockWord('BLOCKED', 16, 15, red),
    [3, 14, 24, 1, shade], [1, 15, 28, 3, deck], ...keys, [0, 18, 30, 2, shade], [28, 16, 2, 1, '#111', 'gc-cb-port'],
  ])}</svg>`;
}
function leadSvg() {
  return `<svg width="${12 * INVENTOR_PX}" height="${2 * INVENTOR_PX}" viewBox="0 0 ${12 * INVENTOR_PX} ${2 * INVENTOR_PX}" shape-rendering="crispEdges" aria-hidden="true">${pixelRects([
    [0, 0, 12, 2, '#5b5f66'], [1, 0, 10, 1, '#8a8f98'], [0, 0, 1, 2, '#3a3d42'],
  ])}</svg>`;
}
// The desk and its status line, on their own: the trend archive (85-trends.js)
// plays them without the rest.
function inventorDeskBody() {
  return `          <div class="gc-desk" id="gc-desk">
            <div class="gc-drag gc-cb" id="gc-cb" role="img" aria-label="${escapeHtml(t('gcInventLaptop'))}" data-start="16,30" style="left: 16px; top: 30px">${chromebookSvg()}</div>
            <div class="gc-drag gc-lead" id="gc-lead" role="img" aria-label="${escapeHtml(t('gcInventLead'))}" data-start="320,120" style="left: 320px; top: 120px">${leadSvg()}</div>
          </div>
          <p class="hint gc-invent-status"><span class="gc-invent-smoking">${escapeHtml(t('gcInventSmoking'))}</span><span class="gc-invent-done">${escapeHtml(t('gcInventDone'))} <button type="button" class="mini-btn" onclick="inventorReset()">${escapeHtml(t('gcInventAgain'))}</button></span></p>
`;
}
function inventorDesk(classes) {
  const fs = classes.map(gradeLetter).filter(L => L && L.text.trim().charAt(0).toUpperCase() === 'F');
  if (!fs.length) return '';
  return `        <section class="gc-invent" id="gc-invent"${fs.every(L => L.guessed) ? ' data-guessed-only' : ''}>
          <h3>${escapeHtml(t('gcInventTitle'))}</h3>
          <div class="gc-invent-box">
            <blockquote class="gc-invent-quote">${escapeHtml(t('gcInventQuote'))}</blockquote>
            <p class="gc-invent-by">— ${escapeHtml(t('gcInventQuoteBy'))}</p>
            <p class="gc-invent-warn">${escapeHtml(t('gcInventNotAdvice'))} ${escapeHtml(t('gcInventWarn'))}</p>
          </div>
${inventorDeskBody()}        </section>
`;
}

/**
 * The Grades center (41-grades-center.js): a panel over the page with every
 * assignment's score by class on the left and the AI sidebar on the right.
 * The classes are drawn here; the chat is drawn by the page script from the
 * saved messages (#gc-saved), with textContent, so an answer can't inject
 * markup. Only on the page while the Grades list is.
 */
function gradesCenterPanel() {
  const center = require('./41-grades-center.js');
  const grades = require('./services/q/40-grades.js');
  const s = readSettings();
  const classes = center.centerData(s);
  if (s.gradesProvider !== 'q' && !classes.length) return '';
  const history = require('./45-grade-history.js').historyByClass({ classes });
  const pastTerms = center.pastTerms(s);
  const fullDay = d => new Date(d + 'T12:00:00').toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
  const can = center.canAsk(s);
  const num = n => n.toLocaleString(locale(), { maximumFractionDigits: 2 });
  const day = d => { if (!d) return ''; const x = new Date(String(d).length === 10 ? d + 'T12:00:00' : d); return isNaN(x) ? String(d) : x.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }); };
  const mark = gradeMark;
  const score = a => a.excused ? escapeHtml(t('gcExcused'))
    : a.score !== null ? `${escapeHtml(num(a.score))}${a.possible !== null ? `<span class="gc-dim">/${escapeHtml(num(a.possible))}</span>` : ''}`
    : a.scoreText ? escapeHtml(a.scoreText) : `<span class="gc-dim">—${a.possible !== null ? `/${escapeHtml(num(a.possible))}` : ''}</span>`;
  // Q never shows how much each category counts: the person types it in
  // from the syllabus, and the estimate above says whether it lands on Q's
  // own grade.
  const typed = s.gradesWeights || {};
  const weightsForm = c => {
    const mine = typed[grades.qName(c)] || {};
    return `          <details class="gc-weights"${Object.keys(mine).length ? '' : ' open'}>
            <summary>${escapeHtml(t('gcWeightsTitle'))}</summary>
            <p class="hint">${escapeHtml(t('gcWeightsHint'))}</p>
            <div class="gc-weight-rows" data-class="${escapeHtml(grades.qName(c))}">
${c.categories.map(cat => `              <label class="gc-weight-row"><span>${escapeHtml(cat)}</span><input type="number" min="0" max="100" step="any" inputmode="decimal" data-cat="${escapeHtml(cat)}" value="${typeof mine[cat] === 'number' ? escapeHtml(String(mine[cat])) : ''}"> %</label>`).join('\n')}
            </div>
            <div class="gc-ai-buttons"><button type="button" class="mini-btn" onclick="saveGradesWeights(this)">${escapeHtml(t('gcWeightsSave'))}</button>${Object.keys(mine).length ? ` <button type="button" class="mini-btn gc-weights-clear" onclick="saveGradesWeights(this, true)">${escapeHtml(t('gcWeightsClear'))}</button>` : ''} <span class="hint gc-weights-status" role="status"></span></div>
          </details>
`;
  };
  // The class's scores on an assignment, where Canvas shares them (see
  // canvasStats in 40-grades.js): a line from the class's low to its high,
  // a tick at the mean and a square at the student's own score, like
  // Canvas's own, with the numbers under it. Where Canvas sends quartiles,
  // a box over the middle half of the class (Q1 to Q3) with a line at the
  // median, like a box plot.
  const at = (v, st) => st.max > st.min ? Math.max(0, Math.min(100, (v - st.min) / (st.max - st.min) * 100)) : 50;
  const statsBar = a => {
    const st = a.stats;
    if (!st) return '';
    const mine = typeof a.score === 'number' ? `<span class="gc-stats-you" style="left: ${at(a.score, st).toFixed(1)}%" title="${escapeHtml(t('gcStatsYou', num(a.score)))}"></span>` : '';
    const label = t('gcStats', num(st.min), num(st.mean), num(st.max), typeof st.median === 'number' ? num(st.median) : null);
    const quart = typeof st.lowerQ === 'number' && typeof st.upperQ === 'number';
    const box = quart ? `<span class="gc-stats-box" style="left: ${at(st.lowerQ, st).toFixed(1)}%; width: ${(at(st.upperQ, st) - at(st.lowerQ, st)).toFixed(1)}%" title="${escapeHtml(t('gcStatsMiddle', num(st.lowerQ), num(st.upperQ)))}"></span>` +
      (typeof st.median === 'number' ? `<span class="gc-stats-median" style="left: ${at(st.median, st).toFixed(1)}%"></span>` : '') : '';
    const full = quart ? `${label}. ${t('gcStatsMiddle', num(st.lowerQ), num(st.upperQ))}` : label;
    return `<div class="gc-stats" role="img" aria-label="${escapeHtml(full)}"><div class="gc-stats-line">${box}<span class="gc-stats-mean" style="left: ${at(st.mean, st).toFixed(1)}%"></span>${mine}</div><div class="gc-stats-text">${escapeHtml(label)}</div></div>`;
  };
  // Guess my grade (70-grade-game.js): a hidden score's game, under its
  // name, folded until Guess it. The answers come from the server
  // (gradeGame action); the score isn't anywhere on the page until then.
  const game = require('./70-grade-game.js');
  const gameAi = !!s.gradeGameAi;
  const gamePanel = (intro, questions, mean) => {
    const presets = [...game.AGES, ...(mean ? ['mean'] : [])];
    const buttons = list => list.map(p => `<button type="button" class="mini-btn" data-ask="${p}" onclick="gradeGameAsk(this)">${escapeHtml(t('ggAsk_' + p))}</button>`).join(' ');
    return `                    <p class="hint">${escapeHtml(t(intro))}</p>
                    <ol class="gg-log">${questions.map(q => `<li>${escapeHtml(game.questionText(q, t, num))}</li>`).join('')}</ol>
                    <div class="gg-row"><input type="number" class="gg-n" min="0" max="200" step="any" inputmode="decimal" aria-label="${escapeHtml(t('ggPercent'))}"> % <button type="button" class="mini-btn" data-ask="above" onclick="gradeGameAsk(this)">${escapeHtml(t('ggAbove'))}</button> <button type="button" class="mini-btn" data-ask="below" onclick="gradeGameAsk(this)">${escapeHtml(t('ggBelow'))}</button></div>
                    <div class="gg-row gg-presets">${buttons(presets)}</div>
                    <p class="gg-note">${escapeHtml(t('ggAgesUs'))}</p>
                    <div class="gg-row gg-presets gg-temps">${buttons(game.TEMPS)}</div>
${gameAi ? `                    <div class="gg-row"><input type="text" class="gg-ai" maxlength="300" placeholder="${escapeHtml(t('ggAiPlaceholder'))}"> <button type="button" class="mini-btn" onclick="gradeGameAskAi(this)">${escapeHtml(t('ggAiAsk'))}</button></div>
` : ''}                    <div class="gg-row"><button type="button" class="mini-btn gg-guess" onclick="gradeGameGuess(this)">${escapeHtml(t('ggGuess'))}</button> <button type="button" class="mini-btn" onclick="gradeGameGuess(this, true)">${escapeHtml(t('ggGive'))}</button></div>
                    <p class="hint gg-status" role="status"></p>
`;
  };
  const guessBox = a => {
    const g = a.guessing;
    return `<div class="gg" data-key="${escapeHtml(g.key)}">
                  <button type="button" class="mini-btn gg-open" onclick="openGradeGame(this)" aria-expanded="false">${escapeHtml(t('ggOpen'))}</button> <span class="gg-tag">${escapeHtml(t('ggHidden'))}</span>
                  <div class="gg-panel" hidden>
${gamePanel('ggIntro', g.questions, !!a.stats)}                  </div>
                </div>`;
  };
  // A finished one: how close the guess was, and the same game for someone
  // else holding the device, in the cover below.
  const guessedNote = a => !a.guessed ? '' : `${!a.guessed.skipped && typeof a.guessed.guess === 'number' ? `<div class="gg-past">${escapeHtml(game.pastText(a.guessed, t, num))}</div>` : ''}<button type="button" class="mini-btn gg-friend-open" data-key="${escapeHtml(a.guessed.key)}" data-title="${escapeHtml(a.title || '')}" data-possible="${a.possible !== null ? escapeHtml(num(a.possible)) : ''}" onclick="openFriendRound(this)">${escapeHtml(t('ggFriend'))}</button>`;
  // Someone else's round: a cover over the whole window, since the grade it
  // asks about is on the page under it. What's played in is a copy of the
  // template, a fresh one each time, so a round never leaves anything behind.
  const friendCover = !s.gradeGame ? '' : `
  <div class="gg-cover" id="gg-cover" hidden role="dialog" aria-modal="true" aria-label="${escapeHtml(t('ggFriendTitle'))}"></div>
  <template id="gg-cover-round">
    <div class="gg-round gg" data-friend="1">
      <div class="gc-head"><h2>${escapeHtml(t('ggFriendTitle'))}</h2><button type="button" class="mini-btn" onclick="closeFriendRound()">${escapeHtml(t('ggFriendClose'))}</button></div>
      <p class="gg-round-work"><span class="gg-round-title"></span> <span class="gg-round-score"><span class="gg-q">??</span><span class="gc-dim gg-round-possible"></span></span></p>
      <div class="gg-panel">
${gamePanel('ggFriendIntro', [], true)}      </div>
    </div>
  </template>`;
  const hiddenScore = a => `<span class="gg-q">??</span>${a.possible !== null ? `<span class="gc-dim">/${escapeHtml(num(a.possible))}</span>` : ''}`;
  // One table of assignments: a class's own, or another place's under it.
  const workTable = list => `          <div class="gc-table-wrap"><table class="gc-table">
            <thead><tr><th>${escapeHtml(t('gcDue'))}</th><th>${escapeHtml(t('gcAssignment'))}</th><th class="gc-score">${escapeHtml(t('gcScore'))}</th><th class="gc-pct">%</th></tr></thead>
            <tbody>
${list.map(a => `              <tr class="${a.missing ? 'gc-missing' : ''}">
                <td class="gc-date">${escapeHtml(day(a.due))}</td>
                <td>${a.link ? `<a href="${escapeHtml(a.link)}" target="_blank" rel="noopener">${escapeHtml(a.title || '')}</a>` : escapeHtml(a.title || '')}${a.missing ? ` <span class="gc-flag">${escapeHtml(t('gcMissing'))}</span>` : ''}${a.late ? ` <span class="gc-flag gc-late">${escapeHtml(t('gcLate'))}</span>` : ''}${a.dropped ? ` <span class="gc-flag gc-late">${escapeHtml(t('gcDropped'))}</span>` : ''}${a.extraCredit ? ` <span class="gc-flag gc-late">${escapeHtml(t('gcExtraCredit'))}</span>` : ''}${a.category ? `<div class="gc-cat">${escapeHtml(a.category)}</div>` : ''}${a.comment ? `<div class="gc-comment">${escapeHtml(a.comment)}</div>` : ''}${statsBar(a)}${a.guessing ? guessBox(a) : guessedNote(a)}</td>
                <td class="gc-score">${a.guessing ? hiddenScore(a) : score(a)}</td>
                <td class="gc-pct">${a.guessing ? '<span class="gg-q">?</span>' : a.percent !== null ? escapeHtml(num(a.percent)) + '%' : ''}</td>
              </tr>`).join('\n')}
            </tbody>
          </table></div>`;
  // A class goes by one grade (Q's first, ranked in 40-grades.js); the
  // places it doesn't go by (also) fold in under it, assignments only.
  //
  // Folded by default, so the center opens as a short list of classes; the
  // grade graph sits in the summary, the part a fold-out always shows.
  // One from a past semester (`past`) has its own graph, up to when the
  // semester ended, and no weights to type in: it's done.
  const pastEnd = c => new Date(`${(c.report && c.report.to) || String(c.savedAt).slice(0, 10)}T12:00:00`);
  const classBlock = (c, also = [], past = false) => `        <details class="gc-class">
          <summary>
            <span class="grade-period">${c.period ? escapeHtml(c.period) : ''}</span>
            <span class="gc-class-name">${escapeHtml(c.class)} <span class="grade-source">${SOURCE_LABEL[c.source]}</span></span>
            <span class="grade-mark">${mark(c)}</span>
${c.guessing ? '' : past ? gradeHistoryChart(c.points, pastEnd(c), true) : gradeHistoryChart(history[c.class])}          </summary>
${c.guessing ? '' : `          <p class="hint gc-totals">${escapeHtml(t('gcTotals', num(c.totals.earned), num(c.totals.possible), c.totals.percent === null ? null : num(c.totals.percent), c.totals.graded, c.totals.missing))}</p>
`}${c.report ? `          <p class="hint gc-report">${escapeHtml(t('gcReport', c.report.term, day(c.report.from), day(c.report.to)))}</p>
` : ''}${c.estimate ? `          <p class="hint gc-estimate${c.estimate.matches === false ? ' gc-off' : ''}">${escapeHtml(c.estimate.typed
    ? t('gcEstimateTyped', num(c.estimate.percent), c.estimate.matches, c.report && c.report.percent !== null ? num(c.report.percent) : c.percent !== null ? num(c.percent) : null)
    : t('gcEstimate', num(c.estimate.percent), c.estimate.weighted))}</p>
          <ul class="gc-categories">${c.estimate.groups.map(g => `<li>${escapeHtml(t('gcCategory', g.name || '?', num(g.weight), c.estimate.weighted, g.percent === null ? null : num(g.percent)))}</li>`).join('')}</ul>
` : ''}${!past && c.source === 'q' && c.categories && c.categories.length ? weightsForm(c) : ''}${c.assignments.length ? workTable(c.assignments) : `          <p class="hint">${escapeHtml(t('gcNoAssignments'))}</p>`}
${also.map(x => `          <details class="gc-also">
            <summary>${escapeHtml(t('gcAlsoFrom', SOURCE_LABEL[x.source], x.assignments.length, x.percent === null ? null : num(x.percent), x.overall))}</summary>
${x.assignments.length ? workTable(x.assignments) : ''}
          </details>`).join('\n')}
        </details>`;
  const ai = require('./37-ai.js');
  // The AI the chat asks with: its picker's, or Settings → AI's.
  const asking = ai.chatSettings(s).aiProvider;
  const cloud = asking && ai.PROVIDERS[asking] && !ai.PROVIDERS[asking].local ? ai.PROVIDERS[asking] : null;
  const notice = can.ok ? `<p class="hint gc-ai-who">${escapeHtml(t(can.local ? 'gcAiLocal' : 'gcAiCloud', can.label, can.company))}</p>`
    : can.why === 'off' ? `<p class="hint gc-ai-who">${escapeHtml(t('gcAiOff'))}</p>`
    : `<div class="warn gc-agree"><span class="warn-title">${escapeHtml(t('repairWarning'))}</span>
          <p>${escapeHtml(t('gcAgreeText', cloud.company))}</p>
          <label class="check-row"><input type="checkbox" id="gc-agree-box" data-provider="${escapeHtml(asking)}" data-agreed="${escapeHtml(JSON.stringify(s.gradesAiAgreed || []))}" onchange="agreeGradesAi(this)"><span class="label-text">${escapeHtml(t('gcAgreeBox', cloud.company))}</span></label>
        </div>`;
  return `  <div class="grades-center" id="grades-center" hidden role="dialog" aria-label="${escapeHtml(t('gcTitle'))}" data-weights="${escapeHtml(JSON.stringify(typed))}">
    <div class="gc-head">
      <h2>${escapeHtml(t('gcTitle'))}</h2>
      <button type="button" class="mini-btn" onclick="toggleGradesCenter(false)">${escapeHtml(t('gcClose'))}</button>
    </div>
    <div class="gc-body">
      <div class="gc-classes">
${require('./72-final-calculator.js').panel(classes, { hidden: !!s.gradesHidden, labels: SOURCE_LABEL, t, escapeHtml, jsonForScript })}${classes.length ? classes.filter(c => !c.superseded).map(c => classBlock(c, classes.filter(x => x.superseded && x.class === c.class))).join('\n') : `        <p class="hint">${escapeHtml(t('gradesNotYet'))}</p>`}
${pastTerms.length ? `        <section class="gc-past">
          <h3>${escapeHtml(t('gcPastTitle'))}</h3>
${pastTerms.map(g => `          <details class="gc-past-term">
            <summary>${escapeHtml(g.term || t('gcPastNoName'))}${g.from && g.to ? ` <span class="gc-dim">${escapeHtml(`${fullDay(g.from)} – ${fullDay(g.to)}`)}</span>` : ''}</summary>
${g.classes.map(c => classBlock(c, [], true)).join('\n')}
          </details>`).join('\n')}
        </section>
` : ''}${inventorDesk(classes.filter(c => !c.superseded))}      </div>
      <aside class="gc-ai">
        <h2>${escapeHtml(t('gcAiTitle'))}</h2>
        ${notice}
        <div class="gc-chat" id="gc-chat" aria-live="polite"></div>
        <script type="application/json" id="gc-saved">${jsonForScript(center.readChat())}</script>
        <textarea id="gc-question" rows="3" maxlength="2000" placeholder="${escapeHtml(t('gcPlaceholder'))}"${can.ok ? '' : ' disabled'}></textarea>
        <div class="gc-ai-buttons">
          <button type="button" class="mini-btn" id="gc-ask" onclick="askGrades(this)"${can.ok ? '' : ' disabled'}>${escapeHtml(t('gcAsk'))}</button>
          <button type="button" class="mini-btn" onclick="clearGradesChat()">${escapeHtml(t('gcClear'))}</button>
          <span class="hint" id="gc-status"></span>
        </div>
        <div id="gc-pick"></div>
      </aside>
    </div>
  </div>${friendCover}`;
}

/**
 * Settings → AI (37-ai.js): setting AIs up, not picking one. Every AI is a
 * row that opens (local ones first, recommended), with its state beside
 * its name from the aiChoices action (refreshAiStates in the page's
 * script): what's needed to use it, its key or address, and a Test. A
 * cloud one shows what it gets and its own age rule, with a box that has
 * to be ticked before anything is sent to it (aiAgreed). Which AI is used
 * is picked where it's used: the chats' picker, and the announcement
 * scan's under Announcements (51-model-picker.js).
 */
function aiSettings(s, field) {
  const ai = require('./37-ai.js');
  const P = ai.PROVIDERS;
  const label = id => id === 'apple' ? t('aiApple') : id === 'codex' ? t('aiCodex') : id === 'claudecode' ? t('aiClaudeCode') : P[id].label;
  const ids = ai.PROVIDER_IDS.filter(id => !(P[id].mac && process.platform !== 'darwin'));
  const link = (href, text) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
  const note = (text, cls = 'field-hint') => `          <p class="${cls}">${text}</p>`;
  const tip = html => `          <div class="tip"><span class="tip-title">${escapeHtml(t('tipTitle'))}</span>${html}</div>`;
  const agreed = Array.isArray(s.aiAgreed) ? s.aiAgreed : [];
  const KEY_WHERE = { openai: 'platform.openai.com/api-keys', anthropic: 'console.anthropic.com', gemini: 'aistudio.google.com/apikey' };

  const notice = id => {
    const p = P[id];
    const age = p.minAge === 13 ? t('aiAge13', p.company) : id === 'claudecode' ? t('aiAgeClaudeCode') : p.company === 'Anthropic' ? t('aiAgeAnthropic') : t('aiAgeGemini');
    const agree = (p.minAge === 13 ? t('aiAgree13', p.company) : t('aiAgree18', p.company)) + (p.grayZone ? ' ' + t('aiAgreeGrayZone') : '');
    return `          <div class="warn ai-notice"><span class="warn-title">${escapeHtml(t('repairWarning'))}</span>
${p.grayZone ? `            <p class="ai-gray">${escapeHtml(t('aiGrayZone'))}</p>\n` : ''}${p.chatOnly ? `            <p>${escapeHtml(t('aiChatOnly'))}</p>\n` : ''}            <p>${escapeHtml(t('aiCloudPrivacy', p.company))}</p>
${p.freeTierTraining ? `            <p>${escapeHtml(t('aiGeminiFreeTier'))}</p>\n` : ''}            <p>${escapeHtml(age)} ${link(p.terms, t('aiTerms'))} · ${link(p.privacy, t('aiPrivacy'))}</p>
            <p>${escapeHtml(t('aiForSomeoneElse'))}</p>
            <label class="check-row ai-agree"><input type="checkbox" data-key="aiAgreed" value="${id}"${agreed.includes(id) ? ' checked' : ''}><span class="label-text">${escapeHtml(agree)}</span></label>
          </div>`;
  };
  // An address only for a server somewhere other than its usual one; an
  // old one typed for the announcement scan's AI is shown as its own.
  const address = id => {
    const key = P[id].urlKey;
    const value = s[key] || (s.aiProvider === id && s.aiLocalUrl && s.aiLocalUrl.replace(/\/+$/, '') !== P[id].url ? s.aiLocalUrl : '');
    return `          <label class="setting-row wide">
            <span class="field-name">${escapeHtml(t('aiAddress'))}</span>
            <input type="text" data-key="${key}" value="${escapeHtml(value)}" spellcheck="false">
            <span class="field-hint">${escapeHtml(t('aiAddressHint', P[id].url))}</span>
          </label>`;
  };
  const body = id => [
    id === 'apple' ? note(escapeHtml(t('aiAppleHint'))) : '',
    id === 'ollama' ? note(escapeHtml(t('aiOllamaHint'))) : '',
    id === 'lmstudio' ? note(escapeHtml(t('aiLmstudioHint'))) : '',
    id === 'foundry' ? note(escapeHtml(t('aiFoundryHint'))) : '',
    id === 'codex' ? [note(escapeHtml(t('aiCodexHint'))), note(escapeHtml(t('aiCodexPlan'))),
      tip(`${escapeHtml(t('aiCodexCredits'))} ${link('https://chatgpt.com/settings/billing', t('aiCodexCreditsLink'))}`),
      tip(`${escapeHtml(t('aiCodexTraining'))} ${link('https://chatgpt.com/#settings/DataControls', t('aiCodexTrainingLink'))}`)].join('\n') : '',
    id === 'claudecode' ? [note(escapeHtml(t('aiClaudeCodeHint'))), note(escapeHtml(t('aiClaudeCodePlan'))),
      tip(`${escapeHtml(t('aiClaudeCodeCredits'))} ${link('https://claude.ai/settings/billing', t('aiClaudeCodeCreditsLink'))}`),
      tip(`${escapeHtml(t('aiClaudeCodeTraining'))} ${link('https://claude.ai/settings/data-privacy-controls', t('aiClaudeCodeTrainingLink'))}`)].join('\n') : '',
    P[id].local ? '' : notice(id),
    P[id].urlKey ? address(id) : '',
    P[id].key ? field(P[id].key, t('aiKey'), s[P[id].key] || '', t('aiKeyHint', KEY_WHERE[id]), true) : '',
    `          <div class="ai-test-row">
            <button type="button" class="mini-btn ai-test" data-provider="${id}" onclick="testAi(this)">${escapeHtml(t('aiTest'))}</button>
            <span class="field-hint ai-test-status"></span>
          </div>`,
  ].filter(Boolean).join('\n');
  const row = id => `        <details class="ai-prov" data-ai="${id}">
          <summary><span class="ai-prov-name">${escapeHtml(label(id))}</span> <span class="ai-state"></span></summary>
${body(id)}
        </details>`;
  const group = (title, list) => `      <div class="settings-subhead">${escapeHtml(title)}</div>
${list.map(row).join('\n')}`;

  return `
      <p class="hint">${escapeHtml(t('aiIntro'))}</p>
      <details class="ai-why">
        <summary>${escapeHtml(t('aiGuideTitle'))}</summary>
        <p>${escapeHtml(t('aiGuidePick'))}</p>
        <p>${escapeHtml(t('aiGuideCloud'))}</p>
        <ul>
          <li>${escapeHtml(t('aiGuideAge13'))}</li>
          <li>${escapeHtml(t('aiGuideAge18'))}</li>
        </ul>
        <p>${escapeHtml(t('aiGuideNoPlans'))}</p>
      </details>
      <div class="ai-look"><button type="button" class="mini-btn" id="ai-look" onclick="refreshAiStates(true)">${escapeHtml(t('aiLookAgain'))}</button> <span class="field-hint" id="ai-found"></span></div>
${group(t('aiGroupLocal'), ids.filter(id => P[id].local))}
      <p class="field-hint ai-local-note">${escapeHtml(t('aiLocalNote'))}</p>
${group(t('aiGroupCloud'), ids.filter(id => !P[id].local))}
${aiScanSection()}
${aiMcpSection()}`;
}

// Settings → AI → Announcements: which AI reads them (the same picker as
// the chats', with Off), what the scan does, and Skip classwork. Reading
// one now is the AI scan button beside the announcement itself.
function aiScanSection() {
  const s = readSettings();
  return `      <div id="ai-scan">
        <div class="settings-subhead">${escapeHtml(t('aiScanTitle'))}</div>
        <p class="field-hint">${escapeHtml(t('aiScanHint'))}</p>${masterOnly(`${masterName() ? '' : `
        <div class="setting-row wide">
          <span class="field-name">${escapeHtml(t('aiScanWith'))}</span>
          <div id="ai-scan-pick"></div>
        </div>`}
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('aiSkipClasswork'))}</span>
          <input type="checkbox" class="toggle" data-bool-key="aiSkipClasswork"${s.aiSkipClasswork ? ' checked' : ''}>
          <span class="field-hint">${escapeHtml(t('aiSkipClassworkHint'))}</span>
        </label>
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('aiScanOnlyIdle'))}</span>
          <input type="checkbox" class="toggle" data-bool-key="aiScanOnlyIdle"${s.aiScanOnlyIdle !== false ? ' checked' : ''}>
          <span class="field-hint">${escapeHtml(t('aiScanOnlyIdleHint'))}</span>
        </label>
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('aiScanMinFreeGb'))}</span>
          <input type="text" data-key="aiScanMinFreeGb" value="${escapeHtml(String(s.aiScanMinFreeGb))}">
          <span class="field-hint">${escapeHtml(t('aiScanMinFreeGbHint'))}</span>
        </label>`, 'onMasterScanNote')}
      </div>`;
}

/**
 * Settings → AI → Other AI apps (48-mcp.js): ClassDash's tools for AI apps
 * the person adds it to themselves (Antigravity, OpenCode, Claude
 * Desktop...). Shown whatever AI is picked above: those apps bring their
 * own. Off until switched on; grades with their own box.
 */
function aiMcpSection() {
  const s = readSettings();
  const c = require('./48-mcp.js').configs();
  const block = (id, label, text) => `        <div class="setting-row wide">
          <span class="field-name">${escapeHtml(label)}</span>
          <span class="field-with-value">
            <textarea readonly id="${id}" class="mcp-config" rows="${text.split('\n').length}" spellcheck="false">${escapeHtml(text)}</textarea>
            <button type="button" class="mini-btn" onclick="copyFieldValue(this, '${id}')">${escapeHtml(t('settingsCopy'))}</button>
          </span>
        </div>`;
  return `      <div id="ai-mcp">
        <div class="settings-subhead">${escapeHtml(t('aiMcpTitle'))}</div>
        <p class="field-hint">${escapeHtml(t('aiMcpHint'))}</p>
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('aiMcpExternal'))}</span>
          <input type="checkbox" class="toggle" data-bool-key="aiMcpExternal"${s.aiMcpExternal ? ' checked' : ''}
                 onchange="document.getElementById('ai-mcp-more').hidden = !this.checked">
          <span class="field-hint">${escapeHtml(t('aiMcpExternalHint'))}</span>
        </label>
        <div id="ai-mcp-more"${s.aiMcpExternal ? '' : ' hidden'}>
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('aiMcpGrades'))}</span>
          <input type="checkbox" class="toggle" data-bool-key="aiMcpGrades"${s.aiMcpGrades ? ' checked' : ''}>
          <span class="field-hint">${escapeHtml(t('aiMcpGradesHint'))}</span>
        </label>
${block('mcp-config-most', t('aiMcpConfigMost'), c.mcpServers)}
${block('mcp-config-opencode', t('aiMcpConfigOpencode'), c.opencode)}
        <p class="field-hint">${escapeHtml(t('aiMcpConfigHint'))}</p>
        </div>
      </div>`;
}

function settingsPanel() {
  const s = readSettings();
  // A server with no app (17-api.js --headless): pairing is done in its terminal.
  const noApp = headlessServer();
  const apiToken = hasToken();
  const apiFingerprint = certFingerprint();
  const field = (key, label, value, hint, sensitive) => {
    // A saved key is never written into the page, which is also a file on
    // disk: its box holds a stand-in (16-secrets.js SAVED_MARK).
    // Clicking into it selects the stand-in, so what's typed or pasted
    // replaces it instead of being added on.
    // Asked of settings.json, not the store, so drawing the page doesn't
    // open it (16-secrets.js: a PowerShell start on Windows).
    const saved = secrets.KEYS.includes(key) && secretSaved(key);
    if (saved) value = secrets.SAVED_MARK;
    const input = sensitive
      ? `<span class="field-with-toggle">
          <input type="password" data-key="${key}" value="${escapeHtml(value)}"${saved ? ' data-saved-key="1" onfocus="this.select()"' : ''}>
          <button type="button" class="reveal-btn" onclick="toggleReveal(this)" title="${escapeHtml(t('settingsReveal'))}">👁</button>
        </span>`
      : `<input type="text" data-key="${key}" value="${escapeHtml(value)}">`;
    return `      <label class="setting-row">
        <span class="field-name">${escapeHtml(label)}</span>
        ${input}
        <span class="field-hint">${escapeHtml(hint || '')}</span>
      </label>`;
  };

  // Services, like Home Assistant's integrations: a card for each one
  // that's on, its last check and two badges (how ClassDash reaches it,
  // and whether that takes a browser), opening a page of its own with its
  // settings and Turn off. + Add service turns one on. What says a service
  // is on is still its own setting (classroomEnabled, the two Canvas ways,
  // edpuzzleEnabled, gradesProvider); updateSourceRows, in the page's own
  // script, shows the cards and rows that follow from them. A service
  // turned off keeps what was typed for it, since its fields stay in the
  // panel and are saved with the rest.
  const cal = schoolCalendar.readCalendar();
  const ics = cal.ics && cal.ics.url ? cal.ics : null;
  const statusLines = serviceStatusLines();
  const BADGE = {
    browser: ['icon-browser', 'svcBrowser'],
    head: ['icon-browser-head', 'svcBrowserHead'],
    maybe: ['icon-browser-question', 'svcBrowserMaybe'],
  };
  // Which services there are comes from their manifests (61-services.js);
  // the badges follow each one's communication class and browser class. The calendar feed's settings
  // live in Settings → Calendar, so its card opens that.
  const bridge = require('./61-services.js');
  const REACHED_BADGE = { cloud_polling: ['icon-cloud-polling', 'svcPolling'], cloud_push: ['icon-cloud-push', 'svcPush'], cloud_mixed: ['icon-cloud-mixed', 'svcMixed'] };
  const BROWSER_BADGE = { background: 'browser', visible: 'head', optional: 'maybe', none: null };
  const SERVICES = bridge.list().map(m => ({
    id: m.domain,
    name: bridge.nameOf(m, currentLanguage()),
    reached: REACHED_BADGE[m.communication_class],
    browser: BROWSER_BADGE[m.browser_class],
    opens: m.domain === 'calendar' ? 'calendar' : undefined,
    custom: !!m.custom,
    icon: bridge.iconOf(m),
  }));
  const badge = ([icon, words]) => `<span class="svc-badge pixel-icon ${icon}" title="${escapeHtml(t(words))}"></span>`;
  const card = v => `        <button type="button" class="svc-card" data-svc-card="${v.id}" onclick="showSettingsSection('${v.opens || 'svc-' + v.id}')"${v.id === 'calendar' && !ics ? ' hidden' : ''}>
          <span class="svc-head">${brandIcon(v.icon, v.id)}<span class="svc-name">${escapeHtml(v.name)}</span></span>
          ${liveSpan(`svc-${v.id}`, statusLines[v.id])}
          <span class="svc-badges">${badge(v.reached)}${v.browser ? badge(BADGE[v.browser]) : ''}</span>
        </button>`;
  // Found after a sign-in (65-discovery.js): offered, never turned on by itself.
  const found = require('./65-discovery.js').offers(s);
  const foundBox = !found.length ? '' : `
      <div class="svc-found">
${found.map(m => `        <div class="setting-row" data-svc-found="${m.domain}">
          <span class="field-name">${brandIcon(bridge.iconOf(m), m.domain)}${escapeHtml(t('svcFound', bridge.nameOf(m, currentLanguage())))}</span>
          <span class="field-with-value">
            <button type="button" class="mini-btn" onclick="setUpFound('${m.domain}')">${escapeHtml(t('svcFoundSetUp'))}</button>
            <button type="button" class="mini-btn" onclick="ignoreFound(this, '${m.domain}')">${escapeHtml(t('svcFoundIgnore'))}</button>
          </span>
          <span class="field-hint">${escapeHtml(t('svcFoundHint'))}</span>
        </div>`).join('\n')}
      </div>`;
  const servicesBody = () => `${foundBox}
      <p class="hint svc-none" id="svc-none" hidden>${escapeHtml(t('svcNone'))}</p>
      <div class="svc-grid">
${SERVICES.map(card).join('\n')}
      </div>
      <div class="svc-add">
        <button type="button" class="mini-btn" id="svc-add-btn" onclick="toggleAddService()" aria-expanded="false">${escapeHtml(t('svcAdd'))}</button>
        <div class="svc-add-menu" id="svc-add-menu" hidden>
${SERVICES.filter(v => !v.custom).map(v => `          <button type="button" class="mini-btn" data-svc-add="${v.id}" onclick="addService('${v.id}')"${v.id === 'calendar' && ics ? ' hidden' : ''}>${escapeHtml(v.name)}</button>`).join('\n')}
        </div>
      </div>`;
  const offButton = id => `
      <div class="setting-row svc-off-row">
        <span class="field-name"></span>
        <span class="field-with-value"><button type="button" class="mini-btn" onclick="removeService('${id}')">${escapeHtml(t('svcOff'))}</button></span>
        <span class="field-hint">${escapeHtml(t('svcOffHint'))}</span>
      </div>`;
  const toggleRow = (key, labelKey, hintKey, checked) => `      <label class="setting-row">
        <span class="field-name">${escapeHtml(t(labelKey))}</span>
        <input type="checkbox" class="toggle" data-bool-key="${key}"${checked ? ' checked' : ''} onchange="updateSourceRows()">
        <span class="field-hint">${escapeHtml(t(hintKey))}</span>
      </label>`;
  const needs = {
    classroom: s.classroomEnabled !== false,
    canvas: s.canvasSsoEnabled !== false || s.canvasApiEnabled !== false,
    canvasApi: s.canvasApiEnabled !== false,
    canvasSso: s.canvasSsoEnabled !== false,
    // The browser is used by Classroom, Edpuzzle and Canvas's Google sign-in.
    browser: s.classroomEnabled !== false || !!s.edpuzzleEnabled || s.canvasSsoEnabled !== false,
  };

  // A menu of sections, like Home Assistant's settings: each row opens its
  // section as a page of its own, with a back arrow to the menu. The menu
  // only shows/hides <div data-section> blocks with plain JS
  // (showSettingsSection, in the page's own <script>); it changes nothing
  // about how saveSettings() collects values — that still walks every
  // [data-key]/[data-bool-key] under #settings-panel, hidden section or not.
  const sections = [
    { id: 'svc-classroom', parent: 'services', label: 'Google Classroom', body: `
      <p class="hint">${escapeHtml(t('settingsClassroomEnabledHint'))}</p>
      <input type="checkbox" data-bool-key="classroomEnabled"${needs.classroom ? ' checked' : ''} hidden>
${signInStep('classroom')}
      <div class="svc-after-sign-in">
${field('email', t('settingsEmail'), s.email, t('settingsEmailHint'), true)}
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsClassroomPush'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="classroomPush"${s.classroomPush ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsClassroomPushHint'))} ${livePiece('classroomPush', classroomPushLine(new Date()))}</span>
      </label>
      </div>
${offButton('classroom')}` },
    { id: 'svc-canvas', parent: 'services', label: 'Canvas', body: `
${field('canvas', t('settingsCanvas'), s.canvas, t('settingsCanvasHint'), true)}
${toggleRow('canvasSsoEnabled', 'settingsCanvasSsoEnabled', 'settingsCanvasSsoEnabledHint', s.canvasSsoEnabled !== false)}
${toggleRow('canvasApiEnabled', 'settingsCanvasApiEnabled', 'settingsCanvasApiEnabledHint', s.canvasApiEnabled !== false)}
      <div data-needs="canvasApi"${needs.canvasApi ? '' : ' hidden'}>${masterOnly(`
${field('canvasToken', t('settingsCanvasToken'), '', t('settingsCanvasTokenHint'), true)}
${toggleRow('canvasTokenRenew', 'settingsCanvasTokenRenew', 'settingsCanvasTokenRenewHint', s.canvasTokenRenew === true)}`)}
      </div>
      <div data-needs="canvasSso"${needs.canvasSso ? '' : ' hidden'}>${signInStep('canvas')}
      </div>
${offButton('canvas')}` },
    { id: 'svc-edpuzzle', parent: 'services', label: 'Edpuzzle', body: `
      <p class="hint">${escapeHtml(t('settingsEdpuzzleEnabledHint'))}</p>
      <input type="checkbox" data-bool-key="edpuzzleEnabled"${s.edpuzzleEnabled ? ' checked' : ''} hidden>
${signInStep('edpuzzle')}
${offButton('edpuzzle')}` },
    { id: 'svc-q', parent: 'services', label: 'Aequitas Q', body: `${qSettings(s, field)}
${offButton('q')}` },
    // A page for each custom service: what it is and where it lives. It has
    // no settings of its own here; it's turned off by removing its folder.
    ...bridge.list().filter(m => m.custom).map(m => ({ id: `svc-${m.domain}`, parent: 'services', label: bridge.nameOf(m, currentLanguage()), body: `
      <p class="hint">${escapeHtml(t('svcCustomHint', m.version, `custom_services/${m.domain}`))}</p>${signInStep(m.domain)}${/^https:\/\//.test(m.documentation) ? `
      <p class="hint"><a href="${escapeHtml(m.documentation)}" target="_blank" rel="noopener">${escapeHtml(t('svcCustomDocs'))}</a></p>` : ''}` })),
    { id: 'services', label: t('settingsSectionAccount'), desc: t('settingsDescServices'), body: `${servicesBody()}
      <div class="setup-group" data-needs="browser" data-native-only${needs.browser ? '' : ' hidden'}>
        <div class="settings-subhead">${escapeHtml(t('settingsSetup'))}</div>${masterOnly(`
        <div class="setting-row">
          <span class="field-name">${escapeHtml(t('settingsSetupBrowser'))}</span>
          <span class="field-with-value">
            <button type="button" class="mini-btn" onclick="setupBrowser()">${escapeHtml(t('settingsSetupBrowserButton'))}</button>
          </span>
          <span class="field-hint">${escapeHtml(t('settingsSetupBrowserNow'))}: <b id="browser-current">${escapeHtml(browserLabelFor(s.browserPath))}</b>. ${escapeHtml(t('settingsSetupBrowserHint'))}</span>
        </div>`)}
      </div>` },
    // Settings → Sign-ins: each sign-in done in ClassDash's browser
    // (64-sign-ins.js), with what uses it and a Sign in button that opens
    // only its pages. The button drives a native window, so it's only there
    // inside the app.
    { id: 'sign-ins', label: t('settingsSectionSignIns'), desc: t('settingsDescSignIns'), body: signInsBody(s, field) },
    { id: 'display', label: t('settingsSectionDisplay'), desc: t('settingsDescDisplay'), body: `
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsLanguage'))}</span>
        <select data-key="language">
          <option value="ru"${s.language === 'ru' ? ' selected' : ''}>Русский</option>
          <option value="en"${s.language === 'en' ? ' selected' : ''}>English</option>
        </select>
        <span class="field-hint"></span>
      </label>
${field('summaryHours', t('settingsHours'), s.summaryHours.join(', '), t('settingsHoursHint'))}
${exclusionsField(s.exclusions)}
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsTreatUndated'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="treatUndatedAsUrgent"${s.treatUndatedAsUrgent ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsTreatUndatedHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsShowEmpty'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="showEmptyClasses"${s.showEmptyClasses ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsShowEmptyHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsHideInactive'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="hideInactiveClasses"${s.hideInactiveClasses ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsHideInactiveHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsSkipStale'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="skipStaleClasses"${s.skipStaleClasses ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsSkipStaleHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsStaleMonths'))}</span>
        <span class="field-with-value">
          <input type="range" data-key="staleMonths" min="1" max="12" step="1"
                 value="${s.staleMonths}" oninput="updateStaleMonthsLabel(this)">
          <span class="slider-value">${s.staleMonths} ${escapeHtml(s.staleMonths == 1 ? t('monthWord') : t('monthsWord'))}</span>
        </span>
        <span class="field-hint">${escapeHtml(t('settingsStaleMonthsHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsAnnouncementPhotos'))}</span>
        <span class="field-with-value">
          <input type="range" data-key="announcementPhotos" min="0" max="100" step="1"
                 value="${s.announcementPhotos}" oninput="updatePhotosLabel(this)">
          <span class="slider-value">${escapeHtml(s.announcementPhotos ? t('photosPerClass', s.announcementPhotos) : t('photosOff'))}</span>
        </span>
        <span class="field-hint">${escapeHtml(t('settingsAnnouncementPhotosHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsKeyHints'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="showKeyHints"${s.showKeyHints !== false ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsKeyHintsHint'))}</span>
      </label>
      <label class="setting-row" data-native-only>
        <span class="field-name">${escapeHtml(t('settingsBootSound'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="bootSound"${s.bootSound ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsBootSoundHint'))}</span>
      </label>` },
    { id: 'classes', label: t('settingsSectionClasses'), desc: t('settingsDescClasses'), body: `
${classLinksField(s.classLinks)}
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsAssignmentLinksSameClass'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="assignmentLinksSameClass"${s.assignmentLinksSameClass ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsAssignmentLinksSameClassHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsLinkSuggestions'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="assignmentLinkSuggestions"${s.assignmentLinkSuggestions !== false ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsLinkSuggestionsHint'))}</span>
      </label>` },
    { id: 'calendar', label: t('settingsSectionCalendar'), desc: t('settingsDescCalendar'), swap: 'schedule', body: calendarSettings() },
    { id: 'schedule', label: t('settingsSectionSchedule'), desc: t('settingsDescSchedule'), swap: 'calendar', body: `
      <p class="hint">${escapeHtml(t('scheduleIntro'))}</p>
      <div id="schedule-settings"></div>
      <span class="hint schedule-save-state"></span>` },
    { id: 'grades', label: t('settingsSectionGrades'), desc: t('settingsDescGrades'), body: gradesSettings(s) },
    { id: 'ai', label: t('settingsSectionAi'), desc: t('settingsDescAi'), body: aiSettings(s, field) },
    { id: 'api', label: t('settingsSectionApi'), desc: t('settingsDescApi'), body: `
      <p class="hint">${escapeHtml(t('settingsApiIntro'))}
        ${isServerRunning()
          ? `<span class="api-status api-status-on">${escapeHtml(t('settingsApiRunning'))}</span>`
          : `<span class="api-status">${escapeHtml(t('settingsApiNotRunning'))}</span>`}</p>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsApiLan'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="apiLan" data-app-only data-followers="${require('./23-api-security.js').listDevices().filter(d => d.follower).length}"${(noApp ? noApp.network : s.apiLan) ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsApiLanHint'))}</span>
      </label>
      <p class="hint" data-app-only-note hidden>${escapeHtml(t(noApp ? 'settingsApiServerMode' : 'settingsApiAppOnly'))}</p>
      <div class="api-key-row">
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('settingsApiToken'))}</span>
          <span class="field-with-value">
            <span class="field-with-toggle" style="flex:1 1 auto;min-width:0;">
              <!-- Never the key itself: the page is a file on disk too.
                   Copy asks the app for it (copyAccessKey). -->
              <input type="${apiToken ? 'password' : 'text'}" readonly id="api-token-field"
                     value="${escapeHtml(apiToken ? secrets.SAVED_MARK : t('settingsApiNotGenerated'))}">
            </span>
            <button type="button" class="mini-btn" data-app-only onclick="copyApiKey(this)"${apiToken ? '' : ' disabled'}>${escapeHtml(t('settingsCopy'))}</button>
            <button type="button" class="mini-btn" data-app-only onclick="rollApiToken()">${escapeHtml(t('settingsRoll'))}</button>
          </span>
          <span class="field-hint">${escapeHtml(t('settingsApiTokenHint'))}</span>
        </label>
        <label class="setting-row">
          <span class="field-name">${escapeHtml(t('settingsApiFingerprint'))}</span>
          <span class="field-with-value">
            <input type="text" readonly id="api-fingerprint-field" style="flex:1 1 auto;min-width:0;"
                   value="${escapeHtml(apiFingerprint || t('settingsApiNotGenerated'))}">
            <button type="button" class="mini-btn" onclick="copyFieldValue(this, 'api-fingerprint-field')">${escapeHtml(t('settingsCopy'))}</button>
          </span>
          <span class="field-hint">${escapeHtml(t('settingsApiFingerprintHint'))}</span>
        </label>
      </div>
      <p class="hint" id="api-paired-here" hidden>${escapeHtml(t('settingsApiPairedHere'))}</p>
      <div class="setting-row api-devices">
        <span class="field-name">${escapeHtml(t('settingsApiDevices'))}</span>
        <span class="field-with-value">
          <button type="button" class="mini-btn" id="api-pair-button" data-app-only onclick="pairDevice()"${noApp ? ' hidden' : ''}>${escapeHtml(t('settingsApiPair'))}</button>${noApp ? `
          <span class="api-commands"><code>npm run pair</code><code>npm run devices</code></span>` : ''}
        </span>
        <span class="field-hint">${escapeHtml(t(noApp ? 'settingsApiDevicesHintServer' : 'settingsApiDevicesHint'))}</span>
      </div>
      <div class="api-pair-code" id="api-pair-code" hidden>
        <span class="api-pair-value" id="api-pair-value"></span>
        <span class="hint" id="api-pair-note"></span>
        <button type="button" class="mini-btn" id="api-pair-cancel" onclick="cancelPairing()">${escapeHtml(t('settingsApiPairCancel'))}</button>
      </div>
      <ul class="api-device-list" id="api-device-list"></ul>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsClientCount'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="showClientCount" onchange="showClientCount(lastClientCounts)"${s.showClientCount ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsClientCountHint'))}</span>
      </label>
      <div class="setting-row api-devices">
        <span class="field-name">${escapeHtml(t('settingsApiConnected'))}</span>
        <span class="field-with-value"></span>
        <span class="field-hint">${escapeHtml(t('settingsApiConnectedHint'))}</span>
      </div>
      <ul class="api-device-list" id="api-connected"></ul>` },
    { id: 'sync', label: t('settingsSectionSync'), desc: t('settingsDescSync'), body: `
      <p class="hint">${escapeHtml(t('syncIntro'))}</p>
      <p class="hint" data-app-only-note hidden>${escapeHtml(t(noApp ? 'settingsApiServerMode' : 'settingsApiAppOnly'))}</p>
      <div id="sync-body"></div>` },
    { id: 'fetching', label: t('settingsSectionFetching'), desc: t('settingsDescFetching'), body: `
      <label class="setting-row" data-native-only>
        <span class="field-name">${escapeHtml(t('settingsOpenAtLogin'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="openAtLogin"${s.openAtLogin ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsOpenAtLoginHint'))}</span>
      </label>
${field('freshCheckAwakeMinutes', t('settingsFreshCheckAwake'), String(s.freshCheckAwakeMinutes), t('settingsFreshCheckAwakeHint'))}
${field('freshCheckAsleepMinutes', t('settingsFreshCheckAsleep'), String(s.freshCheckAsleepMinutes), t('settingsFreshCheckAsleepHint'))}
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsFreshCheckCharging'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="freshCheckOnlyWhenCharging"${s.freshCheckOnlyWhenCharging ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsFreshCheckChargingHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsQuietHours'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="quietHours"${s.quietHours ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsQuietHoursHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsQuietHoursStart'))}</span>
        <input type="time" data-key="quietHoursStart" value="${escapeHtml(s.quietHoursStart)}">
        <span class="field-hint"></span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsQuietHoursEnd'))}</span>
        <input type="time" data-key="quietHoursEnd" value="${escapeHtml(s.quietHoursEnd)}">
        <span class="field-hint">${escapeHtml(t('settingsQuietHoursEndHint'))}</span>
      </label>
      <div class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsChecksPause'))}</span>
        <span class="field-with-value">${livePiece('checksPause', checksPauseControls(new Date()))}</span>
        <span class="field-hint">${escapeHtml(t('settingsChecksPauseHint'))}</span>
      </div>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsLightChecks'))}</span>
        <select data-key="lightChecks">
${[0, 2, 1].map(n => `          <option value="${n}"${(Number(s.lightChecks) || 0) === n ? ' selected' : ''}>${escapeHtml(t('settingsLightChecks_' + n))}</option>`).join('\n')}
        </select>
        <span class="field-hint">${escapeHtml(t('settingsLightChecksHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsEdpuzzleOwnWindow'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="edpuzzleOwnWindow"${s.edpuzzleOwnWindow ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsEdpuzzleOwnWindowHint'))}</span>
      </label>
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsShowCheckBrowser'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="showCheckBrowser"${s.showCheckBrowser ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsShowCheckBrowserHint'))}</span>
      </label>` },
    // The update's page (updatePage), opened from the Updates card at the
    // top, not a row of the menu.
    { id: 'update', notInMenu: true, label: t('updatePageTitle'), body: `
${livePiece('updatePage', updatePage())}` },
    { id: 'advanced', label: t('settingsAdvanced'), desc: t('settingsDescAdvanced'), body: `
${versionRow()}
      <label class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsBeta'))}</span>
        <input type="checkbox" class="toggle" data-bool-key="betaUpdates" onchange="betaToggled()"${s.betaUpdates ? ' checked' : ''}>
        <span class="field-hint">${escapeHtml(t('settingsBetaHint'))}</span>
      </label>
${field('classTimeoutMs', t('settingsClassTimeout'), String(s.classTimeoutMs), t('settingsClassTimeoutHint'))}
${field('emptyTimeoutMs', t('settingsEmptyTimeout'), String(s.emptyTimeoutMs), t('settingsEmptyTimeoutHint'))}
${field('passLimitMs', t('settingsPassLimit'), String(s.passLimitMs), t('settingsPassLimitHint'))}
      <div class="setting-row">
        <span class="field-name">${escapeHtml(t('settingsBrowserPath'))}</span>
        <span class="field-with-value browser-path-control">
          <input type="text" data-key="browserPath" value="${escapeHtml(s.browserPath)}" placeholder="${escapeHtml(t('settingsBrowserPathDefault'))}" readonly>
          <button type="button" class="mini-btn" data-native-only onclick="chooseBrowserApp()">${escapeHtml(t('settingsBrowserPathChoose'))}</button>
          <button type="button" class="mini-btn" data-native-only onclick="clearBrowserPath()">${escapeHtml(t('settingsBrowserPathClear'))}</button>
        </span>
        <span class="field-hint">${escapeHtml(t('settingsBrowserPathHint'))}</span>
      </div>${trends.trendArchive(s.trendsFound || [], inventorDeskBody(), escapeHtml)}` },
  ];

  const ORDER = ['services', 'sign-ins', 'ai', 'classes', 'schedule', 'calendar', 'grades', 'fetching', 'display', 'sync', 'api', 'advanced'];
  sections.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));

  const ROW_ICONS = { services: 'icon-cloud-filled', 'sign-ins': 'icon-sign-in', ai: 'icon-ai', classes: 'icon-classes', schedule: 'icon-schedule', calendar: 'icon-calendar', grades: 'icon-grades', fetching: 'icon-fetching', display: 'icon-display', sync: 'icon-server', api: 'icon-api', advanced: 'icon-settings' };
  const menuRows = sections.filter(sec => !sec.parent && !sec.notInMenu).map(sec =>
    `        <button type="button" class="settings-row" data-open="${sec.id}" onclick="showSettingsSection('${sec.id}')">` +
    `<span class="settings-row-icon${ROW_ICONS[sec.id] ? ' pixel-icon ' + ROW_ICONS[sec.id] : ''}" aria-hidden="true"></span>` +
    `<span class="settings-row-text"><span class="settings-row-name">${escapeHtml(sec.label)}</span>` +
    `<span class="settings-row-desc">${escapeHtml(sec.desc)}</span></span><span class="settings-row-go" aria-hidden="true">›</span></button>`).join('\n');

  // Sections that go together (Calendar and Schedule) have a button in the
  // header straight to the other one.
  const settingsSwapButton = (sec, all) => {
    const other = sec.swap && all.find(x => x.id === sec.swap);
    if (!other) return '';
    return `<button type="button" class="mini-btn settings-swap" data-swap="${other.id}" onclick="showSettingsSection('${other.id}')">` +
      `<span class="pixel-icon ${ROW_ICONS[other.id]}" aria-hidden="true"></span>${escapeHtml(other.label)} ›</button>`;
  };

  const sectionBlocks = sections.map(sec =>
    `      <div class="settings-section" data-section="${sec.id}"${sec.parent ? ` data-parent="${sec.parent}"` : ''} hidden>
        <div class="settings-section-head"><button type="button" class="settings-back" onclick="settingsBack()" title="${escapeHtml(t('settingsBack'))}" aria-label="${escapeHtml(t('settingsBack'))}"><span class="pixel-icon icon-back"></span></button><h2>${escapeHtml(sec.label)}</h2>${settingsSwapButton(sec, sections)}</div>${sec.body}
      </div>`).join('\n');

  return `  <div class="settings-panel" id="settings-panel" hidden>
      <div class="settings-menu" id="settings-menu">
      <div class="settings-section-head"><h2>${escapeHtml(t('settingsTitle'))}</h2></div>
${livePiece('notices', settingsNotices())}
${menuRows}
        <form class="settings-signout" id="settings-signout" method="post" action="/logout" hidden>
          <button type="submit" class="settings-row"><span class="settings-row-icon pixel-icon icon-back" aria-hidden="true"></span><span class="settings-row-text"><span class="settings-row-name">${escapeHtml(t('settingsSignOut'))}</span><span class="settings-row-desc">${escapeHtml(t('settingsSignOutDesc'))}</span></span></button>
        </form>
      </div>
${sectionBlocks}
      <div class="settings-actions">
        <span class="result" id="settings-result"></span>
      </div>
  </div>`;
}

// The sidebar down the left, like Home Assistant's: ClassDash's name with
// the arrow that folds it down to its icons, the page's own parts, Settings at
// the bottom, and under it Refresh, Fresh check and the check-status cloud
// (actions: passed in as made for the header they used to sit in, with
// their ids, so their click handlers and live updates are unchanged).
// Workspace, the Grades center and Settings open as pages over the
// dashboard (showPage), and each item lights up while its page is the one
// showing. The Workspace item shows only in the app (its page needs the
// app's classdash-ws:// address), and the Grades center's only once there
// are grades to show. The ids are the old header buttons', so the gear's
// "Saving… / Saved." (announceSettings) lands here. Folded, each item's
// name is its tooltip.
function appNav(gradesCenter, actions) {
  const ICONS = { dashboard: 'icon-dashboard', workspace: 'icon-workspace', grades: 'icon-grades', settings: 'icon-settings' };
  const item = (page, id, label, extra = '') =>
    `  <button type="button" class="nav-item" id="${id}" data-page="${page}" onclick="showPage('${page}')"${/title=/.test(extra) ? '' : ` title="${escapeHtml(label)}"`}${extra}><span class="nav-icon nav-icon-${page}${ICONS[page] ? ' pixel-icon ' + ICONS[page] : ''}"></span><span class="nav-label">${escapeHtml(label)}</span>`;
  const collapsed = !!readSettings().navCollapsed;
  return `<nav class="app-nav${collapsed ? ' collapsed' : ''}" id="app-nav" aria-label="${escapeHtml(t('navLabel'))}">
  <div class="nav-head">
    <button type="button" class="nav-toggle" id="nav-toggle" onclick="toggleNav()" aria-expanded="${!collapsed}" title="${escapeHtml(t(collapsed ? 'navExpand' : 'navCollapse'))}" data-collapse="${escapeHtml(t('navCollapse'))}" data-expand="${escapeHtml(t('navExpand'))}"><span class="nav-fold pixel-icon" aria-hidden="true"></span></button>
    <span class="nav-brand">${escapeHtml(t('title'))}</span>
  </div>
${item('dashboard', 'nav-dashboard', t('navDashboard'), ' aria-current="page"')}</button>
${item('workspace', 'workspace-button', t('wsTitle'), ` style="display: none" title="${escapeHtml(t('wsButtonTitle'))}"`)}</button>
${gradesCenter ? `${item('grades', 'nav-grades', t('gcTitle'))}</button>\n` : ''}  <span class="nav-spacer"></span>
${item('settings', 'settings-button', t('settingsTitle'))}${livePiece('settingsBadge', settingsBadge())}<span class="settings-status" id="settings-status"></span></button>
  <div class="nav-actions">
  ${actions}
  </div>
</nav>`;
}

/**
 * The filters panel.
 *
 * The lists of classes and types are built from what's actually on the
 * page, not from a list known ahead of time: classes now come from the
 * site itself, and a hardcoded list would go stale by September.
 */
/**
 * The main filters' choices. Separate from the panel's frame so it can be sent
 * as data; the numbers beside them are worked out live on the page anyway (see
 * updateCounts), these only say which choices there are to begin with.
 */
function filterChoicesData(data, newMaterials, now) {
  const allItems = [...data.burning, ...data.later, ...newMaterials, ...(data.deferred || []), ...(data.overdue || []), ...(data.gone || [])];
  const announcements = data.announcements || [];
  const rawItems = data.items || null;
  // ACTIVE REMINDERS ARE PART OF WHAT THIS PANEL OFFERS, NOT JUST REAL
  // ASSIGNMENTS. Every card on the page — reminders included — is
  // filtered against the checked boxes below, but the boxes used to be
  // built from allItems alone. A reminder whose class, type or due range
  // no real assignment shared matched nothing on offer, so it was
  // filtered out and simply never appeared: caught live when a
  // completed reminder was un-done. Four days past due, with no real
  // overdue assignment on the page to make "overdue" an option, it
  // vanished — the section header still said "1", the card was
  // display:none. Only reminders on screen count (not done, not hidden:
  // those sit behind their own button and skip these filters entirely).
  const pool = [...allItems, ...activeReminderItems(now)];

  // Counts how many cards each checkbox would match. The number next to
  // it immediately shows whether there's anything there — like the Steam
  // library the user referenced.
  const count = (key) => {
    const counts = new Map();
    for (const x of pool) {
      const k = key(x);
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  };

  const daysFor = x => (x.due_at ? daysUntil(now, x.due_at) : null);
  const countByDue = (test) => pool.filter(x => test(daysFor(x))).length;

  const dueRanges = [
    ['1', t('filterTodayTomorrow'), countByDue(d => d !== null && d >= 0 && d <= 1)],
    ['7', t('filterWeek'), countByDue(d => d !== null && d >= 0 && d <= 7)],
    ['31', t('filterMonth'), countByDue(d => d !== null && d >= 0 && d <= 31)],
    // Past the month: without it, anything due further out matched no box and
    // was hidden even with every box ticked, while its section still counted it.
    ['later', t('filterLater'), countByDue(d => d !== null && d > 31)],
    ['past', t('filterOverdue'), countByDue(d => d !== null && d < 0)],
    ['none', t('filterNoDueDate'), countByDue(d => d === null)],
  ];

  const parts = {};
  let classCounts = count(x => x.class);
  // Off by default: without this, a class with nothing due/overdue/removed
  // just never appears here at all, which reads as "this class doesn't
  // exist" rather than "this class has nothing going on". Adds a 0 entry
  // for every known class (from all three platforms) not already present.
  //
  // EXCLUDED CLASSES ARE THE ONE CASE THIS WASN'T MEANT FOR. This
  // setting means "still being read, currently has nothing due" — an
  // excluded class isn't being read at all, so a permanent 0 next to it
  // here doesn't mean that, it just looks like the setting isn't
  // working. allKnownClasses() deliberately still contains excluded
  // classes (see resolveClasses()'s own comment — that's what lets
  // exclusionsField() below still list them as checkboxes, so they can
  // be turned back on), so this needs its own check rather than relying
  // on that list being pre-filtered.
  const filterSettings = readSettings();
  if (filterSettings.showEmptyClasses) {
    const present = new Set(classCounts.map(([name]) => name));
    const excluded = new Set(appliedFetchSettings(filterSettings).exclusions);

    // HIDEINACTIVECLASSES IS A NARROWER CUT OF THE SAME LIST.
    //
    // showEmptyClasses can't tell "quiet right now" apart from "this
    // project has never once recorded anything for this class" — both
    // look like a bare 0. everHadClasswork/everHadAnnouncement answer
    // that from data already on hand: announcements is the full
    // historical merge, not just this pass's new ones, so that half is
    // fine as-is.
    //
    // The classwork half is deliberately NOT allItems, even though
    // allItems sounds like "everything" — it's actually the page's own
    // display list, and materials only stay in it while they're still
    // "new" (see newMaterials above and its own comment). A class whose
    // only history is a material read weeks ago would look exactly like
    // a class with no history at all once that material aged out of
    // allItems, and hideInactiveClasses would hide it — caught live: a
    // class with only Google Classroom materials, no assignments or
    // announcements, disappeared under this toggle. rawItems is the
    // actual full collection (everything last-collection.json has ever
    // recorded, materials included regardless of read status), passed
    // in from writePage() separately from the display-filtered allItems
    // for exactly this reason.
    const hideInactive = filterSettings.hideInactiveClasses;
    const everHadClasswork = hideInactive ? new Set((rawItems || allItems).map(x => x.class)) : null;
    const everHadAnnouncement = hideInactive ? new Set(announcements.map(p => p.class)) : null;

    // SKIPSTALECLASSES HIDES HERE TOO, NOT JUST FROM FETCHING.
    //
    // The user's own expectation, and a fair one: "skip inactive
    // classes" reads as "skip it", full stop — not "keep fetching it a
    // little less and still list it forever with a permanent 0". This
    // is deliberately a SEPARATE check from hideInactiveClasses right
    // above, not folded into it: hideInactiveClasses means "literally
    // never had any history, ever", which a stale class usually
    // doesn't qualify for (Video Game Club had real assignments once —
    // it just isn't stale in the "no history" sense, it's stale in the
    // "gone quiet for staleMonths" sense). Two different questions,
    // same isClassStale() the actual fetch-skip decision already uses,
    // so a class that's currently being fetched and one that's hidden
    // here can never disagree about which classes count as stale.
    const skipStale = filterSettings.skipStaleClasses;

    // Checked by real name (exclusions and staleness are per platform class),
    // listed by linked name, once.
    const links = classLinks.linkMap();
    for (const name of allKnownClasses()) {
      const shown = classLinks.linkedName(name, links);
      if (present.has(shown) || excluded.has(name)) continue;
      if (hideInactive && !everHadClasswork.has(shown) && !everHadAnnouncement.has(shown)) continue;
      if (skipStale && isClassStale(name)) continue;
      classCounts.push([shown, 0]);
      present.add(shown);
    }
    classCounts = classCounts.sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  }
  parts.classes = classCounts;
  parts.types = count(x => (x.type || '').trim());
  parts.dues = dueRanges.filter(([, , n]) => n > 0).map(([v, , n]) => [v, n]);
  return parts;
}

/**
 * The filter panel's frame: the choices inside it come with the data
 * (filterChoices in 55-dash-render.js). The two toggles are ticked by the page
 * from savedFilterToggles, so saving one doesn't change the page itself.
 */
function filtersPanel(view) {
  return `  <div class="filters">
    <div class="dash-pieces" id="filter-choices">${SKELETONS.filters}${liveData(dashRender.filterChoices(view.filters, view.filterOff))}</div>
    <div class="filter-group">
      <div class="group-name">${escapeHtml(t('filterHidden'))}</div>
        <label class="check-row"><input type="checkbox" class="toggle" id="f-hidden" onchange="rememberFilters(); applyFilters()">
          <span class="label-text">${escapeHtml(t('filterShowHiddenMuted'))}</span></label>
        <label class="check-row"><input type="checkbox" class="toggle" id="f-removed" onchange="rememberFilters(); applyFilters()">
          <span class="label-text">${escapeHtml(t('filterShowRemoved'))}</span></label>
      <button onclick="resetFilters()">${escapeHtml(t('filterResetAll'))}</button>
      <div class="result" id="f-result"></div>
    </div>
  </div>`;
}


/**
 * "Did the last check actually work?" — one cloud in the sidebar, click to
 * expand into a full per-platform breakdown. See
 * 25-check-status.js for what ok/fallback/problem/unknown mean; this just
 * renders whatever checkStatus() already decided.
 *
 * Platform display names are hardcoded English, not run through t() —
 * same call already made for every card's own platform label: these are product names,
 * not sentence text, and stay the same word regardless of language.
 */
const CHECK_STATUS_ENTRIES = [
  ['classroom', 'Google Classroom'],
  ['canvas', 'Canvas'],
  ['edpuzzle', 'Edpuzzle'],
  ['q', 'Aequitas Q'],
];
/** The entries above, then each custom service (custom_services/ in the project). */
function checkStatusEntries() {
  const bridge = require('./61-services.js');
  return [...CHECK_STATUS_ENTRIES,
    ...bridge.list().filter(m => m.custom).map(m => [m.domain, bridge.nameOf(m, currentLanguage())])];
}

/**
 * How a status shows: one that failed only because its sign-in ran out
 * (waitingFor, 25-check-status.js) is yellow and says it's waiting for the
 * sign-in, with where to sign in, instead of a red error.
 */
function shownStatus(st) {
  if (!st || st.status !== 'problem' || !st.waitingFor) return st || { status: 'unknown' };
  const bridge = require('./61-services.js');
  const m = st.waitingFor === 'google' ? null : bridge.list().find(x => x.domain === st.waitingFor);
  const name = m ? bridge.nameOf(m, currentLanguage()) : 'Google';
  return { ...st, status: 'fallback', waiting: true, word: t('checkStatusWaiting'), detail: t('checkStatusWaitingDetail', name) };
}

function checkStatusWord(s) {
  return s === 'ok' ? t('checkStatusOk')
    : s === 'fallback' ? t('checkStatusFallback')
    : s === 'problem' ? t('checkStatusProblem') : t('checkStatusUnknown');
}

function checkStatusWhen(s) {
  return s.at ? new Date(s.at).toLocaleString(locale(), {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  }) : t('checkStatusNeverChecked');
}

/**
 * One cloud for every service together, so the sidebar stays the same
 * size however many services there are: the plain cloud until something
 * has been checked (services that are off don't count), ✓ when all of
 * them worked, ✕ when fewer than half did, and ! for anything in between,
 * or when none failed but one only got through the backup way. Its words
 * say how many failed; the panel it opens has each one.
 */
function checkStatusSummary(status) {
  const shown = checkStatusEntries().map(([k]) => shownStatus(status[k])).filter(s => s.status !== 'unknown');
  const on = shown.map(s => s.status);
  const failed = on.filter(s => s === 'problem').length;
  const waiting = shown.filter(s => s.waiting).length;
  const backup = on.filter(s => s === 'fallback').length - waiting;
  if (!on.length) return { status: 'unknown', text: t('checkSummaryNone') };
  // Waiting for a sign-in isn't broken: it's yellow, and says so.
  if (waiting && !failed) return { status: 'fallback', text: t('checkSummaryWaiting', waiting, on.length) };
  // Both at once: each said, so the sign-in isn't hidden behind the
  // failure, each on its own line in the sidebar (lines).
  if (failed) {
    const lines = [t('checkSummaryFailed', failed, on.length)].concat(waiting ? [t('checkSummaryWaiting', waiting, on.length)] : []);
    return { status: (on.length - failed) / on.length < 0.5 ? 'problem' : 'fallback', text: lines.join(', '), lines };
  }
  if (backup) return { status: 'fallback', text: t('checkSummaryBackup', backup, on.length) };
  return { status: 'ok', text: t('checkSummaryOk') };
}

/** The clickable cloud itself, at the bottom of the sidebar. */
function checkStatusIndicator() {
  const sum = checkStatusSummary(checkStatus());
  return `<button type="button" class="check-status" id="check-status-button" onclick="toggleCheckStatusDetail()"
       title="${escapeHtml(`${t('checkStatusTitle')}: ${sum.text}`)}"><span class="status-cloud pixel-icon status-${sum.status}"></span><span class="reload-label check-summary">${(sum.lines || [sum.text]).map(l => `<span class="check-summary-line">${escapeHtml(l)}</span>`).join('')}</span></button>`;
}

/**
 * The expanded breakdown, hidden until the clouds above are clicked.
 * ITS OWN FUNCTION, NOT PART OF checkStatusIndicator() — the button
 * lives in the sidebar, and this panel opens beside it, fixed, outside
 * the sidebar's own scrolling column.
 */
function checkStatusPanel(now) {
  const status = checkStatus();
  const row = (key, label) => {
    const s = shownStatus(status[key]);
    return `      <div class="check-status-row">
        <span class="status-dot status-${s.status}"></span>
        <span class="check-status-name">${escapeHtml(label)}</span>
        <span class="check-status-word">${escapeHtml(s.word || checkStatusWord(s.status))}</span>
        <span class="check-status-time">${escapeHtml(checkStatusWhen(s))}</span>
        ${s.detail ? `<span class="check-status-detail-text">${escapeHtml(s.detail)}</span>` : ''}
      </div>`;
  };
  // Only the services that are on and have been checked: one that's off
  // has nothing to say, and the cloud doesn't count it either.
  const rows = checkStatusEntries().filter(([k]) => status[k] && status[k].status !== 'unknown').map(([k, l]) => row(k, l));
  return `  <div class="check-status-panel" id="check-status-panel" hidden>
    <div class="check-status-panel-title">${escapeHtml(t('checkStatusTitle'))}</div>
${rows.length ? rows.join('\n') : `      <div class="check-status-row"><span class="check-status-word">${escapeHtml(t('checkSummaryNone'))}</span></div>`}
    ${checksPauseControls(now)}
  </div>`;
}

// ── Pixel-stepped corners ──
//
// The app icon's tile has corners cut in a little staircase — rounded,
// but still 8-bit. border-radius can only draw smooth curves, and
// clip-path would clip away the border and the hard shadow with it, so
// each frame is a tiny pixel-art sprite used as a border-image: the
// corners are drawn pixel by pixel, the edges stretch, the middle fills.
// A hard drop-shadow (filter, which follows the sprite's own transparent
// corners instead of the rectangle) goes on top.
//
// Single source of truth for the colours the sprites bake in — the
// :root tokens in the stylesheet are built from these too, because an
// SVG in a border-image can't read CSS variables, so the two have to be
// generated from the same place or they'd drift apart.
// Special days (a bell schedule of the school's own) on the calendar.
const SPECIAL_DAY_COLOR = '#9b5de5';
const PIXEL_THEME = {
  light: { bg: '#f6f7f9', card: '#ffffff', line: '#e5e7eb', dim: '#6b7280', warnbg: '#fffaeb', tipbg: '#dafbe1', ink: '#101018', new: '#0004ff', hot: '#d40000', amber: '#f2b600' },
  dark:  { bg: '#16181c', card: '#1f2226', line: '#2f3338', dim: '#9aa0a6', warnbg: '#2a2314', tipbg: '#12261a', ink: '#66718a', new: '#00ffff', hot: '#ff6b6b', amber: '#ffd23f' },
};

// A corner is described the way pixel artists draw a round one: for each
// row from the top, how many cells are missing before the shape starts.
// A cell is 2 CSS pixels. Each list is a pixel-circle's staircase, and
// each is symmetric top-to-side (read as columns it gives the same list)
// so a corner never looks lopsided.
//   large  — cards and panels: a 12px-radius arc
//   medium — buttons and fields: 10px
//   pill   — count badges and labels: 6px
//   mini   — checkboxes and toggles: 4px, a single notch
const PIXEL_CORNERS = {
  large:  [4, 2, 1, 1, 0],
  medium: [3, 1, 1, 0],
  pill:   [2, 1, 0],
  mini:   [1, 0],
};
const PIXEL_CELL = 2;

/**
 * One frame sprite as a data: URL, drawn 1:1 with CSS pixels so every
 * sprite pixel is exactly one on the page and stays sharp. The shape is
 * the corner staircase mirrored into all four corners; a cell is outline
 * if any side-neighbour falls outside the shape, fill otherwise, so the
 * outline is always one cell (2px) thick and follows the steps.
 */
function pixelSprite(size, edge, fill) {
  const insets = PIXEL_CORNERS[size];
  const R = insets.length;
  const N = 2 * R + 1; // corner + one stretchable middle cell + corner
  return rasterPng(N, (x, y) => {
    const fx = Math.min(x, N - 1 - x), fy = Math.min(y, N - 1 - y);
    return fx >= (fy < R ? insets[fy] : 0);
  }, edge, fill);
}

/**
 * The loading wheel: Instructure's Spinner (the one Canvas shows, from
 * instructure-ui, MIT) drawn in pixels. Same motion — a pale track ring,
 * and an arc that keeps turning while it grows and shrinks — but worked
 * out cell by cell on a 16x16 grid (2px cells at 32px, like the frames)
 * and stepped through frames instead of eased smoothly.
 *
 * Two masks, coloured by CSS: the track, and every arc frame side by side
 * in one strip the animation steps across. Masks, not pictures, so the arc
 * takes the theme's blue (--new) in both light and dark.
 *
 * Each loop drifts a further quarter turn, so its biggest and
 * smallest arcs land somewhere new each time instead of always in the same
 * spot; four loops come back round. All four are in the strip, one
 * animation: turning the element a quarter at each seam with a second
 * animation looked right on paper, but the two clocks can be a frame
 * apart, and the short arc at the seam visibly jumped and came back.
 */
const SPINNER_GRID = 16;
// Picked by eye with a tuning preview: the arc goes between a quarter and
// three quarters of the ring, over a 2.5s loop at 16 frames a second.
const SPINNER_SHORTEST = 0.25;
const SPINNER_LONGEST = 0.75;
const SPINNER_LOOP_SECONDS = 2.5;
const SPINNER_LOOP = Math.round(SPINNER_LOOP_SECONDS * 16);
const SPINNER_FRAMES = SPINNER_LOOP * 4;
function pixelSpinner() {
  const G = SPINNER_GRID, L = SPINNER_LOOP, F = SPINNER_FRAMES;
  const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const ring = [];
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const dx = x + 0.5 - G / 2, dy = y + 0.5 - G / 2, d = Math.hypot(dx, dy);
    // Clockwise from 12 o'clock, like the arc.
    if (d >= 5.1 && d <= 7.4) ring.push({ x, y, angle: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 });
  }
  // Each row's lit cells as runs, one small subpath per run: the strip
  // is 96 frames, and a <rect> per cell made it several times bigger.
  const runs = (cells, offset) => {
    let d = '';
    for (let y = 0; y < G; y++) {
      const xs = cells.filter(c => c.y === y).map(c => c.x).sort((a, b) => a - b);
      for (let k = 0; k < xs.length;) {
        let n = 1;
        while (xs[k + n] === xs[k] + n) n++;
        d += `M${xs[k] + offset} ${y}h${n}v1h-${n}z`;
        k += n;
      }
    }
    return d;
  };
  const mask = (width, d) => `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${G}" shape-rendering="crispEdges"><path d="${d}"/></svg>`)}")`;
  // The steady turn, about 300 degrees a second, rounded so a loop turns
  // a whole number of times plus the quarter-turn drift.
  const steady = (360 * Math.round((300 * SPINNER_LOOP_SECONDS - 90) / 360) + 90);
  const shortest = 360 * SPINNER_SHORTEST, longest = 360 * SPINNER_LONGEST;
  let strip = '';
  for (let i = 0; i < F; i++) {
    const t = (i % L) / L;
    // Grows to its longest and back (Spinner's dash offset), while its
    // start swings a quarter turn then the rest of the way round, on top
    // of the steady turn and the loop's quarter-turn drift.
    const reach = t < 0.5 ? ease(2 * t) : ease(2 - 2 * t);
    const length = shortest + (longest - shortest) * reach;
    const swing = t < 0.5 ? 90 * ease(2 * t) : 90 + 270 * ease(2 * t - 1);
    const start = (steady * t + swing + 90 * Math.floor(i / L)) % 360;
    strip += runs(ring.filter(c => (c.angle - start + 360) % 360 < length), i * G);
  }
  return { track: mask(G, runs(ring, 0)), arc: mask(G * F, strip) };
}
const SPINNER = pixelSpinner();

/**
 * What the apps' window shows while it waits for the server's page
 * (show() in 16-summary.swift, loadSummary() in electron/main.js): the
 * wheel and "Connecting to ClassDash…", on the page's own background. A
 * file of its own beside summary.html, since the server is exactly what
 * might not be there. It only appears after a moment, so the usual quick
 * load shows nothing but the page.
 */
const CONNECTING_PAGE = 'connecting.html';
function connectingPage() {
  const L = PIXEL_THEME.light, D = PIXEL_THEME.dark;
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>ClassDash</title>
<style>
  :root { --bg: ${L.bg}; --dim: ${L.dim}; --line: ${L.line}; --new: ${L.new}; --spinner-track: ${SPINNER.track}; --spinner-arc: ${SPINNER.arc}; }
  @media (prefers-color-scheme: dark) { :root { --bg: ${D.bg}; --dim: ${D.dim}; --line: ${D.line}; --new: ${D.new}; } }
  html, body { height: 100%; margin: 0; background: var(--bg); }
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
    font: 600 14px -apple-system, "Segoe UI", system-ui, sans-serif; color: var(--dim); }
  body > * { animation: appear 0s .4s both; }
  @keyframes appear { from { visibility: hidden; } }
  .pixel-spinner { --size: 64px; position: relative; width: var(--size); height: var(--size); }
  .pixel-spinner::before, .pixel-spinner::after { content: ""; position: absolute; inset: 0; }
  .pixel-spinner::before { background: var(--line); -webkit-mask: var(--spinner-track) 0 0 / 100% 100% no-repeat; mask: var(--spinner-track) 0 0 / 100% 100% no-repeat; }
  .pixel-spinner::after {
    background: var(--new);
    -webkit-mask-image: var(--spinner-arc); mask-image: var(--spinner-arc);
    -webkit-mask-size: calc(var(--size) * ${SPINNER_FRAMES}) var(--size); mask-size: calc(var(--size) * ${SPINNER_FRAMES}) var(--size);
    -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
    animation: appear 0s .4s both, spinner-frames ${SPINNER_LOOP_SECONDS * 4}s steps(${SPINNER_FRAMES}) infinite;
  }
  @keyframes spinner-frames {
    from { -webkit-mask-position: 0 0; mask-position: 0 0; }
    to { -webkit-mask-position: calc(var(--size) * -${SPINNER_FRAMES}) 0; mask-position: calc(var(--size) * -${SPINNER_FRAMES}) 0; }
  }
</style></head>
<body><div class="pixel-spinner" aria-hidden="true"></div><div role="status">${escapeHtml(t('connConnecting'))}</div></body></html>
`;
}

// A rounded square, 6 cells (12px) across: only the four corner cells
// are missing, so the sides stay straight. (An earlier version cut 2
// cells off the top row and 1 off the next — a proper pixel circle —
// but at this size it read as a diamond.)
const PIXEL_DOT = [1, 0, 0];
const PIXEL_DOT_CELLS = PIXEL_DOT.length * 2;

/** A calendar day's event dot: a 3-cell (6px) plus, the smallest pixel circle. */
function pixelEventDot(colour) {
  return rasterSprite(3, (x, y) => x === 1 || y === 1, colour, colour);
}

/** rasterSprite as a 1:1 PNG. The frames are border-images, and Chromium draws
 *  an SVG one again, in up to nine pieces, for every element at every paint. */
function rasterPng(N, shapeAt, edge, fill) {
  const zlib = require('zlib');
  const inShape = (x, y) => x >= 0 && y >= 0 && x < N && y < N && shapeAt(x, y);
  const rgba = c => { const h = c.length === 4 ? c.slice(1).replace(/./g, '$&$&') : c.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(255); };
  const W = N * PIXEL_CELL, raw = Buffer.alloc(W * (W * 4 + 1));
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const cx = x >> 1, cy = y >> 1;
    if (!inShape(cx, cy)) continue;
    const colour = !inShape(cx - 1, cy) || !inShape(cx + 1, cy) || !inShape(cx, cy - 1) || !inShape(cx, cy + 1) ? edge : fill;
    if (colour !== 'none') raw.set(rgba(colour), y * (W * 4 + 1) + 1 + x * 4);
  }
  const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), s = Buffer.alloc(4); n.writeUInt32BE(data.length); s.writeUInt32BE(crc(body)); return Buffer.concat([n, body, s]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(W, 4); head[8] = 8; head[9] = 6;
  return `url("data:image/png;base64,${Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]).toString('base64')}")`;
}

/** A status light: the same outlined-cell drawing as the frames, but a
 *  fixed 12x12 rounded square instead of a stretchable box. */
function pixelDot(edge, fill) {
  const N = PIXEL_DOT_CELLS;
  return rasterSprite(N, (x, y) => {
    const fx = Math.min(x, N - 1 - x), fy = Math.min(y, N - 1 - y);
    return fx >= PIXEL_DOT[fy];
  }, edge, fill);
}

/** Draws an N x N grid of 2px cells into an SVG data: URL. inShape says
 *  which cells are part of the shape; those with a side-neighbour outside
 *  it are outline, the rest fill. */
function rasterSprite(N, shapeAt, edge, fill) {
  const inShape = (x, y) => x >= 0 && y >= 0 && x < N && y < N && shapeAt(x, y);
  let body = '';
  for (let y = 0; y < N; y++) {
    // Merge each row into runs of one colour: a handful of rects, not N*N.
    let x = 0;
    while (x < N) {
      if (!inShape(x, y)) { x++; continue; }
      const isEdge = (cx) => !inShape(cx - 1, y) || !inShape(cx + 1, y) ||
                             !inShape(cx, y - 1) || !inShape(cx, y + 1);
      const colour = isEdge(x) ? edge : fill;
      let end = x + 1;
      while (end < N && inShape(end, y) && (isEdge(end) ? edge : fill) === colour) end++;
      body += `<rect x='${x * PIXEL_CELL}' y='${y * PIXEL_CELL}' width='${(end - x) * PIXEL_CELL}' height='${PIXEL_CELL}' fill='${colour}'/>`;
      x = end;
    }
  }
  const W = N * PIXEL_CELL;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${W}' shape-rendering='crispEdges'>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A W x H grid of 2px cells as an SVG data: URL; colourAt gives each
 *  cell's colour, or nothing to leave it empty. */
function pixelCells(W, H, colourAt) {
  let body = '';
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const colour = colourAt(x, y);
      if (!colour) { x++; continue; }
      let end = x + 1;
      while (end < W && colourAt(end, y) === colour) end++;
      body += `<rect x='${x * PIXEL_CELL}' y='${y * PIXEL_CELL}' width='${(end - x) * PIXEL_CELL}' height='${PIXEL_CELL}' fill='${colour}'/>`;
      x = end;
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W * PIXEL_CELL}' height='${H * PIXEL_CELL}' shape-rendering='crispEdges'>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Whether cell (x, y) is inside a W x H capsule: a bar with half-circle
 *  ends as tall as it is. */
function inCapsule(x, y, W, H) {
  const r = H / 2, cx = Math.min(Math.max(x + 0.5, r), W - r), dx = x + 0.5 - cx, dy = y + 0.5 - r;
  return dx * dx + dy * dy <= r * r;
}

/**
 * The toggle switch, drawn round: a 40x22 capsule track whose ends share
 * the knob's centre (knob radius 7, 2px of fill, a 2px frame: 11, half
 * the height), and the knob as a pixel circle in a few shapes for its
 * squeeze and landing. Picked from a demo with the user, 2026-12-08.
 */
const TOGGLE_CELLS = [20, 11];
function pixelToggleTrack(edge, fill) {
  const [W, H] = TOGGLE_CELLS;
  return pixelCells(W, H, (x, y) => !inCapsule(x, y, W, H) ? null
    : inCapsule(x - 1, y - 1, W - 2, H - 2) ? fill : edge);
}
// Knob shapes in cells [width, height]. The landing frames are classes
// tg-land0..2; how long each stays is TOGGLE_LAND_MS in the page script.
const TOGGLE_KNOB = {
  rest: [7, 7],
  press: [8, 6],
  land: [[10, 5], [9, 6], [8, 7]],
};
// An oval: a cell is in when its centre is (7x7 is the 3-5-7-7-7-5-3 circle).
function pixelToggleKnob([W, H]) {
  return pixelCells(W, H, (x, y) => {
    const dx = (x + 0.5 - W / 2) / (W / 2), dy = (y + 0.5 - H / 2) / (H / 2);
    return dx * dx + dy * dy <= 1 ? '#000' : null;
  });
}
/** One knob shape's rules: its size, centred top to bottom, against the
 *  left end when off and the right end when on, so a wider shape grows
 *  toward the middle. */
function toggleKnobCss(selector, [W, H]) {
  const w = W * PIXEL_CELL, h = H * PIXEL_CELL, mask = pixelToggleKnob([W, H]);
  return `${selector}::before {
    width: ${w}px; height: ${h}px; top: ${(22 - h) / 2}px; left: 4px;
    -webkit-mask-image: ${mask}; mask-image: ${mask};
  }
  ${selector}:checked::before { left: ${40 - 4 - w}px; }`;
}

/** The stepped-corner rules — shared geometry once, then the sprite each
 *  kind of element uses, generated for both themes. */
function pixelCornerCss() {
  const TILES = '.post, .item, .filters, .settings-panel, .check-status-panel, .warn, .tip, .gc-class, .fc, .gc-ai, .gc-invent, .svc-card, .repair-box';
  const BUTTONS = '.reload, .check-status, .quiet, .filters button, .mini-btn, .dash-edit, .dash-hide, ' +
    '.show-hidden-btn, .reminder-toggle-btn, .reminder-add button';
  const each = (list, suffix) => list.split(', ').map(s => s + suffix).join(', ');
  const FIELDS = '.setting-row input[type="text"], .setting-row input[type="time"], .setting-row input[type="password"], ' +
    '.setting-row select, #schedule-settings select, #schedule-settings input, .reminder-add input[type="text"], ' +
    '.reminder-add input[type="datetime-local"], .class-picker, .gc-weight-row input, .fc-field, #gc-question, .gc-history-frame';
  const PILLS = '.count, .plat, .removed-badge, .lock-badge, .class-next-badge, .check-row .count-badge, .gc-flag';
  const CHECK = 'input[type="checkbox"]:not(.toggle)';
  const SLIDER = '.field-with-value input[type="range"]';
  const TRACK = SLIDER + '::-webkit-slider-runnable-track';
  const THUMB = SLIDER + '::-webkit-slider-thumb';
  const TOGGLE = 'input[type="checkbox"].toggle';
  const PROGRESS = '.check-progress-track';

  // Slice and width are both the corner's size in CSS pixels, so the
  // corners are drawn 1:1 and only the middle stretches.
  const geometry = (size) => {
    const n = PIXEL_CORNERS[size].length * PIXEL_CELL;
    return `border-style: solid; border-radius: 0; background: transparent;
    border-image-slice: ${n} fill; border-image-width: ${n}px; border-image-repeat: stretch;`;
  };

  const themed = (t) => {
    const src = (size, edge, fill) => `border-image-source: ${pixelSprite(size, t[edge], t[fill])}; image-rendering: pixelated;`;
    return `
  ${TILES} { ${src('large', 'ink', 'card')} }
  .warn { ${src('large', 'ink', 'warnbg')} }
  .tip { ${src('large', 'ink', 'tipbg')} }
  .item.overdue-item { ${src('large', 'hot', 'card')} }
  a.item:hover, .post:hover { ${src('large', 'new', 'card')} }
  ${BUTTONS} { ${src('medium', 'ink', 'card')} }
  ${each(BUTTONS, ':hover')}, .reload.spinning, .reload.expanded { ${src('medium', 'new', 'card')} }
  ${FIELDS} { ${src('medium', 'ink', 'bg')} }
  ${PILLS} { ${src('pill', 'ink', 'line')} }
  .badge { ${src('pill', 'ink', 'new')} }
  .gc-missing .gc-flag { ${src('pill', 'hot', 'card')} }
  .gc-msg.user { ${src('medium', 'ink', 'line')} }
  .gc-msg.ai { ${src('medium', 'ink', 'bg')} }
  ${CHECK} { ${src('mini', 'ink', 'card')} }
  ${CHECK}:checked { ${src('mini', 'ink', 'new')} }
  ${TOGGLE} { background-image: ${pixelToggleTrack(t.ink, t.card)}; }
  ${TOGGLE}:checked { background-image: ${pixelToggleTrack(t.ink, t.new)}; }
  ${TRACK}, ${THUMB}, ${PROGRESS} { ${src('mini', 'ink', 'card')} }
  ${SLIDER}:hover::-webkit-slider-thumb, ${SLIDER}:active::-webkit-slider-thumb { ${src('mini', 'ink', 'new')} }
  .status-dot.status-ok { background-image: ${pixelDot(t.ink, t.new)}; }
  .status-dot.status-fallback { background-image: ${pixelDot(t.ink, t.amber)}; }
  .status-dot.status-problem { background-image: ${pixelDot(t.ink, t.hot)}; }
  .status-dot.status-unknown { background-image: ${pixelDot(t.ink, t.dim)}; }
  .status-cloud.status-ok { color: ${t.new}; }
  .status-cloud.status-fallback { color: ${t.amber}; }
  .status-cloud.status-problem { color: ${t.hot}; }
  .status-cloud.status-unknown { color: ${t.dim}; }
  .svc-status.status-ok { color: ${t.new}; }
  .svc-status.status-fallback { color: ${t.amber}; }
  .svc-status.status-problem { color: ${t.hot}; }
  ${calendarSprites(t)}
  .calendar-day.has-events::after { background-image: ${pixelEventDot(t.new)}; }
  .calendar-events li.active { ${src('pill', 'line', 'line')} }`;
  };

  // Calendar days and the key's swatches: a frame per kind of day (no
  // school, minimum day, or plain) and per state. The border shows on
  // hover, and in the accent colour for a day changed by hand or one whose
  // event is hovered below the month; otherwise it's the fill colour.
  const calendarSprites = (t) => {
    const amber = PIXEL_THEME.light.amber;
    return [['', 'none'], ['.day-noSchool', t.hot], ['.day-minimumDay', amber], ['.day-special', SPECIAL_DAY_COLOR]].map(([kind, fill]) => `
  .calendar-day${kind} { image-rendering: pixelated; border-image-source: ${pixelSprite('pill', fill, fill)}; }
  .calendar-day${kind}:hover { image-rendering: pixelated; border-image-source: ${pixelSprite('pill', t.ink, fill)}; }
  .calendar-day${kind}.day-changed, .calendar-day${kind}.event-hover { image-rendering: pixelated; border-image-source: ${pixelSprite('pill', t.new, fill)}; }
  .calendar-swatch${kind} { image-rendering: pixelated; border-image-source: ${pixelSprite('mini', t.line, fill)}; }
  .calendar-swatch${kind}.day-changed { image-rendering: pixelated; border-image-source: ${pixelSprite('mini', t.new, fill)}; }`).join('');
  };

  // The frame IS the background now (the sprite paints the fill), so the
  // element's own background has to go transparent — otherwise its
  // square corners would show through the staircase notches. A
  // border-image is only drawn when the element has a border style, and
  // .warn never had a border at all — so every tile states one here.
  return `/* Frames: sprites drawn corner by corner instead of border-radius. */
  * { image-rendering: auto; } /* not handed down from a frame to the photos in it */
  ${TILES} {
    border-width: 2px; ${geometry('large')}
    filter: drop-shadow(3px 3px 0 var(--shadow));
  }
  a.item:hover, .post:hover {
    transform: translateY(-1px); filter: drop-shadow(3px 4px 0 var(--shadow));
  }
  /* Raised at rest, lifts a pixel straight up on hover, presses straight
     down on click — the shadow keeps its sideways offset and only its
     depth changes. Transitions off — real sprites don't ease. */
  ${BUTTONS} {
    ${geometry('medium')} color: var(--text); transition: none;
    filter: drop-shadow(2px 2px 0 var(--shadow));
  }
  ${each(BUTTONS, ':hover')} {
    transform: translateY(-1px); filter: drop-shadow(2px 3px 0 var(--shadow));
  }
  ${each(BUTTONS, ':active')} { transform: translateY(2px); filter: drop-shadow(2px 0 0 var(--shadow)); }
  ${FIELDS} { ${geometry('medium')} }
  ${PILLS}, .badge { ${geometry('pill')} }
  .calendar-day, .calendar-events li.active { ${geometry('pill')} }
  .calendar-swatch { ${geometry('mini')} }
  .calendar-day.has-events::after {
    width: 6px; height: 6px; margin-left: -3px; bottom: 0; border-radius: 0;
    background-color: transparent; background-repeat: no-repeat; background-size: 6px 6px;
  }
  ${CHECK} { ${geometry('mini')} }
  ${toggleKnobCss(TOGGLE, TOGGLE_KNOB.rest)}
  ${toggleKnobCss(TOGGLE + '.tg-press', TOGGLE_KNOB.press)}
  ${TOGGLE_KNOB.land.map((f, i) => toggleKnobCss(`${TOGGLE}.tg-land${i}`, f)).join('\n  ')}
  .gc-msg { border-width: 2px; ${geometry('medium')} }
  /* No "fill" on the track's slice: only its frame comes from the sprite,
     so the progress gradient behind it stays visible. The 4px notch sits
     inside the 2px border, which is why padding-box clipping is enough. */
  ${TRACK} {
    border-radius: 0; border-image-slice: 4; border-image-width: 4px; border-image-repeat: stretch;
  }
  /* The progress bar's frame is the slider track's sprite again, with the
     border as wide as the sprite's corner so the fill sits inside it. */
  ${PROGRESS} {
    border-style: solid; border-width: 4px; border-radius: 0;
    border-image-slice: 4; border-image-width: 4px; border-image-repeat: stretch;
    background: var(--card); background-clip: padding-box;
  }
  ${THUMB} {
    border-radius: 0; background: transparent;
    border-image-slice: 4 fill; border-image-width: 4px; border-image-repeat: stretch;
  }
  /* Status lights: a fixed 12px rounded square. Every status variant is
     listed because each one's original background shorthand has the
     same specificity as this rule and would otherwise paint a square
     of solid colour behind the sprite. */
  .status-dot.status-ok, .status-dot.status-fallback, .status-dot.status-problem, .status-dot.status-unknown {
    width: 12px; height: 12px; border: 0; border-radius: 0;
    background-color: transparent; background-repeat: no-repeat; background-size: 12px 12px;
  }
  ${themed(PIXEL_THEME.light)}
  @media (prefers-color-scheme: dark) {${themed(PIXEL_THEME.dark)}
  }`;
}

/**
 * @param {object} data — {burning, later, undated, fresh, broken, now}
 * @param {string} outputPath — where to write the html
 */
/** The banners at the very top of the page: setup not finished, no internet.
 *  A sign-in that ran out is a repair (Settings, 67-repairs.js), not a banner. */
function setupAndSignInBanners() {
  // Not dismissable, unlike updateBanner above — an unset email isn't an
  // FYI, it's the reason 05-playwright-draft.js can't correctly build
  // Classroom links yet (see AUTHUSER there), so this keeps showing every
  // reload until it's actually fixed, the same "repeat until fixed, not
  // once and done" rule COOKIES_EXPIRED's own notification already
  // follows. Only checks the placeholder EMAIL, not canvas — canvas is
  // legitimately optional (plenty of schools don't use it, and an empty
  // string there already means "don't read it" correctly on its own),
  // so a still-placeholder canvas alone isn't something to nag about.
  const setupSettings = readSettings();
  const setupBanner = setupSettings.classroomEnabled !== false &&
                      setupSettings.email === 'your.school@email.example'
    ? `  <div class="warn setup-banner">
       <span>${escapeHtml(t('setupIncomplete'))} — ${escapeHtml(t('setupIncompleteHint'))}</span>
       <a href="#" onclick="toggleSettingsPanel(); return false;">${escapeHtml(t('setupOpenSettings'))}</a>
     </div>`
    : '';

  const liveStatus = checkStatus();

  const noInternet = Object.values(liveStatus).some(s => s.status === 'problem' && isNetworkProblem(s.detail));
  let lastCopy = '';
  if (noInternet) {
    try {
      const at = fs.statSync(path.join(PROJECT_ROOT, 'last-collection.json')).mtime;
      lastCopy = at.toLocaleString(locale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { /* never checked: nothing to call a last copy */ }
  }
  const noInternetBanner = !noInternet ? '' : `  <div class="warn no-internet-banner"><span>${escapeHtml(lastCopy ? t('noInternet').split('{when}').join(lastCopy) : t('noInternetNoCopy'))}</span></div>`;

  return noInternetBanner + syncingBanner() + notAppliedBanner() + setupBanner + syncOfferBanner();
}

/** The banners under them: a setting waiting for a check, schedule heads-ups. */
function pendingScheduleAndUpdateBanners(now) {
  const setupSettings = readSettings();
  // An app update isn't a banner here any more: it's in Settings' Updates
  // card (settingsNotices), with the sidebar's Settings counting it.

  // Saved settings that only a collection can apply (which classes are
  // read, the Canvas address) sit in settings.json until the next check
  // runs — see pendingFetchKeys in 19-settings.js. Nothing on the page
  // has changed yet, so this says so, and offers to start the check now
  // instead of leaving it to the next automatic or manual one. Not
  // dismissable, same as the banners above: it's true until a collection
  // has actually read the new values, and puts the setting back the way
  // it was and it goes away by itself.
  const pendingBanner = pendingFetchKeys(setupSettings).length
    ? `  <div class="warn pending-banner" id="pending-banner">
       <span>${escapeHtml(t('pendingFetchText'))}</span>
       <a href="#" id="pending-banner-link" onclick="startPendingCheck(this); return false;">${escapeHtml(t('pendingFetchNow'))}</a>
     </div>`
    : '';

  // Schedule heads-ups (Settings → Schedule) for today and the next school
  // day: a flipped day, or with odd/even the same day twice in a row.
  // Each can be dismissed (×), and then stays gone.
  const headsUps = schoolSchedule.headsUps(now).filter(h => !h.dismissed);
  const scheduleBanner = headsUps.length
    ? `  <div class="warn schedule-banner" id="schedule-banner">
${headsUps.map(h => `       <div class="schedule-heads-up"><span><b>${escapeHtml(t('headsUpBanner'))}</b> ${escapeHtml(headsUpText(h))}</span>
         <button type="button" class="update-dismiss" data-key="${escapeHtml(`${h.kind}:${h.date}`)}" onclick="dismissHeadsUp(this)"
                 title="${escapeHtml(t('updateDismiss'))}">&times;</button></div>`).join('\n')}
     </div>`
    : '';

  return pendingBanner + scheduleBanner;
}

/** The page without its data: what the server sends, /api/dashboard filling it in. */
function pageShell(html) {
  return html.replace(/<!--dash-->[\s\S]*?<!--\/dash-->/g, '');
}

/** The renderer and the words it needs, as script for the page. */
function dashRenderScript() {
  const source = fs.readFileSync(path.join(__dirname, '55-dash-render.js'), 'utf8');
  const keys = new Set(makeDashRender.EXTRA_WORDS);
  for (const m of source.matchAll(/\bt\('([A-Za-z_]+)'/g)) keys.add(m[1]);
  const dictionary = DICTIONARIES[currentLanguage()];
  const words = [...keys].map((key) => {
    const value = dictionary[key] !== undefined ? dictionary[key] : DICTIONARIES.ru[key];
    return `${JSON.stringify(key)}: ${typeof value === 'function' ? value.toString() : JSON.stringify(value === undefined ? key : value)}`;
  });
  return `${source.replace("if (typeof module !== 'undefined') module.exports = makeDashRender;", '')}
${pluralizeRu.toString()}
var DASH_WORDS = {\n${words.join(',\n')}\n};`;
}

function writePage(data, outputPath) {
  // Linked classes (Settings → Classes) take their linked name here, once,
  // so everything below that groups by class groups by the linked name.
  const links = classLinks.linkMap();
  data = { ...data };
  for (const key of ['burning', 'later', 'undated', 'deferred', 'overdue', 'gone', 'items', 'announcements']) {
    if (data[key]) data[key] = classLinks.linkItems(data[key], links);
  }
  for (const key of ['broken', 'reading']) {
    if (data[key]) data[key] = classLinks.linkedClassNames(data[key], links);
  }
  const { burning, later, broken, now } = data;
  const reading = data.reading || [];

  // Stamped into the page and published beside it once it's on disk, so an
  // open copy can tell a newer one exists (see "Live updates" in the page
  // script and 28-live-state.js).
  const pageVersion = Date.now();

  // Set only by a collection's in-progress writes: how many sources are
  // done out of how many. Baked in so a page reloaded mid-run already shows
  // the bar in the right place instead of flashing empty until the first
  // poll; the page's own script keeps it moving from there.
  const progress = data.progress || null;
  const progressBarFor = (progress) => {
  const progressPct = progress && progress.total
    ? Math.round(progress.done / progress.total * 100) : 0;
  // No total yet: the classes are still being listed.
  const progressStarting = !!progress && !progress.total;
  const progressLabel = progressStarting ? t('progressStarting') : progress
    ? (progress.total && progress.done >= progress.total
        ? t('progressFinishing')
        : `${t('progressChecking')} ${progress.done} ${t('settingsOf')} ${progress.total}`)
    : '';
  const progressFinishing = !!(progress && progress.total && progress.done >= progress.total);
  return `  <div class="check-progress${progressFinishing ? ' finishing' : ''}${progressStarting ? ' indeterminate' : ''}" id="check-progress" role="progressbar"
       aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPct}"${progress ? '' : ' hidden'}>
    <div class="check-progress-body">
      <div class="check-progress-head"><span id="check-progress-label">${escapeHtml(progressLabel)}</span><span id="check-progress-pct">${progressStarting ? '' : `${progressPct}%`}</span></div>
      <div class="check-progress-track"><div class="check-progress-fill" id="check-progress-fill" style="width: ${progressPct}%"><span class="loading-icon check-progress-runner" aria-hidden="true"></span></div></div>
    </div>
  </div>`;
  };

  // The cards, as data, drawn from that the way the page will draw them: the
  // trip through JSON is so they can't come out different.
  const view = JSON.parse(JSON.stringify(dashboardView({ ...data, freshIds: data.freshIds || new Set(), updatedAt: now })));
  const pieces = view.pieces;

  // "You can relax" is a verdict, and a page written while sources are still
  // being read hasn't got one: nothing due YET isn't nothing due. It's also
  // where the "new" marks are missing (they're only worked out once
  // everything is in), so "nothing new" would be wrong for the same reason.
  const emptyBanner = !reading.length && view.nothingDue ? dashRender.emptyNote() : '';

  const gradesCenter = gradesCenterPanel();
  // The cards edit mode can hide (DASH_CARDS), each in a wrapper with its
  // Hide / Show, marked dash-off when it's hidden. A card with nothing to
  // draw (grades with no grades) gets no wrapper.
  const dashHidden = new Set(readSettings().dashHidden || []);
  const cardHtml = {
    filters: filtersPanel(view),
    reminders: remindersSection(view, now),
    grades: pieces.grades ? livePiece('grades', pieces.grades, SKELETONS.grades) : '',
    calendar: calendarSection(now),
    announcements: announcementsSection(view, now),
    transcripts: `    <section>
      <h2>${escapeHtml(t('transcripts'))}</h2>
      <p class="hint">${escapeHtml(t('transcriptsCaption'))}</p>
    </section>`,
  };
  const cardNames = { filters: t('dashFilters'), reminders: t('reminders'), grades: t('gradesTitle'), calendar: t('calendarTitle'), announcements: t('announcements'), transcripts: t('transcripts') };
  const dashCard = id => cardHtml[id] ? `  <div class="dash-card${dashHidden.has(id) ? ' dash-off' : ''}" data-dash-card="${id}">
    <button type="button" class="dash-hide" onclick="toggleDashCard('${id}')" title="${escapeHtml(t('dashHideHint'))}" aria-label="${escapeHtml(cardNames[id])}" aria-pressed="${dashHidden.has(id)}" data-hide="${escapeHtml(t('dashHide'))}" data-show="${escapeHtml(t('dashShow'))}">${escapeHtml(t(dashHidden.has(id) ? 'dashShow' : 'dashHide'))}</button>
${cardHtml[id]}
  </div>` : '';
  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t('title'))}</title>
<style>
  /* 8-BIT SKIN — the surfaces (backgrounds, cards, text, dividers) are
     the app's original colours; only the accents come from the icon
     (icon-source.png is a 16-colour VGA-style sprite: blue #0004ff,
     cyan #00ffff). Dark mode uses the cyan as its accent.
       --bg2       a step off --bg, for the scrollbar track
       --ink       chunky borders and hard shadows (near-black / pale cyan)
       --line      still the SOFT tone — dividers, badge fills. Borders
                   around cards and buttons use --ink instead, so a
                   divider inside a card doesn't turn into a thick bar.
     Type is untouched on purpose: pixel fonts are hard to read at body
     size and mostly lack Cyrillic, which this app's default language
     (ru) needs. */
  :root {
    --bg: ${PIXEL_THEME.light.bg}; --bg2: #eceef2; --card: ${PIXEL_THEME.light.card}; --text: #1a1c1e; --dim: ${PIXEL_THEME.light.dim};
    --line: ${PIXEL_THEME.light.line}; --hot: ${PIXEL_THEME.light.hot}; --new: ${PIXEL_THEME.light.new}; --warn: #6b3a00; --tip: #1a7f37; --tipbg: ${PIXEL_THEME.light.tipbg};
    --warnbg: ${PIXEL_THEME.light.warnbg}; --ink: ${PIXEL_THEME.light.ink}; --shadow: #101018;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: ${PIXEL_THEME.dark.bg}; --bg2: #1c1f24; --card: ${PIXEL_THEME.dark.card}; --text: #e8eaed; --dim: ${PIXEL_THEME.dark.dim};
      --line: ${PIXEL_THEME.dark.line}; --hot: ${PIXEL_THEME.dark.hot}; --new: ${PIXEL_THEME.dark.new}; --warn: #ffff55; --tip: #3fb950; --tipbg: ${PIXEL_THEME.dark.tipbg};
      --warnbg: ${PIXEL_THEME.dark.warnbg}; --ink: ${PIXEL_THEME.dark.ink}; --shadow: #000;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 16px 60px;
    background: var(--bg); color: var(--text);
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  main { max-width: 1800px; margin: 0 auto; }
  /* The sidebar (appNav). Fixed down the left; the page, and the pages
     that open over it, start to its right. In a narrow window it's a bar
     across the top instead. --nav-w and --nav-h are the room it takes. */
  :root { --nav-w: 196px; --nav-h: 0px; }
  body { padding-left: calc(var(--nav-w) + 16px); }
  .app-nav {
    position: fixed; top: 0; bottom: 0; left: 0; width: var(--nav-w); z-index: 70;
    display: flex; flex-direction: column; gap: 2px; padding: 10px 8px 12px;
    background: var(--bg2); border-right: 2px solid var(--ink); overflow-y: auto;
  }
  .nav-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .nav-brand { font-size: 18px; font-weight: 700; white-space: nowrap; overflow: hidden; }
  /* The fold: the user's arrows, back in while open, out while folded. */
  .nav-toggle {
    flex: 0 0 36px; height: 32px; padding: 0; border: none; background: none;
    color: var(--dim); cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  }
  .nav-toggle:hover { color: var(--text); background: var(--line); }
  .nav-toggle .nav-fold { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; -webkit-mask-image: var(--icon-nav-close); mask-image: var(--icon-nav-close); }
  .app-nav.collapsed .nav-toggle .nav-fold { -webkit-mask-image: var(--icon-nav-open); mask-image: var(--icon-nav-open); }
  /* Refresh, Fresh check and the status cloud: rows like the items above,
     not the framed header buttons they were (the frames are border-images,
     hence border-image: none for each state that sets one). */
  .nav-actions { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; padding-top: 8px; border-top: 2px solid var(--line); }
  .app-nav .reload.named, .app-nav .reload.named:hover, .app-nav .reload.named.spinning,
  .app-nav .check-status, .app-nav .check-status:hover {
    border: none; border-image: none; background: none; margin: 0;
    width: 100%; height: auto; justify-content: flex-start; gap: 10px;
    padding: 4px 8px; font-size: 15px; color: var(--text);
  }
  /* No frame here for the raised-button shadow to fall from: it would land on the words themselves. */
  .app-nav .reload.named, .app-nav .reload.named:hover, .app-nav .reload.named:active,
  .app-nav .check-status, .app-nav .check-status:hover, .app-nav .check-status:active { filter: none; }
  .app-nav .reload:hover, .app-nav .check-status:hover { background: var(--line); }
  .app-nav .reload.spinning { color: var(--new); }
  .app-nav .check-status { display: flex; align-items: center; }
  /* At its drawn size, like the icons above. */
  .app-nav .status-cloud { flex: 0 0 32px; width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .check-summary { min-width: 0; overflow: hidden; text-align: left; }
  .check-summary-line { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav-updated { color: var(--dim); font-size: 12px; padding: 2px 10px 0; }
  .checks-paused, .checks-pause { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 13px; }
  .nav-updated .checks-paused { font-size: 12px; margin-top: 4px; color: var(--text); }
  .check-status-panel .checks-paused, .check-status-panel .checks-pause { border-top: 1px solid var(--line); margin-top: 5px; padding-top: 8px; }
  /* Folded down to the icons: no names, each item centred. */
  body.nav-collapsed { --nav-w: 64px; }
  .app-nav.collapsed .nav-brand, .app-nav.collapsed .nav-label, .app-nav.collapsed .reload-label,
  .app-nav.collapsed .settings-status { display: none; }
  .app-nav.collapsed .nav-head { justify-content: center; }
  .app-nav.collapsed .nav-item, .app-nav.collapsed .reload, .app-nav.collapsed .check-status { justify-content: center; padding-left: 0; padding-right: 0; }
  .app-nav.collapsed .nav-updated { display: none; }
  /* The check-status details open beside the sidebar, by the cloud. */
  .check-status-panel { position: fixed; left: calc(var(--nav-w) + 8px); bottom: 12px; z-index: 75; width: 420px; max-width: calc(100vw - var(--nav-w) - 16px); margin: 0; }
  .nav-item {
    display: flex; align-items: center; gap: 10px; width: 100%;
    background: none; border: none; text-align: left; color: var(--text);
    font: inherit; font-size: 15px; padding: 4px 8px; cursor: pointer;
  }
  .nav-item:hover { background: var(--line); }
  .nav-item[aria-current="page"] { background: var(--new); color: var(--card); }
  /* The sidebar's icons at their drawn size, 32px: half that is only crisp
     on a Retina screen, and on a regular one the 1px lines of a drawing
     like the dashboard outline go missing. Refresh's and Fresh check's too,
     so the rows line up. */
  .app-nav .nav-icon, .app-nav .reload-icon { flex: 0 0 32px; width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav-spacer { flex: 1; }
  /* The gear's "Saving… / Saved." (announceSettings), after its name. */
  .nav-item.expanded .settings-status { margin-left: auto; color: var(--new); }
  .nav-item.expanded[aria-current="page"] .settings-status { color: inherit; }
  @media (max-width: 700px) {
    :root { --nav-w: 0px; --nav-h: 52px; }
    body { padding-left: 16px; padding-top: calc(var(--nav-h) + 16px); }
    .app-nav {
      bottom: auto; right: 0; width: auto; height: var(--nav-h);
      flex-direction: row; padding: 4px 8px; overflow-x: auto;
      border-right: none; border-bottom: 2px solid var(--ink);
    }
    .nav-item { width: auto; flex: 0 0 auto; padding: 6px 10px; }
    .nav-item .settings-status { display: none; }
    .nav-head { display: none; }
    /* Scrolls sideways when it doesn't fit, without a scrollbar eating the bar. */
    .app-nav { scrollbar-width: none; }
    .app-nav::-webkit-scrollbar { display: none; }
    .nav-actions { flex-direction: row; margin: 0 0 0 4px; padding: 0 0 0 4px; border-top: none; border-left: 2px solid var(--line); }
    .app-nav .reload.named, .app-nav .check-status { width: auto; flex: 0 0 auto; padding: 6px 8px; }
    .nav-updated { display: none; }
    .app-nav .reload-label { display: none; }
    .check-status-panel { left: 8px; top: calc(var(--nav-h) + 8px); bottom: auto; }
    /* No folding in the top bar: it's already as small as it gets. */
    body.nav-collapsed { --nav-w: 0px; }
    .app-nav.collapsed .nav-label { display: inline; }
  }
  /* Edit, in the dashboard's bottom right corner: turns the dashboard's
     edit mode on and off (body.dash-editing). Only on the Dashboard. */
  .dash-edit {
    display: inline-flex; align-items: center; gap: 8px;
    font: inherit; font-size: 14px; padding: 6px 12px; cursor: pointer; color: var(--text);
  }
  .dash-edit-bar { position: fixed; right: 16px; bottom: 16px; z-index: 60; }
  body:not([data-page="dashboard"]) .dash-edit-bar { display: none; }
  body.dash-editing .dash-edit { color: var(--new); }
  /* The user's pencil, at its drawn size like the sidebar's icons. */
  .icon-edit { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; -webkit-mask-image: var(--icon-edit); mask-image: var(--icon-edit); }
  .dash-edit { padding-left: 6px; }
  /* No sidebar while editing (nor the check details it opens): Done, or Esc,
     is the only way out, so nothing else happens halfway through. */
  html body.dash-editing { --nav-w: 0px; --nav-h: 0px; }
  body.dash-editing .app-nav, body.dash-editing .check-status-panel { display: none; }
  /* A hidden card is gone from the dashboard, but edit mode shows it greyed
     out where it sits, with Show on it to bring it back. */
  body:not(.dash-editing) .dash-card.dash-off { display: none; }
  body.dash-editing .dash-card.dash-off > :not(.dash-hide) { opacity: .35; filter: grayscale(1); pointer-events: none; user-select: none; }
  body.dash-editing .dash-card.dash-off { outline-color: var(--line); }
  /* Edit mode: each card that can be hidden gets a dashed outline and a Hide. */
  .dash-card { position: relative; }
  /* Holders for what the data fills in; they take no part in the layout. */
  .dash-pieces:not([hidden]), .dash-rows:not([hidden]) { display: contents; }
  .dash-rows[hidden] { display: none; }
  /* Waiting for data. Not shown for the first 150ms, so a quick load never
     flashes them, but holding their space all the while. */
  .dash-skeleton { visibility: hidden; pointer-events: none; animation: dash-skeleton-show 0s linear .15s forwards; }
  .dash-skeleton-section { margin-bottom: 24px; }
  .dash-skeleton .item, .dash-skeleton .post { margin-bottom: 12px; }
  .dash-skeleton .meta { display: flex; gap: 8px; margin-top: 8px; }
  .dash-skeleton .text { -webkit-line-clamp: none; display: block; max-height: none; }
  .bone { display: inline-block; height: 12px; max-width: 100%; background: var(--line); vertical-align: middle; animation: dash-bone 1.2s steps(1) infinite; }
  .dash-skeleton .text .bone { display: block; margin-top: 8px; }
  .dash-skeleton h2 .bone { height: 14px; }
  .count:empty { visibility: hidden; }
  @keyframes dash-skeleton-show { to { visibility: visible; } }
  @keyframes dash-bone { 50% { opacity: .55; } }
  @media (prefers-reduced-motion: reduce) { .bone { animation: none; } }
  .dash-hide { display: none; }
  /* Room at the top for Hide, so it covers nothing (the grades' Hide is up there). */
  body.dash-editing .dash-card { outline: 2px dashed var(--dim); outline-offset: 4px; margin-bottom: 16px; padding-top: 24px; }
  body.dash-editing .dash-hide {
    display: block; position: absolute; top: -10px; right: -6px; z-index: 5;
    padding: 3px 10px; font: inherit; font-size: 13px; line-height: 1.3;
    cursor: pointer; color: var(--text);
  }
  body.dash-editing .dash-hide:hover { color: var(--hot); }
  /* Settings is a page of its own: while it's open, it's all main shows. */
  body[data-page="settings"] main > :not(#settings-panel) { display: none; }
  /* Assignments on the left, announcements on the right. Stacked on narrow screens. */
  .columns { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 28px; }
  @media (max-width: 900px) { .columns { grid-template-columns: 1fr; } }
  .post {
    background: var(--card); border: 2px solid var(--ink); border-radius: 10px;
    padding: 12px 14px; margin-bottom: 8px; display: block;
    text-decoration: none; color: inherit;
  }
  .post:hover { border-color: var(--new); }
  .post-row { margin-bottom: 8px; }
  .post-row[hidden] { display: none; }
  .card-wrap > .post { flex: 1; min-width: 0; margin-bottom: 0; }
  .quiet.ai-scan-btn { cursor: pointer; font: inherit; font-size: 13px; }
  .quiet.ai-scan-btn:disabled { cursor: progress; opacity: .6; }
  /* What the last AI scan did, folded under the announcement */
  .ai-post-status { margin-top: 6px; font-size: 13px; color: var(--dim); }
  .ai-result { margin-top: 8px; font-size: 13px; }
  .ai-result summary { cursor: pointer; color: var(--dim); }
  .ai-result summary:hover { color: var(--new); }
  .ai-result ul { margin: 6px 0; padding-left: 18px; }
  .ai-result p { margin: 6px 0; }
  .ai-step-kept { color: var(--new); }
  .ai-result-label { margin-top: 8px; font-weight: 600; color: var(--dim); }
  .ai-result pre {
    margin: 4px 0 0; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px;
    white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; max-height: 240px; overflow: auto;
  }
  .post .post-top {
    display: flex; gap: 8px; font-size: 12px; color: var(--dim);
    margin-bottom: 6px; flex-wrap: wrap;
  }
  .post .text { font-size: 14px; white-space: pre-wrap; }
  /* Long announcements get clamped; the "expand" button lifts the clamp */
  .post .text.collapsed {
    display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .actions {
    display: flex; gap: 12px; align-items: center; margin-top: 8px;
    font-size: 13px;
  }
  .actions a { color: var(--dim); text-decoration: none; }
  .actions a:hover { color: var(--new); }
  .expand-btn {
    background: none; border: none; padding: 0; cursor: pointer;
    color: var(--new); font: inherit;
  }
  /* Announcement attachments: photos as small pictures, the rest as chips */
  .post-attachments { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; align-items: flex-start; }
  .post-photo {
    padding: 0; border: 2px solid var(--ink); border-radius: 8px; overflow: hidden;
    background: var(--card); cursor: zoom-in; line-height: 0;
  }
  .post-photo img { display: block; height: 96px; max-width: 220px; width: auto; object-fit: cover; }
  .post-photo:hover { border-color: var(--new); }
  .att-chip {
    display: inline-flex; gap: 6px; align-items: baseline; max-width: 100%;
    border: 1px solid var(--dim); border-radius: 999px; padding: 2px 10px;
    font-size: 12px; color: inherit; text-decoration: none;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .att-chip:hover { border-color: var(--new); color: var(--new); }
  .att-kind { color: var(--dim); font-weight: 600; }
  /* The whole photo, over the page */
  #photo-viewer {
    position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.82);
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; padding: 16px; box-sizing: border-box;
  }
  #photo-viewer[hidden] { display: none; }
  #photo-viewer img { max-width: 100%; max-height: calc(100vh - 80px); object-fit: contain; border-radius: 6px; background: #fff; }
  #photo-viewer .photo-bar { display: flex; gap: 16px; font-size: 14px; }
  #photo-viewer a, #photo-viewer button { color: #fff; background: none; border: none; font: inherit; cursor: pointer; text-decoration: underline; padding: 0; }
  /* Its own scrollbar for the feed: otherwise nineteen announcements
     stretch the page and the assignments on the left drift up and away */
  .feed {
    max-height: calc(100vh - 220px); overflow-y: auto;
    padding-right: 6px;
  }
  h1 { font-size: 22px; margin: 0 0 4px; }
  /* Per-platform check status — three small dots, one per platform,
     colors matching the meaning: --new (blue) for the same positive
     sense the API's "running" indicator already uses, --hot (red) for
     "something's actually wrong, go look", --dim (gray) for "not being
     checked at all" (off, or no check has completed yet). Each dot's
     own title attribute is the quick, one-platform answer on hover;
     clicking the whole row (a real <button>, not a span, so it's
     reachable by keyboard and works on touch where hover doesn't)
     opens the panel below with the full breakdown, timestamps and
     error detail included. */
  /* Same visible-at-rest chrome as .reload right next to it (border +
     card background) — an invisible-until-hover button doesn't read as
     clickable at all, and this one needs to, unlike the dots-only look
     tried first. */
  .check-status {
    margin-left: 10px; display: inline-flex; align-items: center; gap: 5px;
    vertical-align: middle; height: 26px; box-sizing: border-box;
    background: var(--card); border: 2px solid var(--ink); border-radius: 7px;
    padding: 0 8px; cursor: pointer; transition: border-color .15s;
  }
  .check-status:hover { border-color: var(--new); }
  .status-dot {
    width: 9px; height: 9px; border-radius: 50%; display: inline-block;
    cursor: default;
  }
  .status-dot.status-ok { background: var(--new); }
  .status-dot.status-fallback { background: #f2b600; }
  .status-dot.status-problem { background: var(--hot); }
  .status-dot.status-unknown { background: var(--dim); opacity: .5; }
  .check-status-panel {
    background: var(--card); border: 2px solid var(--ink); border-radius: 10px;
    padding: 12px 14px; margin: 8px 0 0; max-width: 420px;
  }
  .check-status-panel-title { font-weight: 600; margin-bottom: 8px; }
  .check-status-row {
    display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 8px;
    font-size: 13px; padding: 5px 0; border-top: 1px solid var(--line);
  }
  .check-status-row:first-of-type { border-top: none; }
  .check-status-row .status-dot { align-self: center; }
  .check-status-name { font-weight: 500; }
  .check-status-word { color: var(--dim); }
  .check-status-time { color: var(--dim); font-size: 12px; margin-left: auto; }
  .check-status-detail-text {
    flex-basis: 100%; color: var(--dim); font-size: 12px; white-space: pre-wrap;
    word-break: break-word;
  }
  /* Reload/fresh-check/settings buttons — like a browser's, but on the
     page itself: the digest window has no browser chrome at all.
     Refresh just rereads the file; Fresh check triggers a real
     collection pass (see the two separate click handlers below) —
     used to be one button (click vs. hold), split into two so each one
     can say what it actually does instead of relying on a tooltip. */
  .reload {
    width: 26px; height: 26px; padding: 0; margin-left: 8px;
    vertical-align: middle; cursor: pointer;
    border: 2px solid var(--ink); border-radius: 7px;
    background: var(--card); color: var(--dim);
    font-size: 15px; line-height: 1;
    display: inline-flex; align-items: center; justify-content: center;
    transition: color .15s, border-color .15s;
  }
  /* .named — Refresh and Fresh check specifically: icon plus a visible
     label, not just an icon with a tooltip. Auto width instead of the
     plain icon button's fixed 26px square. */
  .reload.named {
    width: auto; height: auto; padding: 4px 10px; gap: 6px;
    display: inline-flex; align-items: center;
    font-size: 12px; font-family: inherit;
  }
  .reload-icon { display: inline-block; }
  /* The three header icons are stencils: a real (tiny) pixel-art image used
     as a CSS mask over a block of currentColor, so each inherits its
     colour exactly like a text glyph would — dim by default, cyan/blue on
     hover, while spinning, in dark or light mode — with no separate asset
     per colour, theme or state. A plain img element couldn't do that.
     Drawn 32px, shown 16px, and pixelated so a display that can't map the
     art 1:1 still picks whole pixels instead of smearing them. */
  :root {
    --icon-refresh: url("data:image/png;base64,${ICON_REFRESH_B64}");
    --icon-freshcheck: url("data:image/png;base64,${ICON_FRESHCHECK_B64}");
    --icon-stop: url("data:image/png;base64,${ICON_STOP_B64}");
    --icon-settings: url("data:image/png;base64,${ICON_SETTINGS_B64}");
    --icon-workspace: url("data:image/png;base64,${ICON_WORKSPACE_B64}");
    --icon-dashboard: url("data:image/png;base64,${ICON_DASHBOARD_B64}");
    --icon-dashboard-outline: url("data:image/png;base64,${ICON_DASHBOARD_OUTLINE_B64}");
    --icon-grades: url("data:image/png;base64,${ICON_GRADES_B64}");
    --icon-cloud-ok: url("data:image/png;base64,${ICON_CLOUD_OK_B64}");
    --icon-cloud-attention: url("data:image/png;base64,${ICON_CLOUD_ATTENTION_B64}");
    --icon-cloud-bad: url("data:image/png;base64,${ICON_CLOUD_BAD_B64}");
    --icon-cloud: url("data:image/png;base64,${ICON_CLOUD_B64}");
    --icon-back: url("data:image/png;base64,${ICON_BACK_B64}");
    --icon-cloud-polling: url("data:image/png;base64,${ICON_CLOUD_POLLING_B64}");
    --icon-cloud-push: url("data:image/png;base64,${ICON_CLOUD_PUSH_B64}");
    --icon-cloud-mixed: url("data:image/png;base64,${ICON_CLOUD_MIXED_B64}");
    --icon-browser: url("data:image/png;base64,${ICON_BROWSER_B64}");
    --icon-browser-head: url("data:image/png;base64,${ICON_BROWSER_HEAD_B64}");
    --icon-browser-question: url("data:image/png;base64,${ICON_BROWSER_QUESTION_B64}");
    --icon-edit: url("data:image/png;base64,${ICON_EDIT_B64}");
    --icon-cloud-filled: url("data:image/png;base64,${ICON_CLOUD_FILLED_B64}");
    --icon-ai: url("data:image/png;base64,${ICON_AI_B64}");
    --icon-api: url("data:image/png;base64,${ICON_API_B64}");
    --icon-classes: url("data:image/png;base64,${ICON_CLASSES_B64}");
    --icon-fetching: url("data:image/png;base64,${ICON_FETCHING_B64}");
    --icon-calendar: url("data:image/png;base64,${ICON_CALENDAR_B64}");
    --icon-nav-open: url("data:image/png;base64,${ICON_NAV_OPEN_B64}");
    --icon-nav-close: url("data:image/png;base64,${ICON_NAV_CLOSE_B64}");
    --icon-sign-in: url("data:image/png;base64,${ICON_SIGN_IN_B64}");
    --icon-schedule: url("data:image/png;base64,${ICON_SCHEDULE_B64}");
    --icon-display: url("data:image/png;base64,${ICON_DISPLAY_B64}");
    --icon-server: url("data:image/png;base64,${ICON_SERVER_B64}");
    --icon-line: url("data:image/png;base64,${ICON_LINE_B64}");
    --icon-line-broken: url("data:image/png;base64,${ICON_LINE_BROKEN_B64}");
    --icon-loading: url("data:image/png;base64,${ICON_LOADING_LIGHT_B64}");
    --spinner-track: ${SPINNER.track};
    --spinner-arc: ${SPINNER.arc};
  }
  @media (prefers-color-scheme: dark) {
    :root { --icon-loading: url("data:image/png;base64,${ICON_LOADING_B64}"); }
  }
  .pixel-icon {
    display: inline-block; flex: 0 0 auto; width: 16px; height: 16px;
    background-color: currentColor;
    -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
    -webkit-mask-position: center; mask-position: center;
    -webkit-mask-size: 16px 16px; mask-size: 16px 16px;
    image-rendering: pixelated;
  }
  .icon-refresh { -webkit-mask-image: var(--icon-refresh); mask-image: var(--icon-refresh); }
  .icon-freshcheck { -webkit-mask-image: var(--icon-freshcheck); mask-image: var(--icon-freshcheck); }
  .icon-stop { -webkit-mask-image: var(--icon-stop); mask-image: var(--icon-stop); }
  /* Fresh check IS the Stop button while a check runs — not a second
     button beside it, the same one: both icons live in the button the
     whole time, and .running (toggled in applyRunState, or baked in for a
     page reloaded mid-check) picks which one shows. Stays .named-styled
     either way — icon plus a real label, same as Refresh and Fresh check
     itself — with the label's TEXT swapped between Fresh check/Stop by
     the same code that sets .running, since CSS alone can't change what
     a span says. */
  /* Quick check: the loading wheel in place of its icon while a check runs
     (applyRunState), whichever kind it is, and nothing to press meanwhile. */
  #quickcheck-button .pixel-spinner { display: none; }
  #quickcheck-button.checking .icon-refresh { display: none; }
  #quickcheck-button.checking .pixel-spinner { display: inline-block; }
  /* Full check is quick check plus Edpuzzle, so with Edpuzzle off it's the
     same check: hidden, except as the Stop button while one runs. */
  #freshcheck-button[data-quick-only]:not(.running) { display: none; }
  #freshcheck-button .icon-stop { display: none; }
  #freshcheck-button.running .icon-freshcheck { display: none; }
  #freshcheck-button.running .icon-stop { display: inline-block; }
  /* Its own hover colour while it's Stop — a "cancel this" action, not a
     "refresh" one, so it reads as a warning (the same red as overdue and
     a broken source) instead of the usual cyan/blue every other header
     button hovers to. */
  #freshcheck-button.running:hover { color: var(--hot); border-color: var(--hot); }
  .icon-settings { -webkit-mask-image: var(--icon-settings); mask-image: var(--icon-settings); }
  .icon-workspace { -webkit-mask-image: var(--icon-workspace); mask-image: var(--icon-workspace); }
  .icon-dashboard { -webkit-mask-image: var(--icon-dashboard-outline); mask-image: var(--icon-dashboard-outline); }
  [aria-current="page"] .icon-dashboard { -webkit-mask-image: var(--icon-dashboard); mask-image: var(--icon-dashboard); }
  .icon-grades { -webkit-mask-image: var(--icon-grades); mask-image: var(--icon-grades); }
  .status-cloud.status-ok { -webkit-mask-image: var(--icon-cloud-ok); mask-image: var(--icon-cloud-ok); }
  .status-cloud.status-fallback { -webkit-mask-image: var(--icon-cloud-attention); mask-image: var(--icon-cloud-attention); }
  .status-cloud.status-problem { -webkit-mask-image: var(--icon-cloud-bad); mask-image: var(--icon-cloud-bad); }
  .status-cloud.status-unknown { -webkit-mask-image: var(--icon-cloud); mask-image: var(--icon-cloud); }
  .reload:hover { color: var(--new); border-color: var(--new); }
  /* Spins while a check is running. Only the ICON spins, not the whole
     button — with a text label sitting next to it now, spinning the
     whole button would spin the label too. No :active rotation of its
     own on purpose — it would fight this one. */
  .reload.spinning .reload-icon, .reload.spinning {
    color: var(--new); border-color: var(--new);
  }
  .reload.spinning .reload-icon {
    /* steps(8), not linear: eight 45-degree jumps a turn reads as a
       sprite animation instead of a smooth modern spinner. */
    animation: spin 0.9s steps(8) infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  /* Announcement filters — their own strip, in their own column. Separate
     from the main panel: announcements have no due date or type, the
     general checkboxes don't apply to them. */
  .announcement-filters {
    display: flex; flex-wrap: wrap; gap: 2px 14px; margin: -2px 0 10px;
    font-size: 13px;
  }
  .announcement-filters .check-row { flex: 0 1 auto; gap: 6px; }
  .announcement-filters .check-row .label-text { max-width: 210px; }
  /* The hidden attribute alone won't hide .post: it has its own display set */
  .post[hidden] { display: none; }
  section { margin-bottom: 28px; }
  h2 {
    font-size: 13px; text-transform: uppercase; letter-spacing: .06em;
    color: var(--dim); margin: 0 0 10px; display: flex; gap: 8px;
    align-items: center;
  }
  .count {
    background: var(--line); color: var(--dim); border-radius: 10px;
    padding: 1px 7px; font-size: 12px; letter-spacing: 0;
  }
  .hint { color: var(--dim); font-size: 13px; margin: -4px 0 10px; }
  .item {
    display: block; background: var(--card); border: 2px solid var(--ink);
    border-radius: 10px; padding: 12px 14px; margin-bottom: 8px;
    text-decoration: none; color: inherit;
  }
  a.item:hover { border-color: var(--new); }
  .title { font-weight: 600; margin-bottom: 4px; }
  .meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 13px; color: var(--dim); }
  .meta .teacher { font-style: italic; }
  .due { color: var(--hot); }
  .plat {
    background: var(--line); border-radius: 6px; padding: 0 6px; font-size: 12px;
  }
  .badge {
    background: var(--new); color: #fff; border-radius: 6px;
    padding: 0 6px; font-size: 12px;
  }
  .warn {
    background: var(--warnbg); color: var(--warn); border-radius: 10px;
    padding: 12px 14px; margin-bottom: 20px; font-size: 14px;
  }
  /* The connection to the server, for a page it served (watchConnection):
     a bar across the top while it can't be reached, and briefly once it's
     back. */
  .connection-bar {
    position: fixed; top: 0; left: 0; right: 0; z-index: 1000; text-align: center;
    padding: 6px 12px; font-size: 14px; font-weight: 600;
    background: var(--warnbg); color: var(--warn); border-bottom: 2px solid var(--ink);
  }
  .connection-bar { display: flex; align-items: center; justify-content: center; gap: 12px; }
  .connection-bar.back { background: var(--tipbg); color: var(--tip); }
  /* Monitor, line, server, drawn at 32 and shown at 32 so the line's break
     stays crisp. Broken while it can't be reached, whole once it's back. */
  .connection-picture { display: flex; align-items: center; }
  .connection-picture .pixel-icon { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .icon-server { -webkit-mask-image: var(--icon-server); mask-image: var(--icon-server); }
  .icon-line { -webkit-mask-image: var(--icon-line); mask-image: var(--icon-line); }
  .icon-line-broken { -webkit-mask-image: var(--icon-line-broken); mask-image: var(--icon-line-broken); }
  /* The line is drawn 48x32 (one art pixel per CSS pixel, so not stretched),
     with 4px clear on each side. The server drawing already has 4px of
     empty space on its left and the monitor none, so only the line gets a
     margin, on the monitor's side. */
  .connection-picture .connection-line { width: 48px; -webkit-mask-size: 48px 32px; mask-size: 48px 32px; margin-left: 4px; }
  .connection-line { -webkit-mask-image: var(--icon-line-broken); mask-image: var(--icon-line-broken); }
  .connection-bar.back .connection-line { -webkit-mask-image: var(--icon-line); mask-image: var(--icon-line); }
  .connection-bar[hidden] { display: none; }
  /* The loading wheel (pixelSpinner): the track in the line colour, the
     arc in the theme blue stepping through its frames. --size sets it;
     32px keeps one art cell to 2px, like everything else here. */
  .pixel-spinner { --size: 32px; flex: 0 0 auto; display: inline-block; position: relative; width: var(--size); height: var(--size); }
  .pixel-spinner::before, .pixel-spinner::after { content: ""; position: absolute; inset: 0; }
  .pixel-spinner::before {
    background: var(--line);
    -webkit-mask: var(--spinner-track) 0 0 / 100% 100% no-repeat; mask: var(--spinner-track) 0 0 / 100% 100% no-repeat;
  }
  .pixel-spinner::after {
    background: var(--new);
    -webkit-mask-image: var(--spinner-arc); mask-image: var(--spinner-arc);
    -webkit-mask-size: calc(var(--size) * ${SPINNER_FRAMES}) var(--size); mask-size: calc(var(--size) * ${SPINNER_FRAMES}) var(--size);
    -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
    animation: spinner-frames ${SPINNER_LOOP_SECONDS * 4}s steps(${SPINNER_FRAMES}) infinite;
  }
  @keyframes spinner-frames {
    from { -webkit-mask-position: 0 0; mask-position: 0 0; }
    to { -webkit-mask-position: calc(var(--size) * -${SPINNER_FRAMES}) 0; mask-position: calc(var(--size) * -${SPINNER_FRAMES}) 0; }
  }
  /* Turning while it reconnects; gone once it's back. */
  .connection-bar.back .pixel-spinner { display: none; }
  /* An action sent to the server that hasn't answered yet (after a moment,
     so a quick one doesn't flicker): a thin bar sweeping across the top. */
  .acting-bar { position: fixed; top: 0; left: 0; height: 3px; width: 30%; z-index: 1001; background: var(--new); display: none; }
  body.acting .acting-bar { display: block; animation: acting-sweep 1.1s steps(12) infinite; }
  @keyframes acting-sweep { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
  .setup-banner, .pending-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .setup-banner a, .pending-banner a { color: inherit; text-decoration: underline; }
  /* A collection is running. Filled in whole 8px blocks with a 2px gap
     between them, snapped by the page script — a smooth bar would be the
     one thing on this page that isn't drawn in pixels. */
  .check-progress { margin-bottom: 16px; }
  /* The right-hand 28px is kept clear: the icon that leads the fill runs
     past the last block into it (it reaches 26px beyond the fill), so it
     never pokes out past the page. */
  .check-progress-body { padding-right: 28px; }
  /* The app icon, running: its speed-dashes swap between long and short, two
     frames of a sprite stepped between with no easing (steps(1) holds each
     frame, then jumps). At its own 32px, one art pixel per CSS pixel, so it's
     crisp on every display — the header icons taught that shrinking pixel art
     by half only works where the screen can spare the pixels. Used on the
     progress bar (leading the fill). */
  .loading-icon {
    flex: 0 0 auto; display: inline-block; width: 32px; height: 32px;
    background-image: var(--icon-loading); background-repeat: no-repeat;
    background-size: 64px 32px; background-position: 0 0;
    image-rendering: pixelated;
    animation: dashCycle .6s steps(1) infinite;
  }
  @keyframes dashCycle {
    0% { background-position: 0 0; }
    50% { background-position: -32px 0; }
    100% { background-position: 0 0; }
  }
  .check-progress[hidden] { display: none; }
  .check-progress-head {
    display: flex; justify-content: space-between; margin-bottom: 10px;
    font-size: 12px; color: var(--dim);
  }
  .check-progress-track { height: 16px; }
  /* The icon sits at the end of the fill, tucked 6px back over the last
     blocks so it looks attached to the bar, centred on it and taller than it
     (32px on a 16px bar), so it looks like it's running at the head. It's a child of the fill, so it moves with it —
     including with the sweeping block before the total is known. Gone once
     everything's read: at 100% it would have nowhere left to run. */
  .check-progress-fill { position: relative; }
  .check-progress-runner { position: absolute; left: 100%; top: 50%; margin: -16px 0 0 -6px; }
  .check-progress.finishing .check-progress-runner { display: none; }
  .check-progress-fill {
    height: 100%; background-color: var(--new);
    background-image: repeating-linear-gradient(to right, transparent 0 6px, var(--card) 6px 8px);
    transition: width .25s steps(4);
  }
  /* Before the class list is known there's no fraction to show, so a block
     sweeps back and forth instead: 12 segments wide (94px — eleven whole
     6px blocks with their 2px gaps and a twelfth, so it ends on a filled
     one). steps(12, jump-none), not plain steps(12): a plain one never
     reaches its final position, so the block stopped a twelfth of the bar
     short of the end; jump-none takes twelve positions from the very first
     to the very last. */
  .check-progress.indeterminate .check-progress-fill {
    width: 94px !important; transition: none;
    animation: checkScan 1.2s steps(12, jump-none) infinite alternate;
  }
  /* The icon turns round with the block. Going right it leads from the
     block's right end, dashes trailing behind; going left it's mirrored and
     leads from the left end. Its own 2.4s cycle is the block's out-and-back
     (1.2s each way), started at the same moment, flipping at each turn.
     The block starts 26px in, the icon's reach past its end, so the
     left-facing icon at the far left still fits inside the bar. */
  .check-progress.indeterminate .check-progress-runner {
    animation: dashCycle .6s steps(1) infinite, runnerFace 2.4s steps(1) infinite;
  }
  @keyframes checkScan { from { margin-left: 26px; } to { margin-left: max(26px, calc(100% - 94px)); } }
  @keyframes runnerFace {
    0% { left: 100%; margin-left: -6px; transform: scaleX(1); }
    50% { left: 0; margin-left: -26px; transform: scaleX(-1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .loading-icon { animation: none; }
    .check-progress-fill { transition: none; }
    .check-progress.indeterminate .check-progress-fill,
    .check-progress.indeterminate .check-progress-runner { animation: none; }
  }
  /* The gear grows to say "Saving…" and then "Saved." — closing the panel
     is what saves, and this is where the eye already is. The glyph keeps
     its size; only the width changes, like Refresh and Fresh check. */
  .reload.expanded {
    width: auto; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px;
    color: var(--new); border-color: var(--new);
  }
  .settings-status { font-size: 12px; font-family: inherit; }
  .settings-status:empty { display: none; }
  .update-dismiss {
    background: none; border: none; color: inherit; opacity: .6;
    font-size: 18px; line-height: 1; cursor: pointer; padding: 0 2px;
    flex-shrink: 0;
  }
  .update-dismiss:hover { opacity: 1; }
  .not-applied-banner { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .not-applied-banner ul { margin: 4px 0 0; padding-left: 18px; }
  .update-error-note { color: var(--warn); }
  .empty { color: var(--dim); padding: 20px 0; }
  .row { display: flex; gap: 8px; align-items: stretch; margin-bottom: 8px; }
  .row .item { flex: 1; margin-bottom: 0; }
  .quiet {
    flex: 0 0 auto; display: flex; align-items: center; padding: 0 12px;
    background: var(--card); border: 2px solid var(--ink); border-radius: 10px;
    color: var(--dim); font-size: 13px; text-decoration: none; white-space: nowrap;
  }
  .quiet:hover { color: var(--text); border-color: var(--dim); }
  .row.done { opacity: .45; }
  .row.done .quiet { pointer-events: none; }
  /* A card dismissed with "not urgent": fades first, then slides away and
     gets removed entirely. It used to just fade and sit there until the
     next collection — the user rightly pointed out nothing works that way. */
  .row { transition: opacity .25s ease, transform .25s ease; }
  .row.dismissed { opacity: 0; transform: translateX(12px); }
  /* Doesn't match a filter. !important — because .row.hidden-row.shown
     also sets display, and without this they'd fight each other. */
  .row.filtered-out { display: none !important; }
  section[hidden] { display: none; }
  /* Filters as checkbox lists, not dropdowns: the user asked for it to
     look like the Steam library — every option visible at once along
     with how many cards it matches, instead of one at a time behind a
     toggle. */
  .filters {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 18px 24px;
    background: var(--card); border: 2px solid var(--ink); border-radius: 10px;
    padding: 14px 16px; margin-bottom: 20px; font-size: 13px;
  }
  .filter-group .group-name {
    font-size: 11px; text-transform: uppercase; letter-spacing: .06em;
    color: var(--dim); margin-bottom: 7px;
  }
  .check-row {
    display: flex; gap: 7px; align-items: center; padding: 3px 0;
    cursor: pointer; color: var(--text);
  }
  .check-row:hover { color: var(--new); }
  .check-row input { flex: 0 0 auto; margin: 0; }
  /* Long class names get clamped: otherwise the column sprawls across half the screen */
  .check-row .label-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* The key that toggles a filter (see the keyboard shortcuts in the page
     script): small, dim, and out of the way of the label it sits beside. */
  .key-hint {
    flex: 0 0 auto; min-width: 15px; padding: 0 3px; text-align: center;
    font: 11px/15px ui-monospace, Menlo, Consolas, monospace; color: var(--dim);
    border: 1px solid var(--line); border-radius: 3px;
  }
  .check-row .count-badge {
    margin-left: auto; color: var(--dim); font-size: 12px;
    background: var(--line); border-radius: 9px; padding: 0 6px;
  }
  .filters button {
    background: none; border: 2px solid var(--ink); border-radius: 8px;
    color: var(--dim); font: inherit; font-size: 13px; padding: 5px 10px;
    cursor: pointer; margin-top: 10px;
  }
  .filters button:hover { color: var(--text); border-color: var(--dim); }
  .filters .result { color: var(--dim); font-size: 12px; margin-top: 8px; }
  /* Settings panel. Hidden until the gear icon is clicked. */
  .settings-panel {
    background: var(--card); border: 2px solid var(--ink); border-radius: 10px;
    padding: 14px 16px; margin-bottom: 20px; font-size: 13px;
  }
  .settings-panel[hidden] { display: none; }
  /* The menu, a row per section with what's in it, like Home Assistant's
     settings; each section is a page of its own with a back arrow.
     saveSettings() doesn't care — it walks [data-key]/[data-bool-key]
     under #settings-panel regardless of which part is hidden. */
  .settings-menu[hidden], .settings-section[hidden] { display: none; }
  .settings-row {
    display: flex; align-items: center; gap: 12px; width: 100%;
    background: none; border: none; border-top: 1px solid var(--line);
    text-align: left; color: var(--text); font: inherit; padding: 10px 8px; cursor: pointer;
  }
  .settings-row:first-of-type { border-top: none; }
  /* Sign out (a browser only): a form around its row, so the row is the
     first of its kind in there and needs its divider back. */
  .settings-signout[hidden] { display: none; }
  /* App-only controls in a browser (see data-app-only): shown, but plainly not usable. */
  [data-app-only]:disabled { opacity: .45; cursor: not-allowed; }
  .settings-signout .settings-row { border-top: 1px solid var(--line); }
  .settings-signout .settings-row-icon.icon-back { -webkit-mask-size: 32px 32px; mask-size: 32px 32px; -webkit-mask-image: var(--icon-back); mask-image: var(--icon-back); }
  .settings-row:hover, .settings-row:focus-visible { background: var(--line); }
  /* Drawn at 32 and shown at 32, so it stays crisp. A row with no icon
     would keep the empty space, so every name lines up. */
  .settings-row-icon { flex: 0 0 auto; width: 32px; height: 32px; color: var(--dim); }
  .settings-row-icon.pixel-icon { -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .icon-cloud-filled { -webkit-mask-image: var(--icon-cloud-filled); mask-image: var(--icon-cloud-filled); }
  .icon-ai { -webkit-mask-image: var(--icon-ai); mask-image: var(--icon-ai); }
  .icon-api { -webkit-mask-image: var(--icon-api); mask-image: var(--icon-api); }
  .icon-classes { -webkit-mask-image: var(--icon-classes); mask-image: var(--icon-classes); }
  .icon-fetching { -webkit-mask-image: var(--icon-fetching); mask-image: var(--icon-fetching); }
  .icon-calendar { -webkit-mask-image: var(--icon-calendar); mask-image: var(--icon-calendar); }
  .icon-sign-in { -webkit-mask-image: var(--icon-sign-in); mask-image: var(--icon-sign-in); }
  .icon-schedule { -webkit-mask-image: var(--icon-schedule); mask-image: var(--icon-schedule); }
  .icon-display { -webkit-mask-image: var(--icon-display); mask-image: var(--icon-display); }
  /* The top of Settings, like Home Assistant's: Repairs, then Updates
     (settingsNotices), each a card of rows that open where to fix it. */
  .notice-card { border: 2px solid var(--line); margin-bottom: 14px; padding: 4px 0; }
  .notice-card[hidden] { display: none; }
  .notice-head { font-size: 15px; font-weight: 600; padding: 8px 12px 4px; }
  .notice-row {
    display: flex; align-items: center; gap: 12px; width: 100%;
    background: none; border: none; text-align: left; color: var(--text); font: inherit; padding: 8px 12px; cursor: pointer;
  }
  .notice-row:hover, .notice-row:focus-visible { background: var(--line); }
  .notice-update { cursor: default; }
  .notice-link { display: flex; align-items: center; gap: 12px; flex: 1 1 auto; min-width: 0; color: inherit; text-decoration: none; }
  .notice-icon { flex: 0 0 32px; display: flex; align-items: center; justify-content: center; }
  .notice-icon .svc-logo { width: 28px; height: 28px; margin: 0; }
  .notice-icon .svc-logo.pixel-icon { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; color: var(--dim); }
  .notice-icon .app-logo { width: 32px; height: 32px; image-rendering: pixelated; }
  .notice-title { font-size: 14px; }
  .notice-error { color: var(--hot); }
  .notice-warning { color: var(--warn); }
  /* While the check that would show a repair fixed runs (applyRunState). */
  .repair-checking { display: none; color: var(--new); }
  body.checking-quick .repair-state[data-proof="quick"] .repair-word,
  body.checking-full .repair-state[data-proof] .repair-word { display: none; }
  body.checking-quick .repair-state[data-proof="quick"] .repair-checking,
  body.checking-full .repair-state[data-proof] .repair-checking { display: inline; }
  /* A repair's popup (repairBody), over everything, like Home Assistant's. */
  .repair-dialog { position: fixed; inset: 0; z-index: 900; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; padding: 16px; box-sizing: border-box; }
  .repair-dialog[hidden] { display: none; }
  .repair-box { background: var(--bg); color: var(--text); border: 2px solid var(--line); border-radius: 10px; width: 100%; max-width: 520px; max-height: calc(100vh - 32px); overflow: auto; padding: 16px; box-sizing: border-box; }
  .repair-head { display: flex; align-items: center; gap: 12px; }
  .repair-title { font-size: 16px; font-weight: 600; }
  .repair-text p { margin: 12px 0 0; line-height: 1.45; }
  .repair-said { color: var(--dim); }
  .repair-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 16px; }
  .repair-actions a.mini-btn { text-decoration: none; }
  /* The update's page (updatePage): what's new, then Install. */
  .update-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
  .update-head .app-logo { width: 32px; height: 32px; image-rendering: pixelated; }
  .update-notes { border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 4px 0; margin-bottom: 12px; max-height: 50vh; overflow: auto; }
  .update-notes h4 { margin: 10px 0 4px; }
  .update-notes ul { margin: 4px 0; padding-left: 22px; }
  .update-notes p { margin: 6px 0; }
  .update-notes a { color: var(--new); }
  .update-beta { color: var(--warn); font-size: 12px; font-weight: 700; text-transform: uppercase; margin-left: 6px; }
  /* Install is the one this page is for. */
  .update-actions .update-install { color: var(--new); font-weight: 700; }
  .update-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .update-actions a.mini-btn { text-decoration: none; color: inherit; }
  /* How many repairs and updates, on the sidebar's Settings. */
  .nav-badge { margin-left: auto; min-width: 20px; padding: 0 5px; background: var(--hot); color: #fff; font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; }
  .app-nav.collapsed .nav-item { position: relative; }
  .app-nav.collapsed .nav-badge { position: absolute; top: 0; right: 6px; min-width: 16px; line-height: 16px; font-size: 11px; padding: 0 3px; }
  .settings-row-text { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
  .settings-row-name { font-size: 15px; font-weight: 600; }
  .settings-row-desc { font-size: 13px; color: var(--dim); }
  .settings-row-go { font-size: 22px; color: var(--dim); line-height: 1; }
  .settings-section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
  .settings-section-head h2 { margin: 0; }
  .settings-swap { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
  .settings-swap .pixel-icon { width: 16px; height: 16px; }
  .settings-menu .settings-section-head { min-height: 32px; }
  .settings-back {
    display: flex; background: none; border: none; color: var(--text);
    padding: 2px; cursor: pointer;
  }
  /* The user's arrow at its drawn size, like the sidebar's icons. */
  .settings-back .icon-back { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; -webkit-mask-image: var(--icon-back); mask-image: var(--icon-back); }
  .settings-back:hover { background: var(--line); }
  /* Settings → Services: a card per service, like Home Assistant's integrations. */
  .svc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; margin-bottom: 12px; }
  .svc-card[hidden], .svc-add-menu[hidden] { display: none; }
  /* A service's page while it's being set up (addService): the sign-in
     step first, the rest once it's done. */
  .svc-found { border: 2px dashed var(--line); padding: 4px 12px; margin-bottom: 12px; }
  .svc-setup-note, .svc-continue { display: none; }
  .svc-setting-up .svc-setup-note { display: block; }
  .svc-setting-up .svc-continue { display: inline-block; }
  .svc-setting-up .svc-after-sign-in { display: none; }
  fieldset.on-master { border: 0; padding: 0; margin: 0; min-width: 0; opacity: 0.5; }
  fieldset.on-master button, fieldset.on-master input, fieldset.on-master select { cursor: not-allowed; }
  .svc-card {
    display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left;
    background: var(--bg); color: var(--text); font: inherit; padding: 12px 14px; cursor: pointer;
  }
  .svc-name { font-size: 15px; font-weight: 600; }
  .svc-head { display: flex; align-items: center; gap: 10px; }
  /* A service's own logo, not pixel art: kept smooth at its size. */
  .svc-logo { width: 28px; height: 28px; object-fit: contain; flex: none; image-rendering: auto; }
  .field-name .svc-logo { width: 20px; height: 20px; vertical-align: -4px; margin-right: 8px; }
  /* A pixel icon as a logo: at its drawn 32 (16 in a row), whole pixels. */
  .svc-logo.pixel-icon { width: 32px; height: 32px; margin: -2px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .field-name .svc-logo.pixel-icon { width: 16px; height: 16px; margin: 0 10px 0 2px; -webkit-mask-size: 16px 16px; mask-size: 16px 16px; vertical-align: -2px; }
  .svc-status { font-size: 13px; color: var(--dim); }
  .svc-badges { display: flex; gap: 6px; margin-top: 4px; color: var(--dim); }
  /* At their drawn size, like the sidebar's icons. */
  .svc-badge { width: 32px; height: 32px; -webkit-mask-size: 32px 32px; mask-size: 32px 32px; }
  .icon-cloud-polling { -webkit-mask-image: var(--icon-cloud-polling); mask-image: var(--icon-cloud-polling); }
  .icon-cloud-push { -webkit-mask-image: var(--icon-cloud-push); mask-image: var(--icon-cloud-push); }
  .icon-cloud-mixed { -webkit-mask-image: var(--icon-cloud-mixed); mask-image: var(--icon-cloud-mixed); }
  .icon-browser { -webkit-mask-image: var(--icon-browser); mask-image: var(--icon-browser); }
  .icon-browser-head { -webkit-mask-image: var(--icon-browser-head); mask-image: var(--icon-browser-head); }
  .icon-browser-question { -webkit-mask-image: var(--icon-browser-question); mask-image: var(--icon-browser-question); }
  .svc-add { margin-bottom: 16px; }
  .svc-add-menu { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .setting-row {
    display: grid; grid-template-columns: 190px minmax(0, 1fr) minmax(0, 1.1fr);
    gap: 10px; align-items: center; margin-bottom: 8px;
  }
  @media (max-width: 700px) { .setting-row { grid-template-columns: 1fr; gap: 4px; } }
  .field-name { color: var(--text); }
  .field-hint { color: var(--dim); font-size: 12px; }
  /* ONLY text fields and dropdowns. This used to say ".setting-row input",
     and the rule caught the CHECKBOXES in the class list too: each one
     stretched to the full row width, leaving no room for its label. First
     it collapsed to zero width (names vanished entirely), then to one
     word per line. The cause wasn't the label — it was its neighbor. */
  .setting-row input[type="text"], .setting-row input[type="time"], .setting-row input[type="password"], .setting-row select,
  #schedule-settings select, #schedule-settings input {
    font: inherit; font-size: 13px; padding: 5px 8px; border-radius: 7px;
    border: 2px solid var(--ink); background: var(--bg); color: var(--text);
    width: 100%;
  }
  .setting-row input[type="checkbox"] { flex: 0 0 auto; width: auto; margin: 2px 0 0; }
  /* A TOGGLE SWITCH, NOT A CHECKBOX, FOR A STANDALONE ON/OFF SETTING.
     Checkboxes read as "pick zero or more from this set" — right for
     the class list, the type list, the due-date ranges, where several
     can be checked at once. treatUndatedAsUrgent, showEmptyClasses, and
     the two "show hidden/removed" filters are each their own single
     yes/no, with nothing else in the group to pick alongside them, so
     they look like the setting they actually are instead of borrowing
     the multi-select one's shape. Still a real <input type="checkbox">
     underneath — :checked, onchange, data-bool-key, id all keep working
     exactly as before; only the appearance changes. */
  /* input[type="checkbox"].toggle, NOT plain input.toggle — has to tie
     .setting-row input[type="checkbox"]'s specificity above (a class +
     an attribute selector) to actually win the width. Losing that fight
     was exactly what made these stretch to fill the whole row: an
     auto-width grid item defaults to STRETCHING to fill its column,
     and width: auto (from the older, more specific rule) never
     overrode the explicit width set here, so the pill filled the
     entire middle column instead of staying a fixed 34px wide. */
  input[type="checkbox"].toggle {
    appearance: none; -webkit-appearance: none;
    width: 34px; height: 20px; border-radius: 10px;
    background: var(--line); position: relative; cursor: pointer;
    transition: background 0.15s; flex: 0 0 auto; justify-self: start;
    margin: 0; padding: 0;
  }
  input[type="checkbox"].toggle::before {
    content: ''; position: absolute; top: 2px; left: 2px;
    width: 16px; height: 16px; border-radius: 50%; background: #fff;
    transition: transform 0.15s; box-shadow: 0 1px 2px rgba(0,0,0,.3);
  }
  input[type="checkbox"].toggle:checked::before { transform: translateX(14px); }
  /* Email and Canvas address start masked like a password field — a
     screen share or a screenshot for a bug report shouldn't leak either
     one. The little eye button reveals it, same idea as a password
     field's own show/hide toggle. */
  .field-with-toggle { position: relative; }
  .field-with-toggle input { padding-right: 30px; }
  .field-with-value { display: flex; align-items: center; gap: 10px; }
  .field-with-value input[type="range"] { flex: 1 1 auto; min-width: 0; accent-color: var(--new); }
  /* A text field with buttons beside it (the browser path): the field takes
     the room, the buttons stay their own size. */
  .field-with-value input[type="text"] { flex: 1 1 auto; min-width: 0; }
  .field-with-value input[readonly] { color: var(--dim); cursor: default; }
  .field-with-value .mini-btn { flex: 0 0 auto; }
  /* The browser path: paths are long and the column is narrow, so the field
     gets a row to itself and the buttons sit under it. */
  .browser-path-control { flex-wrap: wrap; }
  .browser-path-control input[type="text"] { flex: 1 1 100%; }
  /* A heading inside a settings section, for a group of related rows. */
  .mcp-config {
    flex: 1 1 auto; min-width: 0; resize: vertical;
    font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    white-space: pre; overflow-x: auto;
  }
  .settings-subhead {
    color: var(--dim); font-size: 12px; text-transform: uppercase;
    letter-spacing: .06em; margin: 14px 0 8px; padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .field-with-value .slider-value {
    flex: 0 0 auto; color: var(--dim); font-size: 12px; min-width: 52px;
  }
  .reveal-btn {
    position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
    background: none; border: none; cursor: pointer; font-size: 14px;
    line-height: 1; padding: 2px; color: var(--dim);
  }
  .reveal-btn:hover { color: var(--text); }
  .mini-btn {
    background: none; border: 2px solid var(--ink); border-radius: 6px;
    color: var(--dim); font: inherit; font-size: 12px; padding: 3px 8px;
    cursor: pointer; flex: 0 0 auto; white-space: nowrap;
  }
  .mini-btn:hover { color: var(--text); border-color: var(--dim); }
  .api-status { margin-left: 6px; }
  .app-nav .client-count[hidden] { display: none; }
  .app-nav .client-count .reload-label { min-width: 0; flex: 1 1 auto; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .app-nav .sync-status { text-align: left; }
  /* One line whatever the computer's called, so the sidebar never changes height; the tooltip has it all. */
  .app-nav .sync-status .reload-label { min-width: 0; flex: 1 1 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sync-status[data-state="cutOff"], .sync-status[data-state="removed"], .sync-status[data-state="otherAccount"] { color: var(--dim); }
  #sync-body h3 { font-size: 16px; margin: 16px 0 6px; }
  .sync-nearby { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 10px; }
  .sync-nearby .mini-btn[aria-pressed="true"] { outline: 2px solid var(--text); }
  .sync-choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin: 8px 0; }
  .sync-choice { border: 2px solid var(--line); padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
  .sync-choice strong { font-size: 16px; }
  .sync-choice .hint { margin: 0; }
  .sync-choice .mini-btn { margin-top: 6px; }
  .sync-error { color: var(--hot); margin: 6px 0; }
  .sync-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 10px; }
  .api-pair-code[hidden] { display: none; }
  .api-commands { display: flex; flex-direction: column; gap: 4px; }
  .api-commands code { font: 600 14px/1.5 ui-monospace, Menlo, Consolas, monospace; white-space: nowrap; user-select: all; }
  .api-pair-code { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 4px 0 10px; }
  .api-pair-value { font-size: 28px; letter-spacing: 4px; color: var(--accent, var(--text)); font-variant-numeric: tabular-nums; }
  .api-device-list { list-style: none; margin: 0 0 8px; padding: 0; }
  .api-device-list li { display: flex; align-items: center; gap: 12px; padding: 6px 0; border-top: 1px solid var(--border, rgba(127,127,127,.25)); }
  .api-device-list .api-device-text { flex: 1 1 auto; min-width: 0; }
  .api-device-list .api-device-when { display: block; color: var(--dim); font-size: 12px; }
  .api-device-list .api-device-none { color: var(--dim); }
  .api-status-on { color: var(--new); }
  .settings-actions {
    display: flex; gap: 10px; align-items: center; margin-top: 12px;
    flex-wrap: wrap;
  }
  .settings-actions:not(:has(#settings-result:not(:empty))) { display: none; }
  /* Each change saves by itself (autoSave), so its Saved stays in sight. */
  .settings-actions { position: sticky; bottom: 0; background: var(--bg); padding: 6px 0; }
  #settings-result { color: var(--dim); font-size: 12px; }
  /* Collapsible class list. */
  .class-picker {
    border: 2px solid var(--ink); border-radius: 7px; background: var(--bg);
  }
  .class-picker summary {
    cursor: pointer; padding: 5px 8px; color: var(--dim); font-size: 13px;
    user-select: none;
  }
  .class-picker summary:hover { color: var(--text); }
  .class-picker[open] summary { border-bottom: 1px solid var(--line); }
  .picker-summary { color: var(--text); }
  .class-list { max-height: 190px; overflow-y: auto; padding: 6px 8px; }
  /* The sources dropdown: four short rows, each with a hint under it that
     needs room to wrap, so no height cap and no scrolling. */
  .source-list { max-height: none; overflow-y: visible; }
  .source-item { padding: 4px 0; }
  .source-item + .source-item { border-top: 1px solid var(--line); }
  .source-item .check-row { padding: 0; align-items: center; }
  .source-hint { color: var(--dim); font-size: 12px; margin: 2px 0 0 24px; line-height: 1.4; }
  .class-list .check-row { padding: 3px 0; align-items: flex-start; }
  /* LABELS ARE NOT CLAMPED HERE. In the general filters a class name is
     clamped to one line, and that's correct there — the column is narrow.
     Here it's the opposite: names like "AP World Hist 1 Per 2 - 6255D-1
     (S1)" need to be seen in full, or you can't tell what you're checking.
     Without this rule the flexbox squeezed the label down to ZERO width:
     an element with overflow:hidden gets a minimum width of zero, and the
     text disappeared entirely — confirmed in the browser. */
  .class-list .check-row .label-text {
    overflow: visible; white-space: normal; text-overflow: clip;
    max-width: none; line-height: 1.35;
    /* flex: 1 — so the label takes up all available width. Without it the
       flexbox shrinks it down to the longest WORD, and the class name
       wraps one word per line. */
    flex: 1;
  }
  /* The class-list row is wider than the others: names are long, and in a
     narrow column they fall apart. The hint moves under the list. */
  .setting-row.wide { grid-template-columns: 190px minmax(0, 1fr); }
  .setting-row.wide .field-hint { grid-column: 2; margin-top: 4px; }
  /* Settings → Classes: one row per link — its name, its classes, Remove. */
  .class-links-box { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
  #class-links { display: flex; flex-direction: column; gap: 8px; align-self: stretch; }
  #class-links:empty { display: none; }
  /* Name and Remove on top, the class dropdown full width under them: the
     settings column is narrow, and class names are long. */
  .class-link {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 8px; align-items: center;
    padding-bottom: 8px; border-bottom: 1px solid var(--line);
  }
  .class-link .link-picker { grid-column: 1 / -1; grid-row: 2; min-width: 0; }
  .class-link > .mini-btn { grid-column: 2; grid-row: 1; }
  /* This tab has the whole column to itself: the label goes on top. */
  .setting-row.stacked { grid-template-columns: minmax(0, 1fr); }
  /* Settings → AI: what a cloud provider gets, and its age rule. */
  .warn.ai-notice { margin: 4px 0 12px; font-size: 13px; line-height: 1.45; }
  /* The title of a box that warns (status banners share .warn's color, but have no title). */
  .warn-title { display: block; font-weight: 600; margin-bottom: 2px; }
  .warn-title::before {
    content: ""; display: inline-block; width: 18px; height: 19px; margin-right: 6px; vertical-align: -4px;
    background: url("data:image/png;base64,${WARNING_SIGN_B64}") 0 0 / 18px 19px no-repeat;
  }
  /* A tip, in GitHub's Tip colors (green), framed like a warning. */
  .tip { background: var(--tipbg); color: var(--tip); padding: 10px 14px; margin: 4px 0 12px; font-size: 13px; line-height: 1.45; }
  .tip a { color: inherit; text-decoration: underline; }
  .tip-title { display: block; font-weight: 600; margin-bottom: 2px; }
  /* A pixel light bulb, the same one the docs site draws (PX_ICONS.bulb in site/make-docs.js). */
  .tip-title::before {
    content: ""; display: inline-block; width: 18px; height: 18px; margin-right: 6px; vertical-align: -4px; background: currentColor;
    --icon-bulb: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%209%209'%20shape-rendering='crispEdges'%3E%3Cpath%20d='M2%200h5v1h-5zM1%201h1v1h-1zM7%201h1v1h-1zM0%202h1v1h-1zM8%202h1v1h-1zM0%203h1v1h-1zM8%203h1v1h-1zM1%204h1v1h-1zM7%204h1v1h-1zM2%205h1v1h-1zM6%205h1v1h-1zM2%206h5v1h-5zM2%207h5v1h-5zM3%208h3v1h-3z'/%3E%3C/svg%3E");
    -webkit-mask: var(--icon-bulb) 0 0 / 18px 18px no-repeat; mask: var(--icon-bulb) 0 0 / 18px 18px no-repeat;
  }
  .ai-notice p { margin: 0 0 8px; }
  .ai-notice .ai-gray { font-weight: 600; }
  .ai-notice a { color: inherit; text-decoration: underline; }
  .ai-notice .ai-agree { align-items: flex-start; margin-top: 4px; }
  .ai-notice .ai-agree input { margin-top: 3px; }
  .ai-notice .ai-agree .label-text { overflow: visible; white-space: normal; text-overflow: clip; max-width: none; flex: 1; line-height: 1.4; }
  [data-section="ai"] .field-hint { overflow-wrap: anywhere; }
  /* The pixel border hides a select's own arrow, so the AI dropdowns get one. */
  .ai-select { position: relative; display: block; min-width: 0; flex: 1 1 auto; }
  .ai-select[hidden] { display: none; }
  .ai-select select { width: 100%; min-width: 0; padding-right: 28px; -webkit-appearance: none; appearance: none; }
  .ai-select::after { content: '▾'; position: absolute; right: 10px; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--dim); }
  [data-section="ai"] .setting-row.wide .field-with-value { display: flex; gap: 8px; align-items: center; min-width: 0; }
  [data-section="ai"] .setting-row.wide .field-with-value input { flex: 1 1 auto; min-width: 0; }
  .ai-look { display: flex; gap: 8px; align-items: center; margin: 0 0 6px; }
  .ai-prov { border: 2px solid var(--line); margin: 0 0 6px; padding: 0 10px; }
  .ai-prov[open] { padding-bottom: 10px; }
  .ai-prov > summary { cursor: pointer; padding: 8px 0; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .ai-prov-name { font-weight: 600; }
  .ai-state { color: var(--dim); font-size: 13px; }
  .ai-state.ready { color: var(--text); }
  .ai-test-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  #ai-scan-pick { min-width: 0; }
  .reminder-from { color: var(--dim); }
  .ai-why { margin: 0 0 14px; font-size: 13px; line-height: 1.45; color: var(--dim); }
  .ai-why summary { cursor: pointer; color: var(--text); font-weight: 600; }
  .ai-why p { margin: 8px 0 0; }
  .ai-why ul { margin: 6px 0 0; padding-left: 20px; }
  p.field-hint { margin: 0 0 10px; }
  .setting-row.stacked .field-hint { grid-column: 1; margin-top: 4px; }
  .setting-row .class-link input.class-link-name { width: 100%; min-width: 0; box-sizing: border-box; }
  .link-summary { color: var(--text); overflow-wrap: anywhere; }
  .class-link-member:disabled + .label-text { color: var(--dim); opacity: .6; }
  /* The Calendar section: one month, what the marks mean, Read PDF. */
  .calendar-buttons { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 10px; }
  .calendar-error { color: var(--hot); margin: 6px 0 0; }
  .calendar-source { margin: 8px 0 0; overflow-wrap: anywhere; }
  .calendar-nav { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .calendar-nav .mini-btn { min-width: 32px; }
  .calendar-month-title { font-weight: 600; text-transform: capitalize; }
  .calendar-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
  .calendar-weekday { font-size: 11px; color: var(--dim); text-align: center; }
  .calendar-day {
    font: inherit; font-size: 13px; padding: 5px 0; border: 2px solid transparent; border-radius: 4px;
    background: none; color: var(--text); cursor: pointer;
  }
  .calendar-day:hover { border-color: var(--ink); }
  .calendar-day.day-today { font-weight: 700; text-decoration: underline; }
  .day-noSchool { background: var(--hot); color: var(--card); }
  .day-minimumDay { background: ${PIXEL_THEME.light.amber}; color: #101018; }
  .day-special { background: ${SPECIAL_DAY_COLOR}; color: #fff; }
  .calendar-day.day-changed, .calendar-swatch.day-changed { border-color: var(--new); }
  .calendar-key { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; color: var(--dim); margin: 8px 0 4px; }
  .calendar-key-item { display: inline-flex; align-items: center; gap: 4px; }
  .calendar-swatch { width: 12px; height: 12px; border-radius: 3px; border: 2px solid var(--line); display: inline-block; box-sizing: border-box; }
  .calendar-marks { margin-top: 4px; }
  .calendar-meaning { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto auto auto; gap: 8px; align-items: center; font-size: 13px; margin-bottom: 6px; }
  .calendar-symbol { font-size: 16px; text-align: center; font-weight: 700; }
  .calendar-legend { overflow-wrap: anywhere; }
  .calendar-legend.dim { color: var(--dim); font-style: italic; }
  .calendar-warnings { margin: 4px 0 0; }
  .calendar-feed-meaning { grid-template-columns: minmax(0, 1fr) auto auto auto; }
  /* Narrow: the two choices go under the name, side by side. */
  @media (max-width: 560px) {
    .calendar-meaning { grid-template-columns: 22px minmax(0, 1fr) auto; }
    .calendar-feed-meaning { grid-template-columns: minmax(0, 1fr) auto; }
    .calendar-meaning select { grid-column: span 1; }
  }
  .calendar-feed-meanings { margin: 4px 0 12px; }
  #calendar-settings-view { margin-bottom: 12px; }
  .calendar-ics-url { flex: 1 1 220px; min-width: 0; }
  .calendar-day { position: relative; }
  .calendar-day-type { position: absolute; top: 1px; left: calc(50% + 9px); font-size: 9px; line-height: 1.2; color: var(--dim); }
  .day-noSchool .calendar-day-type, .day-minimumDay .calendar-day-type, .day-special .calendar-day-type { color: inherit; opacity: .75; }
  .calendar-day.day-flipped .calendar-day-type { color: var(--new); font-weight: 700; opacity: 1; }
  .grades-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .grade-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 6px 0; border-top: 1px solid var(--line); font-size: 14px; }
  .grade-row:first-child { border-top: 0; }
  .grade-period { color: var(--dim); font-size: 12px; text-align: right; }
  .grade-class { min-width: 0; overflow-wrap: anywhere; }
  .grade-mark { white-space: nowrap; }
  .grade-guessed { cursor: help; }
  body.grade-guess-off .grade-guessed { display: none; }
  body.grade-colors-on .grade-mark b[data-grade="A"] { color: var(--grade-a); }
  body.grade-colors-on .grade-mark b[data-grade="B"] { color: var(--grade-b); }
  body.grade-colors-on .grade-mark b[data-grade="C"] { color: var(--grade-c); }
  body.grade-colors-on .grade-mark b[data-grade="D"] { color: var(--grade-d); }
  body.grade-colors-on .grade-mark b[data-grade="F"] { color: var(--grade-f); }
  .grade-colors { display: flex; gap: 10px; flex-wrap: wrap; }
  .grade-color { display: inline-flex; align-items: center; gap: 4px; }
  .grade-color input[type="color"] { width: 32px; height: 24px; padding: 0; border: 2px solid var(--ink); border-radius: 5px; background: none; cursor: pointer; }
  .grade-percent { color: var(--dim); }
  .grade-trend { font-size: 11px; margin-left: 4px; }
  .grade-trend.grade-down { color: var(--hot); }
  .grade-trend.grade-up { color: var(--new); }
  .gc-history { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: -2px 0 8px; }
  .gc-history-frame { display: inline-block; border-width: 2px; padding: 6px 8px; line-height: 0; max-width: 100%; }
  .gc-history-chart { max-width: 100%; height: auto; color: var(--text); }
  .gc-history-chart path { fill: none; stroke: currentColor; stroke-width: 1.5; }
  .gc-history-chart rect { fill: currentColor; shape-rendering: crispEdges; }
  /* The hover readout (showGradeTip): instant, no browser tooltip delay. The
     dot it's about is drawn in the theme blue. */
  .gc-history-frame { position: relative; }
  .gc-history-chart { cursor: crosshair; }
  .gc-history-chart rect.gc-tip-on { fill: var(--new); }
  .gc-tip {
    position: absolute; transform: translate(-50%, calc(-100% - 10px)); z-index: 5; white-space: nowrap; pointer-events: none;
    line-height: 1.3; font-size: 12px; font-weight: 600; padding: 3px 7px; background: var(--card); color: var(--text); border: 2px solid var(--new);
  }
  .gc-tip[hidden] { display: none; }
  .gc-history-note { margin: -2px 0 8px; }
  .grade-source { color: var(--dim); font-size: 11px; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; margin-left: 4px; white-space: nowrap; }
  .grades-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .grades-buttons { display: flex; gap: 6px; }
  .grades-center { position: fixed; inset: var(--nav-h) 0 0 var(--nav-w); z-index: 60; background: var(--bg); color: var(--text); overflow: auto; padding: 16px; box-sizing: border-box; }
  .grades-center[hidden] { display: none; }
  /* The PDF workspace: its page fills the window, in a frame of its own (46-workspace.js). */
  .workspace-panel { position: fixed; inset: var(--nav-h) 0 0 var(--nav-w); z-index: 61; background: var(--bg); }
  .workspace-panel[hidden] { display: none; }
  .workspace-panel iframe { width: 100%; height: 100%; border: 0; display: block; }
  .gc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; max-width: 1200px; margin: 0 auto 12px; }
  .gc-head h2 { margin: 0; }
  .gc-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 380px); gap: 16px; max-width: 1200px; margin: 0 auto; align-items: start; }
  /* The cards, chat bubbles, fields and tags take the app's pixel frames
     (pixelCornerCss): only spacing is set here. */
  .gc-class { margin-bottom: 14px; padding: 2px 14px 6px; }
  .gc-class > summary { display: grid; grid-template-columns: 10px 20px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 10px 0; cursor: pointer; list-style: none; }
  .gc-class > summary::-webkit-details-marker { display: none; }
  /* The same stepped arrow as the other fold-outs, in the spot left of the period. */
  .gc-class > summary::before {
    content: ''; align-self: center; justify-self: center; width: 6px; height: 10px; background: var(--dim);
    clip-path: polygon(0 0, 2px 0, 2px 2px, 4px 2px, 4px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 8px, 2px 8px, 2px 10px, 0 10px);
  }
  .gc-class[open] > summary::before {
    width: 10px; height: 6px;
    clip-path: polygon(0 0, 10px 0, 10px 2px, 8px 2px, 8px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 4px, 2px 4px, 2px 2px, 0 2px);
  }
  .gc-class-name { min-width: 0; overflow-wrap: anywhere; font-weight: 600; }
  /* The graph in a folded class's summary: under the name, the full width.
     Clicking the graph itself doesn't fold (its frame cancels the click),
     so hovering or tapping it for the readout leaves the class as it was. */
  .gc-class > summary > .gc-history, .gc-class > summary > .gc-history-note { grid-column: 2 / -1; margin: 4px 0 0; cursor: default; }
  /* Settings → Grades → Big graphs off: a folded class's graph shrinks to a
     small one beside its grade, without the words under it; opening the
     class brings the full one back. */
  body.gc-small-graphs .gc-class:not([open]) > summary { grid-template-columns: 10px 20px minmax(0, 1fr) auto auto; }
  body.gc-small-graphs .gc-class:not([open]) > summary > .gc-history { grid-column: 4; grid-row: 1; margin: 0; align-self: center; }
  body.gc-small-graphs .gc-class:not([open]) > summary > .grade-mark { grid-column: 5; grid-row: 1; }
  body.gc-small-graphs .gc-class:not([open]) > summary > .gc-history > .hint, body.gc-small-graphs .gc-class:not([open]) > summary > .gc-history-note { display: none; }
  body.gc-small-graphs .gc-class:not([open]) .gc-history-frame { border: 0; padding: 0; }
  body.gc-small-graphs .gc-class:not([open]) .gc-history-chart { width: 90px; height: auto; }
  /* Settings → Grades → Hide the AI chat: the classes take the whole width. */
  body.gc-no-ai .gc-body { grid-template-columns: minmax(0, 1fr); }
  /* "F students are inventors" (inventorDesk): a desk the Chromebook and
     the lead are dragged around on; the status line shows the part for
     the desk's state (smoking, done), and nothing before: no instructions,
     it's for the F students to figure out. */
  .gc-invent { margin-bottom: 14px; padding: 2px 14px 10px; }
  .gc-invent h3 { margin: 10px 0 6px; font-size: 15px; }
  body.grade-guess-off .gc-invent[data-guessed-only] { display: none; }
  .gc-invent-box { margin: 0 0 10px; padding: 10px 12px; border: 2px solid var(--line); background: var(--bg2); font-size: 13px; }
  .gc-invent-quote { margin: 0; font-style: italic; }
  .gc-invent-by { margin: 4px 0 8px; color: var(--dim); }
  .gc-desk { position: relative; height: 220px; overflow: hidden; border: 2px dashed var(--line); background: var(--bg2); }
  .gc-drag { position: absolute; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; line-height: 0; }
  .gc-drag.gc-held { cursor: grabbing; z-index: 3; }
  .gc-drag svg { display: block; image-rendering: pixelated; }
  .gc-lead { padding: 8px; margin: -8px; z-index: 2; }
  .gc-invent.gc-smoking .gc-drag, .gc-invent.gc-done .gc-drag { cursor: default; }
  .gc-invent-status > span { display: none; }
  .gc-invent.gc-smoking .gc-invent-smoking, .gc-invent.gc-done .gc-invent-done { display: inline; }
  .gc-invent-warn { margin: 0; padding-top: 8px; border-top: 1px dashed var(--line); color: var(--dim); font-size: 12px; }
  .gc-cb-screen { transition: fill 4s; }
  .gc-cb-text { transition: fill 4s; }
  .gc-invent.gc-hot .gc-cb-screen { fill: #d6504f; }
  .gc-invent.gc-hot .gc-cb-text { fill: #fff; }
  .gc-invent.gc-hot .gc-cb { animation: gc-shake .12s steps(2) infinite; }
  @keyframes gc-shake { 0% { transform: translate(-2px, 0); } 100% { transform: translate(2px, -2px); } }
  .gc-invent.gc-done .gc-cb-art { filter: grayscale(1) brightness(.35); }
  .gc-invent.gc-done .gc-lead { display: none; }
  .gc-puff, .gc-spark { position: absolute; width: 8px; height: 8px; pointer-events: none; z-index: 4; }
  .gc-puff { background: #9a9ea6; opacity: .85; animation: gc-puff 2.2s steps(11) forwards; }
  @keyframes gc-puff { to { transform: translate(var(--dx), -110px) scale(2.5); opacity: 0; } }
  .gc-spark { animation: gc-spark .9s steps(9) forwards; }
  @keyframes gc-spark { to { transform: translate(var(--dx), var(--dy)); opacity: 0; } }
  .gc-flash { position: absolute; inset: 0; background: #fff3b0; z-index: 5; pointer-events: none; animation: gc-flash .5s steps(5) forwards; }
  @keyframes gc-flash { to { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .gc-invent.gc-hot .gc-cb { animation: none; } .gc-flash { display: none; } }
  .gc-totals { margin: 0 0 8px; }
  .gc-estimate { margin: -4px 0 4px; }
  .gc-estimate.gc-off { color: var(--hot); }
  .gc-report { margin: -4px 0 4px; }
  .gc-weights { margin: 0 0 10px; font-size: 13px; }
  .gc-weights > summary { cursor: pointer; color: var(--dim); }
  .gc-past { margin-top: 22px; }
  .gc-past-term > summary { margin-bottom: 10px; font-weight: 600; }
  .link-move { margin: 0 0 12px; }
  .link-move-text { display: block; margin-bottom: 8px; }
  .gc-also { margin: 10px 0 0; font-size: 13px; }
  .gc-also > summary { cursor: pointer; color: var(--dim); margin-bottom: 6px; }
  .gc-weight-rows { display: grid; gap: 4px; margin: 6px 0; max-width: 420px; }
  .gc-weight-row { display: grid; grid-template-columns: minmax(0, 1fr) 72px auto; gap: 6px; align-items: center; }
  .gc-weight-row span { overflow-wrap: anywhere; }
  /* No browser spinner arrows: they're the one smooth thing in a pixel field. */
  .gc-weight-row input { -moz-appearance: textfield; appearance: textfield; }
  .gc-weight-row input::-webkit-inner-spin-button, .gc-weight-row input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .gc-weight-row input { width: 100%; box-sizing: border-box; font: inherit; padding: 4px 8px; color: var(--text); text-align: right; }
  .gc-categories { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--dim); }
  .gc-cat { color: var(--dim); font-size: 11px; margin-top: 1px; }
  .grade-estimate { font-style: italic; }
  .gc-table-wrap { overflow-x: auto; margin-bottom: 10px; }
  .gc-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .gc-table th { text-align: left; color: var(--dim); font-weight: 500; padding: 4px 6px; border-bottom: 1px solid var(--line); }
  .gc-table td { padding: 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .gc-date { white-space: nowrap; color: var(--dim); }
  .gc-table th.gc-score, .gc-table th.gc-pct, .gc-score, .gc-pct { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; }
  .gc-dim { color: var(--dim); }
  .gc-missing td { color: var(--hot); }
  .gc-flag { font-size: 11px; padding: 0 6px; white-space: nowrap; color: var(--dim); }
  .gc-missing .gc-flag { color: var(--hot); }
  .gc-late { color: var(--dim); }
  .gc-comment { color: var(--dim); font-size: 12px; margin-top: 2px; overflow-wrap: anywhere; }
  /* The class's low/mean/high: square ends and a square dot, no curves. */
  .gc-stats { margin-top: 6px; max-width: 260px; }
  .gc-stats-line { position: relative; height: 10px; margin: 0 4px; border-left: 2px solid var(--dim); border-right: 2px solid var(--dim); }
  .gc-stats-line::before { content: ''; position: absolute; left: 0; right: 0; top: 4px; height: 2px; background: var(--dim); }
  .gc-stats-mean { position: absolute; top: 0; width: 2px; height: 10px; margin-left: -1px; background: var(--dim); }
  .gc-stats-box { position: absolute; top: 1px; height: 8px; box-sizing: border-box; border: 2px solid var(--dim); background: var(--card); }
  .gc-stats-median { position: absolute; top: 1px; width: 2px; height: 8px; margin-left: -1px; background: var(--text); }
  .gc-stats-you { position: absolute; top: 1px; width: 8px; height: 8px; margin-left: -4px; background: var(--tip); }
  .gc-stats-text { color: var(--dim); font-size: 11px; margin-top: 2px; }
  .gg { margin-top: 6px; }
  .gg-tag { color: var(--dim); font-size: 11px; }
  .gg-panel { margin-top: 6px; padding: 8px; border: 2px solid var(--dim); background: var(--card); max-width: 420px; }
  .gg-panel p { margin: 0 0 6px; }
  .gg-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
  .gg-row .gg-n { width: 5em; }
  .gg-row .gg-ai { flex: 1 1 12em; min-width: 0; }
  .gg-log { margin: 0; padding-left: 1.4em; font-size: 12px; }
  .gg-log:empty { display: none; }
  .gg-result { font-weight: bold; }
  .gg-q { font-weight: bold; }
  .gg-past { color: var(--dim); font-size: 11px; margin-top: 4px; }
  .gg-friend-open { margin-top: 4px; }
  /* Someone else's round: everything but the cover is hidden, not only
     covered, so Find and a screen reader can't reach the grade either. */
  .gg-cover { position: fixed; inset: 0; z-index: 1100; background: var(--bg); color: var(--text); overflow: auto; padding: 16px; box-sizing: border-box; }
  .gg-cover[hidden] { display: none; }
  body.gg-covered { visibility: hidden; }
  body.gg-covered .gg-cover { visibility: visible; }
  .gg-round { max-width: 440px; margin: 0 auto; }
  .gg-round-work { font-weight: bold; }
  .gg-round .gg-owner { font-weight: normal; }
  .gg-panel .gg-note { color: var(--dim); font-size: 11px; margin: 4px 0 0; }
  .gc-ai { position: sticky; top: 0; padding: 14px; display: flex; flex-direction: column; gap: 10px; max-height: calc(100vh - 100px); box-sizing: border-box; }
  body.gc-no-ai .gc-ai { display: none; }
  .gc-ai h2 { margin: 0; }
  .gc-ai .gc-ai-who { margin: -6px 0 0; }
  #gc-question { font: inherit; color: var(--text); padding: 8px 10px; resize: vertical; box-sizing: border-box; width: 100%; }
  .gc-chat { flex: 1 1 auto; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; min-height: 120px; }
  .gc-msg { padding: 8px 12px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; flex: none; }
  .gc-msg.user { align-self: flex-end; max-width: 90%; }
  .gc-msg.ai { align-self: stretch; }
  .gc-msg.pending { color: var(--dim); }
  .gc-thought { margin-bottom: 6px; color: var(--dim); font-size: 13px; }
  .gc-thought { display: block; }
  .gc-thought summary { cursor: pointer; white-space: normal; }
  .gc-said { display: block; }
  .gc-msg.pending .gc-said { color: var(--dim); }
  .gc-thought > div { margin-top: 4px; padding-left: 8px; border-left: 2px solid var(--line); max-height: 240px; overflow-y: auto; }
  #gc-question { width: 100%; box-sizing: border-box; resize: vertical; font: inherit; font-size: 13px; padding: 6px 8px; border-radius: 7px; border: 2px solid var(--ink); background: var(--bg); color: var(--text); }
  #gc-question:disabled { opacity: .6; }
  .gc-ai-buttons { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .gc-agree p { margin: 0 0 6px; }
  #gc-pick { margin-top: -4px; }
${require('./72-final-calculator.js').CSS}${require('./51-model-picker.js').CSS}${trends.CSS}  @media (max-width: 760px) { .gc-body { grid-template-columns: minmax(0, 1fr); } .gc-ai { position: static; max-height: none; } }
  .grades-hidden .grade-mark > * { display: none; }
  .grades-hidden .grade-mark::after { content: '•••'; color: var(--dim); letter-spacing: 2px; }
  .schedule-line { display: flex; flex-direction: column; gap: 2px; font-size: 13px; margin: 0 0 10px; }
  .schedule-day.flipped b { color: var(--new); }
  .schedule-classes, .schedule-flips, .schedule-bells { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .schedule-class { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto auto; gap: 6px; align-items: center; align-self: stretch; }
  .schedule-class .schedule-period, .schedule-class .schedule-class-name { width: 100%; box-sizing: border-box; min-width: 0; }
  .schedule-class select { min-width: 0; }
  .schedule-bell { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; gap: 6px; align-items: center; align-self: stretch; font-size: 13px; }
  .schedule-bell-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .schedule-bell input { width: auto; color-scheme: light dark; }
  .schedule-bell-ai { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; align-self: stretch; }
  .schedule-bell-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
  .schedule-bell-tab[aria-pressed="true"] { outline: 2px solid var(--text); font-weight: 600; }
  .schedule-bell-rows { display: flex; flex-direction: column; gap: 6px; align-self: stretch; }
  .schedule-bell-extra { grid-template-columns: minmax(0, 1fr) auto auto auto auto; }
  .schedule-bell-extra .schedule-bell-name { display: flex; gap: 6px; min-width: 0; }
  #schedule-settings .schedule-bell-extra .schedule-bell-kind { width: auto; flex: none; }
  #schedule-settings .schedule-bell-extra-name { width: auto; min-width: 5em; flex: 1; }
  .schedule-bell-weekdays { display: flex; flex-wrap: wrap; gap: 6px; }
  .schedule-bell-weekday[aria-pressed="true"] { outline: 2px solid var(--text); font-weight: 600; }
  #schedule-settings .schedule-bell-day-add select { width: auto; }
  .schedule-bell-days { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .schedule-bell-day { display: flex; gap: 8px; align-items: center; font-size: 13px; }
  .schedule-flip, .schedule-flip-add, .schedule-bell-day-add { display: flex; gap: 8px; align-items: center; font-size: 13px; }
  .schedule-flip-add input, .schedule-bell-day-add input { width: auto; color-scheme: light dark; }
  .schedule-banner { display: flex; flex-direction: column; gap: 4px; }
  .schedule-banner[hidden] { display: none; }
  .schedule-heads-up { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .calendar-day.has-events { position: relative; }
  .calendar-day.has-events::after {
    content: ''; position: absolute; left: 50%; bottom: 2px; width: 4px; height: 4px; margin-left: -2px;
    border-radius: 2px; background: var(--new);
  }
  .calendar-events { list-style: none; margin: 4px 0 0; padding: 0; font-size: 13px; display: flex; flex-direction: column; gap: 3px; }
  .calendar-events li { padding: 0 2px; margin: -1px -4px; border: 2px solid transparent; }
  .calendar-events li.active { background: var(--line); font-weight: 600; }
  .calendar-day.event-hover { border-color: var(--new); }
  .calendar-pages { margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
  .calendar-pages-title { font-size: 13px; color: var(--dim); margin-bottom: 4px; }
  .calendar-page { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; align-items: baseline; font-size: 13px; margin-bottom: 4px; cursor: pointer; }
  .calendar-page-name { overflow-wrap: anywhere; }
  .calendar-page-range { grid-column: 2; color: var(--dim); font-size: 12px; }
  .item.overdue-item { border-left: 3px solid var(--hot); }
  .overdue-since { color: var(--hot); }
  /* The "hide" button is deliberately unobtrusive: so it isn't hit by
     accident. Appears when hovering over the card. */
  .quiet.quiet-faint { opacity: .25; }
  .row:hover .quiet.quiet-faint { opacity: 1; }
  /* Assignment links. "Link here" only while another card is picking one,
     and then the card's other buttons step aside. */
  .card-wrap { flex: 1; min-width: 0; position: relative; display: flex; }
  .card-wrap > .item { flex: 1; min-width: 0; }
  /* A card with its instructions folded under it (instructionsBlock). */
  .card-wrap > .item-stack { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .item-stack > .item { margin-bottom: 0; }
  .instructions { border: 2px solid var(--ink); border-top: 0; background: var(--card); padding: 3px 10px; font-size: 13px; margin: 0 14px 0 10px; }
  .instructions summary { cursor: pointer; color: var(--dim); width: max-content; }
  .instructions summary:hover { color: var(--new); }
  .instructions-text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow-y: auto; padding: 4px 0 6px; }
  .instructions-text a { color: var(--new); }
  .row.gone .instructions { opacity: .55; border-style: dashed; }
  /* "Looks like the same work as …": small print under the card. */
  .link-suggestion { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; padding: 5px 10px 0; font-size: 13px; color: var(--dim); }
  .link-suggestion[hidden] { display: none; }
  .link-suggestion-text { overflow-wrap: anywhere; min-width: 0; }
  .link-suggestion button { font: inherit; color: var(--dim); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .link-suggestion button:hover { color: var(--new); }
  .link-suggestion button:disabled { cursor: progress; opacity: .6; }
  body.linking .link-suggestion { display: none; }
  /* A card's buttons, full size in their usual place beside the card, but
     only while the card is hovered (or focused); always on a touch screen.
     They slide out from the card's edge and fade in: a grid column going
     from 0fr to 1fr animates to exactly the buttons' own width, which
     display: none (or a guessed max-width) can't. The padding keeps the
     buttons' pixel shadow from being clipped. */
  .card-actions {
    display: grid; grid-template-columns: 0fr; margin-left: 0; opacity: 0;
    transition: grid-template-columns .18s ease, margin-left .18s ease, opacity .18s ease;
  }
  .card-actions-inner { display: flex; gap: 8px; min-width: 0; overflow: hidden; padding: 0 4px 4px 0; margin: 0 -4px -4px 0; }
  .row:hover .card-actions, .post-row:hover .card-actions, .card-wrap:focus-within .card-actions { grid-template-columns: 1fr; margin-left: 8px; opacity: 1; }
  @media (hover: none) { .card-actions { grid-template-columns: 1fr; margin-left: 8px; opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .card-actions { transition: none; } }
  .quiet.link-here { display: none; cursor: pointer; font: inherit; font-size: 13px; }
  body.linking .row.link-target .quiet.link-here { display: flex; }
  body.linking .row .quiet:not(.link-here) { display: none; }
  body.linking .row:not(.link-target):not(.link-source) { opacity: .35; }
  body.linking .row.link-source .item { outline: 2px dashed var(--new); outline-offset: 2px; }
  .link-bar { position: sticky; top: 8px; z-index: 5; justify-content: space-between; }
  .link-bar[hidden] { display: none; }
  /* Removed by the teacher: visible that the entry exists, but it's no
     longer about actual work. */
  .row.gone .item { opacity: .55; border-style: dashed; }
  .removed-badge {
    background: var(--line); color: var(--dim); border-radius: 6px;
    padding: 0 6px; font-size: 12px;
  }
  .lock-badge, .class-next-badge {
    background: var(--line); color: var(--dim); border-radius: 6px;
    padding: 0 6px; font-size: 12px;
  }
  .class-next-badge { color: var(--text); }
  .row.hidden-row { display: none; }
  .row.hidden-row.shown { display: flex; opacity: .5; }
  .show-hidden-btn {
    background: none; border: 2px solid var(--ink); border-radius: 8px;
    color: var(--dim); font: inherit; font-size: 13px; padding: 6px 12px;
    cursor: pointer; margin-top: 4px;
  }
  .show-hidden-btn:hover { color: var(--text); border-color: var(--dim); }
  .reminder-toggle-btn {
    background: none; border: 2px solid var(--ink); border-radius: 8px;
    color: var(--dim); font: inherit; font-size: 13px; padding: 6px 12px;
    cursor: pointer; margin-top: 4px; margin-right: 8px;
  }
  .reminder-toggle-btn:hover { color: var(--text); border-color: var(--dim); }
  .reminder-add {
    display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
    margin-bottom: 4px;
  }
  .reminder-add input[type="text"] {
    font: inherit; font-size: 13px; padding: 6px 8px; border-radius: 7px;
    border: 2px solid var(--ink); background: var(--bg); color: var(--text);
  }
  .reminder-add input#reminder-title { flex: 1 1 180px; min-width: 120px; }
  .reminder-add input#reminder-class { flex: 1 1 120px; min-width: 90px; }
  .reminder-due-field { display: inline-flex; align-items: center; gap: 4px; }
  .reminder-add input[type="datetime-local"] {
    font: inherit; font-size: 13px; padding: 5px 6px; border-radius: 7px;
    border: 2px solid var(--ink); background: var(--bg); color: var(--text);
  }
  .reminder-add button {
    background: none; border: 2px solid var(--ink); border-radius: 8px;
    color: var(--dim); font: inherit; font-size: 13px; padding: 6px 12px;
    cursor: pointer;
  }
  .reminder-add button:hover { color: var(--text); border-color: var(--dim); }
  #reminders-result { color: var(--dim); font-size: 12px; flex-basis: 100%; }
  footer { color: var(--dim); font-size: 12px; margin-top: 32px; }

  /* ── 8-bit skin: what can't be done by editing an existing rule ──
     The 2px ink borders were applied in place above; this block adds the
     pieces that have no rule of their own yet. Kept together (and last)
     so the whole look can be tuned or backed out in one place.
     Selectors deliberately match the originals they sit on top of —
     same specificity, later in the file — rather than reaching for
     !important. */

  /* Small labels get the outline too. .badge's text was a hard-coded
     white — right on the light theme's blue, unreadable on the dark
     theme's cyan — so it takes the card colour instead. */
  .count, .plat, .badge, .removed-badge, .check-row .count-badge {
    border: 2px solid var(--ink);
  }
  .badge { color: var(--card); }

  /* Checkboxes: drawn boxes (their stepped frame and filled-when-on look
     come from the generated sprite rules at the end of this block) — not
     a native tick mark. The toggle has its own rule below. */
  input[type="checkbox"]:not(.toggle) {
    appearance: none; -webkit-appearance: none;
    width: 14px; height: 14px; border: 2px solid var(--ink);
    cursor: pointer; flex: 0 0 auto;
  }

  /* Toggle switch: a round pixel track and a round pixel knob (sprites
     and knob shapes from pixelToggleTrack/toggleKnobCss). Held down, the
     knob squeezes; let go, it's gone from one end and on the other at
     once, smeared toward the middle for a few frames before it snaps
     round (tg-press and tg-land0..2, set by the script: pressToggle /
     landToggle). The track's colour swaps the moment it lands. */
  input[type="checkbox"].toggle {
    width: 40px; height: 22px; border: 0; border-radius: 0; transition: none;
    background-color: transparent; background-repeat: no-repeat; background-size: 40px 22px;
  }
  input[type="checkbox"].toggle::before {
    border-radius: 0; background: var(--ink); box-shadow: none;
    transition: none; transform: none;
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%;
    -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
  }
  input[type="checkbox"].toggle:checked::before { transform: none; background: var(--card); }

  /* The class picker's disclosure arrow: the browser's own triangle is a
     smooth vector, so it's swapped for a stepped one — a right-pointing
     staircase of 2px cells that turns into a down-pointing one when the
     list is open. Drawn with clip-path (no border or shadow on it to
     lose) in the text colour, so it dims and brightens with the label. */
  .class-picker summary, .gc-weights > summary, .gc-thought > summary, .gc-past-term > summary, .gc-also > summary { list-style: none; display: flex; align-items: center; gap: 8px; }
  .class-picker summary::-webkit-details-marker, .gc-weights > summary::-webkit-details-marker, .gc-thought > summary::-webkit-details-marker, .gc-past-term > summary::-webkit-details-marker, .gc-also > summary::-webkit-details-marker { display: none; }
  .class-picker summary::before, .gc-weights > summary::before, .gc-thought > summary::before, .gc-past-term > summary::before, .gc-also > summary::before {
    content: ''; flex: none; width: 6px; height: 10px; background: currentColor;
    clip-path: polygon(0 0, 2px 0, 2px 2px, 4px 2px, 4px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 8px, 2px 8px, 2px 10px, 0 10px);
  }
  .class-picker[open] summary::before, .gc-weights[open] > summary::before, .gc-thought[open] > summary::before, .gc-past-term[open] > summary::before, .gc-also[open] > summary::before {
    width: 10px; height: 6px;
    clip-path: polygon(0 0, 10px 0, 10px 2px, 8px 2px, 8px 4px, 6px 4px, 6px 6px,
      4px 6px, 4px 4px, 2px 4px, 2px 2px, 0 2px);
  }

  /* The slider: a square track that fills with the accent colour up to
     the thumb, and a framed block for a thumb. WebKit can't colour the
     travelled part of a native slider, so the fill is a gradient driven
     by --pct (0 to 1), which syncSliderFill() in the page script keeps
     current. Thumb travel is 14px narrower than the track, hence the
     7px-and-14px arithmetic: it puts the edge of the fill under the
     thumb's centre. box-sizing is set by hand because the page-wide
     border-box rule doesn't reach these pseudo-elements. The frames
     (border-image) are in the generated block at the end. */
  .field-with-value input[type="range"] {
    -webkit-appearance: none; appearance: none; background: transparent;
    height: 22px; margin: 0; cursor: pointer;
  }
  .field-with-value input[type="range"]::-webkit-slider-runnable-track {
    box-sizing: border-box; height: 12px; border: 2px solid var(--ink);
    background-clip: padding-box;
    background-image: linear-gradient(to right,
      var(--new) calc(7px + (100% - 14px) * var(--pct, 0)), var(--card) 0);
  }
  .field-with-value input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none; box-sizing: border-box;
    width: 14px; height: 22px; margin-top: -7px; border: 2px solid var(--ink);
  }

  /* Selected settings section reads like a highlighted DOS menu row. */

  /* Chunky scrollbars to match. */
  ::-webkit-scrollbar { width: 14px; height: 14px; }
  ::-webkit-scrollbar-track { background: var(--bg2); border-left: 2px solid var(--ink); }
  ::-webkit-scrollbar-thumb { background: var(--card); border: 2px solid var(--ink); }
  ::-webkit-scrollbar-thumb:hover { background: var(--new); }

  ${pixelCornerCss()}
</style>
</head>
<body${gradeLook(readSettings())}>
<div class="connection-bar" id="connection-bar" role="status" aria-live="polite" hidden><span class="connection-picture" aria-hidden="true"><span class="pixel-icon icon-display"></span><span class="pixel-icon connection-line"></span><span class="pixel-icon icon-server"></span></span><span class="connection-text" id="connection-text"></span><span class="pixel-spinner" aria-hidden="true"></span></div>
<div class="acting-bar" id="acting-bar" aria-hidden="true"></div>
${repairDialogShell()}
<div id="photo-viewer" hidden onclick="if (event.target === this) closePhoto()">
  <img alt="">
  <div class="photo-bar"><a id="photo-viewer-link" href="#" target="_blank" rel="noopener">${escapeHtml(t('photoOpenInDrive'))}</a><button type="button" onclick="closePhoto()">${escapeHtml(t('photoClose'))}</button></div>
</div>
@@DASH_NAV@@
${livePiece('statusPanel', pieces.statusPanel)}
<div class="dash-edit-bar">
  <button type="button" class="dash-edit" id="dash-edit" onclick="toggleDashEdit()" aria-pressed="false" title="${escapeHtml(t('dashEditHint'))}" data-edit="${escapeHtml(t('dashEdit'))}" data-done="${escapeHtml(t('dashEditDone'))}"><span class="pixel-icon icon-edit" aria-hidden="true"></span><span class="dash-edit-label">${escapeHtml(t('dashEdit'))}</span></button>
</div>
<main>
${settingsPanel()}
@@DASH_PROGRESS@@
${livePiece('bannersTop', pieces.bannersTop)}
  <div class="warn link-bar" id="link-bar" hidden>
    <span><span id="link-bar-text"></span> <b id="link-bar-title"></b><span id="link-bar-hint"></span></span>
    <button type="button" class="mini-btn" onclick="cancelLink()">${escapeHtml(t('linkCancel'))}</button>
  </div>
${livePiece('bannersBelow', pieces.bannersBelow)}
${gradesCenter}
  <div class="workspace-panel" id="workspace-panel" hidden><iframe id="workspace-frame" title="${escapeHtml(t('wsTitle'))}"></iframe></div>
  <div class="columns">
  <div>
${dashCard('filters')}
<div id="dash-empty">${liveData(emptyBanner)}</div>
${dashCard('reminders')}
${SKELETONS.cards}
${assignmentSections(view, now)}
  </div>
  <div>
${dashCard('grades')}
${dashCard('calendar')}
${dashCard('announcements')}
${dashCard('transcripts')}
  </div>
  </div>
  <footer>${escapeHtml(t(readSettings().aiProvider && readSettings().aiProvider !== 'none' ? 'footerNoteAi' : 'footerNote'))}</footer>
</main>
@@DASH_VALUES@@
<script id="page-main">
// A BROKEN SCRIPT HAS TO SAY SO OUT LOUD.
//
// This page's buttons all depend on the script below. In a browser, a
// script that dies leaves an explanation in the console. In the native
// window there is no console, so the failure is completely silent: the
// buttons just quietly stop working, which is indistinguishable from
// them working and having nothing to do. That has now happened twice —
// once from a single escaped character, once from a page-reload race —
// and both times the search started at the wrong end because there was
// no error to see.
//
// So errors get pinned to the top of the page instead. Ugly on purpose:
// this should be impossible to miss and embarrassing to leave in place.
// Registered before everything else, so it also catches a syntax error
// in the script that follows it.
window.onerror = function (message, source, line, column) {
  try {
    var box = document.getElementById('script-error');
    if (!box) {
      box = document.createElement('div');
      box.id = 'script-error';
      box.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;' +
        'background:#7f1d1d;color:#fff;padding:10px 14px;font:13px monospace;' +
        'white-space:pre-wrap;';
      document.body.insertBefore(box, document.body.firstChild);
    }
    box.textContent += 'Script error: ' + message + '\\n  line ' + line +
      ':' + column + '\\n';
  } catch (e) { /* nothing left to report with */ }
  return false;
};

// WORDS — translations for the code that already runs inside the page.
//
// Pasting the translation directly into the code text isn't safe: an
// apostrophe in an English phrase ("don't") would break the string and
// kill the entire page script — exactly like it already happened once
// with a line break inside confirm(). JSON.stringify escapes everything
// itself, so it's safe regardless of language.
const WORDS = ${JSON.stringify({
  syncConnectHead: t('syncConnectHead'),
  syncNearby: t('syncNearby'),
  syncNoneNearby: t('syncNoneNearby'),
  syncAddress: t('syncAddress'),
  syncAddressHint: t('syncAddressHint'),
  syncCode: t('syncCode'),
  syncCodeHint: t('syncCodeHint'),
  syncConnect: t('syncConnect'),
  syncConnecting: t('syncConnecting'),
  syncFromOtherHead: t('syncFromOtherHead'),
  syncMakeCode: t('syncMakeCode'),
  syncWhichHead: t('syncWhichHead'),
  syncWhichHint: t('syncWhichHint'),
  syncThisComputer: t('syncThisComputer'),
  syncFactLastCheck: t('syncFactLastCheck'),
  syncFactNever: t('syncFactNever'),
  syncFactCounts: t('syncFactCounts'),
  syncNewer: t('syncNewer'),
  syncMakeMaster: t('syncMakeMaster'),
  syncDataSetAside: t('syncDataSetAside'),
  syncOtherAccount: t('syncOtherAccount'),
  syncContinueAnyway: t('syncContinueAnyway'),
  syncAsked: t('syncAsked'),
  syncDeclined: t('syncDeclined'),
  syncOfferHead: t('syncOfferHead'),
  syncOfferHint: t('syncOfferHint'),
  syncOfferYes: t('syncOfferYes'),
  syncOfferNo: t('syncOfferNo'),
  syncFollowingHead: t('syncFollowingHead'),
  syncLastCopy: t('syncLastCopy'),
  syncRemovedHint: t('syncRemovedHint'),
  syncOtherAccountHint: t('syncOtherAccountHint'),
  syncRemoteUrl: t('syncRemoteUrl'),
  syncRemoteHint: t('syncRemoteHint'),
  syncSave: t('syncSave'),
  syncSaved: t('syncSaved'),
  syncTesting: t('syncTesting'),
  syncRemoteWorks: t('syncRemoteWorks'),
  syncWhy_otherComputer: t('syncWhy_otherComputer'),
  syncWhy_remoteDown: t('syncWhy_remoteDown'),
  syncWhy_remoteUnreachable: t('syncWhy_remoteUnreachable'),
  syncStopHead: t('syncStopHead'),
  syncStopKeep: t('syncStopKeep'),
  syncNotify: t('syncNotify'),
  syncNotifyHint: t(process.platform === 'darwin' ? 'syncNotifyHintMac' : 'syncNotifyHintOther'),
  syncStopRestore: t('syncStopRestore'),
  syncStopConfirm: t('syncStopConfirm'),
  syncFollowersHead: t('syncFollowersHead'),
  syncMasterNote: t('syncMasterNote'),
  syncWhy_noCode: t('syncWhy_noCode'),
  syncWhy_wrongCode: t('syncWhy_wrongCode'),
  syncWhy_badAddress: t('syncWhy_badAddress'),
  syncWhy_unreachable: t('syncWhy_unreachable'),
  syncWhy_notClassDash: t('syncWhy_notClassDash'),
  syncWhy_wrongCert: t('syncWhy_wrongCert'),
  syncWhy_masterFollows: t('syncWhy_masterFollows'),
  syncWhy_tooMany: t('syncWhy_tooMany'),
  syncWhy_sameComputer: t('syncWhy_sameComputer'),
  syncWhy_alreadyFollowing: t('syncWhy_alreadyFollowing'),
  syncWhy_hasFollowers: t('syncWhy_hasFollowers'),
  syncWhy_needLan: t('syncWhy_needLan'),
  syncWhy_nothingPaired: t('syncWhy_nothingPaired'),
  syncCancel: t('settingsApiPairCancel'),
  clientsOne: t('clientsOne'),
  clientsMany: t('clientsMany'),
  clientsDetail: t('clientsDetail'),
  clientFollower: t('clientFollower'),
  clientProgram: t('clientProgram'),
  clientNone: t('clientNone'),
  clientUnknown: t('clientUnknown'),
  clientKindFollower: t('clientKindFollower'),
  clientKindBrowser: t('clientKindBrowser'),
  clientKindProgram: t('clientKindProgram'),
  clientSince: t('clientSince'),
  syncRoleMaster: t('syncRoleMaster'),
  syncRoleFollower: t('syncRoleFollower'),
  apiNoDevices: t('settingsApiNoDevices'),
  apiDevicePaired: t('settingsApiDevicePaired', '{when}'),
  apiDeviceUsed: t('settingsApiDeviceUsed', '{when}'),
  apiDeviceRemove: t('settingsApiDeviceRemove'),
  apiConfirmRemove: t('settingsApiConfirmRemove', '{name}'),
  apiPairNote: t('settingsApiPairNote', '{minutes}'),
  apiPairDone: t('settingsApiPairDone', '{name}'),
  apiPairExpired: t('settingsApiPairExpired'),
  apiPairWaiting: t('settingsApiPairWaiting', '{minutes}'),
  connLost: t('connLost'),
  connBack: t('connBack'),
  connOffline: t('connOffline'),
  expand: t('expand'),
  photosOff: t('photosOff'),
  photosPerClass: t('photosPerClass', '{n}'),
  collapse: t('collapse'),
  freshCheckHint: t('freshCheckHint'),
  checksPauseFailed: t('checksPauseFailed'),
  freshCheckLabel: t('freshCheckLabel'),
  stopLabel: t('stopLabel'),
  stopCheckHint: t('stopCheckHint'),
  hide: t('hide'),
  restore: t('restore'),
  muted: t('mutedBadge'),
  confirmRemove: t('confirmRemove'),
  confirmRemoveHint: t('confirmRemoveHint'),
  confirmDelete: t('confirmDelete'),
  confirmDeleteHint: t('confirmDeleteHint'),
  showHidden: t('showHidden'),
  reminderShowDone: t('reminderShowDone'),
  hideAgain: t('hideAgain'),
  showing: t('filterShowingCount'),
  checking: t('checking'),
  checkingLabel: t('checkingLabel'),
  refreshLabel: t('refreshLabel'),
  checkFailed: t('checkFailed'),
  pendingChecking: t('pendingFetchStarting'),
  browserOwnBrave: t('browserOwnBrave'),
  browserSystemChrome: t('browserSystemChrome'),
  progressChecking: t('progressChecking'),
  progressOf: t('settingsOf'),
  progressStarting: t('progressStarting'),
  progressFinishing: t('progressFinishing'),
  linkPick: t('linkPick'),
  linkSuggestionFailed: t('linkSuggestionFailed'),
  linkPickSameClass: t('linkPickSameClass'),
  linkNoTargets: t('linkNoTargets'),
  linkFailed: t('linkFailed'),
  classLinkNone: t('classLinkNone'),
  classLinkName: t('classLinkName'),
  signInOpening: t('signInOpening'),
  lookingAgain: t('signInsLooking'),
  calendarReading: t('calendarReading'),
  aiTest: t('aiTest'),
  aiTesting: t('aiTesting'),
  gradesCheckNow: t('gradesCheckNow'),
  gradesHide: t('gradesHide'),
  gcThinking: t('gcThinking'),
  ggNeedsNumber: t('ggNeedsNumber'),
  ggFailed: t('ggFailed'),
  ggDone: t('ggDone'),
  ...Object.fromEntries(require('./51-model-picker.js').STRING_KEYS.map(k => [k, t(k)])),
  ...Object.fromEntries(require('./72-final-calculator.js').STRING_KEYS.map(k => [k, t(k)])),
  ...Object.fromEntries(trends.STRING_KEYS.map(k => [k, t(k)])),
  gcThought: t('aiPostThinking'),
  gcAskFailed: t('gcAskFailed'),
  gcWeightsBad: t('gcWeightsBad'),
  gcWeightsSaving: t('gcWeightsSaving'),
  gcWeightsFailed: t('gcWeightsFailed'),
  gcNeedsApp: t('aiTestNeedsApp'),
  gcCleared: t('gcCleared'),
  gradesShow: t('gradesShow'),
  gradesChecking: t('gradesChecking'),
  gradesNeedsApp: t('aiTestNeedsApp'),
  gradesPasswordEmpty: t('gradesPasswordEmpty'),
  gradesPasswordDone: t('gradesPasswordDone'),
  gradesPasswordFailed: t('gradesPasswordFailed'),
  gradesCheckFailed: t('gradesCheckFailed'),
  aiTestOk: t('aiTestOk', '{s}'),
  aiTestFailed: t('aiTestFailed'),
  aiTestNeedsApp: t('aiTestNeedsApp'),
  aiAgreeFirst: t('aiAgreeFirst'),
  aiLooking: t('aiLooking'),
  aiReady: t('aiReady'),
  aiModelsCount: t('aiModelsCount', '{n}'),
  aiModelOne: t('aiModelOne'),
  aiUnavailable: t('aiUnavailable'),
  aiFoundryStopped: t('aiFoundryStopped'),
  aiClaudeCodeSignedOut: t('aiClaudeCodeSignedOut'),
  aiCodexSignedOut: t('aiCodexSignedOut'),
  aiScanningButton: t('aiScanningButton'),
  aiPostScan: t('aiPostScan'),
  aiPostRunning: t('aiPostRunning'),
  calendarErrors: { noText: t('calendarErrorNoText'), noMonths: t('calendarErrorNoMonths'), unreadable: t('calendarErrorUnreadable') },
  calendarConfirmRemove: t('calendarConfirmRemove'),
  calendarReadAnother: t('calendarReadAnother'),
  calendarMarks: t('calendarMarks'),
  calendarClickHint: t('calendarClickHint'),
  calendarPrev: t('calendarPrev'),
  calendarNext: t('calendarNext'),
  calendarPages: t('calendarPages'),
  calendarIcsStatus: t('calendarIcsStatusNow'),
  calendarIcsFailed: t('calendarIcsFailed'),
  updateInstallAppOnly: t('updateInstallAppOnly'),
  updateInstallStarted: t('updateInstallStarted'),
  calendarIcsMeanings: t('calendarIcsMeanings'),
  calendarPageLabel: t('calendarPageLabel'),
  calendarNoLegend: t('calendarNoLegend'),
  calendarScheduleDays: { none: t('calendarDayNone'), odd: t('calendarDayOdd'), even: t('calendarDayEven'), A: t('calendarDayA'), B: t('calendarDayB'), flip: t('calendarDayFlip') },
  calendarScheduleDayHint: t('calendarScheduleDayHint'),
  calendarKinds: { noSchool: t('calendarNoSchool'), minimumDay: t('calendarMinimumDay'), ignore: t('calendarIgnore'), event: t('calendarEvent'), hide: t('calendarHide'), special: t('calendarSpecial') },
  calendarSpecialOf: t('calendarSpecialOf'), calendarNewSpecial: t('calendarNewSpecial'),
  calendarSaveFailed: t('calendarSaveFailed'),
  calendarWarnings: t('calendarWarnings'),
  calendarChanged: t('calendarChanged'),
  calendarWeekdays: t('calendarWeekdays'),
  calendarWeekStart: t('calendarWeekStart'),
  calendarLocale: locale(),
  scheduleTypes: { none: t('scheduleTypeNone'), daily: t('scheduleTypeDaily'), ab: t('scheduleTypeAb'), oddEven: t('scheduleTypeOddEven') },
  scheduleType: t('scheduleType'), scheduleTypeHint: t('scheduleTypeHint'),
  scheduleTodayIs: t('scheduleTodayIs'), scheduleDayIs: t('scheduleDayIs'), scheduleTodayIsHint: t('scheduleTodayIsHint'),
  scheduleFlipMode: t('scheduleFlipMode'), scheduleFlipModeHint: t('scheduleFlipModeHint'),
  scheduleFlipModes: { day: t('scheduleFlipModeDay'), shift: t('scheduleFlipModeShift') },
  scheduleClasses: t('scheduleClasses'), schedulePeriod: t('schedulePeriod'), scheduleEveryDay: t('scheduleEveryDay'),
  scheduleAddClass: t('scheduleAddClass'), scheduleRemove: t('scheduleRemove'),
  scheduleBells: t('scheduleBells'), scheduleBellsHint: t('scheduleBellsHint'), scheduleBellsNoPeriods: t('scheduleBellsNoPeriods'),
  bellRegular: t('bellRegular'), bellMinimum: t('bellMinimum'), bellAddSchedule: t('bellAddSchedule'), bellNewSchedule: t('bellNewSchedule'), bellScheduleName: t('bellScheduleName'), bellWords: t('bellWords'), bellWordsHint: t('bellWordsHint'), bellWordsExample: t('bellWordsExample'), bellWeekdays: t('bellWeekdays'), bellWeekdaysHint: t('bellWeekdaysHint'), bellRegularHint: t('bellRegularHint'), bellMinimumHint: t('bellMinimumHint'), bellAddExtra: t('bellAddExtra'), bellCopyRegular: t('bellCopyRegular'), bellEmpty: t('bellEmpty'), bellRemoveSchedule: t('bellRemoveSchedule'), bellRemoveConfirm: t('bellRemoveConfirm'), bellDays: t('bellDays'), bellDaysHint: t('bellDaysHint'), bellDaysNone: t('bellDaysNone'), bellDaySet: t('bellDaySet'),
  bellAiChanged: t('bellAiChanged'), bellAiUndo: t('bellAiUndo'), bellAiKeep: t('bellAiKeep'), bellAiUndoConfirm: t('bellAiUndoConfirm'),
  bellKinds: { break: t('bellKindBreak'), lunch: t('bellKindLunch'), other: t('bellKindOther') },
  bellWhy: { set: t('bellWhySet'), special: t('bellWhyCalendar'), calendar: t('bellWhyCalendar'), weekday: t('bellWhyWeekday'), minimumDay: t('bellWhyMinimumDay') },
  scheduleFlips: t('scheduleFlips'), scheduleFlipsHint: t('scheduleFlipsHint'), scheduleAddFlip: t('scheduleAddFlip'),
  scheduleOdd: t('scheduleOdd'), scheduleEven: t('scheduleEven'), scheduleOddShort: t('scheduleOddShort'), scheduleEvenShort: t('scheduleEvenShort'),
  scheduleToday: t('scheduleToday'), scheduleFlipped: t('scheduleFlipped'), scheduleNothing: t('scheduleNothing'),
  scheduleNotSchoolDay: t('scheduleNotSchoolDay'),
  scheduleClassName: t('scheduleClassName'), scheduleNewClass: t('scheduleNewClass'), scheduleAddFromNames: t('scheduleAddFromNames'),
  signInFailed: t('signInFailed'),
  saving: t('settingsSaving'),
  saveFailed: t('settingsSaveFailed'),
  saved: t('settingsSaved'),
  restored: t('restoredBadge'),
  monthWord: t('monthWord'),
  monthsWord: t('monthsWord'),
  confirmRollToken: t('confirmRollToken'),
  confirmLanOff: t('confirmLanOff'),
  confirmLanOffNow: t('confirmLanOffNow'),
  confirmLanOffFollowers: t('confirmLanOffFollowers'),
  confirmMcpGrades: t('confirmMcpGrades'),
  confirmRollTokenHint: t('confirmRollTokenHint'),
  copied: t('settingsCopied'),
  confirmDeleteReminder: t('confirmDeleteReminder'),
  reminderTitleRequired: t('reminderTitleRequired'),
  reminderAdding: t('reminderAdding'),
  reminderAdd: t('reminderAdd'),
  reminderNextClass: t('reminderNextClass', '{date}'),
  reminderSave: t('reminderSave'),
  reminderSaving: t('reminderSaving'),
})};

// ── Reaching outside the page ──
//
// A page has no filesystem access at all — that's a browser security
// guarantee, not something this project can work around — so every
// action that needs to persist anything (a hidden item, a saved
// setting, a fresh collection) has to ask something else to do it.
//
// THIS USED TO MEAN ONE PATH FOR EVERYTHING: set the address bar to a
// napominalka:// URL, and let macOS Launch Services find the app that
// claimed that scheme. That path crosses FOUR boundaries to write one
// file — page, Launch Services, a separate AppleScript app, a shell
// command — and one of them (the shell command's own stripped
// environment not containing Homebrew's node) silently broke every
// single button here for an entire evening, because nothing along the
// way had any means of reporting a failure back to this page.
//
// Running inside the native window, there's a second, better path now:
// window.webkit.messageHandlers.classdash, a direct bridge straight into
// the Swift app hosting this page (see 16-summary.swift). One hop, and
// a REAL result comes back — not just "the click happened somewhere",
// but what it actually did. dispatchAction() below prefers this path
// whenever it exists.
//
// The old napominalka:// path still exists and is still used when this
// bridge doesn't — chiefly, the page opened as a plain browser tab,
// with no native app around it to ask directly. Nothing about what an
// action DOES differs between the two paths; they run the exact same
// 21-notifier-actions.js on the other end either way.
var bridgeCallbacks = {};
var bridgeRequestCounter = 0;
var bridgePageToken = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

function hasNativeBridge() {
  return !!(window.webkit && window.webkit.messageHandlers &&
            window.webkit.messageHandlers.classdash);
}

// Whether the page's buttons can reach ClassDash and hear back: through the
// app's bridge, or through the server that served this page (see
// dispatchAction). Things that need the app itself -- the workspace, file
// pickers, the browser window -- still check hasNativeBridge().
function canAct() {
  return hasNativeBridge() || location.protocol === 'https:';
}

// Called BY THE NATIVE APP, by this exact name, once a bridge action it
// ran has actually finished — see 16-summary.swift's deliver(). Not
// wired up through any DOM event, so the fixed global name matters.
window.classdashBridgeResult = function (id, result) {
  var callback = bridgeCallbacks[id];
  delete bridgeCallbacks[id];
  if (callback) callback(result);
};

// Sends one action to the notifier, one of two ways.
//
// With a native bridge: posts {id, action, arg} straight across it, and
// -- IF the caller wants to know what happened -- onResult fires later
// with the real result object once the native side reports it.
//
// Served by ClassDash's own server (https://, see 17-api.js) with no
// bridge, in a browser or on another device: posts the same {action, arg}
// to /api/action, which runs the same main() the bridge does and answers
// with the same result. Signed out (the token was rolled), it goes back
// to the sign-in page.
//
// Without either (a file:// page in a plain browser tab): the only way
// left to reach outside the page is the old napominalka:// link, which
// has no way to answer back at all. onResult, if given, is simply never
// called on this path -- exactly the "fire it and hope" behavior this
// page has always had there, unchanged.
// ── The PDF workspace (46-workspace.js) ──
//
// A panel over the page like the Grades center, holding the workspace's desk
// (50-desk.js) in a frame served from classdash-ws://app/ (a file:// page
// can't run PDF.js). The frame can't reach the app's bridge, so it sends its
// actions here with postMessage and this page passes them on: only these,
// and only from that frame. Only the app has the address, so the button
// only shows there. workspacePage writes the pages first, so they're always
// this version's, in the current language.
//
// Web panes are drawn by the app over the desk (16-summary.swift's
// WebPanes): the desk says where its boxes are, this page adds where the
// frame is, and the app's news about each page comes back the same way
// (classdashWebPane).
// Served by ClassDash's server (https://), the frame comes from that server's
// /ws/ instead: WebKit won't load the app's own address inside an https://
// page. Same files either way (see workspaceFile in 17-api.js).
var WORKSPACE_SERVED = location.protocol === 'https:';
var WORKSPACE_ORIGIN = WORKSPACE_SERVED ? location.origin : 'classdash-ws://app';
var WORKSPACE_BASE = WORKSPACE_SERVED ? '/ws' : WORKSPACE_ORIGIN;
var WORKSPACE_ACTIONS = ['workspaceList', 'workspaceRemove', 'wsImport', 'wsSave', 'wsExport', 'workspaceAsk', 'workspaceChat', 'workspaceChatClear', 'workspaceChatHints',
  'workspaceDesk', 'workspaceDeskSave', 'webCaps', 'webPane', 'aiChoices', 'aiPick', 'webCapture'];
// The workspace's flashcards (84-card-decks.js).
WORKSPACE_ACTIONS.push('studyCards', 'studyDraft');
var workspaceDoc = '';
var workspaceClosing = null;
if (hasNativeBridge()) document.getElementById('workspace-button').style.display = '';
// Signing out is for a browser signed in with the access key (see /login in
// 17-api.js). The app never signs in that way, so it never shows there.
if (!hasNativeBridge() && location.protocol === 'https:') document.getElementById('settings-signout').hidden = false;
// LAN access and rolling the key change who can reach the server, so the
// server only takes them from the app itself (APP_ONLY_ACTIONS in
// 17-api.js), never over the API. In a browser they stay visible (whether
// LAN access is on is worth seeing) but greyed out, with a line saying
// where to change them, instead of looking like they work and then not.
if (!hasNativeBridge()) {
  var appOnly = document.querySelectorAll('[data-app-only]');
  for (var ao = 0; ao < appOnly.length; ao++) appOnly[ao].disabled = true;
  var appOnlyNotes = document.querySelectorAll('[data-app-only-note]');
  for (var an = 0; an < appOnlyNotes.length; an++) appOnlyNotes[an].hidden = false;
}

function openWorkspace() {
  var panel = document.getElementById('workspace-panel');
  if (!panel || !hasNativeBridge() || !panel.hidden) return;
  panel.hidden = false;
  syncPages();
  dispatchAction('workspacePage', '', function () {
    var frame = document.getElementById('workspace-frame');
    frame.src = WORKSPACE_BASE + '/workspace.html' + (workspaceDoc ? '?doc=' + workspaceDoc : '');
    frame.focus();
  });
}

function toWorkspace(message) {
  var frame = document.getElementById('workspace-frame');
  message.cd = 'ws';
  if (frame && frame.contentWindow) frame.contentWindow.postMessage(message, WORKSPACE_ORIGIN);
}

// Close asks the frame to save first, and waits for it (2 s at most).
function closeWorkspace() {
  var panel = document.getElementById('workspace-panel');
  if (!panel || panel.hidden || workspaceClosing) return;
  workspaceClosing = setTimeout(finishClosingWorkspace, 2000);
  toWorkspace({ type: 'flush' });
  syncPages();
}
function finishClosingWorkspace() {
  clearTimeout(workspaceClosing);
  workspaceClosing = null;
  document.getElementById('workspace-panel').hidden = true;
  document.getElementById('workspace-frame').src = 'about:blank';
  syncPages();
  // The web panes' pages close with it (they reopen where they were).
  dispatchAction('webPane', JSON.stringify({ op: 'closeAll' }), null);
}

// From the app: a web pane's page moved on (its address, title, loading...).
window.classdashWebPane = function (ev) {
  var panel = document.getElementById('workspace-panel');
  if (panel && !panel.hidden && ev && typeof ev.id === 'string') toWorkspace({ type: 'web', web: ev });
};

// The desk's boxes are where they are in its frame; the app wants them
// where they are in this window.
function webPaneArg(arg) {
  var frame = document.getElementById('workspace-frame');
  try {
    var op = JSON.parse(arg);
    if (op.op !== 'layout' || !Array.isArray(op.panes)) return arg;
    var r = frame.getBoundingClientRect();
    op.panes.forEach(function (p) { p.x = Math.round(p.x + r.left); p.y = Math.round(p.y + r.top); });
    return JSON.stringify(op);
  } catch (e) { return arg; }
}

// The app calls this before it quits: the frame sends its last save now.
window.classdashWorkspaceFlush = function () {
  var panel = document.getElementById('workspace-panel');
  if (!panel || panel.hidden) return false;
  toWorkspace({ type: 'flush' });
  return true;
};

window.addEventListener('message', function (e) {
  var frame = document.getElementById('workspace-frame');
  var m = e.data;
  if (!frame || e.source !== frame.contentWindow || e.origin !== WORKSPACE_ORIGIN || !m || m.cd !== 'ws') return;
  if (m.type === 'action' && WORKSPACE_ACTIONS.indexOf(m.action) !== -1) {
    // The AI sidebar's answer as it's written: the frame can't load
    // chat-live/answer.js from its own address, so it's read here and passed on.
    var watching = m.action === 'workspaceAsk' && typeof m.live === 'string' ? watchWorkspaceAnswer(m.live) : null;
    var arg = m.action === 'webPane' ? webPaneArg(String(m.arg || '')) : String(m.arg || '');
    dispatchAction(m.action, arg, m.id === 'flush' ? null : function (result) {
      if (watching) watching();
      toWorkspace({ type: 'result', id: m.id, result: result });
    });
  } else if (m.type === 'close') closeWorkspace();
  else if (m.type === 'flushed') { if (workspaceClosing) finishClosingWorkspace(); }
  else if (m.type === 'doc') workspaceDoc = /^[a-f0-9]{16}$/.test(m.doc || '') ? m.doc : '';
});

// The focus timer (82-pomodoro.js) was changed, here or in another window:
// the desk looks again. Called whenever the app says something in live/
// changed; the file holds a new number for each change to the timer.
WORKSPACE_ACTIONS.push('studyTimer');
var studyTimerSeen = null;
function checkStudyTimer() {
  if (document.getElementById('workspace-panel').hidden) return;
  loadLiveFile('study-timer.js', function (ok) {
    if (!ok || window.classdashStudyTimer === studyTimerSeen) return;
    studyTimerSeen = window.classdashStudyTimer;
    toWorkspace({ type: 'timer' });
  });
}

// Reads chat-live/answer.js (41-grades-center.js liveWriter) every quarter
// second for the workspace's question with this id, and posts each new
// version to the frame. Answers a function that stops it.
function watchWorkspaceAnswer(id) {
  var timer = null, last = '';
  var tick = function () {
    loadLiveFile('answer.js', function (ok) {
      if (timer === null) return;
      var live = ok && window.classdashGradesLive;
      if (live && live.id === id) {
        var seen = JSON.stringify(live);
        if (seen !== last) { last = seen; toWorkspace({ type: 'live', live: { id: id, using: live.using || '', thinking: live.thinking || '', text: live.text || '' } }); }
      }
      timer = setTimeout(tick, 250);
    }, 'chat-live');
  };
  timer = setTimeout(tick, 250);
  return function () { clearTimeout(timer); timer = null; window.classdashGradesLive = null; };
}

function dispatchAction(action, arg, onResult) {
  if (hasNativeBridge()) {
    // Unique across reloads, not just within this page: an answer can
    // arrive after the page reloaded (a slow AI scan does), and a counter
    // that restarted at 1 would hand it to a different request's callback.
    var id = 'r' + bridgePageToken + '-' + (++bridgeRequestCounter);
    if (onResult) bridgeCallbacks[id] = onResult;
    window.webkit.messageHandlers.classdash.postMessage({ id: id, action: action, arg: arg || '' });
  } else if (location.protocol === 'https:') {
    actingStart();
    fetch('/api/action', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action, arg: arg || '' })
    }).then(function (r) {
      if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname); return null; }
      return r.json();
    }).then(function (result) {
      actingEnd();
      if (result && onResult) onResult(result);
    }).catch(function () {
      actingEnd();
      if (onResult) onResult({ ok: false, action: action, why: 'unreachable' });
    });
  } else {
    location.href = 'napominalka://' + action + (arg ? '/' + arg : '');
  }
}

// Actions sent to the server that haven't answered yet. Past 400ms the
// thin bar across the top shows, so on a slow connection a click visibly
// did something; a quick answer never shows it at all.
var actingCount = 0;
var actingTimer = null;
function actingStart() {
  actingCount++;
  if (actingTimer === null) actingTimer = setTimeout(function () { if (actingCount > 0) document.body.classList.add('acting'); }, 400);
}
function actingEnd() {
  actingCount = Math.max(0, actingCount - 1);
  if (actingCount > 0) return;
  clearTimeout(actingTimer);
  actingTimer = null;
  document.body.classList.remove('acting');
}

// Reads the (action, arg) pair back out of a napominalka:// href that
// was already built for the old path — rather than re-deriving them
// from scratch, which would mean keeping two copies of the same id in
// sync. Whatever encoding that href already used (there's a real
// inconsistency between how different buttons build one — not
// something this rewrite set out to fix) is preserved exactly, since
// this only ever forwards a string that already worked.
function napominalkaActionFromHref(href) {
  var prefix = 'napominalka://';
  var rest = href.indexOf(prefix) === 0 ? href.slice(prefix.length) : href;
  var slash = rest.indexOf('/');
  return slash === -1
    ? { action: rest, arg: '' }
    : { action: rest.slice(0, slash), arg: rest.slice(slash + 1) };
}

// Used by every button below that's still a real <a href="napominalka://...">
// link (hide, unhide, "not urgent", restore). With a bridge available,
// this sends the action directly and cancels the link's own navigation
// -- otherwise it would go out BOTH ways at once. Without one, it does
// nothing and returns true, which is exactly what these callers already
// checked for: let the href navigate on its own, same as always.
function sendLinkViaBridge(e, link) {
  if (!canAct()) return true;
  var parsed = napominalkaActionFromHref(link.getAttribute('href'));
  dispatchAction(parsed.action, parsed.arg);
  if (e) e.preventDefault();
  return false;
}

// The link (of either kind) gets written to disk there, but the page
// won't find out until the next collection. So the card is dimmed right
// away — otherwise it's unclear whether the click registered.
// The "expand" button is only shown for announcements that actually
// didn't fit. That can only be known after rendering: compare the full
// text height against the visible one.
function measurePosts() {
  // All read before any is shown: showing one makes the next read lay the page out again.
  var show = [];
  for (const post of document.querySelectorAll('.post')) {
    const text = post.querySelector('.text');
    const button = post.querySelector('.expand-btn');
    if (text && button && button.hidden && text.classList.contains('collapsed') && text.scrollHeight > text.clientHeight + 2) show.push(button);
  }
  for (const button of show) button.hidden = false;
}
measurePosts();

// The whole photo, from the same file as the card's picture.
function openPhoto(button) {
  var viewer = document.getElementById('photo-viewer');
  var img = button.querySelector('img');
  viewer.querySelector('img').src = img.getAttribute('src');
  viewer.querySelector('img').alt = img.alt;
  var link = document.getElementById('photo-viewer-link');
  var href = button.getAttribute('data-link');
  link.hidden = !href;
  link.href = href || '#';
  viewer.hidden = false;
}

function closePhoto() {
  var viewer = document.getElementById('photo-viewer');
  viewer.hidden = true;
  viewer.querySelector('img').removeAttribute('src');
}

// While a photo is open: Escape closes it, and the filter keys (1-9, A, T
// and the rest) don't act on the page behind it.
document.addEventListener('keydown', function (e) {
  var viewer = document.getElementById('photo-viewer');
  if (!viewer || viewer.hidden) return;
  if (e.key === 'Escape') closePhoto();
  if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation();
}, true);

function expandPost(button) {
  const text = button.closest('.post').querySelector('.text');
  const collapsed = text.classList.toggle('collapsed');
  button.textContent = collapsed ? WORDS.expand : WORDS.collapse;
}

// Hide an overdue item — with a confirmation, so it isn't hit by accident.
// If the person backs out, the link doesn't fire at all.
function hideOverdueItem(e, link) {
  var row = link.closest('.row');
  var title = row.querySelector('.title').textContent.trim();
  // THE BACKSLASHES HERE ARE DOUBLED, AND THAT'S REQUIRED.
  //
  // This code rides inside the template string that assembles the page.
  // A single \\n would turn into a real line break at build time, and in
  // the finished HTML the quote would end up broken in the middle. The
  // browser trips on that and silently refuses to run the ENTIRE page
  // script. That's exactly what happened: the buttons and filters stopped
  // working from the day the "Overdue" section was added, and it was only
  // noticed by checking the finished page.
  if (!confirm(WORDS.confirmRemove + '\\n\\n' + title +
               '\\n\\n' + WORDS.confirmRemoveHint)) {
    e.preventDefault();
    return false;
  }

  // Hide it RIGHT AWAY, without waiting for the next collection.
  //
  // The card used to just fade and stay for ten minutes. The user rightly
  // pointed out that nothing works that way: click "hide" and it should
  // be hidden. The app will still update the file on disk regardless —
  // the page just no longer waits for that to behave correctly.
  //
  // sendLinkViaBridge reads the "hide" href off this link, so it has to
  // run BEFORE the line below rewrites that same href to "unhide" for
  // next time — reading it after would send the wrong action.
  var sentDirectly = sendLinkViaBridge(e, link);

  row.classList.add('hidden-row');
  row.classList.remove('shown');
  link.className = 'quiet';
  link.textContent = WORDS.restore;
  link.href = 'napominalka://unhide/' + encodeURIComponent(row.dataset.id);
  link.onclick = function (ev) { return restoreOverdueItem(ev, link); };

  refreshSection(row.closest('section'));
  return sentDirectly;
}

// Delete closed work for good: asked first, since there's no undo. The
// card goes at once; the app writes it down and redraws.
function deleteClosedItem(e, link) {
  var row = link.closest('.row');
  var title = row.querySelector('.title').textContent.trim();
  if (!confirm(WORDS.confirmDelete + '\\n\\n' + title + '\\n\\n' + WORDS.confirmDeleteHint)) {
    e.preventDefault();
    return false;
  }
  var sentDirectly = sendLinkViaBridge(e, link);
  var section = row.closest('section');
  row.remove();
  refreshSection(section);
  return sentDirectly;
}

function restoreOverdueItem(e, link) {
  var row = link.closest('.row');
  // Same ordering requirement as hideOverdueItem: read the current
  // ("unhide") href before it gets rewritten to "hide" below.
  var sentDirectly = sendLinkViaBridge(e, link);

  row.classList.remove('hidden-row', 'shown');
  link.className = 'quiet quiet-faint';
  link.textContent = WORDS.hide;
  link.href = 'napominalka://hide/' + encodeURIComponent(row.dataset.id);
  link.onclick = function (ev) { return hideOverdueItem(ev, link); };

  refreshSection(row.closest('section'));
  return sentDirectly;
}

// Refreshes the "show hidden" button. Header counters are handled by
// recount(): filters change them now too, and keeping two independent
// counters is a reliable way to end up with a mismatch.
function refreshSection(section) {
  recount();
  if (!section) return;
  var hiddenCount = section.querySelectorAll('.row.hidden-row').length;

  var button = section.querySelector('.show-hidden-btn');
  if (!button) return;
  button.hidden = (hiddenCount === 0);
  var expanded = section.querySelector('.row.hidden-row.shown') !== null;
  button.textContent = expanded
    ? WORDS.hideAgain
    : WORDS.showHidden + ' (' + hiddenCount + ')';
}

// WARNING: this code rides inside the template string that assembles the
// whole page. That means NO backticks and no "dollar-curly-brace"
// interpolations here — they would break the outer string, and Node would
// try to run a chunk of text as code.
//
// Hit this twice in a row: once in the code itself, then again in this
// very warning, where such an interpolation was written out literally.
// Toggle switches: the knob squeezes while held (on the switch itself or
// its row's label), and lands on the other end smeared toward the middle,
// snapping round over a few frames. The shapes are CSS (toggleKnobCss);
// this only steps the classes. Holding Space works the same way.
var TOGGLE_SELECTOR = 'input[type="checkbox"].toggle';
var TOGGLE_LAND_MS = [45, 45, 40];
var pressedToggle = null;
function toggleFrom(target) {
  if (!target || !target.closest) return null;
  if (target.matches(TOGGLE_SELECTOR)) return target;
  var label = target.closest('label');
  var control = label && label.control;
  return control && control.matches(TOGGLE_SELECTOR) ? control : null;
}
function pressToggle(el) {
  if (!el || el.disabled) return;
  releaseToggle();
  clearTimeout(el._landTimer);
  el.classList.remove('tg-land0', 'tg-land1', 'tg-land2');
  el.classList.add('tg-press');
  pressedToggle = el;
}
function releaseToggle() {
  if (pressedToggle) pressedToggle.classList.remove('tg-press');
  pressedToggle = null;
}
function landToggle(el) {
  releaseToggle();
  el.classList.remove('tg-press');
  clearTimeout(el._landTimer);
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var i = 0;
  (function step() {
    el.classList.remove('tg-land0', 'tg-land1', 'tg-land2');
    if (i >= TOGGLE_LAND_MS.length) return;
    el.classList.add('tg-land' + i);
    el._landTimer = setTimeout(step, TOGGLE_LAND_MS[i++]);
  })();
}
document.addEventListener('pointerdown', function (e) { if (e.button === 0) pressToggle(toggleFrom(e.target)); }, true);
document.addEventListener('pointerup', releaseToggle, true);
document.addEventListener('pointercancel', releaseToggle, true);
document.addEventListener('keydown', function (e) {
  if (e.key === ' ' && !e.repeat && e.target.matches && e.target.matches(TOGGLE_SELECTOR)) pressToggle(e.target);
}, true);
document.addEventListener('keyup', function (e) { if (e.key === ' ') releaseToggle(); }, true);
document.addEventListener('change', function (e) {
  if (e.target.matches && e.target.matches(TOGGLE_SELECTOR)) landToggle(e.target);
}, true);

function toggleHiddenRows(button) {
  var section = button.closest('section');
  var rows = [].slice.call(section.querySelectorAll('.row.hidden-row'));
  var shown = rows.length && rows[0].classList.contains('shown');
  for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('shown', !shown);
  refreshSection(section);
}

// ── Reminders — virtual assignments ──
//
// Every action (done/undone/hide/unhide/delete) just calls
// dispatchAction and reloads the page on success, rather than
// surgically updating the DOM the way hideOverdueItem/muteItem above
// do — reminders are a much smaller feature, and a reload here costs
// nothing noticeable.
function virtualAction(e, action, id) {
  if (e) e.preventDefault();
  dispatchAction(action, id, function (res) {
    if (res && res.ok) { reloadOrWaitForData(); return; }
    var result = document.getElementById('reminders-result');
    if (result) result.textContent = (res && res.why) || WORDS.checkFailed;
  });
  return false;
}

function virtualDeleteConfirm(e, id) {
  if (e) e.preventDefault();
  if (!confirm(WORDS.confirmDeleteReminder)) return false;
  return virtualAction(null, 'virtualDelete', id);
}

function toggleReminderGroup(id) {
  var el = document.getElementById(id);
  if (el) el.hidden = !el.hidden;
}

// An explicit way out of the date field, not just "leave it alone" --
// datetime-local inputs aren't reliably empty-by-default across every
// WebKit build this could run in, so this guarantees the field can
// always be forced back to blank with one click, however it ended up
// non-empty.
function clearReminderDue() {
  var field = document.getElementById('reminder-due');
  field.value = '';
  document.getElementById('reminder-due-clear').hidden = true;
  showNextClassNote(null);
}

// A new reminder for a class on the schedule (Settings → Schedule) is due
// at 11:59 PM the night before that class next meets after today, the
// same rule the AI scan uses for an announcement with no date
// (nextMeetingDue in 38-announcement-scan.js), unless a due date is
// already filled in. The dates come from nextMeetings() in
// 35-school-schedule.js; the first one after this page's own today is
// used, so a page left open overnight still picks right. Editing a
// reminder never changes its date this way.
var reminderNextMeetings = JSON.parse((document.getElementById('reminder-next-meetings') || {}).textContent || '{}');

function nextMeetingFor(name) {
  var key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  var today = new Date();
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var todayKey = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
  for (var cls in reminderNextMeetings) {
    if (cls.trim().toLowerCase() !== key) continue;
    var dates = reminderNextMeetings[cls].filter(function (d) { return d > todayKey; });
    return dates[0] || null;
  }
  return null;
}

function showNextClassNote(dateKey) {
  var note = document.getElementById('reminder-next-class');
  if (!note) return;
  if (!dateKey) { note.hidden = true; note.textContent = ''; return; }
  var p = dateKey.split('-');
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  note.textContent = WORDS.reminderNextClass.replace('{date}',
    d.toLocaleDateString(WORDS.calendarLocale, { weekday: 'short', month: 'short', day: 'numeric' }));
  note.hidden = false;
}

// The due field it filled itself, so picking another class moves it along
// instead of keeping the first class's date.
var reminderDueFromClass = '';

function suggestNextClassDue() {
  if (document.getElementById('reminder-editing-id').value) return;
  var dueField = document.getElementById('reminder-due');
  if (dueField.value && dueField.value !== reminderDueFromClass) return;
  var date = nextMeetingFor(document.getElementById('reminder-class').value);
  if (!date) {
    if (reminderDueFromClass && dueField.value === reminderDueFromClass) {
      dueField.value = '';
      document.getElementById('reminder-due-clear').hidden = true;
    }
    reminderDueFromClass = '';
    showNextClassNote(null);
    return;
  }
  var p = date.split('-');
  var before = new Date(+p[0], +p[1] - 1, +p[2] - 1);
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  dueField.value = before.getFullYear() + '-' + pad(before.getMonth() + 1) + '-' + pad(before.getDate()) + 'T23:59';
  reminderDueFromClass = dueField.value;
  document.getElementById('reminder-due-clear').hidden = false;
  showNextClassNote(date);
}

// ISO (UTC) -> the local-time "YYYY-MM-DDTHH:mm" a datetime-local input
// actually wants in its .value. Used only to pre-fill the field when
// editing — new Date(iso) already reads it back correctly either way,
// since getFullYear()/getHours()/etc. below are local-time accessors.
function isoToLocalDatetimeValue(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

// Pre-fills the add form from a card's own data-* attributes (see
// card() in remindersSection(), 08-page.js) and switches it into edit
// mode — saveReminder() below checks reminder-editing-id to decide
// whether to create or edit.
function startEditReminder(e, link) {
  if (e) e.preventDefault();
  var row = link.closest('.row');
  document.getElementById('reminder-editing-id').value = row.getAttribute('data-id');
  document.getElementById('reminder-title').value = row.getAttribute('data-title') || '';
  document.getElementById('reminder-class').value = row.getAttribute('data-class') || '';
  var dueField = document.getElementById('reminder-due');
  dueField.value = isoToLocalDatetimeValue(row.getAttribute('data-raw-due'));
  document.getElementById('reminder-due-clear').hidden = !dueField.value;
  document.getElementById('reminder-save-btn').textContent = WORDS.reminderSave;
  document.getElementById('reminder-cancel-edit-btn').hidden = false;
  var result = document.getElementById('reminders-result');
  if (result) result.textContent = '';
  document.getElementById('reminder-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('reminder-title').focus();
  return false;
}

function cancelEditReminder() {
  document.getElementById('reminder-editing-id').value = '';
  document.getElementById('reminder-title').value = '';
  document.getElementById('reminder-class').value = '';
  clearReminderDue();
  reminderDueFromClass = '';
  document.getElementById('reminder-save-btn').textContent = WORDS.reminderAdd;
  document.getElementById('reminder-cancel-edit-btn').hidden = true;
  var result = document.getElementById('reminders-result');
  if (result) result.textContent = '';
}

function saveReminder() {
  var titleField = document.getElementById('reminder-title');
  var result = document.getElementById('reminders-result');
  var title = titleField.value.trim();
  if (!title) {
    if (result) result.textContent = WORDS.reminderTitleRequired;
    return;
  }
  var cls = document.getElementById('reminder-class').value.trim();
  var dueField = document.getElementById('reminder-due').value;
  var editingId = document.getElementById('reminder-editing-id').value;
  var payload = {
    title: title,
    class: cls || null,
    due: dueField ? new Date(dueField).toISOString() : null,
  };
  var action = 'virtualCreate';
  if (editingId) {
    payload.id = editingId;
    action = 'virtualEdit';
  }
  var chunk = toBase64Url(JSON.stringify(payload));
  if (result) result.textContent = editingId ? WORDS.reminderSaving : WORDS.reminderAdding;
  dispatchAction(action, chunk, function (res) {
    if (res && res.ok) {
      if (DASH_LIVE) { cancelEditReminder(); titleField.value = ''; document.getElementById('reminder-class').value = ''; clearReminderDue(); if (result) result.textContent = ''; }
      reloadOrWaitForData();
      return;
    }
    if (result) result.textContent = (res && res.why) || WORDS.checkFailed;
  });
}

// "Not urgent": fades, shows "muted", and slides away a second later.
// sendLinkViaBridge sends the id to the app directly when it can, or
// leaves the link's own href to do it the old way when it can't — either
// way there's no reason to wait for the next collection for the card to
// disappear.
function muteItem(e, button) {
  sendLinkViaBridge(e, button);

  var row = button.closest('.row');
  row.classList.add('done');
  button.textContent = WORDS.muted;

  setTimeout(function () {
    row.classList.add('dismissed');
    setTimeout(function () {
      var section = row.closest('section');
      row.remove();
      refreshSection(section);
    }, 300);
  }, 800);
}

// ── Filters ──
//
// Card tags are Latin (data-cls, data-type, data-days, data-sect), see the
// comment in itemCard. data-days — days until due: negative means
// overdue, "none" means there's no due date at all.

function isRowVisible(row) {
  if (row.classList.contains('filtered-out')) return false;
  if (row.classList.contains('hidden-row') && !row.classList.contains('shown')) return false;
  // Reminders' hidden/done groups use a plain [hidden] wrapper div
  // instead of the hidden-row/shown class dance above — a second kind
  // of "not currently on screen" this function needs to know about too,
  // or recount()'s header counter would include cards nobody can see.
  //
  // BUT NOT THE SECTION ITSELF. This used to be a bare
  // row.closest('[hidden]'), which also matched the <section> — and
  // recount() below hides a section whose visible count is zero. So a
  // section hidden at page load (say "No longer in Classroom", whose
  // cards all start filtered out) could never come back: ticking "show
  // removed" un-filtered its cards, but each card still counted as
  // invisible because its section was hidden, so the count stayed zero
  // and the section stayed hidden. Only the filter badges (computed
  // separately, from the cards alone) changed — the "only the numbers
  // change" symptom. Whether a section shows is recount()'s decision,
  // made from its rows; it can't also be an input to that decision.
  var hiddenAncestor = row.closest('[hidden]');
  if (hiddenAncestor && hiddenAncestor.tagName !== 'SECTION') return false;
  return true;
}

// Header counters, empty sections, and "showing: N" on the right of the panel.
function recount() {
  var total = 0;
  var sections = document.querySelectorAll('section');
  for (var i = 0; i < sections.length; i++) {
    var section = sections[i];
    // Announcements and transcripts are left alone: they have their own
    // life and their own counters.
    // Checked by TAG, not by card count: a section that just lost its
    // last card also has zero rows — and used to simply be skipped,
    // staying empty on screen.
    if (section.getAttribute('data-has-items') !== 'yes') continue;
    var rows = section.querySelectorAll('.row');

    var visibleCount = 0;
    for (var j = 0; j < rows.length; j++) if (isRowVisible(rows[j])) visibleCount++;

    var counter = section.querySelector('h2 .count');
    if (counter) counter.textContent = visibleCount;

    // A SECTION WITH HIDDEN CARDS IS NOT HIDDEN, EVEN IF VISIBLE COUNT IS ZERO.
    //
    // The "show hidden (N)" button lives INSIDE the section. While the
    // condition was just "visible count is zero", hiding the last overdue
    // item took the whole section away — along with the only button that
    // could bring it back. And the confirmation dialog had promised:
    // "you can restore it with the button at the bottom of this section."
    // The button existed, it just wasn't on screen.
    var hasHidden = section.querySelector('.row.hidden-row') !== null;
    section.hidden = (visibleCount === 0 && !hasHidden);
    total += visibleCount;
  }
  var result = document.getElementById('f-result');
  // Nothing to say yet, on a page still waiting for its cards.
  if (result) result.textContent = DASH_LIVE && !dashView ? '' : WORDS.showing + ' ' + total;
}

// What's checked within one checkbox group.
// Empty means "nothing selected" — that is, everything matches.
// Multiple checks within a group combine with "or" — pick two classes,
// you'll see both. Different groups combine with "and" — class AND due date.
function getSelectedValues(group) {
  var found = [];
  var fields = document.querySelectorAll('input[data-group="' + group + '"]');
  for (var i = 0; i < fields.length; i++) {
    if (fields[i].checked) found.push(fields[i].value);
  }
  return found;
}

// Whether a card matches the checked due-date ranges.
function matchesDueFilter(values, days) {
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (v === 'none') {
      if (days === 'none') return true;
    } else if (v === 'past') {
      if (days !== 'none' && Number(days) < 0) return true;
    } else if (v === 'later') {
      if (days !== 'none' && Number(days) > 31) return true;
    } else if (days !== 'none' && Number(days) >= 0 && Number(days) <= Number(v)) {
      return true;
    }
  }
  return false;
}

// COUNTS NEXT TO CHECKBOXES ARE LIVE, NOT COMPUTED AT BUILD TIME.
//
// They used to be computed once, when the page was printed, and knew
// nothing about "show removed" or "show hidden". That produced a lie:
// a class would show "3" next to it, but clicking it revealed ZERO — all
// three assignments were sitting in "No longer in Classroom", hidden by
// default. The same way a "Completed Assignment" type would show up even
// though it's nowhere on the page.
//
// Computed WITHOUT regard to other groups: the number answers "how many
// would become visible if only this were checked", not "how many remain
// given every other checkbox". The second is more honest, but you can't
// pick anything by it — the numbers would jump with every click.
function updateCounts(showHidden, showRemoved) {
  var fields = document.querySelectorAll('.filters input[data-group]');
  var rows = document.querySelectorAll('.row');

  for (var i = 0; i < fields.length; i++) {
    var label = fields[i].parentElement.querySelector('.count-badge');
    if (!label) continue;
    var group = fields[i].getAttribute('data-group');
    var value = fields[i].value;
    var count = 0;

    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      if (!showRemoved && r.getAttribute('data-removed') === 'yes') continue;
      if (!showHidden && r.classList.contains('hidden-row')) continue;
      // Done/hidden reminders aren't on screen until their own button is
      // clicked, and no checkbox here can bring them out — counting them
      // made a class read "1" while ticking it showed nothing.
      if (r.closest('#reminders-done, #reminders-hidden') !== null) continue;
      if (group === 'cls' && r.getAttribute('data-cls') !== value) continue;
      if (group === 'type' && r.getAttribute('data-type') !== value) continue;
      if (group === 'days' && !matchesDueFilter([value], r.getAttribute('data-days'))) continue;
      count++;
    }
    label.textContent = count;
  }
}

function applyFilters() {
  var cls = getSelectedValues('cls');
  var types = getSelectedValues('type');
  var dueRanges = getSelectedValues('days');
  var showHidden = document.getElementById('f-hidden').checked;
  var removedField = document.getElementById('f-removed');
  var showRemoved = removedField !== null && removedField.checked;

  var rows = document.querySelectorAll('.row');
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var ok = true;

    // Removed items are hidden by default: they're about history, not work.
    // A section made entirely of them hides itself — it'll have zero
    // visible cards.
    if (!showRemoved && r.getAttribute('data-removed') === 'yes') ok = false;

    // REMINDERS BEHIND A "SHOW DONE" / "SHOW HIDDEN" BUTTON SKIP THE
    // CHECKBOXES BELOW. Clicking that button IS the request to see them —
    // the class/type/due panel doesn't get a second say. Caught live: a
    // done reminder due four days ago matched no checked due range (with
    // nothing else on the page, "no due date" was the only one offered),
    // so it was tagged filtered-out at page load, while its wrapper was
    // still hidden. "Show done (1)" then un-hid an empty box — the click
    // worked, the card stayed display:none !important.
    var inReminderGroup = r.closest('#reminders-done, #reminders-hidden') !== null;

    // A reminder with no class ("Class (optional)" in the add form) has
    // data-cls="" — no checkbox exists for it, so with any class boxes on
    // the page it matched none of them and could never be shown. Real
    // assignments always have a class, so empty only ever means that.
    var noClass = r.getAttribute('data-cls') === '';
    if (ok && !inReminderGroup && !noClass && cls.length && cls.indexOf(r.getAttribute('data-cls')) === -1) ok = false;
    if (ok && !inReminderGroup && types.length && types.indexOf(r.getAttribute('data-type')) === -1) ok = false;
    if (ok && !inReminderGroup && dueRanges.length) ok = matchesDueFilter(dueRanges, r.getAttribute('data-days'));

    r.classList.toggle('filtered-out', !ok);
  }

  // The "show hidden" checkbox controls all hidden rows at once,
  // including the "show hidden" button inside the "Overdue" section.
  var hiddenRows = document.querySelectorAll('.row.hidden-row');
  for (var k = 0; k < hiddenRows.length; k++) {
    hiddenRows[k].classList.toggle('shown', showHidden);
  }

  var buttons = document.querySelectorAll('.show-hidden-btn');
  for (var m = 0; m < buttons.length; m++) {
    refreshSection(buttons[m].closest('section'));
  }

  updateCounts(showHidden, showRemoved);
  recount();
}

// Restore urgency: the assignment moves back out of "Muted".
// Like "not urgent", the card is removed right away, without waiting for
// a collection — click it, and it's restored.
function restoreUrgency(e, link) {
  sendLinkViaBridge(e, link);

  var row = link.closest('.row');
  row.classList.add('done');
  link.textContent = WORDS.restored;

  setTimeout(function () {
    row.classList.add('dismissed');
    setTimeout(function () {
      var section = row.closest('section');
      row.remove();
      refreshSection(section);
    }, 300);
  }, 800);
  // With a bridge, sendLinkViaBridge above already cancelled the link
  // and sent this directly. Without one, it's left alone here — it
  // still needs to navigate to reach the notifier the old way.
}

// ── Settings ──
//
// WARNING: this code rides inside the template string. No backticks and
// no "dollar-curly-brace" interpolations — they would break the outer
// string.

// Closing the panel IS saving it: there's no Save button. Only when
// something actually changed since the page loaded, so opening it to look
// and closing again does nothing at all — no request, no reload. The
// settings that matter most to get right by accident (which classes are
// read, the Canvas address) don't act on being saved either, they wait
// for a fresh check; see pendingBanner and startPendingCheck below.
function toggleSettingsPanel() {
  var panel = document.getElementById('settings-panel');
  if (!panel) return;
  if (panel.hidden) {
    showSettingsMenu();
    panel.hidden = false;
    syncPages();
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  panel.hidden = true;
  syncPages();
  if (settingsDirty()) saveSettings();
}

// ── The sidebar's pages (appNav) ──
//
// The dashboard is the page itself; Workspace, the Grades center and
// Settings each open over it, and showPage closes the one that's open
// before opening the next, the way each one's own Close does (Settings
// saves as it closes, the workspace saves before it goes). Which page is
// showing is read from the panels rather than kept here, so the app's
// own calls (the menu bar's Open Workspace and Settings…) light up the
// right item too: every opener and closer ends in syncPages. A workspace
// that's still saving on its way out already counts as closed.
function currentPage() {
  var workspace = document.getElementById('workspace-panel');
  if (workspace && !workspace.hidden && !workspaceClosing) return 'workspace';
  var center = document.getElementById('grades-center');
  if (center && !center.hidden) return 'grades';
  var settings = document.getElementById('settings-panel');
  if (settings && !settings.hidden) return 'settings';
  return 'dashboard';
}
function showPage(name) {
  var from = currentPage();
  if (from === name) return;
  // One step Back, however many panels close and open on the way.
  var wasApplying = routeApplying;
  routeApplying = true;
  if (from === 'settings') toggleSettingsPanel();
  else if (from === 'grades') toggleGradesCenter(false);
  else if (from === 'workspace') closeWorkspace();
  if (name === 'settings') toggleSettingsPanel();
  else if (name === 'grades') toggleGradesCenter(true);
  else if (name === 'workspace') openWorkspace();
  routeApplying = wasApplying;
  syncPages();
}
// The arrow at the top: folds the sidebar down to its icons and back. Remembered as a
// setting (navCollapsed), fire-and-forget like the grades' Hide: it's
// already done on screen.
function toggleNav() {
  var nav = document.getElementById('app-nav');
  var button = document.getElementById('nav-toggle');
  var collapsed = !nav.classList.contains('collapsed');
  nav.classList.toggle('collapsed', collapsed);
  document.body.classList.toggle('nav-collapsed', collapsed);
  button.setAttribute('aria-expanded', String(!collapsed));
  button.title = button.getAttribute(collapsed ? 'data-expand' : 'data-collapse');
  dispatchAction('config', toBase64Url(JSON.stringify({ navCollapsed: collapsed })));
}
// Edit in the bottom right corner: the dashboard's edit mode, on and off.
// Leaving the Dashboard ends it.
function toggleDashEdit(on) {
  var editing = on === undefined ? !document.body.classList.contains('dash-editing') : on;
  var button = document.getElementById('dash-edit');
  document.body.classList.toggle('dash-editing', editing);
  button.setAttribute('aria-pressed', String(editing));
  button.querySelector('.dash-edit-label').textContent = button.getAttribute(editing ? 'data-done' : 'data-edit');
}
// Edit mode's Hide / Show on a card: the card greys out or comes back at
// once, and dashHidden is remembered, fire-and-forget like the sidebar's fold. Hiding
// the filters resets them first, so no box left unchecked keeps hiding
// assignments with nothing to show why. Esc ends edit mode, like Done.
function dashHiddenNow() {
  var off = [];
  var cards = document.querySelectorAll('.dash-card[data-dash-card]');
  for (var i = 0; i < cards.length; i++) if (cards[i].classList.contains('dash-off')) off.push(cards[i].getAttribute('data-dash-card'));
  return off;
}
function setDashCard(id, on) {
  var card = document.querySelector('.dash-card[data-dash-card="' + id + '"]');
  if (!card) return;
  if (!on && id === 'filters') resetFilters();
  card.classList.toggle('dash-off', !on);
  var button = card.querySelector('.dash-hide');
  button.textContent = button.getAttribute(on ? 'data-hide' : 'data-show');
  button.setAttribute('aria-pressed', String(!on));
  dispatchAction('config', toBase64Url(JSON.stringify({ dashHidden: dashHiddenNow() })));
}
function toggleDashCard(id) {
  var card = document.querySelector('.dash-card[data-dash-card="' + id + '"]');
  if (card) setDashCard(id, card.classList.contains('dash-off'));
}
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && document.body.classList.contains('dash-editing')) toggleDashEdit(false);
});
function syncPages() {
  var page = currentPage();
  document.body.setAttribute('data-page', page);
  if (page !== 'dashboard' && document.body.classList.contains('dash-editing')) toggleDashEdit(false);
  // The pages over the dashboard scroll inside themselves, not the page under them.
  document.body.style.overflow = page === 'grades' || page === 'workspace' ? 'hidden' : '';
  var items = document.querySelectorAll('.nav-item');
  for (var i = 0; i < items.length; i++) {
    if (items[i].getAttribute('data-page') === page) items[i].setAttribute('aria-current', 'page');
    else items[i].removeAttribute('aria-current');
  }
  syncUrl();
}
syncPages();

// ── The address ──
//
// Served by ClassDash's server, each page has an address of its own, so it can
// be bookmarked, Back works and a reload stays put (isPageRoute in 17-api.js
// lists them). The address follows the page rather than leading it: everything
// that changes the page ends in syncUrl, the app's menu items included. A page
// opened from disk has no addresses to go to.
var routesReady = false;   // until applyRoute has read the address it opened at
var routeApplying = false; // applying the address isn't a new place to go back to
function routeForPage() {
  var page = currentPage();
  if (page !== 'settings') return '/' + page;
  var open = document.querySelector('.settings-section:not([hidden])');
  if (!open) return '/settings';
  return '/settings/' + open.getAttribute('data-section').replace(/^svc-/, 'services/');
}
function syncUrl() {
  if (!routesReady || routeApplying) return;
  var route = routeForPage();
  if (route !== location.pathname) history.pushState(null, '', route + location.search);
}
function applyRoute() {
  if (location.protocol !== 'https:' || !window.history || !history.pushState) return;
  var parts = location.pathname.split('/').filter(Boolean);
  routeApplying = true;
  // "/" is wherever the page already is (the Grades center reopens itself after
  // a reload), and anything this page can't show ends up on the Dashboard.
  if (parts.length) {
    showPage(['workspace', 'grades', 'settings'].indexOf(parts[0]) >= 0 ? parts[0] : 'dashboard');
    if (parts[0] === 'settings' && currentPage() === 'settings') {
      var section = parts[1] === 'services' && parts[2] ? 'svc-' + parts[2] : parts[1];
      if (section && document.querySelector('.settings-section[data-section="' + section + '"]')) showSettingsSection(section);
      else showSettingsMenu();
    }
  }
  routeApplying = false;
  routesReady = true;
  var route = routeForPage();
  if (route !== location.pathname) history.replaceState(null, '', route + location.search);
}
window.addEventListener('popstate', applyRoute);

// The "some settings need a fresh check" notice's button. Starts the same
// quick pass the home API's reload does (Classroom and Canvas, no
// Edpuzzle window). The pass runs detached, so nothing reports back when
// it's done; the live updates further down reload the page once it has
// finished, and the notice is gone from that reload if the pass read the
// new values. Reverts on failure so it's obvious the click didn't go
// anywhere.
function startPendingCheck(link) {
  var original = link.textContent;
  link.textContent = WORDS.pendingChecking;
  if (!canAct()) {
    dispatchAction('reload', '');
    return;
  }
  dispatchAction('reload', '', function (res) {
    if (res && res.ok) return;
    link.textContent = (res && res.why) || WORDS.checkFailed;
    setTimeout(function () { link.textContent = original; }, 4000);
  });
}

// What Fresh check does while it IS the Stop button (see applyRunState and
// the click handler below). Disabled the instant it's clicked, not waiting
// on the round trip: stopCheck ends the collector process itself, so
// there's nothing further for THIS click to do, and the live updates below
// take the button back to Fresh check the normal way once the run's
// heartbeat actually stops, whether that takes a moment or (rarely) the
// full 30s staleness window.
function stopFreshCheck() {
  var button = document.getElementById('freshcheck-button');
  if (!button) return;
  button.disabled = true;
  dispatchAction('stopCheck', '', function (res) {
    if (res && res.ok && res.stopped === false) button.disabled = false; // nothing was running — try again is fine
  });
}

// The grade chart's hover readout (gradeHistoryChart): the dot at or left
// of the pointer, lit, with its date and grade above the line where the
// pointer is. One listener for
// every chart on the page.
function showGradeTip(e) {
  var svg = e.target && e.target.closest ? e.target.closest('.gc-history-chart') : null;
  var charts = document.querySelectorAll('.gc-history-chart');
  for (var c = 0; c < charts.length; c++) {
    if (charts[c] === svg) continue;
    var lit = charts[c].querySelector('rect.gc-tip-on');
    if (lit) lit.classList.remove('gc-tip-on');
    var other = charts[c].parentNode.querySelector('.gc-tip');
    if (other) other.hidden = true;
  }
  if (!svg) return;
  var dots = svg.querySelectorAll('rect[data-tip]');
  if (!dots.length) return;
  var box = svg.getBoundingClientRect();
  var scale = box.width ? svg.viewBox.baseVal.width / box.width : 1;
  var at = (e.clientX - box.left) * scale;
  var pick = dots[0];
  for (var i = 0; i < dots.length; i++) {
    if (Number(dots[i].getAttribute('x')) + 2 <= at) pick = dots[i];
  }
  for (var j = 0; j < dots.length; j++) dots[j].classList.toggle('gc-tip-on', dots[j] === pick);
  var tip = svg.parentNode.querySelector('.gc-tip');
  if (!tip) return;
  tip.textContent = pick.getAttribute('data-tip');
  tip.hidden = false;
  // Across with the pointer, up and down with the line, like Home
  // Assistant's history graphs: the line is flat at this grade until the
  // next change, so its height here is the lit dot's.
  var frame = svg.parentNode.getBoundingClientRect();
  var lineY = (Number(pick.getAttribute('y')) + 2) / scale + box.top - frame.top;
  tip.style.left = Math.round(e.clientX - frame.left) + 'px';
  tip.style.top = Math.round(lineY) + 'px';
}
document.addEventListener('mousemove', showGradeTip);
document.addEventListener('mouseleave', function () { showGradeTip({ target: null }); });

// Automatic checks off for a while, and back on (71-check-pause.js). What shows
// changes when the server says it did; only a failure is said here.
function pauseChecks(btn, minutes) { changeChecksPause(btn, 'pauseChecks', String(minutes)); }
function resumeChecks(btn) { changeChecksPause(btn, 'resumeChecks', ''); }
function changeChecksPause(btn, action, arg) {
  var says = btn.parentNode.querySelector('.checks-paused-result');
  btn.disabled = true;
  if (says) says.textContent = '';
  dispatchAction(action, arg, function (res) {
    btn.disabled = false;
    if (says && (!res || !res.ok)) says.textContent = WORDS.checksPauseFailed + (res && res.why ? ': ' + res.why : '');
  });
}

function toggleCheckStatusDetail() {
  var panel = document.getElementById('check-status-panel');
  if (!panel) return;
  panel.hidden = !panel.hidden;
}

// Hides right away, doesn't wait on the round trip — same optimistic-
// update pattern as hiding an overdue card. Worst case (the write
// somehow fails) the banner just comes back on the next real redraw,
// no worse than not dismissing it at all.
// A schedule heads-up: gone at once, and the app remembers it.
function dismissHeadsUp(btn) {
  dispatchAction('dismissHeadsUp', btn.getAttribute('data-key'));
  var banner = document.getElementById('schedule-banner');
  btn.closest('.schedule-heads-up').remove();
  if (banner && !banner.querySelector('.schedule-heads-up')) banner.hidden = true;
}

// What wasn't applied on the computer this one follows: read, and put away.
function dismissNotApplied() {
  dispatchAction('dismissNotApplied', '');
  document.getElementById('not-applied-banner').hidden = true;
}

// Updates card: Skip this version (dismissUpdate, 26-update-check.js). A
// newer one than it is offered again.
function skipUpdate(btn) {
  dispatchAction('dismissUpdate', btn.getAttribute('data-version'));
  var card = document.getElementById('updates-card');
  if (card) card.hidden = true;
  if (btn.closest('[data-section="update"]')) showSettingsMenu();
}

// Settings → Advanced → Beta versions: saved at once, then the app checks
// again with it (checkUpdates), and redraws when that's done.
function betaToggled() {
  saveSettings(function () { if (hasNativeBridge()) dispatchAction('checkUpdates', ''); });
}

// The update's page: Install. The app downloads it with its own progress
// panel and asks before it installs (installUpdate there); a plain browser
// tab can't, and says where it can.
function installUpdate(btn) {
  var note = document.getElementById('update-install-note');
  if (!hasNativeBridge()) {
    if (note) { note.textContent = WORDS.updateInstallAppOnly; note.hidden = false; }
    return;
  }
  btn.disabled = true;
  dispatchAction('installUpdate', '', function (res) {
    btn.disabled = false;
    if (!note) return;
    note.textContent = res && res.ok ? WORDS.updateInstallStarted : (res && res.why) || '';
    note.hidden = !note.textContent;
  });
}

// Switches which settings section is visible. Sections that aren't
// showing stay in the DOM, just hidden — saveSettings() walks every
// [data-key]/[data-bool-key] under #settings-panel regardless, so a
// value changed in a section you've since clicked away from still
// gets saved.
function showSettingsSection(name) {
  var sections = document.querySelectorAll('.settings-section');
  for (var i = 0; i < sections.length; i++) {
    sections[i].hidden = sections[i].getAttribute('data-section') !== name;
  }
  document.getElementById('settings-menu').hidden = true;
  window.scrollTo(0, 0);
  closeTrendStage();
  if (name === 'ai') refreshAiStates();
  if (name === 'api') watchDevices();
  if (name === 'sync') watchSync();
  syncUrl();
}

// ── Sync (Settings → Sync, see 58-sync.js) ──
//
// Drawn from what the app answers, not baked into the page, and asked for again
// while it's open: the other computer can connect or say yes at any moment. A form
// being filled in isn't redrawn underneath the person typing.
var syncFacts = null;     // the answer from pairing, for "which is the master?"
var syncError = '';
var syncNearbyList = null;
var syncPickedUrl = '';
var syncCodeShown = null;
var syncWatch = null;
var syncLastDrawn = '';
var syncRemoteTyped = null; // what didn't pass its test, left there to fix
var syncRemoteWorked = false;

function syncWhy(why) { return WORDS['syncWhy_' + why] || why || WORDS.syncWhy_unreachable; }
function syncFill(word, values) {
  var text = word;
  for (var k in values) text = text.split('{' + k + '}').join(values[k]);
  return text;
}
function syncEl(tag, className, text) {
  var el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
function syncButton(text, onClick) {
  var b = syncEl('button', 'mini-btn', text);
  b.type = 'button';
  b.setAttribute('data-app-only', '');
  b.disabled = !hasNativeBridge();
  b.onclick = onClick;
  return b;
}
function syncDo(action, arg, then) {
  syncError = '';
  dispatchAction(action, arg ? toBase64Url(JSON.stringify(arg)) : '', function (res) {
    if (res && res.ok === false) syncError = syncWhy(res.why);
    if (then) then(res || {});
    loadSync(true);
  });
}
function syncWhen(ms) {
  return new Date(ms).toLocaleString(WORDS.calendarLocale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function drawSyncChoice(body, facts) {
  body.appendChild(syncEl('h3', '', WORDS.syncWhichHead));
  body.appendChild(syncEl('p', 'hint', WORDS.syncWhichHint));
  if (!facts.sameAccount) body.appendChild(syncEl('p', 'sync-error', WORDS.syncOtherAccount));
  var row = syncEl('div', 'sync-choices');
  [['theirs', facts.theirs, facts.theirs.name], ['mine', facts.mine, facts.mine.name + ' (' + WORDS.syncThisComputer + ')']].forEach(function (side) {
    var card = syncEl('div', 'sync-choice');
    card.appendChild(syncEl('strong', '', side[2]));
    card.appendChild(syncEl('span', 'hint', side[1].lastCheck ? syncFill(WORDS.syncFactLastCheck, { when: syncWhen(side[1].lastCheck) }) : WORDS.syncFactNever));
    card.appendChild(syncEl('span', 'hint', syncFill(WORDS.syncFactCounts, { assignments: side[1].assignments, announcements: side[1].announcements })));
    if (facts.newer === side[0]) card.appendChild(syncEl('span', 'hint', WORDS.syncNewer));
    var other = side[0] === 'theirs' ? facts.mine : facts.theirs;
    card.appendChild(syncEl('span', 'hint', syncFill(WORDS.syncDataSetAside, { name: other.name })));
    var word = facts.sameAccount ? WORDS.syncMakeMaster : WORDS.syncContinueAnyway;
    card.appendChild(syncButton(syncFill(word, { name: side[1].name }), function () {
      if (side[0] === 'theirs') syncDo('syncFollow', { otherAccount: !facts.sameAccount }, function (res) { if (res.ok) syncFacts = null; });
      else syncDo('syncBeMaster', null, function (res) { if (res.ok) syncFacts = null; });
    }));
    row.appendChild(card);
  });
  body.appendChild(row);
  body.appendChild(syncButton(WORDS.syncCancel, function () { syncFacts = null; syncDo('syncCancel'); }));
}

function drawSyncConnect(body) {
  body.appendChild(syncEl('h3', '', WORDS.syncConnectHead));
  body.appendChild(syncEl('p', 'hint', WORDS.syncNearby));
  var nearby = syncEl('div', 'sync-nearby');
  (syncNearbyList || []).forEach(function (server) {
    var label = server.name + (server.role === 'master' ? ' · ' + WORDS.syncRoleMaster : server.role === 'follower' ? ' · ' + WORDS.syncRoleFollower : '');
    var b = syncButton(label, function () {
      syncPickedUrl = syncPickedUrl === server.url ? '' : server.url;
      document.getElementById('sync-address').value = syncPickedUrl;
      syncLastDrawn = '';
      loadSync(true);
    });
    b.setAttribute('aria-pressed', String(syncPickedUrl === server.url));
    // It would only say no: a computer that follows another can't be followed.
    if (server.role === 'follower') b.disabled = true;
    nearby.appendChild(b);
  });
  body.appendChild(nearby);
  if (syncNearbyList && !syncNearbyList.length) body.appendChild(syncEl('p', 'hint', WORDS.syncNoneNearby));
  var form = syncEl('form');
  form.innerHTML = '<label class="setting-row"><span class="field-name"></span><input type="text" id="sync-address" autocomplete="off" spellcheck="false"><span class="field-hint"></span></label>' +
    '<label class="setting-row"><span class="field-name"></span><input type="text" id="sync-code" autocomplete="off" spellcheck="false" placeholder="ABC-D2F"><span class="field-hint"></span></label>';
  var labels = form.querySelectorAll('label');
  labels[0].children[0].textContent = WORDS.syncAddress;
  labels[0].children[2].textContent = WORDS.syncAddressHint;
  labels[1].children[0].textContent = WORDS.syncCode;
  labels[1].children[2].textContent = WORDS.syncCodeHint;
  form.querySelector('#sync-address').value = syncPickedUrl;
  var go = syncButton(WORDS.syncConnect, null);
  go.type = 'submit';
  form.appendChild(go);
  form.onsubmit = function (e) {
    e.preventDefault();
    if (!hasNativeBridge()) return;
    go.textContent = WORDS.syncConnecting;
    go.disabled = true;
    var address = form.querySelector('#sync-address').value;
    var code = form.querySelector('#sync-code').value;
    syncLastDrawn = '';
    syncDo('syncPair', { url: address, code: code }, function (res) { if (res.ok) syncFacts = res; });
  };
  body.appendChild(form);
  body.appendChild(syncEl('h3', '', WORDS.syncFromOtherHead));
  if (syncCodeShown) {
    var box = syncEl('div', 'api-pair-code');
    box.appendChild(syncEl('span', 'api-pair-value', syncCodeShown));
    body.appendChild(box);
  }
  body.appendChild(syncButton(WORDS.syncMakeCode, function () {
    dispatchAction('pairCode', '', function (res) { if (res && res.ok) { syncCodeShown = res.code; syncLastDrawn = ''; loadSync(true); } });
  }));
}

function drawSyncFollowing(body, res) {
  var status = res.status, name = status.name;
  body.appendChild(syncEl('h3', '', syncFill(WORDS.syncFollowingHead, { name: name })));
  var line = document.getElementById('sync-status');
  if (line) body.appendChild(syncEl('p', 'hint', line.title));
  if (status.lastSync) body.appendChild(syncEl('p', 'hint', syncFill(WORDS.syncLastCopy, { when: syncWhen(status.lastSync) })));
  if (status.state === 'removed') body.appendChild(syncEl('p', 'sync-error', syncFill(WORDS.syncRemovedHint, { name: name })));
  if (status.state === 'otherAccount') body.appendChild(syncEl('p', 'sync-error', syncFill(WORDS.syncOtherAccountHint, { name: name })));
  var row = syncEl('label', 'setting-row');
  row.appendChild(syncEl('span', 'field-name', WORDS.syncRemoteUrl));
  var withValue = syncEl('span', 'field-with-value');
  var input = syncEl('input');
  input.type = 'text';
  input.id = 'sync-remote';
  input.spellcheck = false;
  input.value = syncRemoteTyped !== null ? syncRemoteTyped : (res.remoteUrl || '');
  withValue.appendChild(input);
  var saveRemote = syncButton(WORDS.syncSave, function () {
    saveRemote.disabled = true;
    saveRemote.textContent = WORDS.syncTesting;
    syncRemoteWorked = false;
    syncDo('syncSetRemote', { url: input.value }, function (answer) {
      syncLastDrawn = '';
      syncRemoteTyped = answer.ok === false ? input.value : null;
      syncRemoteWorked = !!(answer.ok && answer.url);
    });
  });
  withValue.appendChild(saveRemote);
  row.appendChild(withValue);
  row.appendChild(syncEl('span', 'field-hint', syncRemoteWorked ? WORDS.syncRemoteWorks : WORDS.syncRemoteHint));
  body.appendChild(row);
  var notifyRow = syncEl('label', 'setting-row');
  notifyRow.appendChild(syncEl('span', 'field-name', WORDS.syncNotify));
  var notify = syncEl('input', 'toggle');
  notify.type = 'checkbox';
  notify.id = 'sync-notify';
  notify.checked = !!res.notify;
  // Let go of, since the pane isn't redrawn while something in it has the focus.
  notify.onchange = function () { notify.blur(); syncDo('config', { followerNotify: notify.checked }); };
  notifyRow.appendChild(notify);
  notifyRow.appendChild(syncEl('span', 'field-hint', syncFill(WORDS.syncNotifyHint, { name: name })));
  body.appendChild(notifyRow);
  body.appendChild(syncEl('h3', '', WORDS.syncStopHead));
  var actions = syncEl('div', 'sync-actions');
  var stop = function (restore) {
    if (!confirm(syncFill(WORDS.syncStopConfirm, { name: name }))) return;
    syncDo('syncStop', { restore: restore });
  };
  actions.appendChild(syncButton(WORDS.syncStopKeep, function () { stop(false); }));
  if (res.setAside) actions.appendChild(syncButton(WORDS.syncStopRestore, function () { stop(true); }));
  body.appendChild(actions);
}

function drawSync(res) {
  var body = document.getElementById('sync-body');
  if (!body) return;
  // Unchanged, it's left alone, so what someone's typing isn't lost.
  var drawing = JSON.stringify([res.status && [res.status.state, res.status.via, res.status.waiting, res.status.lastSync], res.pending, res.proposal, res.followers, res.remoteUrl, res.notify, !!syncFacts, syncError, syncNearbyList]);
  if (drawing === syncLastDrawn) return;
  // "Last copied" moves every few seconds during a check.
  if (body.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  syncLastDrawn = drawing;
  body.textContent = '';
  if (syncError) body.appendChild(syncEl('p', 'sync-error', syncError));
  if (res.declined) body.appendChild(syncEl('p', 'sync-error', WORDS.syncDeclined));
  if (res.proposal) {
    body.appendChild(syncEl('h3', '', syncFill(WORDS.syncOfferHead, { name: res.proposal.name })));
    body.appendChild(syncEl('p', 'hint', syncFill(WORDS.syncOfferHint, { name: res.proposal.name })));
    var answer = syncEl('div', 'sync-actions');
    answer.appendChild(syncButton(syncFill(WORDS.syncOfferYes, { name: res.proposal.name }), function () { syncDo('syncAccept'); }));
    answer.appendChild(syncButton(WORDS.syncOfferNo, function () { syncDo('syncDecline'); }));
    body.appendChild(answer);
  } else if (res.status) {
    drawSyncFollowing(body, res);
  } else if (res.pending && res.pending.asked) {
    body.appendChild(syncEl('p', 'hint', syncFill(WORDS.syncAsked, { name: res.pending.name })));
    body.appendChild(syncButton(WORDS.syncCancel, function () { syncDo('syncCancel'); }));
  } else if (res.pending && syncFacts) {
    drawSyncChoice(body, syncFacts);
  } else if (res.pending) {
    // Paired before the page last reloaded: the facts are asked for again.
    dispatchAction('syncFacts', '', function (facts) {
      if (facts && facts.ok) { syncFacts = facts; syncLastDrawn = ''; loadSync(true); }
    });
  } else if (res.followers.length) {
    body.appendChild(syncEl('h3', '', WORDS.syncMasterNote));
    body.appendChild(syncEl('p', 'hint', WORDS.syncFollowersHead));
    var list = syncEl('ul', 'api-device-list');
    res.followers.forEach(function (d) {
      var item = syncEl('li');
      var text = syncEl('span', 'api-device-text', d.name);
      if (d.lastUsed) text.appendChild(syncEl('span', 'api-device-when', WORDS.apiDeviceUsed.replace('{when}', deviceWhen(d.lastUsed))));
      item.appendChild(text);
      item.appendChild(syncButton(WORDS.apiDeviceRemove, function () {
        if (confirm(WORDS.apiConfirmRemove.replace('{name}', d.name))) dispatchAction('revokeDevice', d.id, function () { loadSync(true); });
      }));
      list.appendChild(item);
    });
    body.appendChild(list);
  } else {
    drawSyncConnect(body);
  }
}

function loadSync() {
  if (!canAct()) return;
  dispatchAction('syncStatus', '', function (res) { if (res && res.ok) drawSync(res); });
}

function watchSync() {
  loadSync();
  if (hasNativeBridge() && syncNearbyList === null) {
    dispatchAction('syncNearby', '', function (res) {
      syncNearbyList = (res && res.servers) || [];
      loadSync();
    });
  }
  if (syncWatch) return;
  syncWatch = setInterval(function () {
    var section = document.querySelector('.settings-section[data-section="sync"]');
    var panel = document.getElementById('settings-panel');
    if (!section || section.hidden || (panel && panel.hidden)) {
      clearInterval(syncWatch);
      syncWatch = null;
      return;
    }
    loadSync();
  }, 3000);
}

function openSyncSettings() {
  showPage('settings');
  showSettingsSection('sync');
}

// ── Paired devices (Settings → API) ──
//
// Asked for when the section opens, not baked into the page: a device can
// pair at any moment, from another device, without anything redrawing the
// page. See 23-api-security.js for how pairing works.
var pairWatch = null;
var pairDeviceCount = 0;

function deviceWhen(ms) {
  return ms ? new Date(ms).toLocaleDateString(WORDS.calendarLocale, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

function renderDevices(devices) {
  var list = document.getElementById('api-device-list');
  if (!list) return;
  list.textContent = '';
  if (!devices.length) {
    var none = document.createElement('li');
    none.className = 'api-device-none';
    none.textContent = WORDS.apiNoDevices;
    list.appendChild(none);
    return;
  }
  devices.forEach(function (d) {
    var item = document.createElement('li');
    var text = document.createElement('span');
    text.className = 'api-device-text';
    text.textContent = d.name;
    var when = document.createElement('span');
    when.className = 'api-device-when';
    when.textContent = WORDS.apiDevicePaired.replace('{when}', deviceWhen(d.created)) +
      (d.lastUsed ? ' · ' + WORDS.apiDeviceUsed.replace('{when}', deviceWhen(d.lastUsed)) : '');
    text.appendChild(when);
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'mini-btn';
    remove.setAttribute('data-app-only', '');
    remove.textContent = WORDS.apiDeviceRemove;
    remove.disabled = !hasNativeBridge();
    remove.onclick = function () { removeDevice(d); };
    item.appendChild(text);
    item.appendChild(remove);
    list.appendChild(item);
  });
}

function loadDevices(then) {
  if (!canAct()) return;
  dispatchAction('devices', '', function (res) {
    if (!res || !res.ok) return;
    renderDevices(res.devices || []);
    if (then) then(res);
  });
}

// While Settings → API is open, the list is asked for again every few
// seconds: a device can pair, sign out or be removed from somewhere else
// (signing out on a paired browser removes its key), and nothing tells
// this page. Stops by itself once the section is closed.
var devicesWatch = null;
function watchDevices() {
  loadDevices(resumePairing);
  if (devicesWatch) return;
  devicesWatch = setInterval(function () {
    var section = document.querySelector('.settings-section[data-section="api"]');
    var panel = document.getElementById('settings-panel');
    if (!section || section.hidden || (panel && panel.hidden)) {
      clearInterval(devicesWatch);
      devicesWatch = null;
      return;
    }
    if (!pairWatch) loadDevices();
  }, 5000);
}

function showPairState(code, note, canCancel) {
  var box = document.getElementById('api-pair-code');
  document.getElementById('api-pair-value').textContent = code || '';
  document.getElementById('api-pair-note').textContent = note;
  document.getElementById('api-pair-cancel').hidden = !(code || canCancel);
  box.hidden = false;
}

// Bumped whenever the watch stops, so an answer still on its way from before
// that can't act afterwards: one arriving just after Cancel would see no code
// waiting and put the box back, saying the code ran out.
var pairGeneration = 0;
function stopPairWatch() {
  pairGeneration++;
  if (pairWatch) clearInterval(pairWatch);
  pairWatch = null;
}

// Watches a waiting code being used (or running out), then shows which device
// it became.
function startPairWatch() {
  var mine = pairGeneration;
  loadDevices(function (first) {
    if (mine !== pairGeneration) return;
    pairDeviceCount = (first.devices || []).length;
    pairWatch = setInterval(function () {
      loadDevices(function (now) {
        if (mine !== pairGeneration) return;
        if (now.pairing && now.pairing.waiting) return;
        stopPairWatch();
        var devices = now.devices || [];
        if (devices.length > pairDeviceCount) showPairState('', WORDS.apiPairDone.replace('{name}', devices[devices.length - 1].name));
        else showPairState('', WORDS.apiPairExpired);
      });
    }, 2000);
  });
}

// A code outlives the page that made it (a reload loses the box), and only its
// hash is kept, so it can't be shown again. It can still be cancelled.
function resumePairing(res) {
  if (pairWatch || !hasNativeBridge() || !res.pairing || !res.pairing.waiting) return;
  if (document.getElementById('api-pair-value').textContent) return;
  var minutes = Math.max(1, Math.ceil((res.pairing.expires - Date.now()) / 60000));
  showPairState('', WORDS.apiPairWaiting.replace('{minutes}', minutes), true);
  startPairWatch();
}

// Makes a code, shows it, and watches it.
function pairDevice() {
  stopPairWatch();
  var mine = pairGeneration;
  dispatchAction('pairCode', '', function (res) {
    if (mine !== pairGeneration || !res || !res.ok || !res.code) return;
    var minutes = Math.round((res.expires - Date.now()) / 60000);
    showPairState(res.code, WORDS.apiPairNote.replace('{minutes}', minutes));
    startPairWatch();
  });
}

function cancelPairing() {
  stopPairWatch();
  document.getElementById('api-pair-code').hidden = true;
  document.getElementById('api-pair-value').textContent = '';
  // If it didn't go through the code still works, so it comes back to say so.
  dispatchAction('pairCancel', '', function (res) {
    if (!res || !res.ok) loadDevices(resumePairing);
  });
}

function removeDevice(d) {
  if (!confirm(WORDS.apiConfirmRemove.replace('{name}', d.name))) return;
  dispatchAction('revokeDevice', d.id, function () { loadDevices(); });
}

// Shown to a paired device: the server took the access key out of this
// page (see pageForDevice in 17-api.js), so its field says why instead.
if (window.classdashPairedDevice) {
  var pairedTokenField = document.getElementById('api-token-field');
  var pairedTokenRow = pairedTokenField && pairedTokenField.closest('.setting-row');
  if (pairedTokenRow) pairedTokenRow.hidden = true;
  var pairedHere = document.getElementById('api-paired-here');
  if (pairedHere) pairedHere.hidden = false;
}
// The back arrow (and Esc): from a section back to the menu, with the row
// it came from focused so the keyboard picks up where it was.
function showSettingsMenu() {
  var open = document.querySelector('.settings-section:not([hidden])');
  var sections = document.querySelectorAll('.settings-section');
  for (var i = 0; i < sections.length; i++) sections[i].hidden = true;
  document.getElementById('settings-menu').hidden = false;
  window.scrollTo(0, 0);
  var row = open && document.querySelector('.settings-row[data-open="' + open.getAttribute('data-section') + '"]');
  if (row) row.focus();
  syncUrl();
}
// The back arrow and Esc: a service's page goes back to Services, a
// section to the menu, with what was opened focused again.
function settingsBack() {
  var open = document.querySelector('.settings-section:not([hidden])');
  var parent = open && open.getAttribute('data-parent');
  if (!parent) { showSettingsMenu(); return; }
  showSettingsSection(parent);
  var card = document.querySelector('[data-svc-card="' + open.getAttribute('data-section').replace(/^svc-/, '') + '"]');
  if (card) card.focus();
}
document.addEventListener('keydown', function (e) {
  var panel = document.getElementById('settings-panel');
  if (e.key === 'Escape' && panel && !panel.hidden && document.getElementById('settings-menu').hidden) settingsBack();
});

// A repair's popup (repairBody): its <template>, copied in, so what it
// says is whatever the notices piece last drew.
function openRepair(id) {
  var all = document.querySelectorAll('template[data-repair-body]'), tpl = null;
  for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-repair-body') === id) tpl = all[i];
  var dialog = document.getElementById('repair-dialog'), box = document.getElementById('repair-box');
  if (!tpl || !dialog || !box) return;
  box.innerHTML = '';
  box.appendChild(document.importNode(tpl.content, true));
  dialog.hidden = false;
  var first = box.querySelector('.repair-actions button:last-child, .repair-actions a');
  if (first) first.focus();
}
function closeRepair() {
  var dialog = document.getElementById('repair-dialog');
  if (dialog) dialog.hidden = true;
}
document.addEventListener('keydown', function (e) {
  var dialog = document.getElementById('repair-dialog');
  if (e.key === 'Escape' && dialog && !dialog.hidden) { e.stopImmediatePropagation(); closeRepair(); }
}, true);

// + Add service: the services that aren't on yet. Picking one turns it on
// (Canvas with both its ways, as a new install has them) and opens its
// page to fill in; the calendar feed is set up in Settings → Calendar.
function toggleAddService(open) {
  var menu = document.getElementById('svc-add-menu');
  var show = open === undefined ? menu.hidden : open;
  menu.hidden = !show;
  document.getElementById('svc-add-btn').setAttribute('aria-expanded', String(show));
}
function setService(id, on) {
  var box = function (key) { var b = document.querySelector('[data-bool-key="' + key + '"]'); if (b) b.checked = on; };
  if (id === 'classroom') box('classroomEnabled');
  else if (id === 'canvas') { box('canvasSsoEnabled'); box('canvasApiEnabled'); }
  else if (id === 'edpuzzle') box('edpuzzleEnabled');
  else if (id === 'q') { document.querySelector('[data-key="gradesProvider"]').value = on ? 'q' : 'none'; updateGradesRows(); }
  updateSourceRows();
  autoSave();
}
// A service added here that signs in through ClassDash's browser asks for
// that first: its page starts "setting up", with what comes after the
// sign-in step hidden until Sign In… (or "Already signed in") is clicked.
// Opened from its card later, the page is all there, the step included.
function addService(id) {
  toggleAddService(false);
  if (id === 'calendar') { showSettingsSection('calendar'); return; }
  setService(id, true);
  var section = document.querySelector('[data-section="svc-' + id + '"]');
  // On a follower the sign-in is the master's to do, so nothing waits for it.
  var step = section && section.querySelector('.svc-sign-in-step');
  if (step && !step.closest('.on-master')) section.classList.add('svc-setting-up');
  showSettingsSection('svc-' + id);
}
// A service found after a sign-in: set up like + Add service, minus the
// sign-in step, since finding it showed the sign-in already works.
function setUpFound(id) {
  addService(id);
  var section = document.querySelector('[data-section="svc-' + id + '"]');
  if (section) section.classList.remove('svc-setting-up');
  var row = document.querySelector('[data-svc-found="' + id + '"]');
  if (row) row.hidden = true;
}
function ignoreFound(button, id) {
  button.disabled = true;
  dispatchAction('ignoreFound', id, function (res) {
    var row = document.querySelector('[data-svc-found="' + id + '"]');
    if (res && res.ok && row) row.hidden = true;
    else button.disabled = false;
  });
}
// Settings → Sign-ins: try again which services the sign-ins work for.
// It runs on its own; what it finds shows under Services once it's done.
function lookAgain(button) {
  var original = button.textContent;
  button.disabled = true;
  button.textContent = WORDS.lookingAgain;
  dispatchAction('discover', '', function () {
    setTimeout(function () { button.disabled = false; button.textContent = original; }, 4000);
  });
}
function continueSetup(button) {
  var section = button.closest('[data-section]');
  if (section) section.classList.remove('svc-setting-up');
}
function removeService(id) {
  setService(id, false);
  var section = document.querySelector('[data-section="svc-' + id + '"]');
  if (section) section.classList.remove('svc-setting-up');
  showSettingsSection('services');
}

// Reveals a masked field (email, Canvas address) the same way a password
// field's own show/hide button does. The button sits right after the
// input in the markup, so previousElementSibling always reaches it.
function toggleReveal(button) {
  var input = button.previousElementSibling;
  if (!input) return;
  input.type = input.type === 'password' ? 'text' : 'password';
}

// Live label for the "how long counts as inactive" slider, as it's
// dragged. WORDS.monthWord/monthsWord are set to the same "мес." for
// both singular and plural in Russian on purpose (see the comment on
// them in 18-language.js) — this stays a plain singular/plural check
// either way, it just happens to pick the identical string in Russian.
// Where the slider's filled part ends, as 0..1 — read by the track's
// gradient (see the slider CSS). No regexes: this rides in a template
// string, where an escape would be mangled at build time.
function syncSliderFill(slider) {
  var span = Number(slider.max) - Number(slider.min);
  slider.style.setProperty('--pct', span > 0 ? (Number(slider.value) - Number(slider.min)) / span : 0);
}

(function () {
  var sliders = document.querySelectorAll('input[type="range"]');
  for (var i = 0; i < sliders.length; i++) syncSliderFill(sliders[i]);
})();

function updatePhotosLabel(slider) {
  syncSliderFill(slider);
  var label = slider.nextElementSibling;
  if (label) label.textContent = slider.value == 0 ? WORDS.photosOff : WORDS.photosPerClass.replace('{n}', slider.value);
}

function updateStaleMonthsLabel(slider) {
  syncSliderFill(slider);
  var label = slider.nextElementSibling;
  if (!label) return;
  var n = slider.value;
  label.textContent = n + ' ' + (n == 1 ? WORDS.monthWord : WORDS.monthsWord);
}

// Shows the fields each ticked source needs and hides the rest: the email
// is Google Classroom's, the Canvas address is either Canvas way's, the
// access token is the API's. Hidden fields are still saved with the rest.
function updateSourceRows() {
  var on = function (key) {
    var box = document.querySelector('[data-bool-key="' + key + '"]');
    return !!(box && box.checked);
  };
  var provider = document.querySelector('[data-key="gradesProvider"]');
  var services = {
    classroom: on('classroomEnabled'),
    canvas: on('canvasSsoEnabled') || on('canvasApiEnabled'),
    edpuzzle: on('edpuzzleEnabled'),
    q: !!provider && provider.value === 'q'
  };
  var needs = {
    canvasApi: on('canvasApiEnabled'),
    canvasSso: on('canvasSsoEnabled'),
    browser: on('classroomEnabled') || on('edpuzzleEnabled') || on('canvasSsoEnabled')
  };
  var rows = document.querySelectorAll('[data-needs]');
  for (var i = 0; i < rows.length; i++) {
    rows[i].hidden = !needs[rows[i].getAttribute('data-needs')];
  }
  // A card for each service that's on, and + Add service offers the rest.
  // The calendar feed's card and menu item are drawn as they are: it's
  // set up in Settings → Calendar, not turned on here.
  var any = false;
  for (var id in services) {
    var card = document.querySelector('[data-svc-card="' + id + '"]');
    if (card) card.hidden = !services[id];
    var add = document.querySelector('[data-svc-add="' + id + '"]');
    if (add) add.hidden = services[id];
    any = any || services[id];
  }
  var calendarCard = document.querySelector('[data-svc-card="calendar"]');
  var none = document.getElementById('svc-none');
  if (none) none.hidden = any || !!(calendarCard && !calendarCard.hidden);
  // The setup buttons drive native dialogs (a file picker, the browser
  // window), so they only exist inside the app; in a plain browser tab they
  // stay hidden, and the browser path is an ordinary text field again.
  if (!hasNativeBridge()) {
    var nativeOnly = document.querySelectorAll('[data-native-only]');
    for (var n = 0; n < nativeOnly.length; n++) nativeOnly[n].hidden = true;
  }
  var pathField = document.querySelector('[data-key="browserPath"]');
  if (pathField) pathField.readOnly = hasNativeBridge();
}

// ── Setup: the browser and signing in ──
//
// Both drive native dialogs, so both go through the bridge and only exist
// inside the app. The native side never writes settings.json for these: it
// answers with the path, the page puts it in its own field, and it's saved
// with everything else when the panel closes — a write to the file underneath
// an open panel would just be overwritten by that panel's next save.
// (browserState is in the "page-values" script.)

// The name of the browser a path points at — a copy of browserNameFromPath in
// 08-page.js's own code, written without regexes or backslash literals
// because this whole script sits inside a template literal.
function browserNameFromPath(p) {
  var bs = String.fromCharCode(92);
  var parts = p.split('/').join(bs).split(bs);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i].slice(-4).toLowerCase() === '.app') return parts[i].slice(0, -4);
  }
  var last = parts[parts.length - 1] || '';
  return last.slice(-4).toLowerCase() === '.exe' ? last.slice(0, -4) : last;
}

function refreshBrowserLabel() {
  var label = document.getElementById('browser-current');
  var field = document.querySelector('[data-key="browserPath"]');
  if (!label || !field) return;
  var path = field.value.trim();
  label.textContent = path ? browserNameFromPath(path)
    : (browserState.ownBrave ? WORDS.browserOwnBrave : WORDS.browserSystemChrome);
}

function setBrowserPath(path) {
  var field = document.querySelector('[data-key="browserPath"]');
  if (field) field.value = path;
  refreshBrowserLabel();
}

// The "set up a browser" dialog: install Brave, use Chrome, or pick one.
function setupBrowser() {
  dispatchAction('setupBrowser', '', function (res) {
    if (!res || !res.ok) return;
    if (res.installedBrave) browserState.ownBrave = true;
    // null means nothing about the path changed; "" means clear it.
    if (res.browserPath !== null && res.browserPath !== undefined) setBrowserPath(res.browserPath);
    else refreshBrowserLabel();
  });
}

// Advanced: just the file picker.
function chooseBrowserApp() {
  dispatchAction('pickBrowserApp', '', function (res) {
    if (res && res.ok && res.browserPath) setBrowserPath(res.browserPath);
  });
}

function clearBrowserPath() {
  setBrowserPath('');
}

// ── Calendar ──
//
// The app's file picker chooses the PDF and 32-calendar-pdf.js reads and
// saves it (pickCalendarPdf). This draws one month at a time; what each mark
// means and any day clicked are saved at once (saveCalendar), so nothing
// waits on a button that a reload could lose. The month being looked at is
// kept for the tab, since the page reloads itself after a save.
var calendarData = JSON.parse((document.getElementById('calendar-saved') || {}).textContent || 'null');
var calendarMonth = null;
var CALENDAR_MARK_SYMBOLS = { circle: '◯', slash: '╱', triangle: '△', X: 'X', '*': '*' };
var CALENDAR_CYCLE = ['noSchool', 'minimumDay', 'normal'];

function calendarRemember(key, value) {
  try { if (value === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, value); } catch (e) {}
  return null;
}

function showCalendarError(message) {
  var box = document.getElementById('calendar-error');
  box.textContent = message || '';
  box.hidden = !message;
}

function importCalendarPdf(button) {
  var original = button.textContent;
  button.textContent = WORDS.calendarReading;
  button.disabled = true;
  showCalendarError('');
  dispatchAction('pickCalendarPdf', '', function (res) {
    button.textContent = original;
    button.disabled = false;
    if (!res || res.cancelled) return;
    if (!res.ok || !res.calendar) {
      showCalendarError(WORDS.calendarErrors[res.why] || WORDS.calendarErrors.unreadable);
      return;
    }
    calendarData = res.calendar;
    calendarMonth = null;
    calendarIcsIndex = null;
    document.getElementById('calendar-source').textContent = res.calendar.read.file || '';
    calendarRemember('calendarMonth', '');
    button.textContent = WORDS.calendarReadAnother;
    document.getElementById('calendar-empty').hidden = true;
    document.getElementById('calendar-remove').hidden = false;
    renderCalendar();
  });
}

// The feed: Save fetches it at once (an empty link removes it), Read again
// fetches it again. Both answer with the whole calendar to draw.
// Settings → AI fills itself in: each AI's state beside its name (ready,
// with how many models; or what it still needs), from the same aiChoices
// the model pickers ask. Asked the first time the section is shown, after
// Look again and after a Test; the scan's picker is made then too.
var aiChoicesAsking = null;
function askAiChoices() {
  // The picker and the states open together: one look for both.
  if (!aiChoicesAsking) {
    aiChoicesAsking = new Promise(function (done) { dispatchAction('aiChoices', '', done); });
    aiChoicesAsking.then(function () { aiChoicesAsking = null; });
  }
  return aiChoicesAsking;
}
var aiScanPicker = null;
var aiStatesShown = false;
function refreshAiStates(again) {
  if (!canAct() || (aiStatesShown && !again)) return;
  aiStatesShown = true;
  var found = document.getElementById('ai-found');
  var look = document.getElementById('ai-look');
  found.textContent = WORDS.aiLooking;
  look.disabled = true;
  var scanSlot = document.getElementById('ai-scan-pick');
  if (!aiScanPicker && scanSlot) {
    aiScanPicker = modelPicker(scanSlot, {
      words: WORDS, which: 'scan', off: true, down: true,
      ask: function (action, arg) { return action === 'aiChoices' ? askAiChoices() : new Promise(function (done) { dispatchAction(action, arg, done); }); },
    });
  } else if (again && aiScanPicker) aiScanPicker.reload();
  askAiChoices().then(function (r) {
    look.disabled = false;
    found.textContent = '';
    if (!r || !r.ok) return;
    var count = function (n) { return n === 1 ? WORDS.aiModelOne : WORDS.aiModelsCount.split('{n}').join(String(n)); };
    r.providers.forEach(function (p) {
      var state = document.querySelector('.ai-prov[data-ai="' + p.id + '"] .ai-state');
      if (!state) return;
      state.textContent = p.ok ? '✓ ' + (p.stopped ? WORDS.aiFoundryStopped : p.models.length && p.local ? count(p.models.length) : WORDS.aiReady)
        : p.why === 'signedOut' ? WORDS[p.id === 'codex' ? 'aiCodexSignedOut' : 'aiClaudeCodeSignedOut']
        : p.why === 'unavailable' ? WORDS.aiUnavailable + ' ' + p.detail
        : WORDS['mpWhy_' + p.why] || '';
      state.classList.toggle('ready', !!p.ok);
    });
  });
}

// Test and its saving first: the panel is saved, then the AI asked, so
// the key never travels in the test's own message (the apps log those)
// and what's tested is what will be used. A cloud AI whose box isn't
// ticked isn't saved or asked. show() says what went wrong; then() runs
// once it's saved, with whether it was.
function aiSaveFirst(id, show, then) {
  if (!canAct()) { show(WORDS.aiTestNeedsApp, true); return false; }
  var box = document.querySelector('[data-key="aiAgreed"][value="' + id + '"]');
  if (box && !box.checked) { show(WORDS.aiAgreeFirst, true); return false; }
  var sent = JSON.stringify(collectSettings());
  dispatchAction('config', toBase64Url(sent), function (res) {
    if (!res || !res.ok || (res.rejected && res.rejected.length)) {
      var why = res && (res.why || (res.rejected && res.rejected.join('; ')));
      show(WORDS.saveFailed + (why ? ': ' + why : ''), true);
      then(false);
      return;
    }
    settingsBaseline = sent;
    then(true);
  });
  return true;
}

// ── The Grades center ──

${require('./51-model-picker.js').SCRIPT}
${require('./72-final-calculator.js').SCRIPT}
function toggleGradesCenter(open) {
  var panel = document.getElementById('grades-center');
  if (!panel) return;
  if (open) closeTrendStage();
  panel.hidden = !open;
  syncPages();
  if (open) { finalCalcHidden(); drawGradesChat(); gradesPicker(); var q = document.getElementById('gc-question'); if (q && !q.disabled) q.focus(); }
}
// The chat's model picker (51-model-picker.js), made the first time the
// center opens. A pick reloads the page, so whether the chat can ask (and
// a cloud AI's grades box) is drawn for the new AI.
var gradesPickerMade = false;
function gradesPicker() {
  var host = document.getElementById('gc-pick');
  if (gradesPickerMade || !host || !canAct()) return;
  gradesPickerMade = true;
  modelPicker(host, {
    words: WORDS,
    ask: function (action, arg) { return new Promise(function (done) { dispatchAction(action, arg, done); }); },
    onPick: function () {
      try { sessionStorage.setItem('classdash-open-grades-center', '1'); } catch (e) {}
      location.reload();
    },
  });
}
// "F students are inventors" (inventorDesk): the Chromebook and the graphite
// (#gc-lead) drag around the desk; the graphite let go by the Chromebook's side port goes
// in, the Chromebook smokes (thicker toward the end, red and shaking for
// the last 5 s), and after 30 s it blows up. New Chromebook starts over.
var INVENT_MS = 30000, INVENT_PX = ${INVENTOR_PX};
var inventTimers = [];
function inventLater(fn, ms) { inventTimers.push(setTimeout(fn, ms)); }
function inventorDrag() {
  var desk = document.getElementById('gc-desk');
  if (!desk) return;
  var box = document.getElementById('gc-invent');
  desk.addEventListener('pointerdown', function (e) {
    var item = e.target.closest && e.target.closest('.gc-drag');
    if (!item || box.classList.contains('gc-smoking') || box.classList.contains('gc-done')) return;
    e.preventDefault();
    var d = desk.getBoundingClientRect(), r = item.getBoundingClientRect();
    var dx = e.clientX - r.left, dy = e.clientY - r.top;
    var pad = item.classList.contains('gc-lead') ? 8 : 0;
    item.classList.add('gc-held');
    try { item.setPointerCapture(e.pointerId); } catch (err) {}
    function move(ev) {
      var x = Math.max(0, Math.min(ev.clientX - d.left - dx, d.width - r.width)), y = Math.max(0, Math.min(ev.clientY - d.top - dy, d.height - r.height));
      item.style.left = (x + pad) + 'px'; item.style.top = (y + pad) + 'px';
    }
    function up() {
      item.classList.remove('gc-held');
      item.removeEventListener('pointermove', move); item.removeEventListener('pointerup', up); item.removeEventListener('pointercancel', up);
      if (leadAtPort()) inventorInsert();
    }
    item.addEventListener('pointermove', move); item.addEventListener('pointerup', up); item.addEventListener('pointercancel', up);
  });
}
inventorDrag();
// The lead's tip (its left end) within 14px of the port.
function leadAtPort() {
  var port = document.querySelector('#gc-cb .gc-cb-port'), lead = document.querySelector('#gc-lead svg');
  if (!port || !lead) return false;
  var p = port.getBoundingClientRect(), l = lead.getBoundingClientRect(), slack = 14;
  return l.width > 0 && Math.abs(l.left - p.right) <= slack + p.width && l.bottom >= p.top - slack && l.top <= p.bottom + slack;
}
function inventorInsert() {
  var box = document.getElementById('gc-invent'), cb = document.getElementById('gc-cb'), lead = document.getElementById('gc-lead');
  if (!box || box.classList.contains('gc-smoking') || box.classList.contains('gc-done')) return;
  // Into the port (chromebookSvg: the deck's right edge, grid column 28,
  // row 16), the lead's 2 rows centered on the port's 1.
  lead.style.left = (cb.offsetLeft + 28 * INVENT_PX) + 'px';
  lead.style.top = (cb.offsetTop + 15.5 * INVENT_PX) + 'px';
  box.classList.add('gc-smoking');
  trendFound('inventors');
  var started = Date.now();
  (function puff() {
    if (!box.classList.contains('gc-smoking')) return;
    inventorPuff(cb.offsetLeft + 29 * INVENT_PX, cb.offsetTop + 15 * INVENT_PX);
    if (Date.now() - started > INVENT_MS / 3) inventorPuff(cb.offsetLeft + (5 + Math.random() * 20) * INVENT_PX, cb.offsetTop + 12 * INVENT_PX);
    var left = INVENT_MS - (Date.now() - started);
    inventLater(puff, Math.max(90, 450 * left / INVENT_MS));
  })();
  inventLater(function () { box.classList.add('gc-hot'); }, INVENT_MS - 5000);
  inventLater(inventorBoom, INVENT_MS);
}
function inventorPuff(x, y) {
  var desk = document.getElementById('gc-desk'), p = document.createElement('div');
  p.className = 'gc-puff';
  p.style.left = x + 'px'; p.style.top = y + 'px';
  p.style.setProperty('--dx', Math.round(Math.random() * 40 - 20) + 'px');
  desk.appendChild(p);
  inventLater(function () { p.remove(); }, 2300);
}
function inventorBoom() {
  var box = document.getElementById('gc-invent'), desk = document.getElementById('gc-desk'), cb = document.getElementById('gc-cb');
  if (!box) return;
  inventTimers.forEach(clearTimeout); inventTimers = [];
  box.classList.remove('gc-smoking', 'gc-hot');
  box.classList.add('gc-done');
  var cx = cb.offsetLeft + 15 * INVENT_PX, cy = cb.offsetTop + 10 * INVENT_PX, colors = ['#ffdd33', '#ff8a1f', '#e0401a', '#555a62'];
  var flash = document.createElement('div');
  flash.className = 'gc-flash';
  desk.appendChild(flash);
  for (var i = 0; i < 40; i++) {
    var s = document.createElement('div'), a = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 120;
    s.className = 'gc-spark';
    s.style.left = cx + 'px'; s.style.top = cy + 'px'; s.style.background = colors[i % colors.length];
    s.style.setProperty('--dx', Math.round(Math.cos(a) * dist) + 'px');
    s.style.setProperty('--dy', Math.round(Math.sin(a) * dist) + 'px');
    desk.appendChild(s);
  }
  inventLater(function () { desk.querySelectorAll('.gc-spark, .gc-flash, .gc-puff').forEach(function (x) { x.remove(); }); }, 1000);
}
function inventorReset() {
  var box = document.getElementById('gc-invent'), desk = document.getElementById('gc-desk');
  if (!box) return;
  inventTimers.forEach(clearTimeout); inventTimers = [];
  desk.querySelectorAll('.gc-spark, .gc-flash, .gc-puff').forEach(function (x) { x.remove(); });
  box.classList.remove('gc-smoking', 'gc-hot', 'gc-done');
  desk.querySelectorAll('.gc-drag').forEach(function (x) { var at = x.dataset.start.split(','); x.style.left = at[0] + 'px'; x.style.top = at[1] + 'px'; });
}
${trends.SCRIPT}
document.addEventListener('keydown', function (e) {
  var panel = document.getElementById('grades-center');
  if (e.key === 'Escape' && panel && !panel.hidden) toggleGradesCenter(false);
});

var gradesChat = null;
function drawGradesChat(extra) {
  var box = document.getElementById('gc-chat');
  if (!box) return;
  if (gradesChat === null) {
    try { gradesChat = JSON.parse(document.getElementById('gc-saved').textContent) || []; } catch (e) { gradesChat = []; }
  }
  box.textContent = '';
  var list = gradesChat.concat(extra || []);
  for (var i = 0; i < list.length; i++) {
    var m = document.createElement('div');
    m.className = 'gc-msg ' + (list[i].role === 'ai' ? 'ai' : 'user') + (list[i].pending ? ' pending' : '') + (list[i].live ? ' gc-live' : '');
    // Its thinking, when the model sent some, folded up above the answer;
    // open while it's still being written.
    if (list[i].thinking) m.appendChild(thoughtFold(list[i].thinking, !!list[i].live));
    var said = document.createElement('span');
    said.className = 'gc-said';
    said.textContent = list[i].text;
    m.appendChild(said);
    box.appendChild(m);
  }
  box.scrollTop = box.scrollHeight;
}
function thoughtFold(text, open) {
  var fold = document.createElement('details');
  fold.className = 'gc-thought';
  fold.open = open;
  var head = document.createElement('summary');
  head.textContent = WORDS.gcThought;
  var body = document.createElement('div');
  body.textContent = text;
  fold.appendChild(head); fold.appendChild(body);
  return fold;
}
// The live answer, updated in place rather than redrawn: the reader's
// scroll position in the chat and in the thinking stays where they put it,
// and each only follows the newest words if it was already at the bottom.
var nearBottom = function (el) { return el.scrollHeight - el.scrollTop - el.clientHeight < 24; };
function drawLiveAnswer(question, live) {
  var box = document.getElementById('gc-chat');
  var m = box && box.querySelector('.gc-msg.gc-live');
  if (!m) {
    drawGradesChat([{ role: 'user', text: question }, { role: 'ai', live: true, pending: !live.text, thinking: live.thinking, text: live.text || WORDS.gcThinking }]);
    var first = box && box.querySelector('.gc-live .gc-thought > div');
    if (first) first.scrollTop = first.scrollHeight;
    return;
  }
  var followChat = nearBottom(box);
  var said = m.querySelector('.gc-said');
  if (live.thinking) {
    var fold = m.querySelector('.gc-thought');
    if (!fold) { fold = thoughtFold('', true); m.insertBefore(fold, said); }
    var body = fold.querySelector('div');
    if (body.textContent !== live.thinking) {
      var followThought = nearBottom(body);
      body.textContent = live.thinking;
      if (followThought) body.scrollTop = body.scrollHeight;
    }
  }
  var text = live.text || WORDS.gcThinking;
  if (said.textContent !== text) said.textContent = text;
  if (live.text) m.classList.remove('pending'); else m.classList.add('pending');
  if (followChat) box.scrollTop = box.scrollHeight;
}

// The answer while it's being written (chat-live/answer.js, see
// 41-grades-center.js liveWriter): loaded every quarter second until the
// finished answer comes back. Only this question's id is shown.
var gradesLiveTimer = null;
function watchGradesAnswer(id, question) {
  stopGradesAnswer();
  var tick = function () {
    loadLiveFile('answer.js', function (ok) {
      if (gradesLiveTimer === null) return;
      var live = ok && window.classdashGradesLive;
      if (live && live.id === id && (live.thinking || live.text)) drawLiveAnswer(question, live);
      gradesLiveTimer = setTimeout(tick, 250);
    }, 'chat-live');
  };
  gradesLiveTimer = setTimeout(tick, 250);
}
function stopGradesAnswer() {
  if (gradesLiveTimer !== null) clearTimeout(gradesLiveTimer);
  gradesLiveTimer = null;
  window.classdashGradesLive = null;
}

// Sends the question; the chat shows it at once with "Thinking…" under it,
// and the saved chat comes back with the answer.
function askGrades(button) {
  var field = document.getElementById('gc-question');
  var status = document.getElementById('gc-status');
  var question = field.value.trim();
  if (!question) return;
  if (!canAct()) { status.textContent = WORDS.gcNeedsApp; return; }
  button.disabled = true; field.disabled = true; status.textContent = '';
  drawGradesChat([{ role: 'user', text: question }, { role: 'ai', text: WORDS.gcThinking, pending: true }]);
  var live = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  watchGradesAnswer(live, question);
  dispatchAction('gradesAsk', toBase64Url(JSON.stringify({ question: question, live: live })), function (r) {
    stopGradesAnswer();
    button.disabled = false; field.disabled = false;
    if (r && r.ok) {
      gradesChat = r.messages || gradesChat.concat([{ role: 'user', text: question }, { role: 'ai', text: r.answer }]);
      field.value = '';
      drawGradesChat();
      // The AI saved some category weights: reload so the boxes and the
      // estimate show them (the chat comes back from the saved file).
      if (r.savedWeights) {
        try { sessionStorage.setItem('classdash-open-grades-center', '1'); } catch (e) {}
        location.reload();
        return;
      }
    } else {
      drawGradesChat([{ role: 'user', text: question }]);
      status.textContent = WORDS.gcAskFailed + ' ' + ((r && r.why) || '');
    }
    field.focus();
  });
}
document.addEventListener('keydown', function (e) {
  if (e.target && e.target.id === 'gc-question' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askGrades(document.getElementById('gc-ask')); }
});

function clearGradesChat() {
  gradesChat = [];
  drawGradesChat();
  document.getElementById('gc-status').textContent = WORDS.gcCleared;
  dispatchAction('gradesChatClear', '');
}

// Guess my grade (70-grade-game.js): each move goes to the server, which
// knows the score; the page only ever gets the answer, and the score with
// the reveal. Done reloads with the Grades center open, so the grade shows.
function openGradeGame(button) {
  var panel = button.closest('.gg').querySelector('.gg-panel');
  panel.hidden = !panel.hidden;
  button.setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden) { var n = panel.querySelector('.gg-n'); if (n) n.focus(); }
}
function gradeGameMove(box, move, done) {
  var status = box.querySelector('.gg-status');
  if (!canAct()) { status.textContent = WORDS.gcNeedsApp; return; }
  var buttons = box.querySelectorAll('.gg-panel button');
  Array.prototype.forEach.call(buttons, function (b) { b.disabled = true; });
  status.textContent = '';
  move.key = box.getAttribute('data-key');
  if (box.hasAttribute('data-friend')) move.friend = true;
  dispatchAction('gradeGame', toBase64Url(JSON.stringify(move)), function (r) {
    Array.prototype.forEach.call(buttons, function (b) { b.disabled = false; });
    if (r && r.ok) done(r);
    else status.textContent = WORDS.ggFailed + ' ' + ((r && r.why) || '');
  });
}
function gradeGameLog(box, r) {
  var li = document.createElement('li');
  li.textContent = r.line;
  box.querySelector('.gg-log').appendChild(li);
}
function gradeGameAsk(button) {
  var box = button.closest('.gg');
  var ask = button.getAttribute('data-ask');
  var move = { ask: ask };
  if (ask === 'above' || ask === 'below') {
    var v = box.querySelector('.gg-n').value.trim();
    if (v === '' || !isFinite(Number(v))) { box.querySelector('.gg-status').textContent = WORDS.ggNeedsNumber; return; }
    move.value = Number(v);
  }
  gradeGameMove(box, move, function (r) { gradeGameLog(box, r); });
}
function gradeGameAskAi(button) {
  var box = button.closest('.gg');
  var field = box.querySelector('.gg-ai');
  var q = field.value.trim();
  if (!q) return;
  gradeGameMove(box, { ai: q }, function (r) { gradeGameLog(box, r); field.value = ''; });
}
function gradeGameGuess(button, give) {
  var box = button.closest('.gg');
  var move = { give: !!give };
  if (!give) {
    var v = box.querySelector('.gg-n').value.trim();
    if (v === '' || !isFinite(Number(v))) { box.querySelector('.gg-status').textContent = WORDS.ggNeedsNumber; return; }
    move = { guess: Number(v) };
  }
  if (box.hasAttribute('data-friend')) { move.asked = box.querySelectorAll('.gg-log li').length; gradeGameMove(box, move, function (r) { showFriendResult(box, r); }); return; }
  gradeGameMove(box, move, function (r) {
    // The score shows in its row at once; the rest of the page (the
    // class's grade, its graph) with the reload Done does.
    var row = box.closest('tr');
    var cell = row && row.querySelector('.gc-score .gg-q');
    if (cell && typeof r.score === 'number') cell.textContent = r.scoreText;
    var pct = row && row.querySelector('.gc-pct .gg-q');
    if (pct && typeof r.percent === 'number') pct.textContent = r.percentText;
    var open = box.querySelector('.gg-open'), tag = box.querySelector('.gg-tag');
    if (open) open.remove();
    if (tag) tag.remove();
    var panel = box.querySelector('.gg-panel');
    panel.hidden = false;
    panel.textContent = '';
    var p = document.createElement('p');
    p.className = 'gg-result';
    p.textContent = r.text;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'mini-btn'; b.textContent = WORDS.ggDone;
    b.onclick = function () {
      try { sessionStorage.setItem('classdash-open-grades-center', '1'); } catch (e) {}
      location.reload();
    };
    panel.appendChild(p); panel.appendChild(b);
    b.focus();
  });
}
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' || !e.target || !e.target.classList) return;
  if (e.target.classList.contains('gg-ai')) { e.preventDefault(); gradeGameAskAi(e.target); }
});

// Let someone else guess: the same game on a finished grade, for whoever is
// holding the device. The server saves nothing about it, and the page behind
// is hidden until it's closed.
var friendOpener = null;
function openFriendRound(button) {
  var cover = document.getElementById('gg-cover');
  cover.textContent = '';
  cover.appendChild(document.importNode(document.getElementById('gg-cover-round').content, true));
  var box = cover.querySelector('.gg');
  box.setAttribute('data-key', button.getAttribute('data-key'));
  box.querySelector('.gg-round-title').textContent = button.getAttribute('data-title');
  var possible = button.getAttribute('data-possible');
  box.querySelector('.gg-round-possible').textContent = possible ? '/' + possible : '';
  // The class's low, mean and high stay as a hint, without the student's own mark.
  var stats = button.closest('td').querySelector('.gc-stats');
  if (stats) {
    stats = stats.cloneNode(true);
    var mine = stats.querySelector('.gc-stats-you');
    if (mine) mine.remove();
    box.insertBefore(stats, box.querySelector('.gg-panel'));
  } else {
    box.querySelector('[data-ask="mean"]').remove();
  }
  friendOpener = button;
  document.body.classList.add('gg-covered');
  cover.hidden = false;
  box.querySelector('.gg-n').focus();
}
function closeFriendRound() {
  var cover = document.getElementById('gg-cover');
  cover.hidden = true;
  cover.textContent = '';
  document.body.classList.remove('gg-covered');
  if (friendOpener) friendOpener.focus();
  friendOpener = null;
}
function showFriendResult(box, r) {
  box.querySelector('.gg-round-score .gg-q').textContent = r.scoreText;
  var panel = box.querySelector('.gg-panel');
  panel.textContent = '';
  [[r.text, 'gg-result'], [r.ownerText, 'gg-owner']].forEach(function (line) {
    var p = document.createElement('p');
    p.className = line[1];
    p.textContent = line[0];
    panel.appendChild(p);
  });
  var b = document.createElement('button');
  b.type = 'button'; b.className = 'mini-btn'; b.textContent = WORDS.ggDone;
  b.onclick = closeFriendRound;
  panel.appendChild(b);
  b.focus();
}
// While it's open, no key acts on the page behind it: Escape there closes the
// Grades center, and the filter keys would work the dashboard.
document.addEventListener('keydown', function (e) {
  var cover = document.getElementById('gg-cover');
  if (!cover || cover.hidden) return;
  if (e.key === 'Escape') closeFriendRound();
  else if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('gg-ai')) { e.preventDefault(); gradeGameAskAi(e.target); }
  if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation();
}, true);

// The box in the sidebar for a cloud AI: adds it to gradesAiAgreed (keeping
// any others), then redraws so the chat opens up.
function saveGradesWeights(button, clear) {
  var form = button.closest('.gc-weights');
  var rows = form.querySelector('.gc-weight-rows');
  var cls = rows.getAttribute('data-class');
  var status = form.querySelector('.gc-weights-status');
  var map = {};
  try { map = JSON.parse(document.getElementById('grades-center').getAttribute('data-weights')) || {}; } catch (e) {}
  var mine = {};
  var bad = false;
  Array.prototype.forEach.call(rows.querySelectorAll('input[data-cat]'), function (input) {
    var v = input.value.trim();
    if (clear || v === '') return;
    var n = Number(v);
    if (!isFinite(n) || n < 0 || n > 100) bad = true; else mine[input.getAttribute('data-cat')] = n;
  });
  if (bad) { status.textContent = WORDS.gcWeightsBad; return; }
  if (Object.keys(mine).length) map[cls] = mine; else delete map[cls];
  status.textContent = WORDS.gcWeightsSaving;
  dispatchAction('config', toBase64Url(JSON.stringify({ gradesWeights: map })), function (r) {
    if (r && r.ok === false) { status.textContent = WORDS.gcWeightsFailed; return; }
    try { sessionStorage.setItem('classdash-open-grades-center', '1'); } catch (e) {}
    location.reload();
  });
}
function agreeGradesAi(box) {
  if (!box.checked) return;
  var list = [];
  try { list = JSON.parse(box.getAttribute('data-agreed')) || []; } catch (e) {}
  var id = box.getAttribute('data-provider');
  if (list.indexOf(id) < 0) list.push(id);
  dispatchAction('config', toBase64Url(JSON.stringify({ gradesAiAgreed: list })), function () {
    try { sessionStorage.setItem('classdash-open-grades-center', '1'); } catch (e) {}
    location.reload();
  });
}
// Back open after that reload.
try {
  if (sessionStorage.getItem('classdash-open-grades-center') === '1') {
    sessionStorage.setItem('classdash-open-grades-center', '');
    toggleGradesCenter(true);
  }
} catch (e) {}

// The Grades list's Hide/Show: masks the grades on the spot, and remembers
// it as a setting (gradesHidden) so the next page starts the same way.
// Fire-and-forget, like the filter panel: it's already done on screen.
function toggleGradesHidden(button) {
  var section = document.getElementById('grades-section');
  var hide = !section.classList.contains('grades-hidden');
  section.classList.toggle('grades-hidden', hide);
  button.setAttribute('aria-pressed', String(hide));
  button.textContent = hide ? WORDS.gradesShow : WORDS.gradesHide;
  finalCalcHidden();
  dispatchAction('config', toBase64Url(JSON.stringify({ gradesHidden: hide })));
}

// Settings → Services → Aequitas Q: the Q rows show only with Q picked.
function updateGradesRows() {
  var on = document.querySelector('[data-key="gradesProvider"]').value === 'q';
  var rows = document.querySelectorAll('[data-grades-for]');
  for (var i = 0; i < rows.length; i++) rows[i].hidden = !on;
}

// The password goes to the keychain through its own action, never with the
// rest of the settings; the field empties once it's saved.
// From a Q problem on the Grades list: Settings, open at Aequitas Q's page.
function openGradesSettings() {
  showPage('settings');
  showSettingsSection('svc-q');
  var field = document.getElementById('grades-password');
  if (field) field.focus();
}

function saveGradesPassword(button) {
  var status = document.getElementById('grades-password-status');
  var field = document.getElementById('grades-password');
  var show = function (text, failed) { status.textContent = text; status.classList.toggle('calendar-error', !!failed); };
  if (!canAct()) { show(WORDS.gradesNeedsApp, true); return; }
  if (!field.value) { show(WORDS.gradesPasswordEmpty, true); return; }
  button.disabled = true;
  dispatchAction('saveGradesPassword', toBase64Url(JSON.stringify(field.value)), function (r) {
    button.disabled = false;
    if (r && r.ok) { field.value = ''; show(WORDS.gradesPasswordDone, false); }
    else show(WORDS.gradesPasswordFailed + ' ' + ((r && r.why) || ''), true);
  });
}

// Check now: saves the settings first (an address or username just typed
// counts), then signs in to Q and reads. The page redraws with the result.
function checkGradesNow(button) {
  var status = document.getElementById('grades-check-status');
  var show = function (text, failed) { status.textContent = text; status.classList.toggle('calendar-error', !!failed); };
  if (!canAct()) { show(WORDS.gradesNeedsApp, true); return; }
  var done = function () { button.textContent = WORDS.gradesCheckNow; button.disabled = false; };
  button.textContent = WORDS.gradesChecking; button.disabled = true;
  show('', false);
  var sent = JSON.stringify(collectSettings());
  dispatchAction('config', toBase64Url(sent), function (res) {
    if (!res || !res.ok || (res.rejected && res.rejected.length)) {
      var why = res && (res.why || (res.rejected && res.rejected.join('; ')));
      done(); show(WORDS.saveFailed + (why ? ': ' + why : ''), true);
      return;
    }
    settingsBaseline = sent;
    dispatchAction('checkGrades', '', function (r) {
      done();
      if (r && r.ok) { setTimeout(function () { location.reload(); }, 300); return; }
      show(WORDS.gradesCheckFailed + ' ' + ((r && (r.why || r.skipped)) || ''), true);
    });
  });
}

function testAi(button) {
  var id = button.getAttribute('data-provider');
  var status = button.parentNode.querySelector('.ai-test-status');
  var show = function (text, failed) { status.textContent = text; status.classList.toggle('calendar-error', !!failed); };
  var done = function () { button.textContent = WORDS.aiTest; button.disabled = false; };
  show('', false);
  var started = aiSaveFirst(id, show, function (saved) {
    if (!saved) { done(); return; }
    dispatchAction('aiTest', id, function (r) {
      done();
      if (r && r.ok) show(WORDS.aiTestOk.split('{s}').join((r.ms / 1000).toFixed(1)) + (r.model ? ' (' + r.model + ')' : ''), false);
      else show(WORDS.aiTestFailed + ' ' + ((r && r.why) || ''), true);
      refreshAiStates(true);
    });
  });
  if (started) { button.textContent = WORDS.aiTesting; button.disabled = true; }
}

// The AI scan button beside an announcement: reads that one now. The
// action redraws the page with the card's fold-out filled in, so this
// reloads and opens it there (remembered across the reload).
function scanPost(button) {
  var id = button.getAttribute('data-id');
  scansMine[id] = true;
  showScans();
  dispatchAction('aiScan', toBase64Url(JSON.stringify([id])), function (r) {
    delete scansMine[id];
    showScans();
    if (!r || !r.ok) {
      // Someone else's scan is reading this one: the card already says so.
      if (r && r.busy && scansRunning().indexOf(id) !== -1) return;
      // Looked up again: the card may have been redrawn meanwhile.
      var rows = document.querySelectorAll('.post-row');
      for (var i = 0; i < rows.length; i++) {
        var status = rows[i].getAttribute('data-id') === id && rows[i].querySelector('.ai-post-status');
        if (!status) continue;
        status.hidden = false;
        status.textContent = WORDS.aiTestFailed + ' ' + ((r && r.why) || '');
        status.classList.add('calendar-error');
      }
      return;
    }
    calendarRemember('classdash-open-scan', id);
    location.reload();
  });
}

// The announcements being read by the AI right now: the ones this page asked
// for (scansMine), and the ones anyone else did, from the phone, another
// window or the scan after a check. A served page is told by the server
// (dashView.scanning), which also notices a scan that died; a page on disk
// reads live/ai-scan (28-live-state.js) and does that itself.
var scansMine = {};
var scanLive = null;
var scansShown = false;

function scansRunning() {
  // Cut off from the server there's no telling, so it isn't claimed.
  if (DASH_LIVE) return (!connectionDown && dashView && dashView.scanning) || [];
  return scanLive && scanLive.running && Date.now() - scanLive.at < LIVE_STALE_MS ? scanLive.ids || [] : [];
}

// Shows it on those cards, and takes it off the ones that are done.
function showScans() {
  var reading = scansRunning().concat(Object.keys(scansMine));
  if (!reading.length && !scansShown) return;
  scansShown = reading.length > 0;
  var rows = document.querySelectorAll('.post-row');
  for (var i = 0; i < rows.length; i++) {
    var button = rows[i].querySelector('.ai-scan-btn');
    var status = rows[i].querySelector('.ai-post-status');
    if (!button || !status) continue;
    var on = reading.indexOf(rows[i].getAttribute('data-id')) !== -1;
    if (on === !!rows[i].scanShown) continue;
    rows[i].scanShown = on;
    // The last scan's fold-out steps aside meanwhile: its result (an old
    // "couldn't connect", say) read as this scan's own.
    var previous = rows[i].querySelector('.ai-result');
    if (previous) previous.hidden = on;
    button.disabled = on;
    button.textContent = on ? WORDS.aiScanningButton : WORDS.aiPostScan;
    status.hidden = !on;
    status.classList.remove('calendar-error');
    status.textContent = on ? WORDS.aiPostRunning : '';
  }
}

function openScanAfterReload() {
  var id = calendarRemember('classdash-open-scan');
  if (!id) return;
  calendarRemember('classdash-open-scan', '');
  var all = document.querySelectorAll('.ai-result');
  for (var i = 0; i < all.length; i++) {
    if (all[i].getAttribute('data-scan-for') === id) { all[i].open = true; all[i].scrollIntoView({ block: 'nearest' }); }
  }
}
openScanAfterReload();

function calendarFeedAction(action, arg, button) {
  var original = button.textContent;
  var status = document.getElementById('calendar-ics-status');
  button.textContent = WORDS.calendarReading;
  button.disabled = true;
  dispatchAction(action, arg, function (res) {
    button.textContent = original;
    button.disabled = false;
    if (!res) return;
    if (res.calendar) {
      calendarData = res.calendar;
      calendarIcsIndex = null;
      if (calendarMonths().indexOf(calendarMonth) === -1) calendarMonth = null;
      document.getElementById('calendar-empty').hidden = !!(calendarData.read || (calendarData.ics && calendarData.ics.events.length));
      renderCalendar();
    }
    var ics = res.calendar && res.calendar.ics;
    // A new link that didn't read wasn't saved, so there may be no feed at
    // all: why still shows, under the link that's still typed in.
    status.textContent = !ics && res.ok ? '' : res.ok
      ? WORDS.calendarIcsStatus.split('{n}').join(String(ics.events.length))
      : WORDS.calendarIcsFailed + ' ' + (res.why || '');
    status.classList.toggle('calendar-error', !res.ok);
    document.getElementById('calendar-ics-refresh').hidden = !ics;
  });
}

function saveCalendarIcs(button) {
  calendarFeedAction('setCalendarIcs', encodeURIComponent(document.getElementById('calendar-ics-url').value.trim()), button);
}

function refreshCalendarIcs(button) {
  calendarFeedAction('refreshCalendarIcs', '', button);
}

function setCalendarIcsMeaning(group, kind) {
  calendarData.ics.meanings[group] = kind;
  if (calendarMonths().indexOf(calendarMonth) === -1) calendarMonth = null;
  renderCalendar();
  saveCalendarChoices();
}

function clearCalendar() {
  if (!confirm(WORDS.calendarConfirmRemove)) return;
  dispatchAction('clearCalendar', '', function () { location.reload(); });
}

// The feed's events by day, built once per calendarData (reset to null
// whenever calendarData is replaced or a feed meaning changes).
var calendarIcsIndex = null;
function calendarIcsOn(date) {
  var ics = calendarData.ics;
  if (!ics || !ics.events) return [];
  if (!calendarIcsIndex) {
    calendarIcsIndex = {};
    ics.events.forEach(function (e) {
      var parts = e.start.split('-');
      var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      for (var n = 0; n < 400 && calendarKey(d) <= e.end; n++) {
        var key = calendarKey(d);
        (calendarIcsIndex[key] || (calendarIcsIndex[key] = [])).push(e);
        d.setDate(d.getDate() + 1);
      }
    });
  }
  return calendarIcsIndex[date] || [];
}

function calendarIcsMeaning(e) {
  return (calendarData.ics.meanings || {})[e.group] || 'event';
}

/** The feed's events on a day that are just events (not hidden, not a kind of day). */
function calendarEventsOn(date) {
  return calendarIcsOn(date).filter(function (e) { return calendarIcsMeaning(e) === 'event'; });
}

/** Every month with something in it: the PDF's months and the months of the feed's shown events. */
function calendarMonths() {
  var months = ((calendarData && calendarData.read && calendarData.read.months) || []).slice();
  var ics = calendarData && calendarData.ics;
  if (ics && ics.events) {
    ics.events.forEach(function (e) {
      if (calendarIcsMeaning(e) === 'hide') return;
      [e.start.slice(0, 7), e.end.slice(0, 7)].forEach(function (m) { if (months.indexOf(m) === -1) months.push(m); });
    });
  }
  return months.sort();
}

// Special days: a bell schedule of the school's own (Settings → Schedule),
// as 'special:s1'. One whose schedule is gone counts as nothing.
function calendarSpecials() {
  return (scheduleData && scheduleData.saved && scheduleData.saved.bellSchedules) || [];
}
function calendarSpecialName(kind) {
  var id = String(kind || '').indexOf('special:') === 0 ? kind.slice(8) : null;
  var b = id && calendarSpecials().filter(function (x) { return x.id === id; })[0];
  return b ? b.name : null;
}
/** The class a kind of day draws with ('special:s1' is day-special). */
function calendarKindClass(kind) {
  return String(kind).indexOf('special:') === 0 ? 'special' : kind;
}
/** The choices for a mark or a kind of event: the plain ones, then a
 *  special day per bell schedule and "New special day…", then the last ones. */
function calendarKindOptions(last) {
  var out = [['noSchool', WORDS.calendarKinds.noSchool], ['minimumDay', WORDS.calendarKinds.minimumDay]];
  calendarSpecials().forEach(function (b) { out.push(['special:' + b.id, WORDS.calendarSpecialOf.split('{name}').join(b.name)]); });
  if (calendarSpecials().length < 10) out.push(['newSpecial', WORDS.calendarNewSpecial]);
  return out.concat(last.map(function (k) { return [k, WORDS.calendarKinds[k]]; }));
}
/** A choice select for a mark or kind of event. "New special day…" makes a
 *  bell schedule named after it and picks that. */
function calendarKindSelect(value, plain, last, name, onpick) {
  if (String(value).indexOf('special:') === 0 && !calendarSpecialName(value)) value = plain;
  var select = calendarElement('select');
  calendarKindOptions(last).forEach(function (o) {
    var option = calendarElement('option', '', o[1]);
    option.value = o[0];
    if (o[0] === value) option.selected = true;
    select.appendChild(option);
  });
  select.onchange = function () {
    if (select.value !== 'newSpecial') { onpick(select.value); return; }
    var own = calendarSpecials();
    var id = scheduleNextId('s', own);
    var title = String(name || WORDS.bellNewSchedule).trim().slice(0, 40) || WORDS.bellNewSchedule;
    saveSchedule({ bellSchedules: own.concat([{ id: id, name: title, words: [], weekdays: [] }]) }, function (res) {
      if (res && res.ok) onpick('special:' + id);
    });
  };
  return select;
}

/** What the PDF's marks and the feed alone make a day: no school beats a
 *  special day, which beats a minimum day. */
function calendarMarkedKind(date) {
  var read = calendarData.read;
  var kinds = ((read && read.marks[date]) || []).map(function (m) { return read.meanings[m]; });
  calendarIcsOn(date).forEach(function (e) { kinds.push(calendarIcsMeaning(e)); });
  if (kinds.indexOf('noSchool') !== -1) return 'noSchool';
  var special = kinds.filter(function (k) { return calendarSpecialName(k); })[0];
  if (special) return special;
  if (kinds.indexOf('minimumDay') !== -1) return 'minimumDay';
  return 'normal';
}

function calendarDayKind(date) {
  var kind = calendarData.overrides[date] || calendarMarkedKind(date);
  return String(kind).indexOf('special:') === 0 && !calendarSpecialName(kind) ? 'normal' : kind;
}

function setCalendarSaveState(text) {
  var states = document.querySelectorAll('.calendar-save-state');
  for (var i = 0; i < states.length; i++) states[i].textContent = text;
}

function saveCalendarChoices() {
  setCalendarSaveState(WORDS.saving);
  var payload = { overrides: calendarData.overrides };
  if (calendarData.read) payload.meanings = calendarData.read.meanings;
  if (calendarData.read && calendarData.read.pages) payload.pages = calendarData.read.selected;
  if (calendarData.ics) payload.icsMeanings = calendarData.ics.meanings;
  // The second choice per row, which schedule day it is. '' clears one, so
  // every row is sent: one switched back to "—" has to say so.
  if (calendarData.read && calendarData.read.meanings) {
    payload.days = {};
    Object.keys(calendarData.read.meanings).forEach(function (m) { payload.days[m] = (calendarData.read.days || {})[m] || ''; });
  }
  if (calendarData.ics && calendarData.ics.meanings) {
    payload.icsDays = {};
    Object.keys(calendarData.ics.meanings).forEach(function (g) { payload.icsDays[g] = (calendarData.ics.days || {})[g] || ''; });
  }
  dispatchAction('saveCalendar', toBase64Url(JSON.stringify(payload)), function (res) {
    // School days changed, so A/B days may have: the answer carries them.
    if (res && res.schedule && scheduleData) { scheduleData.days = res.schedule.days; scheduleData.view = res.schedule.view; scheduleData.bellUpcoming = res.schedule.bellUpcoming; renderSchedule(); }
    if (res && res.ok) { setCalendarSaveState(WORDS.saved); return; }
    setCalendarSaveState('');
    showCalendarError(WORDS.calendarSaveFailed + (res && res.why ? ': ' + res.why : ''));
  });
}

// Click a day: no school → minimum day → each special day → normal → no
// school. Landing back on what the marks say anyway removes the change
// instead of storing it.
function cycleCalendarDay(date) {
  var cycle = CALENDAR_CYCLE.slice(0, 2).concat(calendarSpecials().map(function (b) { return 'special:' + b.id; }), CALENDAR_CYCLE.slice(2));
  var next = cycle[(cycle.indexOf(calendarDayKind(date)) + 1) % cycle.length];
  if (next === calendarMarkedKind(date)) delete calendarData.overrides[date];
  else calendarData.overrides[date] = next;
  renderCalendar();
  saveCalendarChoices();
}

// A PDF can hold a calendar per school for the same year. Ticking a page
// unticks any other page for the same months (pages for other years, a PDF
// with a page per school year, can be used together), and the marks are
// put together again the way combinePages() in 32-calendar-pdf.js does.
function calendarPagesOverlap(a, b) {
  return a.months.some(function (m) { return b.months.indexOf(m) !== -1; });
}

function setCalendarPage(page, on) {
  var read = calendarData.read;
  var picked = read.pages.filter(function (p) { return p.page === page; })[0];
  var selected = read.selected.filter(function (n) {
    if (n === page) return false;
    var other = read.pages.filter(function (p) { return p.page === n; })[0];
    return !(on && other && calendarPagesOverlap(other, picked));
  });
  if (on) selected.push(page);
  if (!selected.length) { renderCalendar(); return; }
  selected.sort(function (a, b) { return a - b; });
  read.selected = selected;
  var months = [], marks = {}, legend = [], warnings = [];
  read.pages.forEach(function (p) {
    if (selected.indexOf(p.page) === -1) return;
    p.months.forEach(function (m) { if (months.indexOf(m) === -1) months.push(m); });
    for (var date in p.marks) {
      var list = marks[date] || (marks[date] = []);
      p.marks[date].forEach(function (m) { if (list.indexOf(m) === -1) list.push(m); });
    }
    p.legend.forEach(function (l) { if (!legend.some(function (o) { return o.mark === l.mark; })) legend.push(l); });
    warnings = warnings.concat(p.warnings);
  });
  read.months = months.sort();
  read.marks = marks;
  read.legend = legend;
  read.warnings = warnings;
  if (calendarMonths().indexOf(calendarMonth) === -1) calendarMonth = null;
  renderCalendar();
  saveCalendarChoices();
}

function calendarPageChooser(read) {
  var box = calendarElement('div', 'calendar-pages');
  box.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.calendarPages));
  read.pages.forEach(function (p) {
    var row = calendarElement('label', 'calendar-page');
    var box2 = calendarElement('input');
    box2.type = 'checkbox';
    box2.setAttribute('data-page', String(p.page));
    box2.checked = read.selected.indexOf(p.page) !== -1;
    box2.onchange = function () { setCalendarPage(p.page, box2.checked); };
    row.appendChild(box2);
    var span = calendarElement('span', 'calendar-page-name', WORDS.calendarPageLabel.split('{n}').join(String(p.page)) + (p.name ? ': ' + p.name : ''));
    row.appendChild(span);
    var range = p.months.length ? calendarMonthTitle(p.months[0]) + ' \u2013 ' + calendarMonthTitle(p.months[p.months.length - 1]) : '';
    row.appendChild(calendarElement('span', 'calendar-page-range', range));
    box.appendChild(row);
  });
  return box;
}

// The second choice on a mark's or an event's row: which day of the class
// schedule it is (odd, even, A, B or just "flipped"), separate from the
// kind of day, since one event can be both ("Even Day. Also MINIMUM Day").
// What a day becomes is worked out with the schedule (dayTypes in
// 35-school-schedule.js): an even day on an odd date is a flipped day.
// A meaning of 'flip' from before this choice existed shows as Flipped.
function calendarScheduleDaySelect(current, legacyMeaning, onPick) {
  var select = calendarElement('select', 'calendar-schedule-day');
  select.title = WORDS.calendarScheduleDayHint;
  if (!current && legacyMeaning === 'flip') current = 'flip';
  ['', 'odd', 'even', 'A', 'B', 'flip'].forEach(function (day) {
    var option = calendarElement('option', '', WORDS.calendarScheduleDays[day || 'none']);
    option.value = day;
    if ((current || '') === day) option.selected = true;
    select.appendChild(option);
  });
  select.onchange = function () { onPick(select.value); };
  return select;
}

function setCalendarMeaning(mark, kind) {
  calendarData.read.meanings[mark] = kind;
  renderCalendar();
  saveCalendarChoices();
}

function calendarElement(tag, className, text) {
  var el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function calendarKey(d) {
  var m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

/** The month to show first: this one, or the nearest end of the calendar. */
function calendarStartMonth() {
  var months = calendarMonths();
  var remembered = calendarRemember('calendarMonth');
  if (remembered && months.indexOf(remembered) !== -1) return remembered;
  var now = calendarKey(new Date()).slice(0, 7);
  if (months.indexOf(now) !== -1) return now;
  return now < months[0] ? months[0] : months[months.length - 1];
}

function showCalendarMonth(step) {
  var months = calendarMonths();
  var i = Math.min(months.length - 1, Math.max(0, months.indexOf(calendarMonth) + step));
  calendarMonth = months[i];
  calendarRemember('calendarMonth', calendarMonth);
  renderCalendar();
}

// Draws the month (the Calendar section) and what sets it up (Settings →
// Calendar) from calendarData.
function renderCalendar() {
  var view = document.getElementById('calendar-view');
  var setup = document.getElementById('calendar-settings-view');
  var feed = document.getElementById('calendar-settings-feed');
  if (view) view.innerHTML = '';
  if (setup) setup.innerHTML = '';
  if (feed) feed.innerHTML = '';
  if (!calendarData) return;
  var read = calendarData.read;
  if (setup && read) renderCalendarSetup(setup, read);
  if (feed && calendarData.ics && calendarData.ics.events && calendarData.ics.events.length) renderCalendarFeedSetup(feed, calendarData.ics);
  if (!calendarMonths().length) return;
  if (!calendarMonth) calendarMonth = calendarStartMonth();
  if (view) renderCalendarMonth(view);
}

function renderCalendarMonth(view) {
  var months = calendarMonths();
  var nav = calendarElement('div', 'calendar-nav');
  var at = months.indexOf(calendarMonth);
  var prev = calendarElement('button', 'mini-btn', '‹');
  prev.type = 'button'; prev.title = WORDS.calendarPrev; prev.disabled = at <= 0;
  prev.onclick = function () { showCalendarMonth(-1); };
  var next = calendarElement('button', 'mini-btn', '›');
  next.type = 'button'; next.title = WORDS.calendarNext; next.disabled = at >= months.length - 1;
  next.onclick = function () { showCalendarMonth(1); };
  nav.appendChild(prev);
  nav.appendChild(calendarElement('span', 'calendar-month-title', calendarMonthTitle(calendarMonth)));
  nav.appendChild(next);
  view.appendChild(nav);
  view.appendChild(calendarMonthGrid(calendarMonth));

  var key = calendarElement('div', 'calendar-key');
  ['noSchool', 'minimumDay'].concat(calendarSpecials().length ? ['special'] : []).forEach(function (kind) {
    var item = calendarElement('span', 'calendar-key-item');
    item.appendChild(calendarElement('span', 'calendar-swatch day-' + kind));
    item.appendChild(document.createTextNode(WORDS.calendarKinds[kind]));
    key.appendChild(item);
  });
  var changed = calendarElement('span', 'calendar-key-item');
  changed.appendChild(calendarElement('span', 'calendar-swatch day-changed'));
  changed.appendChild(document.createTextNode(WORDS.calendarChanged));
  key.appendChild(changed);
  view.appendChild(key);
  view.appendChild(calendarElement('p', 'hint', WORDS.calendarClickHint));

  // This month's events from the feed, each once (a multi-day one as a range).
  var shown = [];
  (calendarData.ics && calendarData.ics.events || []).forEach(function (e) {
    if (calendarIcsMeaning(e) !== 'event') return;
    if (e.end.slice(0, 7) < calendarMonth || e.start.slice(0, 7) > calendarMonth) return;
    shown.push(e);
  });
  if (shown.length) {
    var list = calendarElement('ul', 'calendar-events');
    shown.forEach(function (e) {
      var item = calendarElement('li');
      item.setAttribute('data-start', e.start);
      item.setAttribute('data-end', e.end);
      item.appendChild(calendarElement('b', '', calendarShortDay(e.start) + (e.end !== e.start ? ' \u2013 ' + calendarShortDay(e.end) : '')));
      item.appendChild(document.createTextNode(': ' + e.summary));
      item.onmouseenter = function () { markCalendarEventDays(e.start, e.end, true); };
      item.onmouseleave = function () { markCalendarEventDays(e.start, e.end, false); };
      list.appendChild(item);
    });
    view.appendChild(list);
  }
}

// Hovering a day with events highlights them in the list under the month;
// hovering an event in the list outlines its days.
function markCalendarEvents(date, on) {
  var items = document.querySelectorAll('.calendar-events li');
  for (var i = 0; i < items.length; i++) {
    var hit = items[i].getAttribute('data-start') <= date && date <= items[i].getAttribute('data-end');
    items[i].classList.toggle('active', on && hit);
  }
}

function markCalendarEventDays(start, end, on) {
  var cells = document.querySelectorAll('#calendar-view .calendar-day');
  for (var i = 0; i < cells.length; i++) {
    var date = cells[i].getAttribute('data-date');
    cells[i].classList.toggle('event-hover', on && start <= date && date <= end);
  }
}

function calendarShortDay(key) {
  var parts = key.split('-');
  return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    .toLocaleDateString(WORDS.calendarLocale, { month: 'short', day: 'numeric' });
}

// What each kind of event in the feed means, one row per title (every
// "Banking Day" is one row), the most frequent first.
function renderCalendarFeedSetup(setup, ics) {
  var counts = {};
  ics.events.forEach(function (e) { counts[e.group] = (counts[e.group] || 0) + 1; });
  var groups = Object.keys(counts).sort(function (a, b) {
    return counts[b] - counts[a] || (ics.groups[a] || a).localeCompare(ics.groups[b] || b);
  });
  var box = calendarElement('div', 'calendar-marks calendar-feed-meanings');
  box.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.calendarIcsMeanings));
  groups.forEach(function (group) {
    var row = calendarElement('label', 'calendar-meaning calendar-feed-meaning');
    row.appendChild(calendarElement('span', 'calendar-legend', ics.groups[group] || group));
    row.appendChild(calendarElement('span', 'count', String(counts[group])));
    var select = calendarKindSelect((ics.meanings || {})[group], 'event', ['event', 'hide'], ics.groups[group] || group, function (kind) { setCalendarIcsMeaning(group, kind); });
    select.setAttribute('data-group', group);
    row.appendChild(select);
    row.appendChild(calendarScheduleDaySelect((ics.days || {})[group], (ics.meanings || {})[group], function (day) {
      calendarData.ics.days = calendarData.ics.days || {};
      if (day) calendarData.ics.days[group] = day; else delete calendarData.ics.days[group];
      saveCalendarChoices();
    }));
    box.appendChild(row);
  });
  setup.appendChild(box);
}

// Which page (a PDF can hold a calendar per school), and what each mark
// means: its symbol, the legend's words for it, how many days have it, and
// a choice.
function renderCalendarSetup(setup, read) {
  if (read.pages && read.pages.length > 1) setup.appendChild(calendarPageChooser(read));
  var counts = {};
  for (var date in read.marks) {
    read.marks[date].forEach(function (m) { counts[m] = (counts[m] || 0) + 1; });
  }
  var legendText = {};
  (read.legend || []).forEach(function (l) { legendText[l.mark] = l.text; });
  var marks = calendarElement('div', 'calendar-marks');
  marks.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.calendarMarks));
  Object.keys(read.meanings).forEach(function (mark) {
    var row = calendarElement('label', 'calendar-meaning');
    row.appendChild(calendarElement('span', 'calendar-symbol', CALENDAR_MARK_SYMBOLS[mark] || mark));
    row.appendChild(calendarElement('span', legendText[mark] ? 'calendar-legend' : 'calendar-legend dim', legendText[mark] || WORDS.calendarNoLegend));
    row.appendChild(calendarElement('span', 'count', String(counts[mark] || 0)));
    var select = calendarKindSelect(read.meanings[mark], 'ignore', ['ignore'], legendText[mark] || '', function (kind) { setCalendarMeaning(mark, kind); });
    select.setAttribute('data-mark', mark);
    row.appendChild(select);
    row.appendChild(calendarScheduleDaySelect((read.days || {})[mark], read.meanings[mark], function (day) {
      calendarData.read.days = calendarData.read.days || {};
      if (day) calendarData.read.days[mark] = day; else delete calendarData.read.days[mark];
      saveCalendarChoices();
    }));
    marks.appendChild(row);
  });
  if (read.warnings && read.warnings.length) {
    var warn = calendarElement('p', 'hint calendar-warnings', WORDS.calendarWarnings + ' ');
    warn.appendChild(document.createTextNode(read.warnings.join('; ')));
    marks.appendChild(warn);
  }
  setup.appendChild(marks);
}

function calendarMonthTitle(month) {
  var parts = month.split('-');
  return new Date(Number(parts[0]), Number(parts[1]) - 1, 1).toLocaleDateString(WORDS.calendarLocale, { month: 'long', year: 'numeric' });
}

/** One month, "2026-07", as a grid of clickable days. */
function calendarMonthGrid(month) {
  var parts = month.split('-');
  var year = Number(parts[0]), index = Number(parts[1]) - 1;
  var today = calendarKey(new Date());
  var grid = calendarElement('div', 'calendar-grid');
  WORDS.calendarWeekdays.forEach(function (d) { grid.appendChild(calendarElement('span', 'calendar-weekday', d)); });
  var lead = (new Date(year, index, 1).getDay() - WORDS.calendarWeekStart + 7) % 7;
  for (var i = 0; i < lead; i++) grid.appendChild(calendarElement('span', 'calendar-blank'));
  var days = new Date(year, index + 1, 0).getDate();
  for (var d = 1; d <= days; d++) {
    var date = month + '-' + (d < 10 ? '0' + d : String(d));
    var kindNow = calendarDayKind(date);
    var cell = calendarElement('button', 'calendar-day day-' + calendarKindClass(kindNow) +
      (calendarData.overrides[date] ? ' day-changed' : '') + (date === today ? ' day-today' : ''), String(d));
    cell.type = 'button';
    cell.setAttribute('data-date', date);
    var marks = (calendarData.read && calendarData.read.marks[date]) || [];
    var events = calendarEventsOn(date);
    if (events.length) {
      cell.className += ' has-events';
      cell.onmouseenter = cell.onfocus = (function (which) { return function () { markCalendarEvents(which, true); }; })(date);
      cell.onmouseleave = cell.onblur = (function (which) { return function () { markCalendarEvents(which, false); }; })(date);
    }
    cell.title = date + (marks.length ? ' ' + marks.map(function (m) { return CALENDAR_MARK_SYMBOLS[m] || m; }).join(' ') : '') +
      calendarIcsOn(date).filter(function (e) { return calendarIcsMeaning(e) !== 'hide'; }).map(function (e) { return ' \u00b7 ' + e.summary; }).join('') +
      (calendarSpecialName(kindNow) ? ' \u00b7 ' + WORDS.calendarSpecialOf.split('{name}').join(calendarSpecialName(kindNow)) : '');
    var dayType = scheduleData && scheduleData.days && scheduleData.days[date];
    if (dayType) {
      cell.appendChild(calendarElement('span', 'calendar-day-type', scheduleLabel(dayType.day, true)));
      if (dayType.flipped) { cell.className += ' day-flipped'; cell.title += ' \u00b7 ' + WORDS.scheduleFlipped; }
    }
    cell.onclick = (function (which) { return function () { cycleCalendarDay(which); }; })(date);
    grid.appendChild(cell);
  }
  return grid;
}

renderCalendar();

// ── Class schedule (Settings → Schedule) ──
//
// What kind of schedule, which classes meet when, and flipped days. Every
// change is saved at once (saveSchedule) and answered with the schedule as
// 35-school-schedule.js works it out: each day's A/B, today's and the next
// school day's classes, so nothing is worked out twice.
var scheduleData = JSON.parse((document.getElementById('schedule-saved') || {}).textContent || 'null');

function scheduleRotates() {
  return scheduleData && (scheduleData.saved.type === 'ab' || scheduleData.saved.type === 'oddEven');
}

function scheduleLabel(day, short) {
  if (!day) return '';
  if (scheduleData.saved.type !== 'oddEven') return day;
  if (short) return day === 'A' ? WORDS.scheduleOddShort : WORDS.scheduleEvenShort;
  return day === 'A' ? WORDS.scheduleOdd : WORDS.scheduleEven;
}

function scheduleDateLabel(key) {
  return new Date(key + 'T12:00:00').toLocaleDateString(WORDS.calendarLocale, { weekday: 'short', month: 'short', day: 'numeric' });
}

function setScheduleSaveState(text) {
  var states = document.querySelectorAll('.schedule-save-state');
  for (var i = 0; i < states.length; i++) states[i].textContent = text;
}

function saveSchedule(choices, after) {
  setScheduleSaveState(WORDS.saving);
  dispatchAction('saveSchedule', toBase64Url(JSON.stringify(choices)), function (res) {
    if (res && res.schedule) scheduleData.days = res.schedule.days, scheduleData.view = res.schedule.view, scheduleData.saved = res.schedule.saved, scheduleData.bellUpcoming = res.schedule.bellUpcoming;
    // A bell schedule removed: the calendar forgets special days on it (the
    // computer did the same, forgetSpecials in 33-school-calendar.js).
    if (res && res.ok && choices.bellSchedules && typeof calendarData !== 'undefined' && calendarData) forgetCalendarSpecials();
    setScheduleSaveState(res && res.ok ? WORDS.saved : WORDS.saveFailed + (res && res.why ? ': ' + res.why : ''));
    renderSchedule();
    if (after) after(res);
  });
}

function forgetCalendarSpecials() {
  var gone = function (kind) { return String(kind).indexOf('special:') === 0 && !calendarSpecialName(kind); };
  [[calendarData.read, 'ignore'], [calendarData.ics, 'event']].forEach(function (pair) {
    var meanings = pair[0] && pair[0].meanings;
    if (meanings) Object.keys(meanings).forEach(function (k) { if (gone(meanings[k])) meanings[k] = pair[1]; });
  });
  Object.keys(calendarData.overrides || {}).forEach(function (d) { if (gone(calendarData.overrides[d])) delete calendarData.overrides[d]; });
}

// "Today: Odd · 1 Biology, 3 Math" and the same for the next school day,
// above the month.
function scheduleDayLine(title, view) {
  var line = calendarElement('div', 'schedule-day');
  line.appendChild(calendarElement('b', '', title + ':'));
  var bits = [];
  if (view.day) bits.push(scheduleLabel(view.day) + (view.flipped ? ' (' + WORDS.scheduleFlipped + ')' : ''));
  if (view.bellSchedule && view.bellSchedule.id !== 'regular') bits.push(bellScheduleName(view.bellSchedule));
  var classes = view.classes.map(function (c) { return (c.period !== null && c.period !== undefined ? c.period + ' ' : '') + c.class; }).join(', ');
  if (classes) bits.push(classes);
  line.appendChild(document.createTextNode(' ' + (bits.join(' · ') || WORDS.scheduleNothing)));
  if (view.flipped) line.className += ' flipped';
  return line;
}

function renderScheduleLine() {
  var box = document.getElementById('schedule-line');
  if (!box) return;
  box.innerHTML = '';
  var view = scheduleData && scheduleData.view;
  if (!view || scheduleData.saved.type === 'none') { box.hidden = true; return; }
  if (view.today.schoolDay) box.appendChild(scheduleDayLine(WORDS.scheduleToday, view.today));
  box.appendChild(scheduleDayLine(scheduleDateLabel(view.next.date), view.next));
  box.hidden = false;
}

function scheduleSelect(options, value, onchange) {
  var select = document.createElement('select');
  options.forEach(function (o) {
    var opt = document.createElement('option');
    opt.value = o[0]; opt.textContent = o[1];
    if (o[0] === value) opt.selected = true;
    select.appendChild(opt);
  });
  select.onchange = function () { onchange(select.value); };
  return select;
}

function scheduleRow(label, control, hint) {
  var row = calendarElement('div', 'setting-row schedule-row');
  row.appendChild(calendarElement('span', 'field-name', label));
  row.appendChild(control);
  if (hint) row.appendChild(calendarElement('span', 'field-hint', hint));
  return row;
}

// With odd/even, an odd period meets on odd days and an even one on even
// days, unless changed; otherwise every day.
function scheduleDefaultDays(period) {
  if (scheduleData.saved.type !== 'oddEven' || period === null || period === undefined || isNaN(period)) return 'all';
  return period % 2 === 1 ? 'A' : 'B';
}

function scheduleKnownPeriod(name) {
  var hit = scheduleData.classes.filter(function (c) { return c.name === name; })[0];
  return hit ? hit.period : null;
}

function scheduleClassList() {
  var rows = document.querySelectorAll('#schedule-settings .schedule-class');
  var list = [];
  for (var i = 0; i < rows.length; i++) {
    var period = rows[i].querySelector('.schedule-period').value.trim();
    list.push({
      class: rows[i].querySelector('.schedule-class-name').value.trim(),
      period: period === '' ? null : Math.max(0, Math.min(20, parseInt(period, 10) || 0)),
      days: rows[i].querySelector('.schedule-days') ? rows[i].querySelector('.schedule-days').value : 'all',
    });
  }
  return list;
}

function renderScheduleSettings() {
  var box = document.getElementById('schedule-settings');
  if (!box || !scheduleData) return;
  box.innerHTML = '';
  var saved = scheduleData.saved, view = scheduleData.view;
  var types = ['none', 'daily', 'ab', 'oddEven'].map(function (k) { return [k, WORDS.scheduleTypes[k]]; });
  box.appendChild(scheduleRow(WORDS.scheduleType, scheduleSelect(types, saved.type, function (v) { saveSchedule({ type: v }); }), WORDS.scheduleTypeHint));

  if (saved.type === 'ab') {
    // "Today is" (or the next school day, on a day off): sets where the
    // alternation is counted from.
    var day = view.today.schoolDay ? view.today : view.next;
    var title = view.today.schoolDay ? WORDS.scheduleTodayIs : WORDS.scheduleDayIs.split('{date}').join(scheduleDateLabel(day.date));
    var options = [['', '—'], ['A', 'A'], ['B', 'B']];
    box.appendChild(scheduleRow(title, scheduleSelect(options, day.day || '', function (v) {
      if (!v) return;
      var today = calendarKey(new Date());
      // On a school day the anchor is today; on a day off, today still works:
      // the first school day after it gets the chosen letter.
      saveSchedule({ ab: { anchor: today, anchorDay: day.flipped && saved.ab.flipMode === 'day' ? (v === 'A' ? 'B' : 'A') : v } });
    }), WORDS.scheduleTodayIsHint));
    var modes = [['day', WORDS.scheduleFlipModes.day], ['shift', WORDS.scheduleFlipModes.shift]];
    box.appendChild(scheduleRow(WORDS.scheduleFlipMode, scheduleSelect(modes, saved.ab.flipMode, function (v) { saveSchedule({ ab: { flipMode: v } }); }), WORDS.scheduleFlipModeHint));
  }
  if (saved.type === 'none') return;

  // Classes: one row each, period and the days it meets. The name can be
  // picked from the known classes or typed in, for a class with nothing
  // online. With odd/even an odd period defaults to odd days and an even
  // one to even, and a period in the class name ("Per 2") fills itself in.
  var classes = calendarElement('div', 'schedule-classes');
  classes.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.scheduleClasses));
  var options = document.createElement('datalist');
  options.id = 'schedule-class-options';
  scheduleData.classes.forEach(function (c) { var o = document.createElement('option'); o.value = c.name; options.appendChild(o); });
  classes.appendChild(options);
  var dayOptions = saved.type === 'oddEven'
    ? [['all', WORDS.scheduleEveryDay], ['A', WORDS.scheduleOdd], ['B', WORDS.scheduleEven]]
    : [['all', WORDS.scheduleEveryDay], ['A', 'A'], ['B', 'B']];
  var saveRows = function () { saveSchedule({ classes: scheduleClassList() }); };
  // Listed by period, 1 up, any without a period last (saved that way too).
  var order = function (c) { return c.period === null || c.period === undefined ? 99 : c.period; };
  saved.classes.slice().sort(function (a, b) { return order(a) - order(b); }).forEach(function (c, index) {
    var row = calendarElement('div', 'schedule-class');
    var period = document.createElement('input');
    period.type = 'number'; period.min = '0'; period.max = '20'; period.className = 'schedule-period';
    period.placeholder = WORDS.schedulePeriod; period.title = WORDS.schedulePeriod;
    period.value = c.period === null || c.period === undefined ? '' : String(c.period);
    var name = document.createElement('input');
    name.type = 'text'; name.className = 'schedule-class-name'; name.value = c.class;
    name.setAttribute('list', 'schedule-class-options');
    name.placeholder = WORDS.scheduleClassName;
    var days = null;
    if (saved.type !== 'daily') {
      days = scheduleSelect(dayOptions, c.days, saveRows);
      days.className = 'schedule-days';
    }
    period.onchange = function () {
      // A day choice that was just the old period's default follows the new period.
      var was = c.period === null || c.period === undefined ? null : c.period;
      var now = period.value.trim() === '' ? null : parseInt(period.value, 10);
      if (days && days.value === scheduleDefaultDays(was)) days.value = scheduleDefaultDays(now);
      saveRows();
    };
    name.onchange = function () {
      if (!name.value.trim()) { name.value = c.class; return; }
      var known = scheduleKnownPeriod(name.value);
      if (period.value.trim() === '' && known !== null) {
        period.value = String(known);
        if (days && days.value === 'all') days.value = scheduleDefaultDays(known);
      }
      saveRows();
    };
    row.appendChild(period);
    row.appendChild(name);
    if (days) row.appendChild(days);
    var remove = calendarElement('button', 'mini-btn', WORDS.scheduleRemove);
    remove.type = 'button';
    remove.onclick = function () { var list = scheduleClassList(); list.splice(index, 1); saveSchedule({ classes: list }); };
    row.appendChild(remove);
    classes.appendChild(row);
  });
  var buttons = calendarElement('div', 'calendar-buttons schedule-class-buttons');
  var add = calendarElement('button', 'mini-btn', WORDS.scheduleAddClass);
  add.type = 'button';
  add.onclick = function () {
    var list = scheduleClassList();
    var used = list.map(function (c) { return c.class; });
    var next = scheduleData.classes.filter(function (c) { return used.indexOf(c.name) === -1; })[0];
    var last = list.reduce(function (m, c) { return c.period !== null && c.period > m ? c.period : m; }, 0);
    var periodNow = next && next.period !== null ? next.period : last + 1;
    list.push({ class: next ? next.name : WORDS.scheduleNewClass, period: periodNow, days: scheduleDefaultDays(periodNow) });
    saveSchedule({ classes: list });
  };
  buttons.appendChild(add);
  // Every known class whose name says its period, added in one go.
  var fromNames = scheduleData.classes.filter(function (c) {
    return c.period !== null && !saved.classes.some(function (s) { return s.class === c.name; });
  });
  if (fromNames.length) {
    var auto = calendarElement('button', 'mini-btn', WORDS.scheduleAddFromNames.split('{n}').join(String(fromNames.length)));
    auto.type = 'button';
    auto.onclick = function () {
      var list = scheduleClassList();
      fromNames.forEach(function (c) { list.push({ class: c.name, period: c.period, days: scheduleDefaultDays(c.period) }); });
      saveSchedule({ classes: list });
    };
    buttons.appendChild(auto);
  }
  classes.appendChild(buttons);
  box.appendChild(classes);
  box.appendChild(scheduleBellRows(saved));
  if (!scheduleRotates()) return;

  // Flipped days: added by date, upcoming ones listed with Remove.
  var flips = calendarElement('div', 'schedule-flips');
  flips.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.scheduleFlips));
  flips.appendChild(calendarElement('span', 'field-hint', WORDS.scheduleFlipsHint));
  var today = calendarKey(new Date());
  saved.flips.filter(function (f) { return f >= today; }).forEach(function (f) {
    var row = calendarElement('div', 'schedule-flip');
    var type = scheduleData.days[f];
    row.appendChild(calendarElement('span', '', scheduleDateLabel(f) + (type ? ' · ' + scheduleLabel(type.day) : ' · ' + WORDS.scheduleNotSchoolDay)));
    var remove = calendarElement('button', 'mini-btn', WORDS.scheduleRemove);
    remove.type = 'button';
    remove.onclick = function () { saveSchedule({ flips: saved.flips.filter(function (x) { return x !== f; }) }); };
    row.appendChild(remove);
    flips.appendChild(row);
  });
  var adder = calendarElement('div', 'schedule-flip-add');
  var date = document.createElement('input');
  date.type = 'date'; date.min = today; date.className = 'schedule-flip-date';
  var addFlip = calendarElement('button', 'mini-btn', WORDS.scheduleAddFlip);
  addFlip.type = 'button';
  addFlip.onclick = function () { if (date.value) saveSchedule({ flips: saved.flips.concat([date.value]) }); };
  adder.appendChild(date);
  adder.appendChild(addFlip);
  flips.appendChild(adder);
  box.appendChild(flips);
}

// Bell times: when each period on the class list starts and ends, and the
// rows that aren't classes (breaks, lunch, office hours), on each bell
// schedule: Regular, Minimum day and the school's own. One schedule shows
// at a time (the tabs); an empty row doesn't happen on it. A row is saved
// once it has both times; emptying both removes it. Times for periods no
// longer on the list are kept, in case they come back.
var scheduleBellTab = 'regular';

function bellScheduleName(b) {
  if (b.name) return b.name;
  return b.id === 'minimum' ? WORDS.bellMinimum : WORDS.bellRegular;
}

function bellWhy(why) {
  return (WORDS.bellWhy || {})[why] || '';
}

function scheduleNextId(prefix, list) {
  var n = list.reduce(function (m, x) { var k = parseInt(String(x.id).slice(1), 10); return k > m ? k : m; }, 0);
  return prefix + (n + 1);
}

function scheduleBellRows(saved) {
  var bells = calendarElement('div', 'schedule-bells');
  bells.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.scheduleBells));
  bells.appendChild(calendarElement('span', 'field-hint', WORDS.scheduleBellsHint));
  // The AI pane filled them in (set_bell_schedule): say so, with Undo.
  if (saved.aiChanged) {
    var note = calendarElement('div', 'warn schedule-bell-ai');
    var when = new Date(saved.aiChanged).toLocaleString(WORDS.calendarLocale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    note.appendChild(calendarElement('span', '', WORDS.bellAiChanged.split('{when}').join(when)));
    var undo = calendarElement('button', 'mini-btn schedule-bell-ai-undo', WORDS.bellAiUndo);
    undo.type = 'button';
    undo.onclick = function () { if (confirm(WORDS.bellAiUndoConfirm)) saveSchedule({ aiUndo: 'undo' }); };
    var keep = calendarElement('button', 'mini-btn schedule-bell-ai-keep', WORDS.bellAiKeep);
    keep.type = 'button';
    keep.onclick = function () { saveSchedule({ aiUndo: 'keep' }); };
    note.appendChild(undo);
    note.appendChild(keep);
    bells.appendChild(note);
  }
  var byPeriod = {};
  saved.classes.forEach(function (c) {
    if (c.period === null || c.period === undefined) return;
    (byPeriod[c.period] = byPeriod[c.period] || []).push(c.class);
  });
  var periods = Object.keys(byPeriod).map(Number).sort(function (a, b) { return a - b; });
  if (!periods.length) { bells.appendChild(calendarElement('span', 'field-hint', WORDS.scheduleBellsNoPeriods)); return bells; }
  var own = saved.bellSchedules || [], extras = saved.extras || [], have = saved.bells || {};
  var all = [{ id: 'regular' }, { id: 'minimum' }].concat(own);
  if (!all.some(function (b) { return b.id === scheduleBellTab; })) scheduleBellTab = 'regular';
  var tab = scheduleBellTab;

  // The tabs, and one to add a schedule.
  var tabs = calendarElement('div', 'schedule-bell-tabs');
  all.forEach(function (b) {
    var button = calendarElement('button', 'mini-btn schedule-bell-tab', bellScheduleName(b));
    button.type = 'button';
    button.setAttribute('aria-pressed', String(b.id === tab));
    button.setAttribute('data-schedule', b.id);
    button.onclick = function () { scheduleBellTab = b.id; renderScheduleSettings(); };
    tabs.appendChild(button);
  });
  if (own.length < 10) {
    var addSchedule = calendarElement('button', 'mini-btn schedule-bell-add', WORDS.bellAddSchedule);
    addSchedule.type = 'button';
    addSchedule.onclick = function () {
      var id = scheduleNextId('s', own);
      scheduleBellTab = id;
      saveSchedule({ bellSchedules: own.concat([{ id: id, name: WORDS.bellNewSchedule, words: [], weekdays: [] }]) });
    };
    tabs.appendChild(addSchedule);
  }
  bells.appendChild(tabs);

  // The user's own schedule: its name, the words that pick it from the
  // school calendar, the weekdays it's always on.
  var mine = own.filter(function (b) { return b.id === tab; })[0];
  var saveOwn = function (change) {
    saveSchedule({ bellSchedules: own.map(function (b) { return b.id === tab ? Object.assign({}, b, change) : b; }) });
  };
  if (mine) {
    var name = document.createElement('input');
    name.type = 'text'; name.className = 'schedule-bell-schedule-name'; name.value = mine.name; name.maxLength = 40;
    name.onchange = function () { if (name.value.trim()) saveOwn({ name: name.value.trim() }); else name.value = mine.name; };
    bells.appendChild(scheduleRow(WORDS.bellScheduleName, name));
    var words = document.createElement('input');
    words.type = 'text'; words.className = 'schedule-bell-words'; words.value = (mine.words || []).join(', ');
    words.placeholder = WORDS.bellWordsExample;
    words.onchange = function () {
      saveOwn({ words: words.value.split(',').map(function (w) { return w.trim().slice(0, 40); }).filter(Boolean).slice(0, 10) });
    };
    bells.appendChild(scheduleRow(WORDS.bellWords, words, WORDS.bellWordsHint));
    // Mon to Fri, each a button that stays pressed (Nov 2 2026 is a Monday).
    var weekdays = calendarElement('div', 'schedule-bell-weekdays');
    var picked = mine.weekdays || [];
    [1, 2, 3, 4, 5].forEach(function (d) {
      var on = picked.indexOf(d) !== -1;
      var day = calendarElement('button', 'mini-btn schedule-bell-weekday', new Date(2026, 10, 1 + d).toLocaleDateString(WORDS.calendarLocale, { weekday: 'short' }));
      day.type = 'button';
      day.setAttribute('data-weekday', String(d));
      day.setAttribute('aria-pressed', String(on));
      day.onclick = function () {
        saveOwn({ weekdays: on ? picked.filter(function (x) { return x !== d; }) : picked.concat([d]) });
      };
      weekdays.appendChild(day);
    });
    bells.appendChild(scheduleRow(WORDS.bellWeekdays, weekdays, WORDS.bellWeekdaysHint));
  } else {
    bells.appendChild(calendarElement('span', 'field-hint', tab === 'minimum' ? WORDS.bellMinimumHint : WORDS.bellRegularHint));
  }

  // The rows: periods and the rest, in Regular's order (rows without a
  // Regular time last), so they don't jump about between tabs.
  var rows = periods.map(function (p) { return { key: String(p), label: WORDS.schedulePeriod + ' ' + p + ' · ' + byPeriod[p].join(' / ') }; })
    .concat(extras.map(function (x) { return { key: x.id, extra: x }; }));
  var regularStart = function (r) { return have[r.key] && have[r.key].regular ? have[r.key].regular.start : '99'; };
  rows.forEach(function (r, i) { r.order = i; });
  rows.sort(function (a, b) { return regularStart(a) < regularStart(b) ? -1 : regularStart(a) > regularStart(b) ? 1 : a.order - b.order; });

  var list = calendarElement('div', 'schedule-bell-rows');
  var save = function () {
    var out = {};
    Object.keys(have).forEach(function (k) { out[k] = Object.assign({}, have[k]); });
    var els = list.querySelectorAll('.schedule-bell');
    for (var i = 0; i < els.length; i++) {
      var start = els[i].querySelector('.schedule-bell-start').value, end = els[i].querySelector('.schedule-bell-end').value;
      var key = els[i].getAttribute('data-period');
      if (out[key]) delete out[key][tab];
      if (start && end) (out[key] = out[key] || {})[tab] = { start: start, end: end };
      else if (start || end) return; // half typed: wait for the other one
    }
    Object.keys(out).forEach(function (k) { if (!Object.keys(out[k]).length) delete out[k]; });
    saveSchedule({ bells: out });
  };
  var saveExtras = function (next) { saveSchedule({ extras: next }); };
  rows.forEach(function (r) {
    var row = calendarElement('div', 'schedule-bell' + (r.extra ? ' schedule-bell-extra' : ''));
    row.setAttribute('data-period', r.key);
    if (r.extra) {
      var x = r.extra;
      var cell = calendarElement('span', 'schedule-bell-name');
      var kind = scheduleSelect(['break', 'lunch', 'other'].map(function (k) { return [k, WORDS.bellKinds[k]]; }), x.kind, function (v) {
        saveExtras(extras.map(function (e) { return e.id === x.id ? Object.assign({}, e, { kind: v }) : e; }));
      });
      kind.className = 'schedule-bell-kind';
      var xname = document.createElement('input');
      xname.type = 'text'; xname.className = 'schedule-bell-extra-name'; xname.value = x.name; xname.maxLength = 40;
      xname.onchange = function () {
        if (!xname.value.trim()) { xname.value = x.name; return; }
        saveExtras(extras.map(function (e) { return e.id === x.id ? Object.assign({}, e, { name: xname.value.trim() }) : e; }));
      };
      cell.appendChild(kind);
      cell.appendChild(xname);
      row.appendChild(cell);
    } else {
      row.appendChild(calendarElement('span', 'schedule-bell-name', r.label));
    }
    var times = (have[r.key] || {})[tab];
    ['start', 'end'].forEach(function (which, i) {
      if (i) row.appendChild(calendarElement('span', '', '–'));
      var input = document.createElement('input');
      input.type = 'time'; input.className = 'schedule-bell-' + which;
      input.value = times ? times[which] : '';
      input.onchange = save;
      row.appendChild(input);
    });
    if (r.extra) {
      var remove = calendarElement('button', 'mini-btn', WORDS.scheduleRemove);
      remove.type = 'button';
      remove.onclick = function () { saveExtras(extras.filter(function (e) { return e.id !== r.extra.id; })); };
      row.appendChild(remove);
    }
    list.appendChild(row);
  });
  bells.appendChild(list);

  var buttons = calendarElement('div', 'calendar-buttons');
  if (extras.length < 15) {
    var addExtra = calendarElement('button', 'mini-btn schedule-bell-add-extra', WORDS.bellAddExtra);
    addExtra.type = 'button';
    addExtra.onclick = function () { saveExtras(extras.concat([{ id: scheduleNextId('x', extras), kind: 'break', name: WORDS.bellKinds.break }])); };
    buttons.appendChild(addExtra);
  }
  // A new schedule starts from Regular's times, to shorten rather than type
  // out again.
  var empty = !Object.keys(have).some(function (k) { return have[k][tab]; });
  if (tab !== 'regular' && empty && Object.keys(have).some(function (k) { return have[k].regular; })) {
    var copy = calendarElement('button', 'mini-btn schedule-bell-copy', WORDS.bellCopyRegular);
    copy.type = 'button';
    copy.onclick = function () {
      var out = {};
      Object.keys(have).forEach(function (k) { out[k] = Object.assign({}, have[k]); if (have[k].regular) out[k][tab] = have[k].regular; });
      saveSchedule({ bells: out });
    };
    buttons.appendChild(copy);
  }
  if (tab !== 'regular') {
    if (empty) bells.appendChild(calendarElement('span', 'field-hint schedule-bell-empty', WORDS.bellEmpty));
    if (mine) {
      var drop = calendarElement('button', 'mini-btn schedule-bell-remove', WORDS.bellRemoveSchedule);
      drop.type = 'button';
      drop.onclick = function () {
        if (!confirm(WORDS.bellRemoveConfirm.split('{name}').join(mine.name))) return;
        scheduleBellTab = 'regular';
        saveSchedule({ bellSchedules: own.filter(function (b) { return b.id !== tab; }) });
      };
      buttons.appendChild(drop);
    }
  }
  bells.appendChild(buttons);
  bells.appendChild(scheduleBellDays(saved, all));
  return bells;
}

// Which bell schedule the next school days run on, when it isn't Regular,
// and a date set by hand ("Dec 19 → Finals").
function scheduleBellDays(saved, all) {
  var box = calendarElement('div', 'schedule-bell-days');
  box.appendChild(calendarElement('div', 'calendar-pages-title', WORDS.bellDays));
  box.appendChild(calendarElement('span', 'field-hint', WORDS.bellDaysHint));
  var set = saved.bellDays || {};
  var today = calendarKey(new Date());
  var options = all.map(function (b) { return [b.id, bellScheduleName(b)]; });
  var nameOf = function (id) { var b = all.filter(function (x) { return x.id === id; })[0]; return b ? bellScheduleName(b) : id; };
  var coming = (scheduleData.bellUpcoming || []).slice(0, 12);
  coming.forEach(function (u) {
    var row = calendarElement('div', 'schedule-bell-day');
    row.setAttribute('data-date', u.date);
    var why = bellWhy(u.why);
    row.appendChild(calendarElement('span', '', scheduleDateLabel(u.date) + ' · ' + nameOf(u.id) + (why ? ' (' + why + ')' : '')));
    if (u.why === 'set') {
      var remove = calendarElement('button', 'mini-btn', WORDS.scheduleRemove);
      remove.type = 'button';
      remove.onclick = function () { var next = Object.assign({}, set); delete next[u.date]; saveSchedule({ bellDays: next }); };
      row.appendChild(remove);
    }
    box.appendChild(row);
  });
  if (!coming.length) box.appendChild(calendarElement('span', 'field-hint', WORDS.bellDaysNone));
  var adder = calendarElement('div', 'schedule-bell-day-add');
  var date = document.createElement('input');
  date.type = 'date'; date.min = today; date.className = 'schedule-bell-day-date';
  var which = scheduleSelect(options, 'minimum', function () {});
  which.className = 'schedule-bell-day-schedule';
  var add = calendarElement('button', 'mini-btn', WORDS.bellDaySet);
  add.type = 'button';
  add.onclick = function () {
    if (!date.value) return;
    var next = {};
    // Days set by hand that are long gone are dropped as new ones go in.
    Object.keys(set).forEach(function (k) { if (k >= today) next[k] = set[k]; });
    next[date.value] = which.value;
    saveSchedule({ bellDays: next });
  };
  adder.appendChild(date);
  adder.appendChild(which);
  adder.appendChild(add);
  box.appendChild(adder);
  return box;
}

function renderSchedule() {
  renderScheduleLine();
  renderScheduleSettings();
  renderCalendar();
}

// The month above was drawn before scheduleData was read: once more, with it.
renderSchedule();

// Opens the sign-in browser window for one sign-in (a row of Settings →
// Sign-ins; empty opens all of them). The services switched on in the panel
// may not be saved yet, and sign-in reads them from disk (whether Canvas uses
// Google, say), so anything pending is saved first.
function setupSignIn(button, which) {
  var original = button.textContent;
  var go = function () {
    button.textContent = WORDS.signInOpening;
    dispatchAction('setupSignIn', which || '', function () { button.textContent = original; });
  };
  if (settingsDirty()) saveSettings(go);
  else go();
}

// Copies a readonly field's value — the token or the certificate
// fingerprint. navigator.clipboard needs a secure context, which this
// page doesn't always have (see dispatchAction's own comment: this can
// be opened as a plain, non-HTTPS browser tab), so a manual select +
// execCommand fallback covers that case instead of the button silently
// doing nothing.
function copyFieldValue(button, fieldId) {
  var input = document.getElementById(fieldId);
  if (!input) return;
  var text = input.value;
  var flash = function () {
    var original = button.textContent;
    button.textContent = WORDS.copied;
    setTimeout(function () { button.textContent = original; }, 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(flash, flash);
    return;
  }
  var wasReadonly = input.hasAttribute('readonly');
  var wasPassword = input.type === 'password';
  input.type = 'text';
  input.removeAttribute('readonly');
  input.select();
  try { document.execCommand('copy'); } catch (e) { /* nothing left to try */ }
  if (wasReadonly) input.setAttribute('readonly', 'readonly');
  if (wasPassword) input.type = 'password';
  flash();
}

// Rolling the token cuts the OLD one off immediately (see rollToken()'s
// own comment in 23-api-security.js) — anything already configured with
// it, like a Home Assistant integration, breaks until updated with the
// new one. Confirmed the same way "hide" on an overdue item is, so it
// isn't hit by accident.
// The access key never reaches the page: the app copies it to the clipboard
// itself (copyAccessKey in 21-notifier-actions.js).
function copyApiKey(button) {
  dispatchAction('copyAccessKey', '', function (res) {
    if (!res || !res.ok) return;
    var original = button.textContent;
    button.textContent = WORDS.copied;
    setTimeout(function () { button.textContent = original; }, 1500);
  });
}

function rollApiToken() {
  if (!confirm(WORDS.confirmRollToken + '\\n\\n' + WORDS.confirmRollTokenHint)) return;
  dispatchAction('rollApiToken', '', function (res) {
    if (res && res.ok) setTimeout(function () { location.reload(); }, 1500);
  });
}

// Text -> base64url. Not encryption: just a way to carry an email address
// and Russian class names through a URL intact. btoa only handles
// "narrow" bytes, so the string is turned into bytes via TextEncoder
// first, and "+" and "/" are swapped for "-" and "_" — otherwise the
// chunk would fall apart when the URL is split on slashes.
function toBase64Url(str) {
  var bytes = new TextEncoder().encode(str);
  var binary = '';
  for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  // NO REGEXES HERE ON PURPOSE. This code rides inside the template
  // string, and "\+" in it turns into "+" at build time: the regex /\+/g
  // arrives on the page as /+/g and crashes the ENTIRE script. Caught by
  // checking the finished page right after writing it. split/join needs
  // no escape sequences at all, so there's nothing here to break.
  return btoa(binary).split('+').join('-').split('/').join('_');
}

// The counter in the picker's summary. Recomputed immediately on click,
// otherwise the heading lies until the next collection.
// Settings → Classes. Rebuilds the hidden classLinks field from the rows,
// labels each row's dropdown with its classes, and greys out a class in
// every other row once one row has it — a class can be in one link only.
function updateClassLinks() {
  var rows = document.querySelectorAll('#class-links .class-link');
  var links = [], owner = {};
  for (var i = 0; i < rows.length; i++) {
    var name = rows[i].querySelector('.class-link-name').value.trim();
    var boxes = rows[i].querySelectorAll('.class-link-member');
    var members = [], most = -1, pick = '';
    for (var j = 0; j < boxes.length; j++) {
      if (!boxes[j].checked) continue;
      members.push(boxes[j].value); owner[boxes[j].value] = i;
      // The name it gets if none is typed: the one with the most assignments.
      var n = Number(boxes[j].getAttribute('data-count')) || 0;
      if (n > most) { most = n; pick = boxes[j].value; }
    }
    rows[i].querySelector('.class-link-name').placeholder = pick || WORDS.classLinkName;
    var summary = rows[i].querySelector('.link-summary');
    if (summary) summary.textContent = members.length ? members.join(', ') : WORDS.classLinkNone;
    if (name || members.length) links.push({ name: name, classes: members });
  }
  for (var r = 0; r < rows.length; r++) {
    var all = rows[r].querySelectorAll('.class-link-member');
    for (var k = 0; k < all.length; k++) {
      all[k].disabled = !all[k].checked && owner[all[k].value] !== undefined && owner[all[k].value] !== r;
    }
  }
  var field = document.getElementById('class-links-value');
  if (field) field.value = JSON.stringify(links);
}

function addClassLink() {
  var template = document.getElementById('class-link-template');
  var list = document.getElementById('class-links');
  if (!template || !list) return;
  list.appendChild(template.content.cloneNode(true));
  updateClassLinks();
  var names = list.querySelectorAll('.class-link-name');
  if (names.length) names[names.length - 1].focus();
}

function removeClassLink(button) {
  var row = button.closest('.class-link');
  if (row) row.parentNode.removeChild(row);
  updateClassLinks();
}

function updateSelectionCount() {
  // The exclusions list's own dropdown — not the sources one, which comes
  // first on the page and would otherwise be found instead.
  var box = document.querySelector('.class-picker:not(.source-picker):not(.link-picker)');
  if (!box) return;
  var all = box.querySelectorAll('input[type="checkbox"]');
  var count = 0;
  for (var i = 0; i < all.length; i++) if (all[i].checked) count++;
  var label = box.querySelector('.picker-summary');
  if (label) label.textContent = count;
}

// Everything on the settings panel, in the shape saveSettings() sends.
// Its own function so "did anything change since the page loaded?" asks
// exactly what a save would send, and can't drift from it.
function collectSettings() {
  var panel = document.getElementById('settings-panel');
  var payload = {};
  if (!panel) return payload;
  var fields = panel.querySelectorAll('[data-key]');
  var lists = {};
  for (var i = 0; i < fields.length; i++) {
    var key = fields[i].getAttribute('data-key');
    if (fields[i].type === 'checkbox') {
      // Checkboxes sharing a key collect into a list. None checked should
      // still send an EMPTY list, not a missing key: otherwise clearing
      // the last exclusion would be impossible.
      if (!lists[key]) lists[key] = [];
      if (fields[i].checked) lists[key].push(fields[i].value);
    } else {
      payload[key] = fields[i].value;
    }
  }
  for (var k in lists) payload[k] = lists[k];

  // Single true/false toggles use their own attribute, data-bool-key, not
  // data-key: a lone checkbox has no other values to collect alongside
  // it, so it maps straight to true/false instead of building a list.
  var boolFields = panel.querySelectorAll('[data-bool-key]');
  for (var b = 0; b < boolFields.length; b++) {
    payload[boolFields[b].getAttribute('data-bool-key')] = boolFields[b].checked;
  }
  return payload;
}

// Grey out classes already in a link before the baseline is taken; the
// field it rewrites comes out the same as the saved value.
updateClassLinks();

// What the panel held when the page loaded, or when it was last saved.
var settingsBaseline = JSON.stringify(collectSettings());

// Show the rows the ticked sources need, and hide the native-only ones
// outside the app — once now, so the page starts out right.
updateSourceRows();

function settingsDirty() {
  return JSON.stringify(collectSettings()) !== settingsBaseline;
}

// Where save progress shows. The panel's own line while it's open; once
// it's closed (closing saves what a change didn't) that line can't be seen, so the gear
// button grows to say it instead. If the page is scrolled so the gear is
// out of view, it's scrolled back in: a message nobody can see might as
// well not exist, and the panel that was just closed sat right below it.
var settingsStatusTimer = null;
function announceSettings(text) {
  var result = document.getElementById('settings-result');
  if (result) result.textContent = text;
  var panel = document.getElementById('settings-panel');
  var button = document.getElementById('settings-button');
  var status = document.getElementById('settings-status');
  if (!button || !status) return;
  clearTimeout(settingsStatusTimer);
  if (panel && !panel.hidden) {
    status.textContent = '';
    button.classList.remove('expanded');
    return;
  }
  status.textContent = text;
  button.classList.add('expanded');
  var box = button.getBoundingClientRect();
  if (box.top < 0 || box.bottom > window.innerHeight) {
    button.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  settingsStatusTimer = setTimeout(function () {
    status.textContent = '';
    button.classList.remove('expanded');
  }, 2500);
}

// Puts the panel back in front of the person, with the reason. Used when
// a save that started as the panel closed didn't take: without this the
// error would land in a panel that's no longer on screen and the person
// would believe it worked.
function reopenSettingsWith(message) {
  showPage('settings');
  announceSettings(message);
}

// Settings save as they change, like Home Assistant's: a switch or a pick
// at once, a typed field when it's left or Enter is pressed (its change
// event). The page isn't reloaded for it: what a save changes elsewhere
// (Repairs, a service's status) comes over the stream, and the page reloads
// itself once Settings is closed if it needs to. Leaving Settings still
// saves anything a change event missed (a value set by a script).
var autoSaveTimer = null;
var autoSaveClear = null;
function autoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(function () { if (settingsDirty()) saveSettings(null, { stay: true }); }, 300);
}
document.addEventListener('change', function (e) {
  var panel = document.getElementById('settings-panel');
  var el = e.target;
  if (!panel || !el || !el.matches || !panel.contains(el)) return;
  if (!el.matches('[data-key], [data-bool-key]')) return;
  // Greyed out on a follower: the master's to change.
  if (el.closest('fieldset.on-master')) return;
  if (!confirmRiskyChange(el)) return;
  applyGradeLook(el);
  autoSave();
});

// Settings → Grades' look, shown the moment it changes: the switches and
// colors are classes and variables on <body> (gradeLook in 08-page.js), so
// this needs no redraw. A color applies while it's still being picked.
function applyGradeLook(el) {
  var key = el.getAttribute('data-bool-key') || el.getAttribute('data-key') || '';
  var b = document.body;
  if (key === 'gradeGraphBig') b.classList.toggle('gc-small-graphs', !el.checked);
  else if (key === 'gradeGuess') b.classList.toggle('grade-guess-off', !el.checked);
  else if (key === 'gradeColors') b.classList.toggle('grade-colors-on', el.checked);
  else if (key === 'gradesAiHidden') b.classList.toggle('gc-no-ai', el.checked);
  else if (/^gradeColor[ABCDF]$/.test(key) && /^#[0-9a-f]{6}$/i.test(el.value)) b.style.setProperty('--grade-' + key.slice(-1).toLowerCase(), el.value);
}
document.addEventListener('input', function (e) {
  var el = e.target;
  if (el && el.matches && el.matches('#grade-colors-row input[type="color"]')) applyGradeLook(el);
});

// The two changes worth a second look now that each one saves at once.
// Answers whether to go ahead; a no puts the switch back.
function confirmRiskyChange(el) {
  var key = el.getAttribute('data-bool-key');
  // Network access off cuts off everything reaching this server from
  // elsewhere (a tunnel included), and it can only be turned back on here.
  // Asked only when that's someone: connected now, or a computer following.
  if (key === 'apiLan' && !el.checked) {
    var c = lastClientCounts;
    var names = [];
    if (c && c.list) for (var i = 0; i < c.list.length; i++) {
      var n = c.list[i].name || c.list[i].kind;
      if (names.indexOf(n) === -1) names.push(n);
    }
    var followers = Number(el.getAttribute('data-followers')) || 0;
    if (names.length || followers) {
      var text = WORDS.confirmLanOff + (names.length ? '\\n\\n' + WORDS.confirmLanOffNow + ' ' + names.join(', ') : '') + (followers && !(c && c.followers) ? '\\n\\n' + WORDS.confirmLanOffFollowers : '');
      if (!confirm(text)) { el.checked = true; return false; }
    }
  }
  // Grades to AI apps outside ClassDash: on purpose only.
  if (key === 'aiMcpGrades' && el.checked && !confirm(WORDS.confirmMcpGrades)) { el.checked = false; return false; }
  return true;
}

// "then", if given, runs once a save has actually been accepted — for a
// button that needs the settings on disk before it does its own thing (Sign
// In needs the current sources, not the ones from before this panel was open).
// opts.stay: a save while Settings is open (autoSave), which doesn't reload
// the page and says how it went in the panel's own line.
function saveSettings(then, opts) {
  var stay = !!(opts && opts.stay);
  var sent = JSON.stringify(collectSettings());
  var encoded = toBase64Url(sent);

  // NOTHING ON THE PAGE CHANGES HERE, INCLUDING FOR EXCLUDED CLASSES. An
  // exclusion used to hide the class from the page at once and start a
  // collection to make it permanent. Now it's saved and waits: the
  // "some settings need a fresh check" notice appears after the redraw
  // below, and the class goes away when a check has actually run.
  //
  // WITH A BRIDGE, "Saved" only appears once dispatchAction's onResult
  // actually reports success — not on a blind assumption. That matters
  // on its own: this used to assume success unconditionally, and a
  // rejected setting, or the notifier never being reached at all (which
  // is exactly what happened for one whole evening — see
  // 21-notifier-actions.js's own PATH comment), looked identical to a
  // working save.
  if (canAct()) {
    announceSettings(WORDS.saving);
    dispatchAction('config', encoded, function (res) {
      clearTimeout(autoSaveClear);
      if (!res || !res.ok) {
        var why = res && (res.why ||
          (res.rejected && res.rejected.length && res.rejected.join('; ')));
        if (stay) announceSettings(WORDS.saveFailed + (why ? ': ' + why : ''));
        else reopenSettingsWith(WORDS.saveFailed + (why ? ': ' + why : ''));
        return;
      }
      // Accepted, but some fields refused (a fresh-check interval under
      // its minimum, say). The rest were written; the panel comes back so
      // the refused ones can be fixed, and doesn't reload — that would
      // throw away what was typed. The baseline stays put, so closing
      // again tries once more.
      if (res.rejected && res.rejected.length) {
        if (stay) announceSettings(WORDS.saveFailed + ': ' + res.rejected.join('; '));
        else reopenSettingsWith(WORDS.saveFailed + ': ' + res.rejected.join('; '));
        return;
      }
      settingsBaseline = sent;
      announceSettings(WORDS.saved);
      if (typeof then === 'function') then();
      if (stay) {
        autoSaveClear = setTimeout(function () { var r = document.getElementById('settings-result'); if (r && r.textContent === WORDS.saved) r.textContent = ''; }, 2000);
        return;
      }
      // The config action only ever redraws now (a browser is never
      // launched by a save), which finishes in well under a second.
      setTimeout(function () { location.reload(); }, 1500);
    });
    return;
  }

  // No bridge (a plain browser tab): there's no way to ask whether this
  // worked, so this keeps behaving exactly as it always has — assume it
  // did, and quietly sync up after a moment.
  settingsBaseline = sent;
  announceSettings(WORDS.saved);
  dispatchAction('config', encoded);
  if (!stay) setTimeout(function () { location.reload(); }, 3000);
}

// Remembers the filter panel across refreshes — the two view toggles and
// which class/type/due boxes are unchecked — through the same config
// bridge the settings panel uses, so it lands in settings.json and the
// next page (the app reloads it whenever it comes back to the front)
// starts with them where they were left. Fire-and-forget: the filter has
// already taken effect on screen, and a save that fails just means it
// resets on the next refresh, as it always did.
//
// The unchecked lists as this page was built, so a save can keep choices
// about options this page doesn't happen to list right now: savedFilterState,
// in the "page-values" script.
var rememberTimer = null;

// What's unchecked now, per group. Options that aren't on this page at the
// moment (a class with nothing due this week isn't listed) keep whatever
// was saved for them: unchecking a class, then having it drop off the
// panel for a week, shouldn't quietly turn it back on.
function collectUnchecked() {
  var groups = ['cls', 'type', 'days'];
  var out = {};
  for (var g = 0; g < groups.length; g++) {
    var fields = document.querySelectorAll('.filters input[data-group="' + groups[g] + '"]');
    var offered = {};
    var off = [];
    for (var i = 0; i < fields.length; i++) {
      offered[fields[i].value] = true;
      if (!fields[i].checked) off.push(fields[i].value);
    }
    var kept = savedFilterState[groups[g]] || [];
    for (var k = 0; k < kept.length; k++) {
      if (!offered[kept[k]] && off.indexOf(kept[k]) === -1) off.push(kept[k]);
    }
    out[groups[g]] = off;
  }
  return out;
}

// clearAll: "reset all" forgets everything, including choices about
// options this page isn't listing.
//
// Debounced: ticking several boxes in a row is one save, not one per
// click — every save regenerates the page file.
function rememberFilters(clearAll) {
  clearTimeout(rememberTimer);
  rememberTimer = setTimeout(function () {
    var hidden = document.getElementById('f-hidden');
    var removed = document.getElementById('f-removed');
    var unchecked = clearAll === true ? { cls: [], type: [], days: [] } : collectUnchecked();
    savedFilterState = unchecked;
    dispatchAction('config', toBase64Url(JSON.stringify({
      filterShowHidden: !!(hidden && hidden.checked),
      filterShowRemoved: !!(removed && removed.checked),
      filterUnchecked: unchecked,
    })));
  }, 500);
}

function resetFilters() {
  // Back to how the page looks when opened: every assignment checkbox
  // checked, "show hidden/removed" unchecked. Unchecking everything would
  // be wrong — that's a state the page itself never starts in.
  var fields = document.querySelectorAll('.filters input[data-group]');
  for (var i = 0; i < fields.length; i++) fields[i].checked = true;

  var hiddenField = document.getElementById('f-hidden');
  if (hiddenField) hiddenField.checked = false;
  var removedField = document.getElementById('f-removed');
  if (removedField) removedField.checked = false;

  rememberFilters(true);
  applyFilters();
}

// ── Announcements: their own checkboxes ──
//
// Separate from the main panel: an announcement has no due date or type,
// the general filters don't apply to it. Filtered by class and by freshness.
function filterAnnouncements() {
  var classes = getSelectedValues('post-cls');
  var field = document.getElementById('f-post-new');
  var newOnly = (field !== null && field.checked);

  var posts = document.querySelectorAll('.post');
  var visible = 0;
  for (var i = 0; i < posts.length; i++) {
    var p = posts[i];
    var ok = true;
    if (ok && classes.length && classes.indexOf(p.getAttribute('data-cls')) === -1) ok = false;
    if (ok && newOnly && p.getAttribute('data-new') !== 'yes') ok = false;
    (p.closest('.post-row') || p).hidden = !ok;
    if (ok) visible++;
  }

  var counter = document.querySelector('.announcements-count');
  if (counter) counter.textContent = visible;
}

// ── Refresh and Fresh check — two buttons, not one with a gesture ──
//
// Used to be a single button: a short press reread the file, holding it
// for a second triggered a real check. Split into two so each one says
// what it does instead of relying on a tooltip nobody reads before
// clicking — Refresh just rereads the page, Fresh check actually
// fetches. No hold-timer/long-press-swallows-the-click dance needed
// anymore now that they're separate elements.
//
// dispatchAction sends the fresh-check request through the native
// bridge when there is one, or the old napominalka:// link when there
// isn't — the same as every other action on this page.
//
// FRESH CHECK IS ALSO THE STOP BUTTON — the SAME element, not a second one
// next to it. applyRunState (see the live updates below) flips its .running
// class the moment a check is actually confirmed running, which is what
// swaps the icon/label/title (pure CSS, see #freshcheck-button.running) —
// this click handler only needs to ask, at the moment of the click, which
// of the two the button currently IS.
(function () {
  // Quick check: Classroom and Canvas, no window. The wheel turns from the
  // click until the run is confirmed and then over (applyRunState); the
  // page reloads by itself when it's done, like after a full check.
  var quickButton = document.getElementById('quickcheck-button');
  if (quickButton) {
    quickButton.addEventListener('click', function () {
      if (quickButton.classList.contains('checking')) return;
      quickButton.classList.add('checking');
      quickButton.disabled = true;
      var quickLabel = quickButton.querySelector('.reload-label');
      if (quickLabel) quickLabel.textContent = WORDS.checkingLabel;
      quickSpinUntil = Date.now() + 15000;
      dispatchAction('quickCheck', '', function (res) {
        if (res && res.ok) return;
        quickSpinUntil = 0;
        quickButton.classList.remove('checking');
        quickButton.disabled = false;
        var failedLabel = quickButton.querySelector('.reload-label');
        if (failedLabel) failedLabel.textContent = WORDS.refreshLabel;
        quickButton.title = (res && res.why) ? res.why : WORDS.checkFailed;
      });
    });
  }

  var freshCheckButton = document.getElementById('freshcheck-button');
  if (!freshCheckButton) return;
  freshCheckButton.addEventListener('click', function () {
    if (freshCheckButton.classList.contains('running')) { stopFreshCheck(); return; }

    freshCheckButton.classList.add('spinning');
    freshSpinUntil = Date.now() + 15000;
    freshCheckButton.title = WORDS.checking;

    // onResult here only ever confirms the request was DISPATCHED — a
    // full check runs detached, in the background, and takes about a
    // minute, so nothing can report back when it's actually DONE. What
    // it catches instead is the request never having gone anywhere at
    // all, which used to look identical to a check quietly running.
    dispatchAction('check', '', function (res) {
      if (res && res.ok) return;
      freshCheckButton.classList.remove('spinning');
      freshCheckButton.title = (res && res.why) ? res.why : WORDS.checkFailed;
    });

    // No reload here: the page reloads once by itself when the check has
    // finished (see the live updates below), and not before, so it never
    // swaps in a half-read page.
  });
})();

// ── Keyboard shortcuts ──
//
//   Cmd/Ctrl+R          Refresh (re-read what has been collected)
//   Shift+Cmd/Ctrl+R    Fresh check
//   Cmd/Ctrl+S          the check-status panel
//   1-9, 0, -, =        toggle the 1st to 12th class in the class filter
//   Shift + those       the 1st to 12th class in the announcement filters
//   A, C, M             Assignment, Completed, Material in the type filter
//   T, W, H, O, N       the due filter: today and tomorrow, this week, this
//                       month, overdue, no due date
//
// One handler for the page in every host — the Mac app, the Windows app, a
// plain browser tab — and the two native apps' View menus call the same three
// functions (window.classdashShortcut), so a menu item and a key can't drift
// apart. Keys are matched by PHYSICAL position (event.code), not by the
// character they type: the default language here is Russian, and on a Russian
// keyboard layout the A key types a different letter but is still KeyA.
//
// The plain keys (no Cmd/Ctrl) never fire while typing — in a text field, a
// dropdown, or with the settings panel open — and never with Cmd/Ctrl/Alt held
// (Cmd+C is copy, not the "Completed" filter), and a held-down key doesn't
// repeat, so it can't flick a filter on and off.
var SHORTCUT_SLOTS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7',
                      'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
var SHORTCUT_PAD = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7',
                    'Numpad8', 'Numpad9', 'Numpad0', 'NumpadSubtract', 'NumpadAdd'];
var SHORTCUT_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
var TYPE_SHORTCUTS = { KeyA: 'assignment', KeyC: 'completed', KeyM: 'material' };
var TYPE_SHORTCUT_LABELS = { assignment: 'A', completed: 'C', material: 'M' };
// M is Material, so this month is H (from montH).
var DUE_SHORTCUTS = { KeyT: '1', KeyW: '7', KeyH: '31', KeyL: 'later', KeyO: 'past', KeyN: 'none' };
var DUE_SHORTCUT_LABELS = { '1': 'T', '7': 'W', '31': 'H', later: 'L', past: 'O', none: 'N' };

function shortcutSlot(code) {
  var i = SHORTCUT_SLOTS.indexOf(code);
  return i >= 0 ? i : SHORTCUT_PAD.indexOf(code);
}

function settingsPanelOpen() {
  var panel = document.getElementById('settings-panel');
  return !!(panel && !panel.hidden);
}

// Somewhere a letter or digit is text, not a command.
function typingIn(el) {
  if (!el || !el.tagName) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  if (el.tagName !== 'INPUT') return false;
  var type = (el.type || 'text').toLowerCase();
  return ['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].indexOf(type) < 0;
}

function typeFilterBox(prefix) {
  var boxes = document.querySelectorAll('.filters input[data-group="type"]');
  for (var i = 0; i < boxes.length; i++) {
    if (boxes[i].value.toLowerCase().indexOf(prefix) === 0) return boxes[i];
  }
  return null;
}

// What Quick check, Full check and the status panel do — the same as clicking
// them. Both checks leave things alone while the settings panel
// holds unsaved edits: the reload after a check would throw them away.
function runShortcut(name) {
  if (name === 'status') { toggleCheckStatusDetail(); return; }
  if (settingsPanelOpen() && settingsDirty()) return;
  // 'refresh' is the old name, still what older app builds send.
  if (name === 'quick' || name === 'refresh') {
    var quick = document.getElementById('quickcheck-button');
    if (quick && !quick.disabled) quick.click();
  } else if (name === 'fresh') {
    var fresh = document.getElementById('freshcheck-button');
    // Not while a dispatch is already in flight and unconfirmed (spinning)
    // — a repeat press there would just queue a second one behind it.
    // Once a check is actually confirmed running (.running, no longer
    // spinning), the same click routes to Stop instead (see the button's
    // own click handler), so the same shortcut cleanly does both.
    if (fresh && !fresh.classList.contains('spinning')) fresh.click();
  }
}
window.classdashShortcut = runShortcut;

// ── Assignment links ──
//
// "Link" on a card starts picking: the bar says what's being linked, and
// "Link here" shows on the cards it can be linked with (the same class as
// shown, unless that's switched off in Settings → Classes). The notifier
// writes assignment-links.json and redraws; the page reloads to show it.
var linkSource = null;

function startLink(e, button) {
  if (e) e.preventDefault();
  cancelLink();
  var row = button.closest('.row');
  linkSource = row;
  var cls = row.getAttribute('data-cls');
  var rows = document.querySelectorAll('.row[data-linkable="yes"]');
  var targets = 0;
  for (var i = 0; i < rows.length; i++) {
    var ok = rows[i] !== row && (!ASSIGNMENT_LINKS_SAME_CLASS || rows[i].getAttribute('data-cls') === cls);
    rows[i].classList.toggle('link-target', ok);
    if (ok) targets++;
  }
  row.classList.add('link-source');
  var title = row.querySelector('.title');
  document.getElementById('link-bar-text').textContent = WORDS.linkPick;
  document.getElementById('link-bar-title').textContent = title ? title.textContent : '';
  document.getElementById('link-bar-hint').textContent = !targets ? ' — ' + WORDS.linkNoTargets
    : (ASSIGNMENT_LINKS_SAME_CLASS ? ' ' + WORDS.linkPickSameClass : '');
  document.getElementById('link-bar').hidden = false;
  document.body.classList.add('linking');
  return false;
}

function cancelLink() {
  document.body.classList.remove('linking');
  var marked = document.querySelectorAll('.row.link-target, .row.link-source');
  for (var i = 0; i < marked.length; i++) marked[i].classList.remove('link-target', 'link-source');
  var bar = document.getElementById('link-bar');
  if (bar) bar.hidden = true;
  linkSource = null;
}

// Reload once the notifier has redrawn; a plain browser tab gets no answer
// back (napominalka:// is fire-and-forget), so it just waits a moment.
function afterLinkChange(res) {
  if (res && res.ok === false) {
    document.getElementById('link-bar-hint').textContent = ' — ' + WORDS.linkFailed + (res.why ? ': ' + res.why : '');
    return;
  }
  cancelLink();
  reloadOrWaitForData();
}

function linkHere(button) {
  if (!linkSource) return;
  var a = linkSource.getAttribute('data-id');
  var b = button.closest('.row').getAttribute('data-id');
  dispatchAction('linkAssignments', a + ',' + b, afterLinkChange);
  if (!canAct()) setTimeout(function () { location.reload(); }, 1500);
}

function unlinkItem(e, button) {
  if (e) e.preventDefault();
  dispatchAction('unlinkAssignment', button.closest('.row').getAttribute('data-id'), afterLinkChange);
  if (!canAct()) setTimeout(function () { location.reload(); }, 1500);
  return false;
}

// Link or Not the same on a suggestion. What went wrong is said in the line
// itself: the link bar, where picking by hand says it, isn't open.
// Whether a new semester's Q class takes over the old one's link.
function moveClassLink(button, yes) {
  var box = button.closest('.link-move');
  var buttons = box.querySelectorAll('button');
  for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
  dispatchAction('moveClassLink', toBase64Url(JSON.stringify({ to: box.getAttribute('data-to'), yes: yes })), function (res) {
    if (res && res.ok === false) {
      for (var i = 0; i < buttons.length; i++) buttons[i].disabled = false;
      box.querySelector('.link-move-text').textContent = WORDS.linkSuggestionFailed + (res.why ? ': ' + res.why : '');
      return;
    }
    box.hidden = true;
    reloadOrWaitForData();
  });
}

function answerSuggestion(button, action) {
  var line = button.closest('.link-suggestion');
  var buttons = line.querySelectorAll('button');
  for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
  var arg = button.closest('.row').getAttribute('data-id') + ',' + line.getAttribute('data-other');
  dispatchAction(action, arg, function (res) {
    if (res && res.ok === false) {
      for (var i = 0; i < buttons.length; i++) buttons[i].disabled = false;
      line.querySelector('.link-suggestion-text').textContent = WORDS.linkSuggestionFailed + (res.why ? ': ' + res.why : '');
      return;
    }
    line.hidden = true;
    reloadOrWaitForData();
  });
  if (!canAct()) setTimeout(function () { location.reload(); }, 1500);
}

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && document.body.classList.contains('linking')) cancelLink();
});

document.addEventListener('keydown', function (e) {
  if (e.isComposing || e.altKey) return;
  var mac = /Mac/.test(navigator.platform || '');
  var command = mac ? e.metaKey : e.ctrlKey;
  var wrongModifier = mac ? e.ctrlKey : e.metaKey;

  if (command && !wrongModifier) {
    if (e.code === 'KeyR') {
      // In a browser it's the browser's own reload; only the app has it free.
      if (!hasNativeBridge() && location.protocol === 'https:') return;
      e.preventDefault();   // not the app's page reload
      if (!e.repeat) runShortcut(e.shiftKey ? 'fresh' : 'refresh');
    } else if (e.code === 'KeyS' && !e.shiftKey) {
      e.preventDefault();   // not the browser's own "save page"
      if (!e.repeat) runShortcut('status');
    }
    return;
  }
  if (e.ctrlKey || e.metaKey) return;
  if (e.repeat || settingsPanelOpen() || typingIn(e.target)) return;

  var slot = shortcutSlot(e.code);
  if (slot >= 0) {
    var boxes = document.querySelectorAll(e.shiftKey
      ? '.announcement-filters input[data-group="post-cls"]'
      : '.filters input[data-group="cls"]');
    if (boxes[slot]) { e.preventDefault(); boxes[slot].click(); }
    return;
  }
  if (e.shiftKey) return;
  var box = null;
  if (DUE_SHORTCUTS[e.code]) box = document.querySelector('.filters input[data-group="days"][value="' + DUE_SHORTCUTS[e.code] + '"]');
  else if (TYPE_SHORTCUTS[e.code]) box = typeFilterBox(TYPE_SHORTCUTS[e.code]);
  if (box) { e.preventDefault(); box.click(); }
});

// Shows each shortcut where it applies, since which class a number means
// depends on the order they're listed in: a small key beside each filter, and
// the shortcut in the tooltip of the header buttons. Can be switched off in
// Settings → Display (showKeyHints); the shortcuts themselves stay on.
var KEY_HINTS_ON_MAC = /Mac/.test(navigator.platform || '');
function keyHintTip(el, keys) {
  if (el) el.title = (el.title ? el.title + ' \u2014 ' : '') + keys;
}
function showFilterKeyHints() {
  if (!showKeyHints) return;
  var old = document.querySelectorAll('.filters .key-hint, .announcement-filters .key-hint');
  for (var o = 0; o < old.length; o++) old[o].remove();
  var hint = function (box, text) {
    if (!text) return;
    var key = document.createElement('span');
    key.className = 'key-hint';
    key.textContent = text;
    box.parentNode.insertBefore(key, box.nextSibling);
  };
  var each = function (selector, label) {
    var boxes = document.querySelectorAll(selector);
    for (var i = 0; i < boxes.length; i++) hint(boxes[i], label(boxes[i], i));
  };
  each('.filters input[data-group="cls"]', function (b, i) { return SHORTCUT_LABELS[i]; });
  each('.announcement-filters input[data-group="post-cls"]', function (b, i) {
    return SHORTCUT_LABELS[i] ? String.fromCharCode(8679) + SHORTCUT_LABELS[i] : '';
  });
  each('.filters input[data-group="type"]', function (b) {
    for (var name in TYPE_SHORTCUTS) {
      if (b.value.toLowerCase().indexOf(TYPE_SHORTCUTS[name]) === 0) return TYPE_SHORTCUT_LABELS[TYPE_SHORTCUTS[name]];
    }
    return '';
  });
  each('.filters input[data-group="days"]', function (b) { return DUE_SHORTCUT_LABELS[b.value] || ''; });
}
function showStatusKeyHint() {
  if (showKeyHints) keyHintTip(document.getElementById('check-status-button'), KEY_HINTS_ON_MAC ? '\u2318S' : 'Ctrl+S');
}
(function () {
  showFilterKeyHints();
  showStatusKeyHint();
  if (!showKeyHints) return;
  var mac = KEY_HINTS_ON_MAC;
  var tip = keyHintTip;
  var reloadKeyIsOurs = hasNativeBridge() || location.protocol !== 'https:';
  if (reloadKeyIsOurs) tip(document.getElementById('quickcheck-button'), mac ? '\u2318R' : 'Ctrl+R');
  // Same key either way: freshcheck-button IS the Stop button while a
  // check is running (see applyRunState and its own click handler), one
  // element, one shortcut \u2014 nothing separate to hint here.
  if (reloadKeyIsOurs) tip(document.getElementById('freshcheck-button'), mac ? '\u21E7\u2318R' : 'Ctrl+Shift+R');
})();

// ── Live updates ──
//
// Two things an open page can't see on its own: that a collection is
// running, and that a newer copy of this page has been written (a
// collection rewrites it after every source it reads). Both are written to
// live/ (see 28-live-state.js) and reach the page one of two ways:
//
//   PUSHED: the app hosting this page watches live/ and calls
//   window.classdashLiveChanged(...) below whenever it changes, and once
//   as each page finishes loading. Nothing polls.
//
//   POLLED: a page in a plain browser tab, or under an app that doesn't
//   push yet, loads the two one-line scripts in live/ itself every few
//   seconds. The first push switches polling off for good.
//
// A newer page is picked up by reloading — there's no way to fetch and
// patch it in place from a file:// page — so the reload waits until the
// check has finished (the pages written along the way are half-read drafts,
// not worth swapping in) and for a quiet moment: not while settings are
// open, a field is being typed in, or anything was clicked, typed or
// scrolled in the last few seconds. It keeps trying, so it happens the
// moment things go quiet.
var LIVE_POLL_IDLE = 5000;
var LIVE_POLL_RUNNING = 2000;
var LIVE_STALE_MS = 30000;
var LIVE_UNKNOWN_MS = 15000;
var QUIET_BEFORE_RELOAD_MS = 4000;
var pageLoadedAt = Date.now();
var lastInteraction = Date.now();
var reloadingForLive = false;
var freshSpinUntil = 0;
var quickSpinUntil = 0;
var liveTimer = null;
var livePushed = false;
var lastRun = null;
var newestVersion = 0;
var lastLiveReport = 0;
var DASH_LIVE = location.protocol === 'https:';
var dashView = null;
var dashRev = null;
var dashLatest = null;
var dashShellLatest = null;
var dashFetching = false;
var dashDeferred = false;

['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (name) {
  document.addEventListener(name, function () { lastInteraction = Date.now(); },
    { passive: true, capture: true });
});

// Loads one of the live/ scripts and says whether it loaded. The query
// string is what stops the web view from serving the previous copy.
function loadLiveFile(name, done, folder) {
  var el = document.createElement('script');
  var finished = false;
  var finish = function (ok) {
    if (finished) return;
    finished = true;
    if (el.parentNode) el.parentNode.removeChild(el);
    done(ok);
  };
  el.onload = function () { finish(true); };
  el.onerror = function () { finish(false); };
  // From the server's root: the page's own address can be any depth.
  el.src = (location.protocol === 'https:' ? '/' : '') + (folder || 'live') + '/' + name + '?t=' + Date.now();
  document.head.appendChild(el);
}

// The page hid its own progress bar while it still believed the check was
// going. There's no console in the app window, so this leaves a line in the
// notifier log saying what the page saw — enough to tell a dead heartbeat
// from a missing file from a run that really ended. At most every 10s.
function reportLiveDecision(run) {
  if (!hasNativeBridge()) return;
  var now = Date.now();
  if (now - lastLiveReport < 10000) return;
  lastLiveReport = now;
  dispatchAction('liveDebug', JSON.stringify({
    run: run || null, ageMs: run ? now - run.at : null,
    pushed: livePushed, sinceLoadMs: now - pageLoadedAt,
  }));
}

// Shows, moves or hides the progress bar for the run last heard about, and
// keeps the Fresh check icon spinning to match. Returns whether a run is
// live. A run whose heartbeat stopped counts as over even if it never said
// so — it died. Hearing NOTHING isn't the same as hearing "over": a bar
// baked into this page is left alone until a real answer turns up, or
// LIVE_UNKNOWN_MS passes with none.
function applyRunState(run) {
  var live = !!(run && run.running && (Date.now() - run.at) < LIVE_STALE_MS);
  var unknown = !run && (Date.now() - pageLoadedAt) < LIVE_UNKNOWN_MS;
  var box = document.getElementById('check-progress');
  var freshButton = document.getElementById('freshcheck-button');
  // A repair says "Checking…" while a check that looks at it runs: any
  // check for most, a full one for what only a full check reads (Edpuzzle).
  if (!unknown) {
    document.body.classList.toggle('checking-quick', live);
    document.body.classList.toggle('checking-full', live && !!run.full);
  }
  var quickButton = document.getElementById('quickcheck-button');
  if (quickButton && !unknown) {
    if (live) quickSpinUntil = 0;
    var quickBusy = live || Date.now() < quickSpinUntil;
    quickButton.classList.toggle('checking', quickBusy);
    quickButton.disabled = quickBusy;
    // "Checking…" while any check runs, quick or full, so the wheel
    // beside it doesn't read as a quick check that nobody started.
    var quickLabel = quickButton.querySelector('.reload-label');
    if (quickLabel) quickLabel.textContent = quickBusy ? WORDS.checkingLabel : WORDS.refreshLabel;
  }
  // Fresh check IS the Stop button while a check runs — the same element,
  // not a second one next to it: .running switches the icon/label/title
  // (see its own CSS and click handler), flipped here the moment a check
  // is actually confirmed running or confirmed over.
  if (freshButton && !unknown) {
    var wasRunning = freshButton.classList.contains('running');
    freshButton.classList.toggle('running', live);
    var freshLabel = freshButton.querySelector('.reload-label');
    if (live) {
      // Re-enabled every time a check is seen running — otherwise a
      // stopped check's own disabled state (see stopFreshCheck) would
      // never clear for the next one.
      freshButton.disabled = false;
      freshButton.title = WORDS.stopCheckHint;
      if (freshLabel) freshLabel.textContent = WORDS.stopLabel;
      // CONSUMED THE MOMENT A RUN IS CONFIRMED, NOT LEFT TO EXPIRE ON ITS
      // OWN. freshSpinUntil only exists to bridge the click-to-confirmation
      // gap, which is already over the instant this branch runs — leaving
      // it set let a check STOPPED EARLY (within 15s of the original
      // click) start spinning again the moment it ended, since the
      // spinning check below only looks at whether the clock has passed
      // it, with no idea this run had already been confirmed live and
      // stopped in between. Caught live: Stop a check within a few
      // seconds of starting it, and Fresh check kept spinning afterward
      // for however long was left of the original 15s window.
      freshSpinUntil = 0;
    } else if (wasRunning) {
      // Only on the actual transition BACK from being Stop — never on an
      // ordinary idle tick, which would otherwise strip the keyboard-hint
      // suffix tip() appended at page load for no reason at all.
      freshButton.disabled = false;
      freshButton.title = WORDS.freshCheckHint;
      if (freshLabel) freshLabel.textContent = WORDS.freshCheckLabel;
    }
  }
  if (box && !unknown) {
    if (!live) {
      if (!box.hidden) reportLiveDecision(run);
      box.hidden = true;
    } else {
      box.hidden = false;
      var total = run.total || 0;
      var done = Math.min(run.done || 0, total);
      var pct = total ? Math.round(done / total * 100) : 0;
      box.classList.toggle('indeterminate', total === 0);
      box.classList.toggle('finishing', total > 0 && done >= total);
      box.setAttribute('aria-valuenow', pct);
      document.getElementById('check-progress-pct').textContent = total ? pct + '%' : '';
      document.getElementById('check-progress-label').textContent =
        total === 0 ? WORDS.progressStarting
        : done >= total ? WORDS.progressFinishing
        : WORDS.progressChecking + ' ' + done + ' ' + WORDS.progressOf + ' ' + total;
      // Whole 8px blocks, the last one ending on a filled block rather than
      // a gap. Measured now, after un-hiding: a hidden bar has no width.
      var track = box.querySelector('.check-progress-track');
      var blocks = Math.floor(track.clientWidth / 8);
      var filled = Math.round(pct / 100 * blocks);
      document.getElementById('check-progress-fill').style.width =
        filled > 0 ? (filled * 8 - 2) + 'px' : '0px';
    }
  }
  if (freshButton) {
    // Only while dispatched but not yet CONFIRMED running — once .running
    // is true the static Stop icon is the "in progress" signal (that, and
    // the progress bar), so a spinning Stop icon would just be confusing.
    if (!live && Date.now() < freshSpinUntil) freshButton.classList.add('spinning');
    else freshButton.classList.remove('spinning');
  }
  return live;
}

function reloadWhenQuiet() {
  if (reloadingForLive) return;
  var now = Date.now();
  if (now - pageLoadedAt < 3000) return;
  if (now - lastInteraction < QUIET_BEFORE_RELOAD_MS) return;
  var panel = document.getElementById('settings-panel');
  if (panel && !panel.hidden) return;
  // Nor in the dashboard's edit mode: a reload would end it. Hiding a card
  // saves a setting, which redraws the page, so one was always on its way.
  if (document.body.classList.contains('dash-editing')) return;
  // Nor while the Grades center is open: it reloads once that's closed.
  var center = document.getElementById('grades-center');
  if (center && !center.hidden) return;
  // Nor the PDF workspace.
  var workspace = document.getElementById('workspace-panel');
  if (workspace && !workspace.hidden) return;
  // Still waiting on an answer (an AI scan can take a minute): a reload now
  // would drop what it says.
  for (var waiting in bridgeCallbacks) { if (Object.prototype.hasOwnProperty.call(bridgeCallbacks, waiting)) return; }
  var a = document.activeElement;
  var typingTypes = ['text', 'password', 'search', 'number', 'url', 'email', 'datetime-local'];
  if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' ||
            (a.tagName === 'INPUT' && typingTypes.indexOf(a.type) !== -1))) return;
  // A reminder half-typed, or one being edited, survives the field losing
  // focus — a click elsewhere shouldn't be what lets the reload eat it.
  var title = document.getElementById('reminder-title');
  if (title && title.value) return;
  var editing = document.getElementById('reminder-editing-id');
  if (editing && editing.value) return;
  reloadingForLive = true;
  if (hasNativeBridge()) dispatchAction('liveDebug', JSON.stringify({ reloading: DASH_LIVE ? 'the page itself changed' : 'newer page on disk' }));
  location.reload();
}

// Everything that arrives, pushed or polled, comes through here. run and
// version are each optional: null/0 means "nothing new heard", NOT "there's
// no run" — a file that failed to load once must never look like a run that
// ended. Only a state that really says so, or a heartbeat that stopped,
// takes the bar down.
function onLiveState(run, version) {
  if (run) lastRun = run;
  if (version && version > newestVersion) newestVersion = version;
  var running = applyRunState(lastRun);
  showScans();
  // Strictly newer, never just different: if the version ever lags or goes
  // missing this can leave a page un-refreshed, but can't make one reload
  // forever.
  // Never while a check is running: every source it reads rewrites the page,
  // and each of those is a half-read draft. The page stays as it is and the
  // bar shows progress; it reloads once, when the check has ended and the
  // finished page is the newest one.
  // A served page is only ever behind when the page itself changed: the data
  // comes on its own (see "The data" below).
  if (DASH_LIVE ? (dashShellLatest && dashShellLatest !== SHELL_HASH && !running) : (newestVersion > PAGE_VERSION && !running)) reloadWhenQuiet();
  if (DASH_LIVE) { dashSyncEmpty(); if (dashDeferred) dashApplyNow(); }
  return running;
}

// Called by the hosting app, by this exact name — see LiveStatePusher in
// 16-summary.swift and pushLiveState in electron/main.js. The first call
// ends polling.
window.classdashLiveChanged = function (state) {
  livePushed = true;
  clearTimeout(liveTimer);
  if (state && state.scan) scanLive = state.scan;
  if (state) onLiveState(state.run, state.version);
  checkStudyTimer();
};

// Called by the Mac app when its window becomes active again. It used to
// reload the page outright, which closed Settings and the Grades center
// every time you switched away and back; now the page looks for a newer
// version itself and reloads only for one, and only once nothing is open
// (reloadWhenQuiet).
window.classdashCameBack = function () {
  if (!livePushed) scheduleLivePoll(0);
  onLiveState(null, 0);
};

// A run that dies sends nothing at all, and a reload that was held back by
// typing has nothing to wake it either, so both are re-checked on a timer.
setInterval(function () { onLiveState(null, 0); }, 2000);

function scheduleLivePoll(ms) {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(pollLive, ms);
}

function pollLive() {
  if (livePushed) return;
  // A window nobody can see doesn't need polling; coming back to it does
  // (see the visibilitychange listener), and the app reloads on return anyway.
  if (document.hidden) { scheduleLivePoll(LIVE_POLL_IDLE); return; }
  loadLiveFile('check-run.js', function (haveRun) {
    var run = haveRun ? window.classdashCheckRun : null;
    loadLiveFile('page-version.js', function (haveVersion) {
      var finish = function (haveScan) {
        if (livePushed) return;
        if (haveScan && window.classdashAiScan) scanLive = window.classdashAiScan;
        var running = onLiveState(run, haveVersion ? window.classdashPageVersion : 0);
        scheduleLivePoll(running ? LIVE_POLL_RUNNING : LIVE_POLL_IDLE);
      };
      // A served page hears about scans from the server instead.
      if (DASH_LIVE || !haveVersion) finish(false);
      else loadLiveFile('ai-scan.js', finish);
    });
  });
}

document.addEventListener('visibilitychange', function () {
  // Settings has no Done button: leaving it saves. A window hidden (or
  // closing) with Settings still open and changed saves too, so those
  // changes aren't lost.
  if (document.hidden && settingsPanelOpen() && settingsDirty()) saveSettings();
  if (!document.hidden && !livePushed) scheduleLivePoll(0);
});
scheduleLivePoll(0);

// ── The connection to the server ──
//
// A page served by ClassDash's server (https://, in the app or a browser)
// is a client of it, so it says when the server can't be reached instead of
// looking frozen: it went down, or (with remote access, later) the
// connection is weak. It holds the server's push stream open, which pings
// every 20 seconds (see sendPing in 17-api.js): a dropped stream, or nothing
// for 45 seconds, means it's unreachable. The bar stays until the stream is
// back, then says so for a moment; the live polling above picks up anything
// that changed meanwhile, the page included. In the app, the app is asked
// to start its server again, so it fixes itself. Signed out (the access
// key was rolled), a browser goes back to signing in.
var CONNECTION_QUIET_MS = 45000;
var connectionSeen = Date.now();
var connectionDown = false;
var connectionStream = null;
var connectionRestartAsked = 0;

function showConnection(down) {
  var bar = document.getElementById('connection-bar');
  if (down === connectionDown) return;
  connectionDown = down;
  var text = document.getElementById('connection-text');
  if (down) {
    text.textContent = WORDS.connLost;
    bar.classList.remove('back');
    bar.hidden = false;
  } else {
    text.textContent = WORDS.connBack;
    bar.classList.add('back');
    setTimeout(function () { if (!connectionDown) bar.hidden = true; }, 4000);
  }
}

// The apps show this copy from disk when the server can't be reached at
// all (16-summary.swift, electron/main.js): the bar says so, with the
// wheel, while the app keeps trying. Called by the app after each load.
window.classdashOffline = function () {
  connectionDown = false;
  showConnection(true);
  document.getElementById('connection-text').textContent = WORDS.connOffline;
};

function connectionAlive() {
  connectionSeen = Date.now();
  showConnection(false);
}

function connectionLost() {
  showConnection(true);
  if (hasNativeBridge() && Date.now() - connectionRestartAsked > 30000) {
    connectionRestartAsked = Date.now();
    dispatchAction('ensureApi', '');
  }
}

// What's connected to this server: listed in Settings → API, and if that's been
// asked for, counted in the sidebar. Neither in the saved copy of the page, which
// has no server to ask.
var lastClientCounts = null;
function showClientCount(counts) {
  lastClientCounts = counts;
  renderConnected(counts);
  var el = document.getElementById('client-count');
  if (!el) return;
  var wanted = document.querySelector('[data-bool-key="showClientCount"]');
  var total = counts ? counts.followers + counts.browsers + counts.programs : 0;
  el.hidden = !total || !(wanted && wanted.checked);
  if (el.hidden) return;
  el.querySelector('.reload-label').textContent = (total === 1 ? WORDS.clientsOne : WORDS.clientsMany).replace('{count}', total);
  el.title = WORDS.clientsDetail.replace('{followers}', counts.followers).replace('{browsers}', counts.browsers).replace('{programs}', counts.programs);
}

// One row per name and kind, since two tabs in one browser are the same thing twice.
function renderConnected(counts) {
  var list = document.getElementById('api-connected');
  if (!list) return;
  list.textContent = '';
  var rows = [];
  ((counts && counts.list) || []).forEach(function (c) {
    var name = c.name || (c.kind === 'follower' ? WORDS.clientFollower : WORDS.clientProgram);
    var same = rows.filter(function (r) { return r.kind === c.kind && r.name === name; })[0];
    if (same) { same.times++; same.since = Math.min(same.since, c.since); }
    else rows.push({ kind: c.kind, name: name, since: c.since, times: 1 });
  });
  if (!rows.length) {
    var none = document.createElement('li');
    none.className = 'api-device-none';
    none.textContent = counts ? WORDS.clientNone : WORDS.clientUnknown;
    list.appendChild(none);
    return;
  }
  rows.forEach(function (r) {
    var item = document.createElement('li');
    var text = document.createElement('span');
    text.className = 'api-device-text';
    text.textContent = r.name + (r.times > 1 ? ' \u00d7' + r.times : '');
    var when = document.createElement('span');
    when.className = 'api-device-when';
    var kind = { follower: WORDS.clientKindFollower, browser: WORDS.clientKindBrowser, program: WORDS.clientKindProgram }[r.kind];
    when.textContent = kind + ' \u00b7 ' + WORDS.clientSince.replace('{when}', new Date(r.since).toLocaleString(WORDS.calendarLocale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
    text.appendChild(when);
    item.appendChild(text);
    list.appendChild(item);
  });
}

function openConnection() {
  if (connectionStream) connectionStream.close();
  var stream = new EventSource('/api/stream?view=dashboard');
  connectionStream = stream;
  ['update', 'heartbeat', 'ping'].forEach(function (name) { stream.addEventListener(name, connectionAlive); });
  stream.addEventListener('dash', function (e) {
    connectionAlive();
    dashHeard(JSON.parse(e.data));
  });
  stream.addEventListener('clients', function (e) {
    connectionAlive();
    showClientCount(JSON.parse(e.data));
  });
  stream.onopen = connectionAlive;
  stream.onerror = function () {
    // Not connected, so it can't know any more.
    showClientCount(null);
    if (stream !== connectionStream) return;
    // The browser retries a dropped stream by itself; one it gave up on
    // (an answer that wasn't the stream, like 401) needs a look first.
    if (stream.readyState === EventSource.CLOSED) {
      fetch('/api/status', { credentials: 'same-origin' }).then(function (r) {
        if (r.status === 401 && !hasNativeBridge()) { location.href = '/login?next=' + encodeURIComponent(location.pathname); return; }
        connectionLost();
        setTimeout(openConnection, 3000);
      }).catch(function () {
        connectionLost();
        setTimeout(openConnection, 3000);
      });
    } else {
      connectionLost();
    }
  };
}

// ── The data ──
//
// A served page doesn't carry its cards: they come from /api/dashboard, drawn by
// the same code that draws the copy on disk (55-dash-render.js). After that the
// stream sends only what changed, and only the cards that changed are touched,
// so an open fold-out, a half-typed reminder and the scroll position all stay.
${dashRenderScript()}
var Dash = makeDashRender({
  t: function (key) {
    var word = DASH_WORDS[key];
    if (word === undefined) return key;
    return typeof word === 'function' ? word.apply(null, [].slice.call(arguments, 1)) : word;
  },
  locale: function () { return DASH_WORDS.locale; },
});
var dashDay = new Date().toDateString();
var dashRefreshTimer = null;

// After changing something: a page on disk reloads, a served one gets the change
// over the stream. The look after a moment is for a stream that's reconnecting.
function reloadOrWaitForData() {
  if (!DASH_LIVE) { location.reload(); return; }
  clearTimeout(dashRefreshTimer);
  var before = dashRev;
  dashRefreshTimer = setTimeout(function () { if (dashRev === before) dashFetch(); }, 2500);
}

function syncReminderButtons() {
  var groups = [['reminders-hidden', WORDS.showHidden], ['reminders-done', WORDS.reminderShowDone]];
  for (var i = 0; i < groups.length; i++) {
    var box = document.getElementById(groups[i][0]);
    var button = document.getElementById(groups[i][0] + '-btn');
    if (!box || !button) continue;
    var count = box.querySelectorAll('.row').length;
    button.hidden = count === 0;
    button.textContent = groups[i][1] + ' (' + count + ')';
  }
}

function syncAnnouncementsBox() {
  // "No announcements" would be untrue while they're still on their way.
  if (DASH_LIVE && !dashView) return;
  var posts = document.querySelectorAll('.post').length;
  var caption = document.getElementById('announcements-caption');
  var empty = document.getElementById('announcements-empty');
  if (caption) caption.hidden = !posts;
  if (empty) empty.hidden = !!posts;
}

function dashSyncEmpty() {
  var box = document.getElementById('dash-empty');
  if (!box || !dashView) return;
  // Nothing due YET isn't nothing due, while a check is still reading.
  var show = dashView.nothingDue && !(lastRun && lastRun.running);
  if (show !== !!box.firstElementChild) box.innerHTML = show ? Dash.emptyNote() : '';
}

function dashPatchRows(list, items, redrawAll) {
  var box = document.querySelector('[data-rows="' + list + '"]');
  if (!box) return;
  var old = Object.create(null);
  [].slice.call(box.children).forEach(function (el) { old[el.getAttribute('data-id')] = el; });
  var now = new Date();
  var previous = null;
  items.forEach(function (item) {
    var json = JSON.stringify(item);
    var node = old[item.id];
    if (!node || node.dashJson !== json || redrawAll) {
      var holder = document.createElement('template');
      holder.innerHTML = Dash.row(list, item, now, { aiOn: dashView.aiOn, photoBase: '/' });
      var made = holder.content.firstElementChild;
      made.dashJson = json;
      if (node) {
        var wasOpen = node.querySelectorAll('details');
        var nowOpen = made.querySelectorAll('details');
        for (var i = 0; i < wasOpen.length && i < nowOpen.length; i++) nowOpen[i].open = wasOpen[i].open;
        box.replaceChild(made, node);
      }
      node = made;
    }
    delete old[item.id];
    var wanted = previous ? previous.nextElementSibling : box.firstElementChild;
    if (node !== wanted) box.insertBefore(node, wanted);
    previous = node;
  });
  for (var id in old) old[id].remove();
}

// Redraws the checkboxes when the choices change, keeping what's ticked; a
// choice that's new starts as the saved state says.
function dashRedrawChoices() {
  var box = document.getElementById('filter-choices');
  var json = JSON.stringify(dashView.filters);
  if (box && box.dashJson !== json) {
    var first = box.dashJson === undefined;
    var off = first ? (dashView.filterOff || {}) : {};
    if (!first) {
      var fields = box.querySelectorAll('input[data-group]');
      for (var i = 0; i < fields.length; i++) {
        if (fields[i].checked) continue;
        var group = fields[i].getAttribute('data-group');
        (off[group] = off[group] || []).push(fields[i].value);
      }
    }
    box.innerHTML = Dash.filterChoices(dashView.filters, off);
    box.dashJson = json;
  }
  var posts = document.getElementById('announcement-filter-box');
  if (posts) {
    var ticked = {};
    var boxes = posts.querySelectorAll('input');
    for (var j = 0; j < boxes.length; j++) if (boxes[j].checked) ticked[boxes[j].id || boxes[j].value] = true;
    posts.innerHTML = Dash.announcementFilters(dashView.lists.announcements);
    boxes = posts.querySelectorAll('input');
    for (var k = 0; k < boxes.length; k++) boxes[k].checked = !!ticked[boxes[k].id || boxes[k].value];
  }
}

function dashApplyPieces() {
  var pieces = dashView.pieces || {};
  for (var name in pieces) {
    // A piece can show in more than one place (a sign-in's state is on
    // Settings → Sign-ins and on each service's page that uses it).
    var boxes = document.querySelectorAll('[data-piece="' + name + '"]');
    for (var b = 0; b < boxes.length; b++) {
      var box = boxes[b];
      if (box.dashHtml === pieces[name]) continue;
      // The status panel may be open: it stays open.
      var panel = name === 'statusPanel' && document.getElementById('check-status-panel');
      var open = panel && !panel.hidden;
      box.innerHTML = pieces[name];
      box.dashHtml = pieces[name];
      if (open) document.getElementById('check-status-panel').hidden = false;
      if (name === 'status') showStatusKeyHint();
    }
  }
}

function dashApplyNow(redrawAll) {
  // Picking a card to link to marks the cards: not a moment to swap them.
  if (document.body.classList.contains('linking')) { dashDeferred = true; return; }
  dashDeferred = false;
  var first = !document.body.classList.contains('dash-loaded');
  if (first) {
    var waiting = document.querySelectorAll('.dash-skeleton');
    for (var w = 0; w < waiting.length; w++) waiting[w].remove();
    savedFilterState = dashView.filterOff || {};
    document.getElementById('f-hidden').checked = !!dashView.filterToggles.hidden;
    document.getElementById('f-removed').checked = !!dashView.filterToggles.removed;
  }
  for (var list in dashView.lists) dashPatchRows(list, dashView.lists[list], redrawAll);
  dashRedrawChoices();
  showFilterKeyHints();
  dashApplyPieces();
  var count = document.getElementById('reminders-count');
  if (count) count.textContent = dashView.lists.remindersActive.length;
  var classes = document.getElementById('reminder-class-list');
  if (classes) {
    classes.textContent = '';
    dashView.reminderClasses.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      classes.appendChild(option);
    });
  }
  reminderNextMeetings = dashView.nextMeetings || {};
  dashSyncEmpty();
  syncReminderButtons();
  syncAnnouncementsBox();
  // applyFilters() puts hidden rows back as the checkbox says; if they were
  // shown with the section's own button, they stay shown.
  var shownBy = document.querySelector('.row.hidden-row.shown') !== null && !document.getElementById('f-hidden').checked;
  applyFilters();
  if (shownBy) {
    var rows = document.querySelectorAll('.row.hidden-row');
    for (var i = 0; i < rows.length; i++) rows[i].classList.add('shown');
    if (rows.length) refreshSection(rows[0].closest('section'));
  }
  filterAnnouncements();
  measurePosts();
  showScans();
  if (first) {
    document.body.classList.add('dash-loaded');
    openScanAfterReload();
  }
}

function dashFetch() {
  if (dashFetching) return;
  dashFetching = true;
  fetch('/api/dashboard', { credentials: 'same-origin' }).then(function (r) {
    if (r.status === 401 && !hasNativeBridge()) { location.href = '/login?next=' + encodeURIComponent(location.pathname); return null; }
    if (!r.ok) throw new Error('status ' + r.status);
    return r.json();
  }).then(function (answer) {
    dashFetching = false;
    if (!answer) return;
    dashView = answer.view;
    dashRev = answer.rev;
    dashShellLatest = answer.shell;
    dashApplyNow();
    onLiveState(null, 0);
    // Something changed while this was on its way.
    if (dashLatest && dashLatest !== dashRev) dashFetch();
  }).catch(function () {
    dashFetching = false;
    setTimeout(dashFetch, 3000);
  });
}

// What the stream says: where things are now, and how to get there from where
// they were. Anything that doesn't start from what this page has means asking
// for the whole thing (a dropped connection, a redraw while it was away).
function dashHeard(message) {
  dashLatest = message.rev;
  if (message.shell) dashShellLatest = message.shell;
  if (message.rev === dashRev) return;
  if (dashFetching) return;
  if (!dashView || !message.from || message.from !== dashRev) { dashFetch(); return; }
  var lists = message.lists || {};
  for (var name in lists) {
    var known = Object.create(null);
    (dashView.lists[name] || []).forEach(function (x) { known[x.id] = x; });
    (lists[name].set || []).forEach(function (x) { known[x.id] = x; });
    dashView.lists[name] = lists[name].order.map(function (id) { return known[id]; });
  }
  var values = message.values || {};
  for (var key in values) {
    if (key === 'pieces') { for (var p in values.pieces) dashView.pieces[p] = values.pieces[p]; }
    else dashView[key] = values[key];
  }
  dashRev = message.rev;
  dashApplyNow();
}

// For tracking down a pause in the app, which has no developer tools: says in
// the notifier log when this page stopped responding, and for how long.
if (hasNativeBridge()) {
  var stallSeen = Date.now();
  setInterval(function () {
    var late = Date.now() - stallSeen - 200;
    stallSeen = Date.now();
    if (late > 400 && !document.hidden) dispatchAction('liveDebug', JSON.stringify({ pageStalledMs: late, cards: document.querySelectorAll('.row, .post').length }));
  }, 200);
}

if (DASH_LIVE) {
  dashFetch();
  // "Tomorrow" stops being true at midnight with nothing having changed.
  setInterval(function () {
    var today = new Date().toDateString();
    if (today !== dashDay && dashView) { dashDay = today; dashApplyNow(true); }
  }, 60000);
}


if (location.protocol === 'https:' && window.EventSource) {
  openConnection();
  setInterval(function () {
    if (Date.now() - connectionSeen > CONNECTION_QUIET_MS) {
      connectionLost();
      openConnection();
      connectionSeen = Date.now();
    }
  }, 5000);
}

// Filters are applied right away on load, not just counted: otherwise
// removed items would show up until the first checkbox click.
if (!DASH_LIVE) {
  document.getElementById('f-hidden').checked = !!savedFilterToggles.hidden;
  document.getElementById('f-removed').checked = !!savedFilterToggles.removed;
}
syncReminderButtons();
syncAnnouncementsBox();
applyFilters();
applyRoute();
</script>
</body>
</html>
`;

  // What every redraw changes apart from the data. The shell's copies are
  // fixed, so its hash only moves when the page itself really changed.
  const navFor = (progress) => appNav(gradesCenter, `<button class="reload named${progress ? ' checking' : ''}"
         id="quickcheck-button"
         title="${escapeHtml(t('refreshHint'))}"><span class="reload-icon pixel-icon icon-refresh"></span><span class="pixel-spinner" aria-hidden="true"></span><span class="reload-label">${escapeHtml(t(progress ? 'checkingLabel' : 'refreshLabel'))}</span></button>
  <button class="reload named${progress ? ' running' : ''}"${readSettings().edpuzzleEnabled === false ? ' data-quick-only' : ''}
         id="freshcheck-button"
         title="${escapeHtml(t(progress ? 'stopCheckHint' : 'freshCheckHint'))}"><span class="reload-icon pixel-icon icon-freshcheck"></span><span class="reload-icon pixel-icon icon-stop"></span><span class="reload-label">${escapeHtml(t(progress ? 'stopLabel' : 'freshCheckLabel'))}</span></button>
  <button type="button" class="check-status client-count" id="client-count" hidden onclick="showPage('settings'); showSettingsSection('api')"><span class="nav-icon pixel-icon icon-api" aria-hidden="true"></span><span class="reload-label"></span></button>
  ${livePiece('sync', pieces.sync)}
  ${livePiece('status', pieces.status)}
  ${livePiece('updated', pieces.updated, SKELETONS.status)}`);
  const settingsNow = readSettings();
  const valuesFor = ({ filterOff, toggles, version, shellHash }) => `<script id="page-values">
// What changes from one redraw to the next, apart from the main script below,
// so that script stays the same and other devices can keep it (54-page-assets.js).
var browserState = { ownBrave: ${ownBraveInstalled() ? 'true' : 'false'} };
var savedFilterState = ${JSON.stringify(filterOff).split('<').join('\\u003c')};
var savedFilterToggles = ${JSON.stringify(toggles)};
var ASSIGNMENT_LINKS_SAME_CLASS = ${settingsNow.assignmentLinksSameClass ? 'true' : 'false'};
var showKeyHints = ${settingsNow.showKeyHints !== false ? 'true' : 'false'};
var PAGE_VERSION = ${version};
var SHELL_HASH = ${JSON.stringify(shellHash)};
</script>`;
  const fill = (text, nav, bar, values) => text.split('@@DASH_NAV@@').join(nav).split('@@DASH_PROGRESS@@').join(bar).split('@@DASH_VALUES@@').join(values);
  const shellValues = hash => valuesFor({ filterOff: {}, toggles: { hidden: false, removed: false }, version: 0, shellHash: hash });
  const shellHash = crypto.createHash('sha1').update(fill(pageShell(html), pageShell(navFor(null)), progressBarFor(null), shellValues(''))).digest('hex').slice(0, 16);
  writeWhole(path.join(path.dirname(outputPath), PAGE_SHELL), fill(pageShell(html), pageShell(navFor(null)), progressBarFor(null), shellValues(shellHash)));
  writeWhole(outputPath, fill(html, navFor(progress), progressBarFor(progress), valuesFor({ filterOff: view.filterOff, toggles: view.filterToggles, version: pageVersion, shellHash })).replace(/<!--skel-->[\s\S]*?<!--\/skel-->/g, ''));
  writeWhole(path.join(path.dirname(outputPath), CONNECTING_PAGE), connectingPage());
  publishPageVersion(path.dirname(outputPath), pageVersion);
  return outputPath;
}

// Written beside the file and renamed over it, so anyone reading it (the
// server sending the page, while a check rewrites it after every class) gets
// the old page or the new one, never part of one. Windows refuses the rename
// while something has the file open, so it tries again for a moment, and only
// then writes in place: better a rare torn read than no page at all.
function writeWhole(file, body) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, body);
  for (let tries = 0; tries < 10; tries++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  fs.writeFileSync(file, body);
  try { fs.unlinkSync(tmp); } catch { /* left for the next write's name to reuse */ }
}

// allKnownClasses/knownClassStatus are exported for 17-api.js's own
// /api/classes roster — same reasoning as sortIntoBuckets being shared
// between this page and the API instead of reimplemented: the merged-
// across-all-three-platforms class list should mean exactly one thing
// everywhere it's used, not two that could quietly drift apart.
module.exports = { writePage, dashboardView, gradeHistoryChart, PAGE_SHELL, daysUntil, allKnownClasses, knownClassStatus, classTeachers, classPlatforms, headsUpText, checkStatusSummary, PIXEL_THEME, pixelSprite, pixelSpinner, connectingPage, CONNECTING_PAGE };
