# social-ai-video-pack — AI 제작 영상 전용 인스타 릴스 · 스레드 · X 자동 업로더

AI 로 만든 세로 영상(`media/drawing-60s-bgm-only.mp4`, 60초 · 720×1280 · 24fps)을
**인스타그램 릴스(`@savejeong.pick`) · 스레드(`@savejeong.pick`) · X(`@Savejeong3`)** 에
각각 업로드하는 PC 스크립트입니다. (Playwright + Chrome, 전용 프로필 `C:\social-ai-profile`)

## 설치 (원영님 PC · 관리자 PowerShell · 복붙 1줄)

**A. 지금 바로 설치 + 업로드** (`--now --platform all`)

```powershell
$f="$env:TEMP\setup_social_ai.ps1"; iwr "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/social-ai-video-pack/setup_social_ai.ps1" -UseBasicParsing -OutFile $f; powershell -NoProfile -ExecutionPolicy Bypass -File $f
```

이 1줄이 하는 일:
1. `C:\social-ai-publisher` (스크립트·큐·상태·로그·영상)와 `C:\social-ai-profile` (이 팩 전용 Chrome 프로필) 생성 — 기존 `C:\myungli-profile`·`C:\savejeong-profile`·`C:\naver-publisher` 는 건드리지 않음
2. `publish_social_ai.mjs`·`run_social_ai.ps1`·`queue.json`·`README.md`·`media\*.mp4` 다운로드, `state.json` 은 없을 때만 생성(기존 발행 이력 보존)
3. `playwright-core` 설치(이미 있으면 재사용, 브라우저는 PC의 Chrome 사용)
4. `node --check` · `--selftest` · `--plan` 검증 출력
5. **지금 3곳 업로드** — 로그인 안 된 플랫폼이 있으면 눈에 보이는 Chrome 창이 자동으로 열리고, 직접 로그인할 때까지 최대 **180초** 기다립니다(로그인되면 쿠키가 프로필에 저장돼 다음부터 자동 로그인).
   - 인스타그램은 `@savejeong.pick` 로그인
   - 스레드는 같은 창에서 `Instagram으로 계속` 버튼을 자동 클릭해 인스타 세션으로 연결
   - X 는 `@Savejeong3` 로그인

> ⚠ `--now` 는 `publishAfter`(기본 15:00)를 건너뛰고 **즉시** 올립니다. 인스타 기존 캐러셀(10:30·19:30)과 4~6시간 간격을 지키려면 **15:00 이후**에 실행하거나 아래 B 예약을 쓰세요.

**B. 매일 15:00 예약 자동화로 설치** (오늘 15:00 에 첫 업로드, 지금은 로그인 확인만)

```powershell
$f="$env:TEMP\setup_social_ai.ps1"; iwr "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/social-ai-video-pack/setup_social_ai.ps1" -UseBasicParsing -OutFile $f; powershell -NoProfile -ExecutionPolicy Bypass -File $f -Schedule
```

- `SocialAiVideoAuto` 작업 스케줄러 등록(매일 15:00 1트리거, `StartWhenAvailable`) + 지금 3곳 로그인 확인(`-LoginOnly`)
- **지금 바로 업로드까지** 하려면 `-Schedule -RunNow`
- 설치만 하고 실행은 나중에: `-SkipRun`

## 파일

| 파일 | 설명 |
|---|---|
| `publish_social_ai.mjs` | 업로더 (`--platform ig\|threads\|x\|all`, `--now`, `--login-only`, `--dry-run`, `--plan`, `--selftest`, `--post <id>`, `--force`) |
| `run_social_ai.ps1` | PowerShell 래퍼 (로그 `logs\social_ai_run.log`, 프로필 락 사전 점검 → `PROFILE_BUSY` exit 4 + 스크린샷) |
| `setup_social_ai.ps1` | 원클릭 설치/실행기 (기본 즉시 실행, `-Schedule` 매일 15:00 등록) |
| `queue.json` | 업로드 큐 — 항목 1건 `drawing-60s-bgm-only` (publishAfter `2026-12-22T15:00:00+09:00`) + 플랫폼별 캡션 |
| `state.json` | 플랫폼별 `status`·`url`·`publishedAt` 개별 기록 (초기 빈 상태) |
| `media/drawing-60s-bgm-only.mp4` | 원본 영상 (60.000초, 720×1280, 24fps, H.264/AAC, 15,794,604 bytes) |

