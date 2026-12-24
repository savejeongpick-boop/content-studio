# 네이버 카페 2종 초기 정보 채우기 — 매일 19:00 / 20:00 / 21:00 / 22:00 자동 발행 팩

원영님 PC에서 **두 카페에 매일 저녁 4편씩(카페당 1시간 간격 1편)** 초기 정보 글을 자동으로 올립니다. `data/` 큐에 **34편(moneysidejobnote 12편 + savejeongins 22편)** 이 들어 있고, `NaverCafeDailySeed` 작업 스케줄러가 매일 `19:00 → 20:00 → 21:00 → 22:00` 에 실행되어 **타임슬롯당 카페별 미발행 1편**만 게시합니다. moneysidejobnote 12편은 12-23~12-25, savejeongins 22편은 12-23~12-25 12편 + **유튜브 자료화 10편(12-26~12-28, 마지막 날 12-28은 19:00·20:00 2편)** 입니다.

> **2026-12-24 변경 — savejeong 계정 통합**: `moneysidejobnote` 매니저 위임(myungli → savejeong)을 시작하면서 **두 카페 모두 `savejeong` 계정·프로필 `C:\savejeong-profile`** 로 글을 씁니다. `myungli` 프로필(`C:\myungli-profile`)은 더 이상 쓰지 않습니다. 한 실행 안에서 두 카페가 같은 프로필을 순서대로 열고 닫습니다(동시 실행 금지).

| 카페 | 주소 | 계정 · 프로필 | 큐 | 벤치마크 상위 3곳 |
|---|---|---|---|---|
| 돈이 되는 부업·재테크 노트 | https://cafe.naver.com/moneysidejobnote | `savejeong` · `C:\savejeong-profile` (2026-12-24 통합) | `data/moneysidejobnote-queue.json` (12편, 3일치) | 월재연 · 정가를 거부하는 사람들 · 아프니까 사장이다 |
| 알면 아끼는 보험·청구 노트 | https://cafe.naver.com/savejeongins | `savejeong` · `C:\savejeong-profile` | `data/savejeongins-queue.json` (22편, 12-23~12-28) | 온보카 · 보험읽는방 · 모든보험금청구센터/우리동네 보험문답 |

벤치마킹 분석과 24편 게시판·포맷 반영표는 [`BENCHMARK-TOP3.md`](BENCHMARK-TOP3.md) 에 정리했습니다.

---

## 1. 원영님 PC 설치 명령어 (PowerShell 1줄)

```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-daily-pack/setup_cafe_daily.ps1" -OutFile "$env:TEMP\setup_cafe_daily.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe_daily.ps1"
```

