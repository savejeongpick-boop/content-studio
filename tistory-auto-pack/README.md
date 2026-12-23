# tistory-auto-pack — 티스토리(`dodoapple0331.tistory.com`) 자동 발행기

`savejeong-auto-pack`·`myungli-auto-pack`(네이버)과 같은 구조의 **티스토리 전용 독립 Playwright 자동 발행 팩**입니다.
전용 Chrome 프로필(`C:\tistory-profile`)·전용 설치 폴더(`C:\tistory-publisher`)를 쓰며, 네이버 발행기(`savejeong`·`myungli`)·클립(`ego-browser`)과 100% 분리되어 있습니다.

## 설치 (원영님 PC · 관리자 PowerShell · 복붙 1줄)

```powershell
$f="$env:TEMP\setup_tistory.ps1"; iwr "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/tistory-auto-pack/setup_tistory.ps1" -UseBasicParsing -OutFile $f; powershell -NoProfile -ExecutionPolicy Bypass -File $f
```

이 1줄이 한 번에 하는 일:

1. `C:\tistory-publisher`(스크립트·큐·포스트·상태·로그) 와 `C:\tistory-profile`(티스토리 전용 Chrome 프로필) 생성 — 기존 프로필·`state.json`·`session-cookies.json`은 절대 지우지 않음
2. `playwright-core` 설치 (없을 때만)
3. `node --check` · `--selftest` · `--plan` 검증
4. `TistoryAutoPublish` 작업 스케줄러 등록 — **매일 09:30 · 14:30 2트리거** (5시간 간격, 4.5h 최소 간격·4h 하드 갭·하루 2편 가드는 발행기 자체가 강제). `SavejeongBlogAuto`·`MyungliAutoPublish`·`MyungliShoppingAuto`·`NaverClipAutoUpload`는 읽기만 하고 절대 수정하지 않음
5. **지금 로그인 확인** (`-CheckLogin`) — 세션이 없으면 눈에 보이는 Chrome 창에 티스토리(카카오) 로그인 화면을 열어 최대 180초 대기. 로그인하면 세션 쿠키(`TSSESSION` 포함)를 `C:\tistory-publisher\session-cookies.json`에 저장해 다음 실행부터 자동 재사용
6. **dry-run DOM 점검** (`-DryRun`, 발행 안 함) → **예약 확인 실행** (지금 시각이 `publishAfter`를 지난 슬롯 1편만 발행, 아직 시각 전이면 안전하게 SKIP)

> 첫 실행 요약: **카카오 로그인 창 1회** → 이후 `TistoryAutoPublish`가 **매일 09:30 · 14:30** 자동 발행.

## 폴더/파일

| 파일 | 설명 |
|---|---|
| `publish_tistory.mjs` | 티스토리 전용 발행기 (`--login`, `--check-login`, `--publish-now`, `--dry-run [--rehearse]`, `--selftest`, `--plan`, `--post <id>`) |
| `run_tistory.ps1` | PowerShell 래퍼 (로그 `logs\tistory_run.log`, 다른 자동 작업 실행 중이면 최대 120초 대기 후 안전 SKIP, 프로필 락 사전 점검 → `PROFILE_BUSY` exit 4 + 스크린샷) |
| `setup_tistory.ps1` | 원클릭 설치기 (위 1줄이 내려받아 실행) |
| `queue.json` | 티스토리 발행 큐 (오늘 2편: `a1-20261224-npay-cake` 09:30, `b1-20261224-stock-deemed-dividend` 14:30; `minGapHours 4.5`, `minGapHardMinHours 4`, `dailyLimit 2`) |
| `posts/a1-20261224-npay-cake/post.json` | A1 원고 — Npay 연말 케이크 5곳 결제 조건 (HTML 변환본, 표 1·FAQ 3·기준과 출처) |
| `posts/b1-20261224-stock-deemed-dividend/post.json` | B1 원고 — 2027 주식매수청구권 의제배당 (HTML 변환본, 표 1·FAQ 3·번호목록·기준과 출처) |
| `tools/md2tistory.mjs` | 마크다운 원고 → 티스토리 HTML(post.json) 변환기 (표 `|` → `<table>`, `##` → `<h2>`, FAQ·기준과 출처 점검) |
| `tools/selftest_mock.mjs` + `tools/mock_site.mjs` | 개발용 모의 티스토리 서버 + headless Chromium E2E 테스트 (실제 티스토리에는 접속하지 않음) |

