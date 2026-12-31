// The website's quizzes (site/quiz.js): every combination of answers gets a
// result, and every link in one leads to a page that exists.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { QUIZZES } = require('../site/quiz.js');
const root = path.join(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'site/index.html'), 'utf8');

const subsets = list => list.reduce((all, x) => all.concat(all.map(s => [...s, x])), [[]]).filter(s => s.length);
function combos(quiz) {
  let all = [{}];
  for (const q of quiz.questions) {
    const values = q.options.map(o => o[0]);
    all = all.flatMap(a => (q.when && !q.when(a)) ? [a] : (q.many ? subsets(values) : values).map(v => ({ ...a, [q.id]: v })));
  }
  return all;
}

let tried = 0;
for (const quiz of Object.values(QUIZZES)) for (const a of combos(quiz)) {
  const r = quiz.result(a), at = JSON.stringify(a);
  assert(r.title && r.points.length && r.links.length, `no result for ${at}`);
  for (const [, href] of r.links) {
    if (href.startsWith('#')) assert(home.includes(`id="${href.slice(1)}"`), `${href} for ${at}`);
    else if (href.startsWith('docs/')) assert(fs.existsSync(path.join(root, href.replace(/\.html$/, '.md'))), `${href} for ${at}`);
    else assert(href.startsWith('https://'), `${href} for ${at}`);
  }
  tried++;
}

const use = QUIZZES.use.result;
assert.strictEqual(use({ computer: 'none', phone: 'iphone', sites: ['canvas'] }).good, false, 'a phone alone is not enough');
assert.strictEqual(use({ computer: 'school', phone: 'none', sites: ['canvas'] }).good, false, 'nor is a school computer');
assert.strictEqual(use({ computer: 'windows', on: 'sometimes', phone: 'none', sites: ['canvas'] }).good, true);
assert.strictEqual(use({ computer: 'windows', on: 'always', phone: 'none', sites: ['other'] }).good, false, 'no site it can read');
assert.strictEqual(use({ computer: 'linux', on: 'always', phone: 'none', sites: ['q'] }).links[0][1], 'docs/server.html');
assert(fs.existsSync(path.join(root, '.github/ISSUE_TEMPLATE/idea.yml')), 'the "Ask for a site" form');
console.log(`site-quiz: ${tried} combinations ok`);
