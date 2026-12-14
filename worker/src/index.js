/* 관리자 화면 뒤에서 일하는 작은 프로그램 (Cloudflare Worker)
   - 관리자 화면(admin/ 폴더)을 보여주고
   - /api/... 요청이 오면 Cloudflare Access 로그인 표를 확인한 뒤
   - GitHub 열쇠(GITHUB_TOKEN, Worker 비밀값)로 저장소의 글 파일을 읽고 저장(커밋)합니다.
   GitHub 열쇠는 이 프로그램 안에만 있고 브라우저로는 절대 보내지 않아요. */

const CONTENT_RE = /^content\/[a-z0-9][a-z0-9\-\/]*\.md$/;          // 고칠 수 있는 글 파일
const NEWS_RE = /^content\/news\/[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9\-]+\.md$/; // 새로 만들고 지울 수 있는 소식 글
const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_IMAGE = 3 * 1024 * 1024;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    let user;
    try { user = await checkLogin(req, env, url); }
    catch (e) { return json({ error: '로그인이 필요해요. 화면을 새로고침해 주세요.' }, 401); }

    // 다른 사이트가 몰래 저장 요청을 보내지 못하게: 저장·삭제는 같은 주소에서 온 요청만
    if (req.method !== 'GET') {
      const origin = req.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: '허용되지 않은 요청이에요.' }, 403);
    }

    try {
      const route = `${req.method} ${url.pathname}`;
      switch (route) {
        case 'GET /api/me': return json({ email: user.email, repo: env.GITHUB_REPO, branch: branch(env), site: env.SITE_URL });
        case 'GET /api/files': return json(await listFiles(env));
        case 'GET /api/file': return json(await readFile(env, url.searchParams.get('path')));
        case 'PUT /api/file': return json(await saveFile(env, await req.json()));
        case 'DELETE /api/file': return json(await deleteFile(env, await req.json()));
        case 'POST /api/image': return json(await uploadImage(env, req));
        case 'GET /api/status': return json(await deployStatus(env));
        default: return json({ error: '없는 기능이에요.' }, 404);
      }
    } catch (e) {
      const status = e.status || 500;
      return json({ error: e.userMessage || '저장소와 연결하다 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' }, status);
    }
  },
};

/* ---------- 로그인 확인 (Cloudflare Access 표) ---------- */
async function checkLogin(req, env, url) {
  // 내 컴퓨터에서 시험할 때만: .dev.vars 에 LOCAL_DEV=1 이고, GitHub 대신 내 컴퓨터의 가짜 저장소(GITHUB_API=http://127.0.0.1...)를 쓸 때.
  // 진짜 GitHub에 연결된 상태에서는 이 지름길이 절대 열리지 않아요.
  if (env.LOCAL_DEV === '1' && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.GITHUB_API || '')) return { email: 'tester@localhost' };

  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw new Error('no token');
  const [h, p, s] = token.split('.');
  const header = JSON.parse(b64urlText(h));
  const payload = JSON.parse(b64urlText(p));
  const team = `https://${env.ACCESS_TEAM_DOMAIN}`;

  const keys = await accessKeys(team);
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk || header.alg !== 'RS256') throw new Error('bad key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const now = Math.floor(Date.now() / 1000);
  if (!ok || payload.iss !== team || !aud.includes(env.ACCESS_AUD) || !(payload.exp > now)) throw new Error('bad token');
  return { email: payload.email || '' };
}

let keyCache = { at: 0, keys: [] };
async function accessKeys(team) {
  if (Date.now() - keyCache.at < 10 * 60 * 1000 && keyCache.keys.length) return keyCache.keys;
  const r = await fetch(`${team}/cdn-cgi/access/certs`);
  const { keys } = await r.json();
  keyCache = { at: Date.now(), keys };
  return keys;
}

/* ---------- GitHub ---------- */
const branch = env => env.GITHUB_BRANCH || 'main';

