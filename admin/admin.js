/* 홈페이지 관리 화면
   - 글 파일 목록을 불러오고, 고르면 칸(제목 등)과 본문을 보여줘요.
   - 저장을 누르면 /api/file 로 보내고, Worker가 GitHub에 커밋해요.
   - 커밋되면 GitHub가 홈페이지를 다시 만들어요. 그 진행 상태를 위쪽에 보여줘요. */
import { parse, stringify, md, esc } from './md.mjs';

/* 사이트마다 바꾸는 부분: 어떤 파일을 어떤 이름과 칸으로 보여줄지 */
const T = { k: 'title', label: '제목' };
const PAIR_HINT = '한 줄에 하나씩, "이름 | 내용" 모양으로 써요.';
const SECTIONS = [
  { path: 'content/hero.md', name: '첫 화면', sub: '큰 제목과 소개 문장', fields: [{ k: 'title', label: '큰 제목', type: 'area', rows: 2, hint: '줄을 바꾸면 홈페이지에서도 줄이 바뀌어요.' }], body: { label: '소개 문장', rows: 4 } },
  ...[1, 2, 3].map(n => ({
    path: `content/classes/${n}.md`, name: `수업 ${n}`, sub: '세 가지 수업 카드',
    fields: [T, { k: 'for', label: '누구를 위한 수업' }, { k: 'spec', label: '안내 표', type: 'area', rows: 4, hint: PAIR_HINT }, { k: 'button', label: '버튼 글자' }],
    body: { label: '설명', rows: 5 },
  })),
  { path: 'content/about.md', name: '공방 소개', sub: '소개 글', fields: [T], body: { label: '소개 글', rows: 10 } },
  { path: 'content/process.md', name: '진행 과정', sub: '5단계 안내', fields: [T, { k: 'steps', label: '단계', type: 'area', rows: 6, hint: '한 줄에 한 단계씩, "단계 이름 | 설명" 모양으로 써요.' }] },
  { path: 'content/faq.md', name: '자주 묻는 질문', sub: '질문과 답', fields: [T, { k: 'lead', label: '안내 문장' }], body: { label: '질문과 답', rows: 18, hint: '질문은 줄 맨 앞에 ## 을 붙이고, 그 아래 줄에 답을 써요. 질문을 늘리려면 같은 모양으로 아래에 더 쓰면 돼요.' } },
  { path: 'content/visit.md', name: '오시는 길', sub: '운영 시간, 안내', fields: [T, { k: 'info', label: '안내 표', type: 'area', rows: 3, hint: PAIR_HINT }], body: { label: '안내 글', rows: 4 } },
  { path: 'content/settings.md', name: '기본 설정', sub: '공방 이름, 예약 폼 주소', fields: [{ k: 'name', label: '공방 이름' }, { k: 'form_url', label: '예약 폼 주소', type: 'url', hint: '예약하기 버튼을 누르면 열리는 주소예요.' }, { k: 'footer', label: '맨 아래 문구' }] },
];
const NEWS = { name: '공방 소식', fields: [T, { k: 'date', label: '날짜', type: 'date' }], body: { label: '내용', rows: 14, hint: '사진은 위의 "사진 넣기"로 올려요. 빈 줄을 두면 문단이 나뉘어요.' } };

/* ---------- 서버와 이야기하기 ---------- */
async function api(path, opt = {}) {
  const r = await fetch(path, { credentials: 'same-origin', ...opt, headers: { ...(opt.json ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) }, body: opt.json ? JSON.stringify(opt.json) : opt.body });
  let data = {};
  try { data = await r.json(); } catch {}
  if (!r.ok) throw new Error(data.error || '문제가 생겼어요. 잠시 뒤 다시 해 주세요.');
  return data;
}

const $ = id => document.getElementById(id);
let me = {}, files = [], cur = null; // cur: { path, sha, def, data, body, isNew }
let dirty = false;

function rawImg(u) { // 미리보기에서 /images/... 사진 보이게 (저장소 원본에서 바로)
  return u.startsWith('/images/') && me.repo ? `https://raw.githubusercontent.com/${me.repo}/${me.branch}/public${u}` : u;
}