이 한 줄이 하는 일: `C:\naver-cafe-daily\` 설치(기존 `state.json`·`logs\`·프로필 보존) → 큐 JSON 검증 → `node --check` → 기존 `playwright-core` 재사용(`C:\myungli-publisher` → `C:\savejeong-publisher` → `C:\naver-cafe-setup` 순, 없으면 브라우저 다운로드 없이 설치) → `--selftest` → `--plan` → 작업 스케줄러 **`NaverCafeDailySeed`** 등록(**매일 19:00, 20:00, 21:00, 22:00**, 4개 트리거, `--cafe all` = moneysidejobnote → savejeongins 순차, 둘 다 savejeong 계정).

- **다시 실행(업데이트)해도 안전합니다**: 스크립트·큐만 새로 받고 `state.json`·`logs\` 는 그대로 둡니다. 이미 올린 글은 state 로 건너뜁니다(멱등).
- **전제 조건**: `savejeong` 계정이 `moneysidejobnote` 카페 멤버이고 글쓰기 권한이 있어야 합니다(매니저 위임 수락 → 14일 유예 뒤 완료, 약 2027-01-08). 그 전에는 `savejeong` 을 `스탭 관리 > 부매니저` 로 지정해 두면 바로 글을 쓸 수 있고, 공지·운영진 전용 게시판 글만 `[SKIP_MANAGER_ONLY]` 로 건너뜁니다(일반 게시판 글은 그대로 게시).

- 설치는 **글을 바로 쓰지 않습니다**. 첫 발행은 오늘 19:00 트리거(또는 `run_cafe_daily.ps1 -Now "2026-12-23 19:00"` 수동 실행)부터입니다.
- 다시 실행해도 이미 올린 글은 `state.json` 으로 건너뜁니다(멱등).
- 다른 작업(`NaverClipAutoUpload`·`MyungliAutoPublish`·`MyungliShoppingAuto`·`SavejeongBlogAuto`·`SocialAiVideoAuto`)은 읽기만 하고 건드리지 않습니다.

---

## 2. 팩 구성

```
naver-cafe-daily-pack/
├─ setup_cafe_daily.ps1      ← 원클릭 설치기 (pure ASCII, PowerShell 5.1)
├─ run_cafe_daily.ps1        ← 스케줄러가 부르는 래퍼 (pure ASCII, 로그 기록)
├─ cafe_daily_publish.mjs    ← 본체: 슬롯 게이팅 → 카페 확인 → 글쓰기 → 검증 → state (멱등)
├─ data/
│  ├─ moneysidejobnote-queue.json   ← 12편 (Day1~3 × 19/20/21/22) · 2026-12-24부터 savejeong 계정으로 발행
│  └─ savejeongins-queue.json       ← 22편 (12-23~12-25 12편 + 12-26~12-28 유튜브 자료화 10편 sji-yt-01~10; 마지막 날 19:00·20:00 2편) · savejeong 계정
├─ tools/
│  ├─ mock_browser.mjs       ← SmartEditor ONE 실측 구조를 흉내 낸 mock Playwright
│  └─ mock_test.mjs          ← 브라우저 없는 모의 테스트 A~O
├─ BENCHMARK-TOP3.md         ← 상위 3곳 벤치마킹 + 게시판·포맷 반영표
└─ README.md
```

큐 글 하나의 형식:

```json
{
  "id": "msj-d1-1900", "day": 1, "slotDate": "2026-12-23", "slotTime": "19:00",
  "board": "배당·주식·세금 정리", "format": "세무 Q&A", "benchmarkFrom": "아프니까 사장이다 · 월재연",
  "disclosure": false,
  "title": "[Q&A] 해외주식 양도세 250만 원 공제, 연말 결제일 전에 확인할 5가지",
  "body": "...", "sourceSummary": "국세청 해외주식 양도소득세 안내 · ... (2026.12.22 기준)"
}
```

`disclosure: true` 인 글은 본문 첫 줄이 **본인 제작·판매 고지**(`이 글에는 직접 제작·판매 중인 ...`)로 시작해야 합니다.

---

## 3. 매일 자동 발행 구조 (`NaverCafeDailySeed`)

- **트리거**: 매일 `19:00`, `20:00`, `21:00`, `22:00` (KST) — 4개.
- **실행 내용**: `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\naver-cafe-daily\run_cafe_daily.ps1"` → `node cafe_daily_publish.mjs --cafe all`.
- **순서**: `moneysidejobnote` → `savejeongins` (둘 다 `savejeong` 계정 · `C:\savejeong-profile`, 카페 하나가 실패해도 다음 카페는 계속 진행). 같은 프로필을 연달아 쓰므로 앞 카페의 Chrome 이 닫혀 프로필이 풀릴 때까지 기다렸다가(최대 12초) 다음 카페를 엽니다.
- **1회 실행 = 카페당 1편**: `slotDate + slotTime`(KST)이 지난 **가장 빠른 미발행 글 1편**만 게시합니다. 그래서 한 타임슬롯에 두 편이 나가지 않고, 하루 최대 4편입니다.
- **밀린 슬롯 catch-up**: PC가 꺼져 있어 슬롯을 놓쳤다면, 다음 실행에서 **밀린 글 중 가장 이른 1편**부터 따라잡습니다(1회 1편 제한은 그대로).
- **최소 간격**: 직전 발행(`lastPostedAt`) 후 `--min-gap`(기본 50분) 안에는 게시하지 않고 `[GAP_WAIT]` 로 끝납니다.
- **브라우저는 발행할 글이 있을 때만** 띄웁니다. `[WAIT]`·`[GAP_WAIT]`·`[QUEUE_EMPTY]`·`[NEEDS_CHECK]` 는 브라우저를 열지 않고 `exit 0`.