## 원고 → 큐 변환 (새 글 추가)

```powershell
cd C:\tistory-publisher
node <pack>\tools\md2tistory.mjs <원고.md> --out posts\<id>\post.json --id <id> --category "짠테크·가계부" --tags "태그1,태그2,..."
```

- 마크다운 파이프 표는 `| --- |` 분리행이 있는 표만 `<table><thead>…<td><strong>…</strong></td>…</thead><tbody>…</tbody></table>`로 변환합니다.
- `<th>`·`<caption>`은 티스토리 붙여넣기에서 지워지는 경우가 있어 쓰지 않습니다(`<td><strong>` 통일).
- `queue.json` 에 `id`·`title`·`category`·`tags`·`publishAfter`·`dir`·`postFile`·`expected` 를 추가하면 됩니다.

## 티스토리 에디터 자동화 흐름

- 대상: `https://dodoapple0331.tistory.com/manage/newpost` (실패 시 fallback `https://www.tistory.com/manage/newpost`)
- 제목: `#post-title-inp` 에 입력 후 **입력값 길이 검증**
- 본문 (3단 폴백):
  1. **HTML 모드** — `#editor-mode-layer-btn-open` → `HTML`(`#editor-mode-html-tistory`) → CodeMirror `.CodeMirror.cm-s-tistory-html` 에 `replaceRange(html, 0, undefined, '+input')` 주입 (티스토리는 `setValue`만 하면 저장 상태(React)가 갱신되지 않는 함정이 있어 `+input` origin 사용) → 기본모드로 복귀해 TinyMCE 본문(`iframe#editor-tistory_ifr > body#tinymce`)에서 글자 수·표 개수 검증
  2. **기본모드 TinyMCE 클립보드 붙여넣기** — `body#tinymce` 에 HTML 클립보드(`text/html`) Ctrl+V (2026-12-18/19 실제 티스토리 발행에서 검증된 경로)
  3. **기본모드 TinyMCE 직접 주입** — `body#tinymce.innerHTML`
- 카테고리: `#category-btn` → `#category-list` 항목(또는 네이티브 `<select>`) → 요청값이 없으면 `categoryFallbacks` 순서(`짠테크·가계부 → 생활비·고지서 → 세금·연말정산 → 보험 → 직장인 제도`)로 대체, 그래도 없으면 기본 카테고리 유지(멈추지 않음)
- 태그: `#tagText` 에 하나씩 Enter, **최대 10개**(티스토리 입력칸이 10개에서 닫힘)
- 발행: 제목·본문 길이(공백 제외 90% 이상)·표 개수 재검증 → `#publish-layer-btn`(완료) → 발행 설정 창에서 **`#open20`(공개)를 직접 선택하고 체크 상태 확인** → `#publish-btn`(공개 발행) → **RSS(`https://dodoapple0331.tistory.com/rss`)에서 제목이 잡힐 때까지 확인**
- 대화상자: "저장된 글/이어서 작성" confirm 은 **취소**(새 글), "모드 변경" confirm 은 **수락** — `page.on('dialog')` 핸들러로 처리
- `--dry-run` / `-DryRun` 은 절대 완료·발행을 클릭하지 않음 (`--dry-run --rehearse` 도 제목·본문 입력까지만)
- 기존 글 삭제·수정 없음 (새 글 작성만)
- 실패 시 `logs\diag-*.json` + `logs\error-*.png`(+ dry-run 은 `logs\dom-*\probe.json`, `top.html`, `screen.png`) 저장

## 로그인·세션