/* ---------- 왼쪽 목록 ---------- */
function newsList() {
  return files.filter(f => f.startsWith('content/news/')).sort().reverse();
}
function renderSide() {
  const side = $('side');
  const btn = (path, name, sub) => `<button class="item${cur?.path === path ? ' on' : ''}" data-path="${esc(path)}">${esc(name)}${cur?.path === path && dirty ? '<span class="dirty-dot" title="저장 안 됨"></span>' : ''}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
  side.innerHTML = `<h2>홈페이지 글</h2>${SECTIONS.filter(s => files.includes(s.path)).map(s => btn(s.path, s.name, s.sub)).join('')}
    <h2>공방 소식</h2>${newsList().map(p => btn(p, newsTitles[p] || p.split('/').pop().replace(/\.md$/, ''), p.slice(13, 23))).join('')}
    ${cur?.isNew ? btn(cur.path, '새 소식 (저장 전)', '') : ''}
    <button class="btn small new" id="new-news">+ 새 소식 쓰기</button>`;
  side.querySelectorAll('button.item').forEach(b => b.onclick = () => open(b.dataset.path));
  $('new-news').onclick = newNews;
}
const newsTitles = {};

/* ---------- 편집 화면 ---------- */
function defFor(path) { return SECTIONS.find(s => s.path === path) || (path.startsWith('content/news/') ? NEWS : { name: path, fields: [], body: { label: '내용' } }); }

async function open(path) {
  if (dirty && !confirm('저장하지 않은 내용이 있어요. 저장하지 않고 넘어갈까요?')) return;
  if (cur?.isNew && cur.path === path) return;
  setMsg('불러오는 중…');
  try {
    const f = await api(`/api/file?path=${encodeURIComponent(path)}`);
    const { data, body } = parse(f.text);
    show({ path, sha: f.sha, def: defFor(path), data, body });
    setMsg('');
  } catch (e) { setMsg(e.message, true); }
}

function newNews() {
  if (dirty && !confirm('저장하지 않은 내용이 있어요. 저장하지 않고 넘어갈까요?')) return;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const path = `content/news/${today}-${Math.random().toString(36).slice(2, 7)}.md`;
  show({ path, sha: null, def: NEWS, data: { title: '', date: today }, body: '', isNew: true });
  dirty = true; renderSide();
  document.querySelector('[data-k="title"]')?.focus();
}

function show(doc) {
  cur = doc; dirty = !!doc.isNew;
  const d = doc.def;
  const known = new Set(d.fields.map(f => f.k));
  const extra = Object.keys(doc.data).filter(k => !known.has(k)); // 모르는 칸도 지우지 않고 보여줌
  const fields = [...d.fields, ...extra.map(k => ({ k, label: k }))];
  const input = f => {
    const v = esc(doc.data[f.k] ?? '');
    const el = f.type === 'area' ? `<textarea data-k="${f.k}" rows="${f.rows || 3}">${v}</textarea>`
      : `<input type="${f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'}" data-k="${f.k}" value="${v}">`;
    return `<div class="field"><label>${esc(f.label)}</label>${el}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  };
  $('main').innerHTML = `
    <div class="head"><h2>${esc(doc.isNew ? '새 소식 쓰기' : d.name)}</h2><span class="path">${esc(doc.path)}</span></div>
    ${fields.map(input).join('')}
    ${d.body ? `<div class="field"><label>${esc(d.body.label)}</label>
      <div class="bodywrap">
        <div>
          <div class="tools">
            <button type="button" data-t="bold">굵게</button><button type="button" data-t="h">소제목</button>
            <button type="button" data-t="ul">목록</button><button type="button" data-t="link">링크</button>
            <button type="button" data-t="img">사진 넣기</button>
          </div>
          <textarea id="body" rows="${d.body.rows || 8}">${esc(doc.body)}</textarea>
          ${d.body.hint ? `<div class="hint">${esc(d.body.hint)}</div>` : ''}
        </div>
        <div class="preview"><div class="ptitle">미리보기</div><div id="pv"></div></div>
      </div></div>` : ''}`;
  $('main').querySelectorAll('input,textarea').forEach(el => el.addEventListener('input', () => { if (!dirty) { dirty = true; renderSide(); } preview(); updateSave(); }));
  $('main').querySelectorAll('.tools button').forEach(b => b.onclick = () => tool(b.dataset.t));
  $('savebar').hidden = false;
  $('del').hidden = !doc.path.startsWith('content/news/') || doc.isNew;
  preview(); updateSave(); renderSide();
  window.scrollTo({ top: 0 });
}

function collect() {
  const data = { ...cur.data };
  $('main').querySelectorAll('[data-k]').forEach(el => data[el.dataset.k] = el.value);
  const body = $('body') ? $('body').value : cur.body;
  return { data, body };
}

function preview() {
  const pv = $('pv');
  if (!pv) return;
  const { body } = collect();
  pv.innerHTML = md(body, { img: rawImg }) || '<span style="color:#aaa">내용을 쓰면 여기에 홈페이지 모양으로 보여요.</span>';
}

function updateSave() { $('save').disabled = !dirty; }

