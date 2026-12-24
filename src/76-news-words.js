/**
 * What a notification about news says: new work, opened courses, teachers'
 * posts, what's due at a summary hour, and changed grades. Used by the check
 * itself (05-playwright-draft.js) and by a computer following another
 * (77-follower-news.js), so both say it the same way.
 */
const { t, locale } = require('./18-language.js');

/**
 * The popup for what's new, or null when there's nothing to say. `burning` is
 * what's due soon, given only when it's time for the summary. `wording` is
 * newWorkWording. Answers {subtitle, body, kind, phone}: kind and phone are for
 * a paired phone's copy (68-push.js).
 */
function newsPopup({ notableNew, newlyOpenedClasses, freshAnnouncements, burning = [], now, wording }) {
  if (!notableNew.length && !newlyOpenedClasses.length && !freshAnnouncements.length && !burning.length) return null;
  const { daysUntil } = require('./08-page.js');
  // A short due phrase for the popup: "today", "tomorrow", "in 5 days"
  const when = due => {
    const days = daysUntil(now, due);
    if (days < 0) return t('overdueByDays', days * -1);
    if (days === 0) return t('today');
    if (days === 1) return t('tomorrow');
    return t('inDays', days);
  };

  // THE POPUP BODY IS JUST THE TITLE AND DUE DATE. No "class such-and-
  // such, no due date set, treating as by tomorrow" — the previous
  // version ran three lines, impossible to read on the go. Details live
  // on the page, the popup just points there.
  //
  // Takes the NEAREST one by due date: the lists are already sorted by date.
  const candidates = notableNew.length ? notableNew : burning;
  const first = candidates.length
    ? (candidates.find(x => x.due_at) || candidates[0])
    : null;

  // A newly opened course is news on its own, and it outranks a list of assignments.
  let body;
  if (newlyOpenedClasses.length) {
    body = `${t('courseOpened')} ${newlyOpenedClasses[0]}`;
  } else if (freshAnnouncements.length && !notableNew.length) {
    // No new assignments, but a teacher wrote something — show that.
    const post = freshAnnouncements[0];
    body = `${post.author}: ${(post.text || post.title || '').split('\n')[0]}`;
  } else if (first) {
    const due = first.due_at
      ? (first.note ? t('noDueDateSet') : when(first.due_at))
      : '';
    body = due ? `${first.title} — ${due}` : first.title;
  } else {
    body = t('openDigestHint');
  }

  // Counters moved into the subtitle and are spelled out in words.
  // The previous version, "School · new: 32", the user read as "thirty-
  // two popups" — and they were right, that's exactly how it reads.
  const parts = [];
  if (newlyOpenedClasses.length) parts.push(t('countCourses', newlyOpenedClasses.length));
  if (notableNew.length) parts.push(t('countNew', notableNew.length));
  if (freshAnnouncements.length) parts.push(t('countPosts', freshAnnouncements.length));
  if (burning.length) parts.push(t('countDue', burning.length));

  // Something new to a phone, or (only the summary hour's due-soon list)
  // a due-soon reminder: each can be turned off on its own there.
  const news = notableNew.length || newlyOpenedClasses.length || freshAnnouncements.length;

  // On a phone the app's name already heads the notification, so "School"
  // says nothing there: the title says what happened, and from which class
  // when it's all one class. The counts stay below it only when there's
  // more than one kind of thing.
  const oneClass = list => (new Set(list.map(x => x.class)).size === 1 && list[0].class) || '';
  let title;
  if (newlyOpenedClasses.length) title = t('pushNewCourse', newlyOpenedClasses.length);
  else if (notableNew.length) title = t(wording(notableNew), notableNew.length, oneClass(notableNew));
  else if (freshAnnouncements.length) title = t('pushNewPost', freshAnnouncements.length, oneClass(freshAnnouncements));
  else title = t('pushDueSoon', burning.length);

  return { subtitle: parts.join(', '), body, kind: news ? 'new' : 'due', phone: { title, subtitle: parts.length > 1 ? parts.join(', ') : '' } };
}

/**
 * The alert for changed grades (Settings → Grades → Grade alerts, `mode`), or
 * null. Up to three classes in it; the rest are on the page. `guessing` is the
 * classes with a grade being guessed (Guess my grade, 70-grade-game.js): those
 * are alerted without their numbers, and always, since "drops" would give away
 * which way it went. null is when that isn't known (a master too old to say):
 * then no class gets its numbers, only its name. `playing`, the game is on: no
 * other class's alert has numbers either, since a grade can change before its
 * assignment shows up, or belong to a big one the game's words don't match.
 */
function gradeAlert(changes, guessing, mode, playing = false) {
  if (mode === 'off') return null;
  const history = require('./45-grade-history.js');
  const hidden = ch => !guessing || guessing.has(ch.class);
  const alerts = history.alertsFor(changes.filter(ch => !hidden(ch)), mode).concat(changes.filter(hidden));
  if (!alerts.length) return null;
  const lines = alerts.map(ch => !guessing ? ch.class : hidden(ch) ? t('ggAlert', ch.class) : playing ? t('ggAlertPlain', ch.class) : history.changeText(ch, locale()));
  return {
    title: t('gradeAlertTitle', alerts.length), count: alerts.length,
    body: lines.slice(0, 3).join('\n') + (lines.length > 3 ? '\n' + t('gradeAlertMore', lines.length - 3) : ''),
  };
}

module.exports = { newsPopup, gradeAlert };
