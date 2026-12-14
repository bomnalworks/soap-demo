/* 홈페이지 빌드(build.mjs)와 관리자 화면(admin.js)이 같이 쓰는 글 처리 도구.
   - 글 파일 맨 위 --- 사이에 있는 칸(제목 등)을 읽고 씁니다.
   - 마크다운 본문을 HTML로 바꿉니다. 줄이 < 로 시작하면 HTML 그대로 둡니다. */

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 머리말(front matter) ---------- */
export function parse(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const data = {};
  if (!src.startsWith('---\n')) return { data, body: src.trim() };
  const end = src.indexOf('\n---', 4);
  if (end < 0) return { data, body: src.trim() };
  const lines = src.slice(4, end).split('\n');
  let body = src.slice(end + 4);
  body = body.replace(/^[^\n]*\n?/, ''); // '---' 줄의 나머지
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z0-9_]+):\s?(.*)$/);
    if (!m) continue;
    if (m[2] === '|') {
      const block = [];
      while (i + 1 < lines.length && (lines[i + 1].startsWith('  ') || lines[i + 1] === '')) block.push(lines[++i].slice(2));
      while (block.length && block[block.length - 1] === '') block.pop();
      data[m[1]] = block.join('\n');
    } else data[m[1]] = m[2].trim();
  }
  return { data, body: body.trim() };
}

export function stringify(data, body) {
  const out = ['---'];
  for (const [k, v] of Object.entries(data)) {
    const val = String(v ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (val.includes('\n')) out.push(`${k}: |`, ...val.split('\n').map(l => '  ' + l));
    else out.push(`${k}: ${val}`);
  }
  out.push('---', '', String(body ?? '').replace(/\r\n?/g, '\n').trim(), '');
  return out.join('\n');
}

/* "이름 | 내용" 줄 목록 → [[이름, 내용], ...] */
export const pairs = s => String(s ?? '').split('\n').map(l => l.trim()).filter(Boolean)
  .map(l => { const i = l.indexOf('|'); return i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });

/* ---------- 마크다운 ---------- */
const safeUrl = u => /^(https?:|mailto:|tel:|\/|#|\.\/|images\/)/i.test(u.trim()) ? u.trim() : '#';

function inline(s, opt = {}) {
  let t = esc(s);
  // 사진 ![설명](주소)
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const u = opt.img ? opt.img(safeUrl(src.replace(/&amp;/g, '&'))) : safeUrl(src.replace(/&amp;/g, '&'));
    return `<img src="${esc(u)}" alt="${alt}" loading="lazy">`;
  });
  // 링크 [글자](주소)
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, href) => {
    const u = safeUrl(href.replace(/&amp;/g, '&'));
    const ext = /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : '';
    return `<a href="${esc(u)}"${ext}>${txt}</a>`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t;
}

/* 한 줄 글(제목 등): 줄바꿈은 <br>로 */
export const line = (s, opt) => String(s ?? '').split('\n').map(l => inline(l, opt)).join('<br>');

export function md(src, opt = {}) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let para = [], list = null;
  const flush = () => {
    if (para.length) { html.push(`<p>${para.map(l => inline(l, opt)).join('<br>')}</p>`); para = []; }
    if (list) { html.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i, opt)}</li>`).join('')}</${list.tag}>`); list = null; }
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { flush(); continue; }
    if (/^\s*</.test(l)) { // HTML 그대로 (빈 줄이 나올 때까지)
      flush();
      const block = [l];
      while (i + 1 < lines.length && lines[i + 1].trim()) block.push(lines[++i]);
      html.push(block.join('\n'));
      continue;
    }
    let m;
    if ((m = l.match(/^(#{2,4})\s+(.*)$/))) { flush(); const n = m[1].length + 1; html.push(`<h${n}>${inline(m[2], opt)}</h${n}>`); continue; }
    if ((m = l.match(/^\s*[-*]\s+(.*)$/)) || (m = l.match(/^\s*\d+[.)]\s+(.*)$/))) {
      const tag = /^\s*\d/.test(l) ? 'ol' : 'ul';
      if (para.length || (list && list.tag !== tag)) flush();
      list = list || { tag, items: [] };
      list.items.push(m[1]);
      continue;
    }
    if (list) flush();
    para.push(l);
  }
  flush();
  return html.join('\n');
}

/* 글자만 뽑기 (요약용) */
export const plain = (s, n = 90) => {
  const t = String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*>`_-]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trim() + '…' : t;
};

/* 자주 묻는 질문: "## 질문" 다음 줄들이 답 */
export function faqItems(body) {
  const items = []; let cur = null;
  for (const l of String(body ?? '').split('\n')) {
    const m = l.match(/^##\s+(.*)$/);
    if (m) { cur = { q: m[1].trim(), a: [] }; items.push(cur); }
    else if (cur) cur.a.push(l);
  }
  return items.map(i => ({ q: i.q, a: i.a.join('\n').trim() }));
}