| 로그/요약 | 뜻 | 종료 코드 |
|---|---|---|
| `[SLOT …]` → `POSTED` | 1편 게시 성공 (`state.posts[id].status = posted`) | 0 |
| `[WAIT]` | 아직 슬롯 전. 다음 슬롯 시각(`다음 슬롯: 2026-12-24 19:00`) 안내 | 0 |
| `[GAP_WAIT]` | 직전 발행 후 최소 간격(50분) 미달 → 이번 실행 건너뜀 | 0 |
| `[QUEUE_EMPTY]` | 큐의 글을 모두 발행. 큐 끝에 새 글을 이어 붙이면(4편/일, 마지막 날만 19시부터 짧게 가능) 이어서 발행 | 0 |
| `[NOT_OPENED]` | 카페 미개설(또는 비공개). 크래시하지 않고 안내 후 종료 | 0 |
| `[NEEDS_CHECK]` | `unverified`/`publishing` 글 존재(결과 미확인) — 자동 재시도 안 함 | 0 |
| `BOARD_FALLBACK` | 게시판 이름이 아직 없어 기본 게시판(자유게시판 등)에 올림 | 0 |
| `[SKIP_MANAGER_ONLY]` | 공지·운영진 전용 게시판 글이 지금 계정에 안 열리면(권한 없음) 다른 게시판으로 옮기지 않고 `skipped_permission` 으로 건너뛰고, 같은 실행에서 다음 일반 글을 게시 | 0 |
| `CAPTCHA` / `PROFILE_BUSY` / `LOCKED` / `LOGIN_REQUIRED` / `UNVERIFIED` | 아래 종료 코드표 | 6 / 4 / 4 / 2 / 8 |

### 종료 코드

`0` OK(발행·대기·큐소진·미개설 포함) · `1` 일반 오류(인자·데이터) · `2` 로그인 필요 · `4` 브라우저 실패·`PROFILE_BUSY`·`LOCKED`(run.lock) · `6` 캡차/수동 확인 · `7` 에디터/UI 셀렉터 실패 · `8` 게시 결과 미확인

### 멱등성·중복 방지

- 게시 전 `attempting` → **등록 버튼 클릭 직전 `publishing` 선기록** → 결과 확인 후 `posted`(+글 주소).
- `publishing`·`unverified` 글은 자동으로 다시 시도하지 않습니다(중복 게시 방지). 카페에서 직접 확인한 뒤, 정말 안 올라갔을 때만 `--retry-unverified`.
- `run.lock` 으로 동시 실행을 막습니다(15분 지난 잠금은 무시).
- 실패 시 `logs\err_*.png`(스크린샷) + `logs\diag_*.json`(URL·버튼·텍스트 샘플) 저장.

---

## 4. 옵션

| 명령 | 설명 |
|---|---|
| `node cafe_daily_publish.mjs --cafe all` | 지금 시각 기준 **카페당 1편** (moneysidejobnote → savejeongins, 둘 다 savejeong 계정) |
| `node cafe_daily_publish.mjs --cafe moneysidejobnote` / `savejeongins` | 한 카페만 (예전 이름 `myungli` → moneysidejobnote, `savejeong` → savejeongins 도 계속 인식) |
| `--now "2026-12-23 19:05"` | 시각 지정(테스트·점검용, KST). 미지정 시 현재 시각 |
| `--plan` | 상태·다음 할 일 출력 (브라우저 안 띄움) |
| `--selftest` | 양쪽 큐 구성(편수·슬롯·게시판·금지어·출처·본문) 검증 규칙 자체 검사 |
| `--retry-unverified` | `unverified`/`publishing` 글 수동 재시도 |
| `--retry-skipped` | `skipped_permission`(공지·운영진 전용 게시판 권한 없음) 글 수동 재시도 — 위임 수락·부매니저 지정 뒤 |
| `--min-gap 50` | 최소 발행 간격(분, 기본 50) |