## state.json 구조 (플랫폼별 개별 기록 · 중복 방지)

```json
{
  "items": {
    "drawing-60s-bgm-only": {
      "ig":      { "status": "published", "url": "https://www.instagram.com/reel/…", "publishedAt": "…", "aiLabel": "on", "threadsShare": "off" },
      "threads": { "status": "published", "url": "https://www.threads.com/@savejeong.pick/post/…", "publishedAt": "…" },
      "x":       { "status": "failed",    "error": "…", "attempts": 1, "screenshot": "logs/err_x_….png" }
    }
  }
}
```

- `status: "published"` 인 플랫폼은 다시 실행해도 **절대 재업로드하지 않습니다**.
- 한 플랫폼이 실패하면 그 플랫폼만 `failed`(또는 `unconfirmed`)로 기록하고, **다른 성공 플랫폼 기록은 그대로 보존**한 채 중단합니다. 다음 실행은 실패한 플랫폼만 다시 시도합니다.
- `unconfirmed`(공유 클릭까지 갔지만 완료 확인 못 함)는 중복 게시를 막기 위해 자동 재시도하지 않습니다. 앱에서 게시 여부를 확인한 뒤 `state.json` 을 정리하거나 `--force` 로만 재시도하세요.

## 자주 쓰는 명령 (설치 후)

```powershell
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Plan        # 지금 선택될 항목/예약 시각만 확인
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -LoginOnly   # 3곳 로그인 상태 확인(필요 시 창 열림)
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Now         # 지금 바로 업로드(미발행 플랫폼만)
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -DryRun      # 업로드 없이 화면/로그인/셀렉터 점검 + DOM 덤프
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -SelfTest    # 큐·영상·캡션 검사
powershell -ExecutionPolicy Bypass -File C:\social-ai-publisher\run_social_ai.ps1 -Now -Platform ig   # 한 곳만
```

## 향후 AI 영상 추가 방법