- 티스토리 `TSSESSION` 은 **세션 쿠키**라서 브라우저를 닫으면 사라집니다. 그래서 로그인 직후(그리고 매 발행 후) `context.cookies()` 전체를 `C:\tistory-publisher\session-cookies.json`(로컬 파일, 외부 전송 없음)에 저장하고, 다음 실행 때 `context.addCookies()`로 복원합니다.
- 로그인이 풀렸으면 발행 중에도 눈에 보이는 Chrome 창을 열고 최대 180초 기다립니다(카카오 2단계 인증은 자동화하지 않음 — 직접 로그인).
- 쿠키 존재만으로 판단하지 않고 `https://dodoapple0331.tistory.com/manage/` 접근으로 실제 로그인 여부를 확인합니다(만료 쿠키 오탐 방지).

## 안전장치

- **프로필 분리**: `C:\tistory-profile` 만 사용. `C:\savejeong-profile`, `C:\myungli-profile`, `C:\naver-publisher`와 완전 별개.
- **실행 시각**: `TistoryAutoPublish` 매일 **09:30 · 14:30**. 래퍼는 `NaverClipAutoUpload`·`SavejeongBlogAuto`·`MyungliAutoPublish`·`MyungliShoppingAuto`가 `Running`이면 최대 120초 대기 후 그래도 실행 중이면 exit 0으로 안전 종료.
- **PROFILE_BUSY**: Windows에서 `C:\tistory-profile`을 쥔 chrome.exe command line 사전 점검 + Playwright `ProcessSingleton` 오류 감지 → exit 4 + `logs\profile_busy-*.png` 스크린샷.
- **간격·중복 방지**: `state.json` 발행 이력 + `minGapHours 4.5`(하한 4h) + 하루 2편(`dailyLimit: 2`) 가드. `--publish-now`도 오늘 2편을 이미 발행했으면 SKIP.
- **발행 직전 잠금**: `logs\pending-publish.json` 을 쓰고 발행 확인 후 삭제. 이전 실행이 도중에 끝났으면 RSS로 결과를 확인해 복구(`rss-recovery`)하고, 확인 안 되면 중복 발행을 막기 위해 멈춤(exit 5).
- **품질 가드**: 원문 마크다운 표(`| --- |`)·`#` 잔존, `<th>`/`<caption>`, 금지어(`무조건`, `100%`), FAQ·`이 글의 기준과 출처` 누락, 공백 제외 2,000자 미달, 표 없음 → 발행하지 않음.
- **자동 발행은 새 글만**: 기존 글 열람·수정·삭제 코드 없음.

## 종료 코드

`0` 정상(발행/SKIP/dry-run/selftest/login OK) · `1` 일반 오류 · `2` 로그인 필요(180초 초과) · `3` 다른 블로그 계정 로그인 · `4` 브라우저 실패/PROFILE_BUSY · `5` 발행 결과 미확인(중복 방지 잠금) · `6` CAPTCHA

## 수동 명령 (C:\tistory-publisher)

```powershell
powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -CheckLogin
powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -DryRun
powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -DryRun -Rehearse
powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -Plan
powershell -ExecutionPolicy Bypass -File C:\tistory-publisher\run_tistory.ps1 -PublishNow
```

## 문제 해결

| 증상 | 대응 |
|---|---|
| `PROFILE_BUSY` (exit 4) | 열려 있는 티스토리용 Chrome 창(`C:\tistory-profile`)을 모두 닫고 다시 실행 |
| `LOGIN_REQUIRED` (exit 2) | `run_tistory.ps1 -CheckLogin` 실행 → 열린 Chrome 창에서 카카오 로그인(180초) |
| `DRY-RUN FAILED` | `C:\tistory-publisher\logs\dom-*\probe.json`·`screen.png` 확인 (에디터 UI가 바뀌면 셀렉터 보정) |
| `MANUAL_CHECK` (exit 5) | `C:\tistory-publisher\logs\pending-publish.json` 확인 → 티스토리 관리 화면에서 글 게시 여부를 본 뒤, 게시됐으면 `state.json`에 기록하거나 pending 파일 삭제 |