PowerShell 래퍼: `powershell -ExecutionPolicy Bypass -File C:\naver-cafe-daily\run_cafe_daily.ps1 [-Plan] [-SelfTest] [-Cafe all|moneysidejobnote|savejeongins|myungli|savejeong] [-Now "2026-12-24 19:00"] [-RetryUnverified] [-RetrySkipped]`

작업 해제: `Unregister-ScheduledTask -TaskName NaverCafeDailySeed -Confirm:$false`

---

## 5. 글쓰기 구현 메모 (실측 반영)

2026-12-23 실제 `savejeongins` 글쓰기 화면 진단(`diag_body_savejeongins_notice_...json`)에서 확인한 구조를 그대로 씁니다.

1. **top frame 1개(iframe 아님)** — `https://cafe.naver.com/ca-fe/cafes/{cafeId}/menus/{menuId}/articles/write`
2. **제목**: `textarea[placeholder*="제목"]` (실측 placeholder `제목을 입력해주세요`)
3. **본문(SmartEditor ONE, 2026-12-23 두 번째 실측 `diag_editor_savejeongins_notice_20261223-154840.json`)**: 오직 **`.se-component.se-text .se-text-paragraph`** 만 타깃 — 카페 SE ONE에는 `.se-main-container` 가 없습니다.
   - 빈 본문의 `.se-placeholder`("내용을 입력해주세요")는 **읽지 않고**(`.se-placeholder` 가 붙은 문단만 빈 문단으로 처리), 클릭 대상으로만 사용.
   - 화면 밖 `div[contenteditable="true"]`(rect x = -9999) 함정은 `isUsableOnScreen`(visible + boundingBox x ≥ -1000·w>0·h>0)으로 제외. GNB·툴바 상위 컨테이너(~450자)나 **범용 `[contenteditable='true']` 를 본문으로 잡지 않습니다**.
   - 입력 전 **클릭 → 포커스 확인**: 문단을 클릭하면 1px `about:blank` iframe 의 `body[contenteditable="true"]` 로 포커스가 들어가며, `isEditorFocusOk` 가 `inEditor` 또는 `IFRAME` 의 contentDocument body/activeElement 가 contenteditable 임을 확인합니다(제목 textarea·오프스크린은 본문 포커스가 아님) → 붙여넣기 → `insertText` → 줄 단위 타이핑 폴백.
   - **제목 보호**: 본문 비우기(`Control+A` → `Backspace`)는 본문 포커스가 확인되고 직전에 한 번 더 확인된 상태에서만 누름. 못 비우면 `clear-failed` 로 중단. 입력 뒤 제목 `inputValue` 재확인.
   - **게시판 선택 확인**: 글쓰기 화면 게시판 버튼(`aria-label="<게시판>선택됨"`)이 목표 게시판과 다르면 버튼을 한 번 클릭 → 목록(`role=option` 우선)에서 목표 게시판 클릭 → 재확인. 없으면 현재 게시판으로 `BOARD_FALLBACK(글쓰기 화면)` 안전 등록.
4. **본문 검증**(2026-12-23 실측: SmartEditor ONE 이 `len=1361/1339`(+1.6%) 로 저장해 엄격 비교가 오탐 `code=7` 을 냄):
   - `\r\n`→`\n`, `\u200B`·`\u200C`·`\u200D`·`\uFEFF` 제거, `\u00A0`→공백, 연속 공백/개행 정리 후 비교
   - 공백 제외 길이 **비율 92%~108% 허용** + **앞 28자·뒤 20자 핵심 문구 포함** 확인
5. 게시 전후 캡차 문구 감지 시 즉시 중단(`exit 6`). 실명인증/권한 안내 시 `exit 7` + 진단 저장.

---

## 6. 콘텐츠 안전 기준