/* 글쓰기 도구 */
function tool(t) {
  const ta = $('body'); if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
  const put = (text, cs = text.length, ce = cs) => { ta.setRangeText(text, s, e, 'end'); ta.setSelectionRange(s + cs, s + ce); ta.focus(); ta.dispatchEvent(new Event('input')); };
  if (t === 'bold') { const w = sel || '굵은 글자'; put(`**${w}**`, 2, 2 + w.length); }
  if (t === 'h') put(`\n## ${sel || '소제목'}\n`, 4, 4 + (sel || '소제목').length);
  if (t === 'ul') put((sel || '항목').split('\n').map(l => `- ${l}`).join('\n'));
  if (t === 'link') { const u = prompt('연결할 주소를 넣어 주세요 (https:// 로 시작)'); if (u) put(`[${sel || '링크 글자'}](${u.trim()})`); }
  if (t === 'img') $('pick-image').click();
}

$('pick-image').onchange = async ev => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) return setMsg('사진은 3MB 이하로 줄여서 올려 주세요.', true);
  setMsg('사진 올리는 중…');
  try {
    const r = await api('/api/image', { method: 'POST', body: file, headers: { 'Content-Type': file.type } });
    const ta = $('body');
    ta.setRangeText(`\n![${file.name.replace(/\.[^.]+$/, '')}](${r.url})\n`, ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input'));
    setMsg('사진을 올렸어요. 저장을 누르면 홈페이지에 나와요.');
    watchDeploy();
  } catch (e) { setMsg(e.message, true); }
};

/* ---------- 저장 · 지우기 ---------- */
$('save').onclick = async () => {
  const { data, body } = collect();
  if (cur.def === NEWS && !data.title.trim()) return setMsg('제목을 넣어 주세요.', true);
  $('save').disabled = true; setMsg('저장하는 중…');
  try {
    const r = await api('/api/file', { method: 'PUT', json: { path: cur.path, sha: cur.sha, text: stringify(data, body) } });
    const wasNew = cur.isNew;
    cur = { ...cur, sha: r.sha, data, body, isNew: false };
    dirty = false;
    if (wasNew) files.push(cur.path);
    if (cur.def === NEWS) newsTitles[cur.path] = data.title;
    renderSide(); $('del').hidden = cur.def !== NEWS;
    setMsg(`저장했어요. 1~2분 뒤 홈페이지에 보여요.`);
    watchDeploy();
  } catch (e) { setMsg(e.message, true); updateSave(); }
};

$('del').onclick = async () => {
  if (!confirm('이 소식을 지울까요? 홈페이지에서도 사라져요.')) return;
  try {
    await api('/api/file', { method: 'DELETE', json: { path: cur.path, sha: cur.sha } });
    files = files.filter(f => f !== cur.path);
    cur = null; dirty = false;
    $('main').innerHTML = '<p class="empty">지웠어요. 1~2분 뒤 홈페이지에서도 사라져요.</p>';
    $('savebar').hidden = true; renderSide(); watchDeploy();
  } catch (e) { setMsg(e.message, true); }
};

function setMsg(text, err) { const m = $('msg'); m.textContent = text; m.className = 'msg' + (err ? ' err' : ''); }

/* ---------- 반영 상태 (GitHub Actions) ---------- */
let watching = null;
async function deployState() {
  try {
    const s = await api('/api/status');
    const el = $('deploy-state'); el.hidden = false;
    el.className = 'state' + (s.state === 'running' ? ' run' : s.state === 'failed' ? ' fail' : '');
    el.textContent = s.state === 'running' ? '홈페이지에 반영 중…' : s.state === 'failed' ? '반영 실패 (관리자에게 알려 주세요)' : s.state === 'done' ? '홈페이지 최신 상태' : '';
    return s.state;
  } catch { return 'unknown'; }
}
function watchDeploy() {
  clearInterval(watching);
  let n = 0;
  setTimeout(deployState, 4000);
  watching = setInterval(async () => {
    const s = await deployState();
    if ((s === 'done' || s === 'failed') && n > 1 || ++n > 30) {
      clearInterval(watching);
      if (s === 'done' && !dirty) setMsg('홈페이지에 반영됐어요. 위의 "홈페이지 보기"로 확인해 보세요.');
    }
  }, 8000);
}

addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 시작 ---------- */
(async () => {
  try {
    me = await api('/api/me');
    $('who').textContent = me.email;
    $('site-link').href = me.site || '#';
    files = (await api('/api/files')).files;
    try { const s = parse((await api('/api/file?path=content/settings.md')).text); if (s.data.name) { $('site-name').textContent = `${s.data.name} 관리`; document.title = `${s.data.name} 관리`; } } catch {}
    // 소식 제목 불러오기 (최근 20개)
    await Promise.all(newsList().slice(0, 20).map(async p => { try { newsTitles[p] = parse((await api(`/api/file?path=${encodeURIComponent(p)}`)).text).data.title; } catch {} }));
    renderSide(); deployState();
  } catch (e) {
    $('main').innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  } finally { $('loading').remove(); }
})();
