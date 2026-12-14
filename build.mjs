/* 홈페이지 만들기: content/ 의 글 파일을 template/ 의 틀에 끼워 _site/ 에 완성본을 만듭니다.
   실행: node build.mjs   (설치할 것 없음, Node 18 이상)
   GitHub에 저장되면 .github/workflows/deploy.yml 이 이걸 자동으로 돌리고 _site 를 올려요. */
import fs from 'node:fs';
import path from 'node:path';
import { parse, md, line, esc, pairs, plain, faqItems } from './admin/md.mjs';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, '_site');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const doc = p => parse(read(p));
const exists = p => fs.existsSync(path.join(ROOT, p));

const settings = doc('content/settings.md').data;
const repo = process.env.GITHUB_REPOSITORY || '';

/* 사진 주소: 글에 /images/... 로 쓰면 페이지 위치에 맞게 바꿔줌 */
const imgFor = base => u => u.startsWith('/') ? base + u.slice(1) : u;

function fill(tpl, vars, blocks) {
  let out = tpl.replace(/<!--@([a-z]+)-->/g, (m, k) => blocks[k] ?? m);
  out = out.replace(/\{\{([a-z_]+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

const baseVars = base => ({
  base,
  repo: esc(repo),
  name: esc(settings.name),
  form_url: esc(settings.form_url),
  footer: esc(settings.footer),
  title: esc(`${settings.name} | 수제비누 클래스 · 기업 체험 · 맞춤 선물`),
  description: esc('천연 재료로 직접 만드는 수제비누 공방. 어린이 비누 만들기 클래스, 기업 단체 체험 클래스, 답례품·명절 선물 맞춤 주문제작.'),
});

/* ---------- 공방 소식 글 목록 ---------- */
const newsDir = path.join(ROOT, 'content/news');
const news = (fs.existsSync(newsDir) ? fs.readdirSync(newsDir) : [])
  .filter(f => f.endsWith('.md'))
  .map(f => {
    const { data, body } = parse(fs.readFileSync(path.join(newsDir, f), 'utf8'));
    return { slug: f.replace(/\.md$/, ''), title: data.title || '(제목 없음)', date: data.date || f.slice(0, 10), hidden: data.hidden === 'yes', body };
  })
  .filter(n => !n.hidden)
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug < b.slug ? 1 : -1));

const newsCard = (n, base) =>
  `<a href="${base}news/${esc(n.slug)}.html"><time>${esc(n.date)}</time><b>${esc(n.title)}</b><span>${esc(plain(n.body, 70))}</span></a>`;

/* ---------- 첫 페이지 블록 ---------- */
const img = imgFor('');
const hero = doc('content/hero.md');
const about = doc('content/about.md');
const proc = doc('content/process.md');
const faq = doc('content/faq.md');
const visit = doc('content/visit.md');

const classes = [1, 2, 3].filter(n => exists(`content/classes/${n}.md`)).map(n => {
  const { data, body } = doc(`content/classes/${n}.md`);
  const spec = pairs(data.spec).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${line(v)}</dd>`).join('');
  return `<article id="class-${n}">
          <div class="pic" data-src="images/class-${n}.jpg" role="img" aria-label="${esc(data.title)}"></div>
          <h3>${line(data.title)}</h3>
          <div class="for">${line(data.for)}</div>
          ${md(body, { img })}
          <dl class="spec">${spec}</dl>
          <a class="btn" href="${esc(settings.form_url)}" target="_blank" rel="noopener">${esc(data.button || '예약하기')}</a>
        </article>`;
}).join('\n        ');

const blocks = {
  hero: `<h1>${line(hero.data.title)}</h1>\n      ${md(hero.body, { img })}`,
  classes,
  about: `<h2>${line(about.data.title)}</h2>\n      <div class="lead">${md(about.body, { img })}</div>`,
  news: news.slice(0, 3).map(n => newsCard(n, '')).join('\n        ') || '<p class="lead">아직 소식이 없어요.</p>',
  process: `<h2>${line(proc.data.title)}</h2>\n      <ol class="steps">${pairs(proc.data.steps).map(([b, s]) => `<li><b>${esc(b)}</b><span>${line(s)}</span></li>`).join('')}</ol>`,
  faq: `<div><span class="label">자주 묻는 질문</span><h2>${line(faq.data.title)}</h2><p class="lead">${line(faq.data.lead)}</p></div>
      <div class="qs">${faqItems(faq.body).map(i => `<details><summary>${esc(i.q)}</summary>${md(i.a, { img })}</details>`).join('')}</div>`,
  visit: `<h2>${line(visit.data.title)}</h2>\n        <div class="lead">${md(visit.body, { img })}</div>
        <dl class="info">${pairs(visit.data.info).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${line(v)}</dd>`).join('')}</dl>`,
};

/* ---------- 쓰기 ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), fill(read('template/index.html'), baseVars(''), blocks));

const pageTpl = read('template/page.html');
fs.mkdirSync(path.join(OUT, 'news'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'news/index.html'), fill(pageTpl, baseVars('../'), {
  page: `<div class="post-head"><span class="label">공방 소식</span><h1>요즘 공방에서는</h1></div>
    <div class="news">${news.map(n => newsCard(n, '../')).join('\n')}</div>
    <a class="back" href="../">처음으로</a>`,
}));
for (const n of news) {
  fs.writeFileSync(path.join(OUT, `news/${n.slug}.html`), fill(pageTpl, { ...baseVars('../'), title: esc(`${n.title} | ${settings.name}`) }, {
    page: `<div class="post-head"><time>${esc(n.date)}</time><h1>${esc(n.title)}</h1></div>
    <div class="prose">${md(n.body, { img: imgFor('../') })}</div>
    <a class="back" href="./">공방 소식 모두 보기</a>`,
  }));
}
console.log(`완성: _site/ (소식 ${news.length}개)`);