- **savejeongins (금소법 제22조 안전선)**: 22편 제목·본문에서 보험회사명, `상담`·`추천`·`무료 점검`·`견적`·`전화`·`카톡`·`오픈채팅`·`이메일`·`연락처`·`쪽지`·`링크`·`설계사`·`무조건`·`100%`·`보장됩니다` **0건**(NFC·공백 제거 정규화 검사 포함). 전화번호 패턴 0건. 모든 글 끝에 `이 글은 일반 정보이며 개별 계약·약관에 따라 다릅니다.`
- **moneysidejobnote (공정위 표시광고 심사지침 예규 제499호)**: 본인 제작·판매 상품(크몽·검로드·리틀리)을 언급한 글(2편)은 **첫 줄에 고지**. `#내돈내산`·`무조건`·`확정 수익`·`100% 보장`·`절세 보장` 0건.
- 모든 글: `✔` 0건, `■` 없음, 마지막에 `이 글의 기준과 출처 (YYYY.MM.DD 기준)` + 핵심 기관·법령 2줄(총 3줄, URL 없음, 170자 이하).
- 본문 공백 제외 600~2,600자. 기존 런칭팩 씨앗 글 3편과 제목·문장이 겹치지 않게 새로 작성(요약·체크리스트·Q&A·핵심 정리형).
- 숫자·기한은 2026-12-23까지 팩트체크된 것만 사용(국세청, 국가법령정보센터, 금융위원회, 금융감독원, 금융정보분석원, 생명보험협회 공시, 보험업감독업무시행세칙 표준약관).

---

## 7. 다음 큐(4일차 이후) 추가하는 방법 — 3줄

1. `data/moneysidejobnote-queue.json`(또는 `savejeongins-queue.json`)의 `posts` 배열 끝에 4일차부터 새 글을 이어 붙입니다 — `id`(고유) · `slotDate`("2026-12-26"…) · `slotTime`(19:00/20:00/21:00/22:00) · `board`(런칭팩 게시판명 그대로) · `format` · `title` · `body` · `sourceSummary`.
2. `body` 끝에 `이 글의 기준과 출처 (YYYY.MM.DD 기준)` + `·` 2줄을 넣고, `savejeongins` 는 금소법 금지어 0건·`이 글은 일반 정보이며` 1줄을, `moneysidejobnote` 는 상품 언급 시 첫 줄 고지 + `disclosure: true` 를 확인합니다.
3. PC에서 `node C:\naver-cafe-daily\cafe_daily_publish.mjs --selftest` → `--plan` 이 통과하면 끝 — 새 작업 등록 없이 `NaverCafeDailySeed` 가 19~22시에 이어서 발행합니다(12편 이상, 하루 4편(19/20/21/22시) 단위로 이어 붙이고 마지막 날만 19시부터 남은 편만큼 짧아도 되는 큐). 유튜브 자료화 10편처럼 `youtubeUrl` 같은 부가 메타는 글 필드 밖(별도 키)에 둡니다 — 본문·sourceSummary 에는 URL 금지.

---

## 8. 검증 결과