async function gh(env, path, init = {}) {
  const base = env.GITHUB_API || 'https://api.github.com';
  const r = await fetch(`${base}/repos/${env.GITHUB_REPO}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'site-admin-worker',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (r.ok) return r.status === 204 ? null : r.json();
  const err = new Error(`GitHub ${r.status}`);
  err.status = r.status === 404 ? 404 : r.status === 409 || r.status === 422 ? 409 : 502;
  err.userMessage = err.status === 409 ? '그 사이에 다른 곳에서 먼저 고쳐졌어요. 새로고침한 뒤 다시 고쳐 주세요.'
    : err.status === 404 ? '파일을 찾지 못했어요.' : undefined;
  throw err;
}

function bad(msg) { const e = new Error(msg); e.status = 400; e.userMessage = msg; return e; }

async function listFiles(env) {
  const tree = await gh(env, `/git/trees/${branch(env)}?recursive=1`);
  return { files: tree.tree.filter(t => t.type === 'blob' && CONTENT_RE.test(t.path)).map(t => t.path) };
}

async function readFile(env, path) {
  if (!CONTENT_RE.test(path || '')) throw bad('고칠 수 없는 파일이에요.');
  const f = await gh(env, `/contents/${encodeURI(path)}?ref=${branch(env)}`);
  return { path, sha: f.sha, text: fromB64(f.content) };
}

async function saveFile(env, { path, text, sha }) {
  if (!CONTENT_RE.test(path || '')) throw bad('고칠 수 없는 파일이에요.');
  if (!sha && !NEWS_RE.test(path)) throw bad('새 글은 공방 소식에만 만들 수 있어요.');
  if (typeof text !== 'string' || text.length > 200_000) throw bad('글이 너무 길어요.');
  const body = { message: `${sha ? '관리자 화면에서 수정' : '관리자 화면에서 새 글'}: ${path}`, content: toB64(text), branch: branch(env) };
  if (sha) body.sha = sha;
  const r = await gh(env, `/contents/${encodeURI(path)}`, { method: 'PUT', body: JSON.stringify(body) });
  return { path, sha: r.content.sha, commit: r.commit.sha, commitUrl: r.commit.html_url };
}

async function deleteFile(env, { path, sha }) {
  if (!NEWS_RE.test(path || '') || !sha) throw bad('공방 소식 글만 지울 수 있어요.');
  const r = await gh(env, `/contents/${encodeURI(path)}`, {
    method: 'DELETE', body: JSON.stringify({ message: `관리자 화면에서 삭제: ${path}`, sha, branch: branch(env) }),
  });
  return { path, commit: r.commit.sha };
}

async function uploadImage(env, req) {
  const type = (req.headers.get('Content-Type') || '').split(';')[0];
  const ext = IMAGE_EXT[type];
  if (!ext) throw bad('사진은 jpg, png, webp, gif 만 올릴 수 있어요.');
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > MAX_IMAGE) throw bad('사진은 3MB 이하로 줄여서 올려 주세요.');
  const d = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const name = `${d}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const path = `public/images/uploads/${name}`;
  await gh(env, `/contents/${path}`, {
    method: 'PUT', body: JSON.stringify({ message: `관리자 화면에서 사진 올림: ${name}`, content: bytesToB64(buf), branch: branch(env) }),
  });
  return { url: `/images/uploads/${name}`, path };
}

async function deployStatus(env) {
  const r = await gh(env, `/actions/runs?branch=${branch(env)}&per_page=1`);
  const run = r.workflow_runs?.[0];
  if (!run) return { state: 'unknown' };
  return { state: run.status === 'completed' ? (run.conclusion === 'success' ? 'done' : 'failed') : 'running', at: run.updated_at };
}

/* ---------- 도우미 ---------- */
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const b64urlText = s => new TextDecoder().decode(b64urlBytes(s));
function b64urlBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const toB64 = text => bytesToB64(new TextEncoder().encode(text));
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
