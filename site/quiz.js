// The two quizzes on the home page: "Can I use it?" and "Can I help?".
// Everything happens in the page: answers are never sent or saved.
// useResult() and helpResult() are plain functions, so test/site-quiz.js can
// try every combination of answers.
(function () {
  const REPO = 'https://github.com/vemboy200/ClassDash';
  const ISSUES = REPO + '/issues';

  const QUIZZES = {
    use: {
      name: 'Can I use it?',
      questions: [
        { id: 'computer', ask: 'What computer do you have?', hint: "Pick your own if you have one, even if you use a school one too.", options: [
          ['mac', 'A Mac'], ['windows', 'A Windows PC'], ['linux', 'A Linux PC'], ['school', 'Only a school one'], ['none', "I don't have one"]] },
        { id: 'on', ask: 'Is it on during the school day?', when: a => owns(a), options: [
          ['always', 'Yes, it can stay on'], ['sometimes', "Only when I'm using it"]] },
        { id: 'phone', ask: 'What phone do you have?', options: [
          ['iphone', 'An iPhone'], ['android', 'An Android phone'], ['none', "I don't have one"]] },
        { id: 'sites', ask: 'What does your school use?', hint: 'Pick all that apply.', many: true, options: [
          ['classroom', 'Google Classroom'], ['canvas', 'Canvas'], ['edpuzzle', 'Edpuzzle'], ['q', 'Aequitas Q'], ['other', 'Something else']] },
      ],
      result: useResult,
    },
    help: {
      name: 'Can I help?',
      questions: [
        { id: 'device', ask: 'What could you work on?', options: [
          ['mac', 'A Mac'], ['pc', 'A Windows or Linux PC'], ['limited', 'Just a phone or a school computer']] },
        { id: 'code', ask: 'Do you code?', options: [
          ['yes', 'Yes'], ['some', 'A little'], ['no', 'No']] },
        { id: 'missing', ask: "Does your school use a site ClassDash doesn't read?", hint: 'It reads Google Classroom, Canvas, Edpuzzle and Aequitas Q.', options: [
          ['yes', 'Yes'], ['no', 'No']] },
      ],
      result: helpResult,
    },
  };

  function owns(a) { return ['mac', 'windows', 'linux'].includes(a.computer); }

  function useResult(a) {
    const sites = a.sites || [];
    const known = sites.filter(s => s !== 'other');
    const points = [], links = [];
    if (!owns(a)) {
      points.push(a.computer === 'school'
        ? "ClassDash has to run on a computer of your own. School ones usually don't let you install apps."
        : 'ClassDash has to run on a computer of your own. The phone app only shows what that computer found.');
      if (a.phone === 'iphone') {
        points.push('You can still look around: the iPhone app has a sample mode with made-up schoolwork.');
        links.push(['Get the iPhone app', 'https://apps.apple.com/app/id6840798140']);
      }
      points.push("Using it without a computer is something people have asked for. There's no promise it'll happen, but you can follow it on GitHub.");
      links.push(['Follow it on GitHub', ISSUES + '/2']);
      return { good: false, title: 'Not yet, sorry', points, links };
    }
    if (!known.length) {
      points.push("ClassDash reads Google Classroom, Canvas, Edpuzzle and Aequitas Q, so it wouldn't have much to show you yet.");
      points.push('Check the open requests first, since someone may have asked for your site already. If not, ask for it. If you can code a little, you can also add one yourself.');
      links.push(['See open requests', ISSUES], ['Ask for a site', ISSUES + '/new?template=idea.yml'], ['Add one yourself', 'docs/custom-services.html']);
      return { good: false, title: "Not with your school's sites yet", points, links };
    }
    if (a.computer === 'mac') points.push('Your Mac needs an Apple chip (M1 or newer) and macOS 13 or later.');
    if (a.computer === 'windows') points.push('Your PC needs 64-bit Windows 10 or 11.');
    if (a.computer === 'linux') points.push("There's no Linux app. You set ClassDash up from the terminal and open it in a browser. This is new, so expect a rough edge or two.");
    points.push(a.on === 'always'
      ? 'It checks by itself all day, so everything stays up to date while you\'re at school.'
      : "It checks while your computer is awake. When it's asleep or off, you'll see what it found last.");
    if (a.phone === 'iphone') points.push('The free iPhone app shows it all on your phone. To get updates away from home, your computer needs an address that works from anywhere, which takes some setup.');
    if (a.phone === 'android') points.push("There's no Android app yet, but you can open ClassDash in your phone's browser on your home Wi-Fi.");
    if (a.phone !== 'none') points.push('If your school bans phones during the day, you\'d check it before and after school.');
    if (sites.includes('other')) points.push("It won't read your school's other site yet. Check the open requests first, and ask for it if nobody has.");
    links.push(a.computer === 'linux' ? ['Set it up on Linux', 'docs/server.html'] : ['Get ClassDash', '#get']);
    if (sites.includes('other')) links.push(['See open requests', ISSUES], ['Ask for a site', ISSUES + '/new?template=idea.yml']);
    else if (a.phone === 'iphone') links.push(['About the iPhone app', 'docs/iphone.html']);
    return { good: true, title: 'Yes, you can use it!', points, links };
  }

  function helpResult(a) {
    const points = [], links = [];
    const codes = a.code !== 'no';
    if (a.missing === 'yes') {
      points.push("You can do something most people can't: tell us how your school's site works. We can't sign in to it ourselves. If there's already an open request for it, add to that one. Never share your password, or anything with real names or grades on it.");
      links.push(['See open requests', ISSUES], ['Tell us about your site', ISSUES + '/new?template=idea.yml']);
    }
    if (codes && a.device === 'mac') points.push('You can work on all of it: the main code, and the Mac, iPhone, iPad and Apple Watch apps.');
    if (codes && a.device === 'pc') points.push('You can work on the main code and the Windows app, and test on your own computer. Only the Mac, iPhone, iPad and Apple Watch apps need a Mac.');
    if (codes && a.device === 'limited') points.push("Running the code needs a computer of your own, but you can still read it, and fix small things, on GitHub's website.");
    if (a.code === 'some') points.push('Small fixes count. A fix for one thing that bugs you is a great start.');
    if (a.device !== 'limited') points.push('Use it at your own school and report what breaks. Every school sets things up differently.');
    points.push('Suggest ideas, or fix anything in the docs that confused you. No coding needed.');
    if (codes) links.push(['How it\'s built', REPO + '/blob/main/CONTRIBUTING.md']);
    links.push(['Report or suggest something', ISSUES + '/new/choose']);
    return { good: true, title: 'Yes, you can help!', points, links };
  }

  if (typeof module !== 'undefined') { module.exports = { QUIZZES }; return; }

  const box = document.getElementById('quiz-box');
  const intro = box.innerHTML;
  let quiz, answers, trail;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = (text, cls, onclick) => { const b = el('button', 'btn ' + (cls || ''), text); b.type = 'button'; b.onclick = onclick; return b; };
  const asked = () => quiz.questions.filter(q => !q.when || q.when(answers));

  function home(focus) {
    box.innerHTML = intro;
    box.querySelectorAll('[data-quiz]').forEach(b => { b.onclick = () => start(b.dataset.quiz); });
    if (focus) box.querySelector('[data-quiz]').focus();
  }
  function start(name) { quiz = QUIZZES[name]; answers = {}; trail = []; question(quiz.questions[0]); }

  // Swaps the card's content and moves focus to its heading, so a screen
  // reader reads the new question and the keyboard carries on from there.
  function show(title, ...parts) {
    const h = el('h2', 'quiz-title', title);
    h.tabIndex = -1;
    box.replaceChildren(el('p', 'eyebrow', quiz.name), h, ...parts);
    h.focus({ preventScroll: true });
    if (box.getBoundingClientRect().top < 64) box.scrollIntoView({ block: 'start' });
  }

  function question(q) {
    const next = () => {
      trail.push(q);
      const list = asked(), after = list[list.indexOf(q) + 1];
      if (after) question(after); else result();
    };
    const opts = el('div', 'quiz-options'), nav = el('div', 'quiz-nav');
    opts.setAttribute('role', 'group');
    opts.setAttribute('aria-label', q.ask);
    nav.append(button('← Back', '', back));
    if (q.many) {
      const picked = new Set(answers[q.id] || []);
      const go = button('See my answer', 'primary', () => { answers[q.id] = [...picked]; next(); });
      go.disabled = !picked.size;
      q.options.forEach(([value, label]) => {
        const b = button(label, picked.has(value) ? 'primary' : '', () => {
          if (!picked.delete(value)) picked.add(value);
          b.classList.toggle('primary', picked.has(value));
          b.setAttribute('aria-pressed', picked.has(value));
          go.disabled = !picked.size;
        });
        b.setAttribute('aria-pressed', picked.has(value));
        opts.append(b);
      });
      nav.append(go);
    } else {
      q.options.forEach(([value, label]) => opts.append(button(label, '', () => { answers[q.id] = value; next(); })));
    }
    show(q.ask, ...(q.hint ? [el('p', 'quiz-hint', q.hint)] : []), opts, nav);
  }

  function back() {
    const q = trail.pop();
    if (q) question(q); else home(true);
  }

  function result() {
    const r = quiz.result(answers);
    const list = el('ul', 'quiz-points');
    r.points.forEach(p => list.append(el('li', '', p)));
    const cta = el('div', 'cta');
    r.links.forEach(([text, href], i) => { const a = el('a', 'btn' + (i ? '' : ' primary'), text); a.href = href; cta.append(a); });
    const nav = el('div', 'quiz-nav');
    nav.append(button('← Back', '', back), button('Start over', '', () => home(true)));
    show(r.title, list, cta, nav);
    box.querySelector('.quiz-title').classList.add(r.good ? 'yes' : 'not-yet');
  }

  home();
})();