- `node --check cafe_daily_publish.mjs · tools/mock_browser.mjs · tools/mock_test.mjs` 통과
- `node cafe_daily_publish.mjs --selftest` → `SELFTEST OK: cafes=2 account=savejeong profile=C:\savejeong-profile posts=34 (12+22) slots=4/day x 6days banned(savejeong)=0 sourceBlocks=2~3lines bodyVerify=92~108%`
- `node tools/mock_test.mjs` → `MOCK TEST OK (A~U 전체 통과)` (167 PASS)
  - A. `--selftest`/`--plan`
  - B. 슬롯 게이팅(15:00 WAIT → 19/20/21/22시 각 1편 → 재실행 0편 → Day2·Day3 → 12편 소진 → `[QUEUE_EMPTY]`) + `publishing` 선기록
  - C. `--cafe all` → moneysidejobnote → savejeongins 순차 2편 (둘 다 savejeong 프로필)
  - D. 카페 미개설 → `[NOT_OPENED]` exit 0 (게시·시도 0)
  - E. 캡차 → exit 6 + `failed(CAPTCHA)` + `err_*.png`/`diag_*.json`
  - F. 게시판 없음 → `BOARD_FALLBACK`
  - G. 밀린 슬롯 catch-up 우선순위 + 15분 뒤 `[GAP_WAIT]` + 60분 뒤 다음 편
  - H. SmartEditor ONE 노이즈(`\r\n`·`\u00A0`·`\u200B`·`\uFEFF`, +1.2%) → 정규화 비율 1로 통과
  - I. savejeong 첫 슬롯 1편 · J. 잘못된 `--now` → exit 1
  - K. 2026-12-23 두 번째 실측 DOM(`.se-main-container` 없음·rect[-9999] 함정·1px about:blank iframe 포커스) — 문단 클릭으로 포커스 후 `Control+V`(focus=body), 게시판 버튼 일치, 빈 본문에서는 `Control+A` 안 누름
  - L. 본문 확인 실패 → exit 7 + `diag.editableInfo`(IFRAME activeElement·offscreen 함정)·`bodySelector=.se-component.se-text .se-text-paragraph`·`bodyKind=se-one`
  - M. 이전 본문 남음 → `Control+A`·`Backspace` 는 본문 포커스에서만, 제목 유지
  - N. 게시판 버튼이 `자유게시판선택됨` → 목록에서 목표 게시판 클릭
  - O. 게시판 목록에 목표 게시판 없음 → 자유게시판으로 `BOARD_FALLBACK(글쓰기 화면)` 안전 등록
  - P. 2026-12-23 16:23 진단 재현 — SE ONE 본문 래퍼 `data-a11y-title="본문"` + 제목 영역(`data-a11y-title="제목"`) 문단 decoy → 제목 문단은 건너뛰고 본문 문단으로 1편 게시(제목 보호 유지)
  - Q. **savejeong 계정 통합** — `--cafe all` 이 두 카페 모두 `savejeong` 프로필로 순차 실행(myungli 프로필 0건, state 두 카페 `account=savejeong`)
  - R. 공지(운영진 전용) 게시판 글쓰기 화면이 권한 없음으로 막히면 → `[SKIP_MANAGER_ONLY]` 로 건너뛰고 같은 실행에서 다음 일반 글 1편 게시
  - S. 공지 게시판이 메뉴에 안 보여도 기본 게시판으로 옮기지 않고 건너뜀 · 일반 게시판이 없으면 기존처럼 `BOARD_FALLBACK`
  - T. 건너뛴 글은 `--retry-skipped` 로만 다시 시도
  - U. **유튜브 자료화 10편 편입** — savejeongins Day4~6(12-26~12-28) 이어서 발행: 첫 새 글 `sji-yt-10` 국가건강검진(12-26 19:00), 4편/일 슬롯 순서, 마지막 날 19/20시 2편(22편), 저축성보험 롱폼(01)·쇼츠(08) 다른 날, 새 10편 본문 URL 0건, 소진 뒤 `[QUEUE_EMPTY]`

- 2026-12-23 16:23 진단(`diag_editor_savejeongins_notice_20261223-162312.json` — `hasBody:false, bodySelector:null`) 반영: 제목 제외 셀렉터의 **값 없는 `[data-a11y-title]` → `[data-a11y-title='제목']`**(`SMART_ONE_TITLE_EXCLUDE` + `readSmartOneBody`·`getFocusInfo` 의 `TITLE`, 3곳). SE ONE 은 모든 컴포넌트 래퍼에 `data-a11y-title`(본문=`본문` 등)을 붙여서, 예전에는 본문 문단까지 "제목 영역"으로 걸러져 `findSmartOneBody` 가 null → 40초 타임아웃이 났다. mock 에 `data-a11y-title="본문"` 부모 체인 + `el.closest` 실제 판정 + 회귀 P(제목 decoy) 추가, selftest 가드 추가. 수정 전 코드에서는 mock 이 실제와 같은 `code=7 제목=OK, 본문=없음` 로 실패했고, 수정 후 A~P 전부 통과.

> 실제 네이버 대상 실행은 이 환경에서 하지 않았습니다(PC 전용). 설치 후 첫 실행은 열린 Chrome 창에서 로그인 세션만 확인하면 됩니다.
