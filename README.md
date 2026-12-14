# 봄날비누공방 (관리자 기능 예시)

정적 홈페이지에 **이메일 인증번호로 들어가는 관리자 화면**을 붙인 예시예요.
원본(전자책 실습 페이지)과 내용은 같고, 검색에는 안 나오게 해 뒀어요.

- 홈페이지: https://soap-demo.bomnalworks.com
- 관리자: https://soap-admin.bomnalworks.com (홈페이지 주소 뒤에 `/admin` 을 붙여도 이동해요)

## 어떻게 돌아가나요

1. 사장님이 관리자 주소에 들어가면 Cloudflare Access 가 이메일을 물어보고, 메일로 6자리 번호를 보내요.
2. 번호를 넣으면 관리자 화면이 열려요. 글을 고치고 **저장하고 홈페이지에 반영** 을 누르면
3. 관리자 Worker(`worker/`)가 GitHub 열쇠로 `content/` 의 글 파일을 커밋하고
4. GitHub Actions(`.github/workflows/deploy.yml`)가 `node build.mjs` 로 홈페이지를 새로 만들어 올려요. 1~2분 걸려요.

GitHub 열쇠는 Worker 비밀값으로만 있고, 이 저장소 하나의 글 파일만 고칠 수 있게 묶어요.

## 폴더

| 폴더/파일 | 하는 일 |
|---|---|
| `content/` | 글 (관리자 화면에서 고치는 곳) |
| `template/` | 디자인 틀 |
| `public/` | 사진 등 그대로 올라가는 파일 |
| `build.mjs` | 글 + 틀 → `_site/` 완성본 |
| `admin/` | 관리자 화면 (Worker가 보여줌). `md.mjs` 는 빌드와 같이 씀 |
| `worker/` | 관리자 Worker (Cloudflare) |

## 처음 한 번 설정 (사이트마다)

### 1) GitHub
1. 저장소 **Settings → Pages → Source: GitHub Actions**, Custom domain `soap-demo.bomnalworks.com`, Enforce HTTPS
2. 관리자용 열쇠 만들기: GitHub 오른쪽 위 프로필 → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
   - Resource owner: `bomnalworks`
   - Repository access: **Only select repositories → `soap-demo`**
   - Permissions → Repository permissions: **Contents: Read and write**, **Actions: Read-only**
   - 만들어진 열쇠(github_pat_...)는 한 번만 보여요. 4)에서 바로 넣어요.

### 2) Cloudflare DNS (bomnalworks.com)
- CNAME `soap-demo` → `bomnalworks.github.io`, **DNS only**(회색 구름)
- 관리자 주소(`soap-admin`)는 4)에서 Worker를 올리면 자동으로 생겨요.

### 3) Cloudflare Access (이메일 인증번호 로그인)
1. Cloudflare 대시보드 → **Zero Trust** (처음이면 팀 이름을 정하고 Free 플랜 선택, 50명까지 무료)
2. **Settings → Authentication → Login methods** 에 **One-time PIN** 이 있는지 확인 (기본으로 켜져 있어요)
3. **Access → Applications → Add an application → Self-hosted**
   - Application name: `비누공방 관리자`
   - Domain: `soap-admin.bomnalworks.com`
   - Policy: Action **Allow**, Include → **Emails** → 들어올 사람 이메일
4. 만든 애플리케이션 → **Overview** 의 **Application Audience (AUD) Tag** 복사
5. **Settings → Custom Pages**(또는 Team domain 표시) 에서 팀 주소 `○○○.cloudflareaccess.com` 확인

### 4) 관리자 Worker 올리기 (PC에서 한 번)
```bash
cd worker
npm install
npx wrangler login                 # 브라우저가 열리면 Cloudflare 로그인
# wrangler.toml 의 ACCESS_TEAM_DOMAIN, ACCESS_AUD 를 3)에서 복사한 값으로 바꾸기
npx wrangler secret put GITHUB_TOKEN   # 1)에서 만든 열쇠 붙여넣기
npx wrangler deploy
```

### 5) 확인
https://soap-admin.bomnalworks.com → 이메일 → 메일로 온 번호 → 글 고치고 저장 → 1~2분 뒤 홈페이지 확인

## 내 컴퓨터에서 시험하기 (선택)
`worker/.dev.vars` 에 `LOCAL_DEV=1`, `GITHUB_API=http://127.0.0.1:9999`, `GITHUB_TOKEN=아무값` 을 넣고
가짜 GitHub(테스트용)를 띄운 뒤 `npx wrangler dev`. 진짜 GitHub에 연결돼 있으면 로그인 확인을 건너뛰지 않아요.

## 다른 고객 사이트에 쓸 때
- `content/` 를 그 사이트에 맞게 나누고 `template/` 에 틀을 만들기
- `admin/admin.js` 맨 위 `SECTIONS` 에 파일 이름과 칸 이름만 바꾸기
- `worker/wrangler.toml` 의 이름·주소·저장소 바꾸기, Access 애플리케이션 하나 더 만들기