1. 새 mp4 를 `C:\social-ai-publisher\media\` 에 넣고 (리포지토리에는 `social-ai-video-pack/media/` 에 커밋)
2. `queue.json` 의 `items` 배열에 항목을 덧붙입니다 (`id`, `title`, `file`, `publishAfter`, `platforms`, `captions.{ig,threads,x}`, `expected.{bytes,sha256}`)
3. `--selftest` 로 검사(캡션에 `AI` 표기 필수, 금지 문구·글자수 검사) 후 예약 실행

## 안전장치

- **프로필 분리**: `C:\social-ai-profile` 전용. `C:\myungli-profile` / `C:\savejeong-profile` / 클립 프로필과 무관.
- **로그인**: 비밀번호 하드코딩 없음 · 자동 캡차 우회 없음. 로그인이 필요하면 눈에 보이는 창을 띄워 직접 로그인만 기다립니다(180초). 보안 확인(`/challenge`, CAPTCHA 문구 등)이 감지되면 즉시 중단(exit 6).
- **계정 확인**: 화면에서 로그인 핸들을 읽어 기대 계정(`@savejeong.pick` / `@Savejeong3`)과 다르면 업로드하지 않고 중단(exit 3).
- **실패 시**: 실패한 플랫폼에 대해 `logs\err_<platform>_<시각>.png` 스크린샷 + `logs\diag_<platform>_<시각>.json` (URL·화면 문구·버튼 목록) 저장 후 안전 종료.
- **인스타 옵션(가능할 때 자동)**: `AI로 생성된 콘텐츠 라벨` 스위치 ON 시도, `Threads에 공유` 스위치 OFF 시도. UI 에서 못 찾으면 경고 로그를 남기고 캡션의 AI 표기(`* AI 생성 영상 + 자체 합성 BGM`)를 그대로 유지합니다.
- **간격**: 인스타 기존 캐러셀(10:30·19:30)을 피해 기본 예약 시각 **15:00** · 큐 `minGapHours` 4시간(하한 4시간) · 하루 1건(`dailyLimit: 1`).

## 종료 코드

`0` 정상(발행/SKIP/dry-run/selftest/login OK) · `1` 일반 오류 · `2` 로그인 필요(180초 초과) · `3` 다른 계정 로그인 · `4` 브라우저 실패/PROFILE_BUSY · `5` 결과 미확인(중복 방지 잠금) · `6` CAPTCHA/보안 확인

## 2026-12-23 2차 수정 — 영상 첨부 후 단계(자르기 → 편집 → 새 릴스) 실제 DOM 반영

원격 브라우저로 실제 영상(`drawing-60s-bgm-only.mp4`, 15MB)을 첨부해 캡션 화면까지 확인한 DOM 그대로 맞췄습니다.

| 단계 | 실제 DOM(2026-12-23 확인) | 대응 |
|---|---|---|
| 업로드 대기 | `div[role=dialog][aria-label="새 게시물 만들기"]` — `사진과 동영상을 여기에 끌어다 놓으세요` + `컴퓨터에서 선택`, 숨김 `input[type=file]`(video/mp4·quicktime, multiple) / 첨부 후 ~6초 유지 | input 직접 `setInputFiles`(실패 시 `컴퓨터에서 선택`+filechooser) → 시간 기준 대기 |
| 고지 팝업 | **`이제 동영상 게시물이 릴스로 공유됩니다`** + 파란 `확인`(전체폭 `div[role=button]`) — 자르기 위에 겹쳐 뜸 | 다이얼로그 role/순서와 무관하게 본문 전체에서 문구 감지 → 문서 전체에서 보이는 `확인` 클릭 → 문구가 사라질 때까지 대기(사라지기 전엔 `다음`을 누르지 않음) |
| 자르기 | `div[role=dialog][aria-label="자르기"]` + `<h1>자르기</h1>` + `<div role="button" tabindex="0">다음</div>` (button 태그 아님) | 맨 위 보이는 다이얼로그 안에서 `다음` 클릭, `aria-disabled=true` 면 활성화될 때까지 대기 |
| 편집 | `div[role=dialog][aria-label="편집"]` + `<h1>편집</h1>` + `<div role=button>다음</div>` (커버 사진/다듬기/소리 켜기 switch) | 같음. 화면이 바뀌면 로그(`[IG] 화면: crop → edit → caption`) |
| 새 릴스(캡션) | `div[role=dialog][aria-label="새 게시물 만들기"]` + `<h1>새 릴스</h1>`, 캡션 `div[contenteditable=true][role=textbox][aria-label="캡션 추가..."][data-lexical-editor=true]` (textarea 아님), `0/2200` 카운터 | `findField` 의 `[contenteditable=true][aria-label*=캡션]` 로 탐색해 입력 |
| AI 라벨 | `input[type=checkbox][role=switch][aria-label="AI 레이블 추가"]` — 캡션 화면에 바로 보임(고급 설정 아님) | 스위치 `aria-label` 우선 매칭(표기가 `레이블`이라 기존 `라벨` 패턴이 놓쳤음) → ON |
| 고급 설정 | 아코디언 `div[role=button][aria-expanded]` `공유`·`접근성`·`고급 설정` — 고급 설정 안: `이 게시물의 좋아요 수 및 조회수 숨기기`·`댓글 기능 해제` 두 스위치뿐, **Threads 공유 토글 없음** | 아코디언 펼친 뒤 없으면 로그만 남김(경고 아님) |
| 공유하기 | 상단 우측 `<div role="button" tabindex="0">공유하기</div>` (아코디언 헤더 `공유` 와 구분: 면적이 작은 쪽 선택) | 맨 위 다이얼로그 안에서 `공유하기` 클릭 |

- 단계 전환은 고정 횟수가 아니라 **시간 기준(기본 180초)** 으로 대기하며, 화면이 바뀔 때마다 `[IG] 화면: …` 로그를 남깁니다. 시간 초과 시 오류 메시지에 마지막 화면(예: `upload '새 게시물 만들기' / 버튼=컴퓨터에서 선택`)을 포함합니다.
- `clickLabels` 에 `scopeVisibleDialog` 옵션 추가: 문서에 `[role=dialog]` 가 여러 개일 때 **문서 순서상 마지막 = 맨 위 보이는 다이얼로그** 안에서만 찾습니다(보이는 다이얼로그가 없으면 아무것도 누르지 않음).

## 2026-12-23 3차 수정 — X '게시(Post)' 버튼 타임아웃(원인: X 기본 UI `role=progressbar` 오인)

증상: IG 릴스·스레드는 공개 성공, X(`@Savejeong3`)만 영상 첨부·캡션 입력(101자)까지 통과한 뒤 120초 뒤 `X '게시' 버튼을 누르지 못했습니다`로 실패.

원격 브라우저로 `x.com/compose/post` 를 직접 실측(영상 첨부만 하고 **Post 클릭은 하지 않음**)한 결과, X 컴포저 다이얼로그에는 **항상 보이는 `[role=progressbar]` 두 개**가 X 기본 UI로 들어 있습니다.

| 요소 | 실제 DOM | 크기 |
|---|---|---|
| 상단 로딩바 | `<div role="progressbar" aria-valuenow="0"><div data-testid="progressBar-bar" style="width:0%"></div></div>` | 600×3px, 늘 visible |
| 글자수 카운트 링 | `<div data-testid="countdown-circle"><div role="progressbar" aria-valuenow="0">…</div></div>` | 20×20px, 늘 visible |

기존 코드는 “보이는 `[role=progressbar]` 가 하나도 없으면 준비 완료”로 판정했기 때문에 이 둘 때문에 `ready` 가 **영원히 false** → Post 버튼을 한 번도 누르지 못하고 타임아웃했습니다. (실측: 영상 첨부 직후 `progressbar "Preparing media..."` + Post `disabled`/`aria-disabled=true` → 약 15초 뒤 미디어 `Ready` + Post 활성, 이때도 위 두 progressbar 는 그대로 visible)

수정 내용(`publish_social_ai.mjs` · `publishX`):
- 준비 판정을 `[role=progressbar]` 유무가 아니라 **Post 버튼 자체의 `disabled`/`aria-disabled`** 로 변경. X 기본 UI 인 상단 로딩바(`[data-testid="progressBar-bar"]` 자식)와 카운트 링(`[data-testid="countdown-circle"]` 하위)은 진행 표시에서 제외.
- 미디어 처리 중 표시(`aria-label` 이 `Preparing media…`/`Uploading`/`Processing` 등이거나 64px 이하 소형 progressbar)는 대기 사유로만 사용.
- 컴포저 다이얼로그를 “보이는 `[role=dialog]` 중 `tweetButton`/`tweetTextarea_*`/`fileInput` 을 품은 마지막(맨 위) 것”으로 선택(숨은 height 0 다이얼로그·홈 인라인 컴포저 오선택 방지). 없으면 문서의 `tweetButton` 폴백.
- 상태·클릭을 한 번의 evaluate(`probeXComposer`)로 원자적으로 처리하고, `대기: Post 버튼 비활성(disabled) · 미디어 처리 중(Preparing media...) · 첨부 미디어 N개` 처럼 **상태가 바뀔 때마다 로그**를 남깁니다.
- 대기 한도 120초→**180초**. `Some of your media failed to upload` 같은 오류 문구가 보이면 즉시 중단.
- Post 버튼이 활성인데 첨부 영상(`<video>`·`Remove media`·`: Ready`)이 연속 2회 없으면 **텍스트만 게시되는 것을 막기 위해** 오류로 중단.
- 실패 진단(`diag_*.json`)에 `disabledBtns`·`progressbars`(label/testid/크기/inDialog/topBar/countRing)를 추가.
- 모의 테스트: 실측 DOM(상단 로딩바+카운트 링+Preparing media+disabled Post) 14건 추가 — 느린 처리·미디어 사라짐·업로드 오류·IG/Threads 발행 후 X만 재시도(`--now --platform x`) 포함. 기존 모의 31+12+18+17건도 전부 PASS.

## 솔직한 한계

- **2026-12-23 UI 갱신 반영**: 인스타그램 PC 웹 좌측 메뉴가 `새로 만들기` 그룹(`게시물 / 라이브 방송 / 광고` — `<a href="#"><svg aria-label="게시물">` 링크)로 바뀌어, 기존 `새 게시물 만들기` 버튼만 찾던 방식이 `stage=ig`에서 멈추었습니다. 이제 ① 좌측 `새로 만들기` 그룹의 `게시물` 링크(또는 구버전 `만들기`/`/create` 링크)를 찾아 클릭 → ② `새 게시물 만들기` 다이얼로그 안의 숨김 `input[type=file]`(video/mp4 포함)에 직접 넣거나, 없으면 `컴퓨터에서 선택` 버튼 + `filechooser` 이벤트로 첨부합니다. 이미지 전용 input(프로필 사진 등)은 후보에서 제외하고, 단계 버튼(`다음`·`고급 설정`·`공유`)은 다이얼로그 안에서만 누릅니다.
  - 스레드: 좌측 `새로운 스레드` 버튼 → `새로운 스레드` 다이얼로그의 `[contenteditable][role=textbox]` 에 입력, 다이얼로그 안 `input[type=file]`(없으면 `미디어 첨부` 아이콘 + filechooser)로 첨부, 다이얼로그의 `게시`만 클릭.
  - X: 좌측 `게시하기/Post` → `/compose/post` 다이얼로그를 확인(안 열리면 `/compose/post` 직접 이동) 후 다이얼로그의 `tweetTextarea_0`·`fileInput`·`tweetButton` 사용(홈 인라인 컴포저와 섞이지 않음). 게시 버튼은 `disabled`/`aria-disabled` 가 풀리고 미디어 처리 표시가 없을 때만 누릅니다(2026-12-23 3차 수정).
- 인스타그램·스레드·X 의 **PC 웹 UI 는 예고 없이 바뀔 수 있습니다.** 셀렉터는 여러 후보를 두고 찾도록 작성했지만, UI가 크게 바뀌면 업로드가 실패할 수 있습니다. 이때는 `--dry-run` + `logs\err_<platform>_*.png` · `diag_*.json` 으로 어디서 멈췄는지 확인하고 셀렉터를 갱신해야 합니다.
- **첫 1회는 플랫폼별 수동 로그인**이 필요합니다(창이 자동으로 열림, 180초). 로그인·2단계 인증·캡차는 원영님이 직접 처리해야 하며 스크립트는 대신하지 않습니다.
- 인스타 `AI 생성 라벨` ON / `Threads 공유` OFF 자동 토글은 **화면에 해당 스위치가 있을 때만** 동작합니다(없거나 위치가 바뀌면 경고 후 캡션 표기로 대체). 업로드 후 앱에서 한 번 확인하는 것이 안전합니다.
- 영상 업로드 후 처리·게시 확인에는 회선/기기 속도에 따라 수십 초가 걸릴 수 있습니다.
