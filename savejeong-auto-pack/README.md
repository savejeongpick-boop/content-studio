# savejeong-auto-pack — savejeong 네이버 블로그 자동 발행기

`myungli-auto-pack/publish_myungli.mjs`(`df2e931`, 실사용 검증)의 매거진 HTML 서식·SmartEditor ONE 선택자·이미지 업로드·발행 패널 흐름을 그대로 재사용해 **savejeong 블로그 전용**으로 분리한 자동 발행기입니다.

## 설치 (원영님 PC · 관리자 PowerShell · 복붙 1줄)

```powershell
$f="$env:TEMP\setup_savejeong.ps1"; iwr "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/savejeong-auto-pack/setup_savejeong.ps1" -UseBasicParsing -OutFile $f; powershell -NoProfile -ExecutionPolicy Bypass -File $f
```

이 1줄이 한 번에 하는 일:

1. `C:\savejeong-publisher` (스크립트·큐·포스트·이미지·상태·로그) 와 `C:\savejeong-profile` (savejeong 전용 Chrome 프로필) 생성 — 기존 프로필·`state.json`은 절대 지우지 않음
2. `playwright-core` 설치 (없을 때만)
3. `node --check` · `--selftest` · `--plan` 검증
4. `SavejeongBlogAuto` 작업 스케줄러 등록 — **매일 09:00 1트리거** (`NaverClipAutoUpload`·`MyungliAutoPublish`·`MyungliShoppingAuto`는 읽기만 하고 절대 수정하지 않음)
5. **지금 로그인 확인** (`-CheckLogin`) — 풀렸으면 눈에 보이는 Chrome 창에 네이버 로그인/QR 화면을 열어 최대 180초 대기, 로그인 확인되면 프로필에 저장하고 계속 진행
6. **오늘 첫 대기 글 1편 즉시 발행** (`-PublishNow`) — 오늘 이미 발행했으면 `state.json` 중복 방지 가드로 안전하게 SKIP

## 폴더/파일

| 파일 | 설명 |
|---|---|
| `publish_savejeong.mjs` | savejeong 전용 발행기 (`--login`, `--check-login`, `--publish-now`, `--dry-run [--rehearse]`, `--selftest`, `--plan`, `--post <id>`) |
| `run_savejeong.ps1` | PowerShell 래퍼 (로그 `logs\savejeong_run.log`, 클립 작업 실행 중이면 최대 120초 대기 후 안전 SKIP, 프로필 락 사전 점검 → `PROFILE_BUSY` exit 4 + 스크린샷) |
| `setup_savejeong.ps1` | 원클릭 설치기 (위 1줄이 내려받아 실행) |
| `queue.json` | savejeong 발행 큐 — `a1-20261222-burgerking` · `a1-20261223-xmas-mart` · `a1-20261224-npay-cake`(정보글) · `travel-20270111-fukuoka`(12-24 17:30) · `travel-20270121-tsushima`(12-24 20:30) · `travel-20270131-taiwan`(12-25 09:00)(여행 커넥트) · `defaults` minGapHours 3 / hard 3h / dailyLimit 3 (여행 커넥트 3편 minGapHours 3, 기존 정보글 6h), 카테고리 폴백 |
| `tools/mock_human_test.mjs` | 사람형 입력 모드 모의 E2E 테스트 (모의 SmartEditor ONE + HUMAN_TYPING=1/0 비교, 3시간 간격 타이밍 검증) |
| `posts/a1-20261222-burgerking/` | A1 원고 `post.json` + 카드 이미지 `NV_01.png`~`NV_04.png` |
| `posts/a1-20261224-npay-cake/` | Npay 연말 케이크 5곳 (정보글 · 2026-12-24 09:00 슬롯) |
| `posts/travel-2027*/` | 여행 커넥트 3편 (`kind: travel-connect` · 후쿠오카 12-25 · 대마도 12-26 · 대만 12-27 09:00 슬롯) |

## 안전장치

- **프로필 분리**: `C:\savejeong-profile` 만 사용. `C:\myungli-profile`, `C:\naver-publisher`(클립 `ego-browser`)와 100% 별개.
- **실행 시각**: `SavejeongBlogAuto` 매일 **09:00** (클립 `09:00`과 같은 시각이지만 전용 프로필 `C:\savejeong-profile`로 완전 분리). 래퍼는 `NaverClipAutoUpload`가 `Running`이면 최대 120초 대기 후 그래도 실행 중이면 exit 0으로 안전 종료.
- **PROFILE_BUSY**: Windows에서 `C:\savejeong-profile`을 쥔 chrome.exe command line 사전 점검 + Playwright `ProcessSingleton` 오류 감지 → exit 4 + `logs\profile_busy-*.png` 스크린샷.
- **로그인 풀림**: exit 2로 튕기지 않고 headed 로그인 창을 열어 최대 180초 대기, 실패 시 `logs\login-timeout-*.png` 저장 후 exit 2.
- **중복 방지**: `state.json` 발행 이력 + 하루 3편(`dailyLimit: 3`, 2026-12-24 여행 커넥트 2편 추가 발행용) 가드 — `--publish-now`도 오늘 한도면 SKIP. 간격 하한 `minGapHardMinHours: 3`(여행 커넥트 3편 `minGapHours: 3`, 기존 정보글 6h).
- **사람형 입력 모드(기본 ON)**: 제목·태그는 1자씩 `insertText` + 50~130ms 랜덤 지연(띄어쓰기 80~180ms, ~10% 200~350ms 생각 멈춤, 값 정확 일치 검증·불일치 시 폴백), 본문은 4블록/~420자 청크로 나눠 붙여넣고 청크 사이 0.8~2.2s 휴지 + 미세 스크롤, 이미지 사이 1.5~3.0s, 최종 발행 버튼 클릭 전 2.0~4.0s 검토 대기. `HUMAN_TYPING=0` 이면 기존 즉시 입력 경로, `HUMAN_TYPING_SCALE` 로 대기 배율 조정. `--dry-run` 로그에 `[HUMAN] enabled=true ...` 한 줄을 남긴다.
- **순수 정보글**: `내돈내산`·대가성/광고 문구·`shopping-` 글은 `loadPost`에서 차단 (애드포스트 보류 상태라 광고 문구 미사용).
- **여행 커넥트 글(`kind: travel-connect`)**: 예외적으로 허용되는 유일한 대가성 글. `loadPost`가 (1) **첫 블록 = 네이버 여행 커넥트 공식 고지**(`notice`, 앰버 박스: "이 포스팅은 네이버 여행 커넥트 활동의 일환으로, 예약 발생 시 수수료를 제공받습니다.")만 그 문구 그대로 허용, (2) 큐의 발급 링크(`affiliateUrl`, `https://naver.me/...`)가 본문에 변형 없이 **클릭 링크(`<a href>`)** 로 1개만 있어야 함, (3) `직접 다녀온 후기는 아닙니다` 문구 필수·직접 방문 후기 표현(`다녀왔`·`먹어보니` 등) 금지, (4) `내돈내산`·그 밖의 대가성 문구는 여전히 차단합니다.
- **기준과 출처 서식**: 모든 글에서 `■ 이 글의 기준과 출처` 블록은 `blockquote`(se-quotation)가 아니라 **차분한 회색 `<p>`**(상단 구분선 #e5e7eb · #6b7280 · 13px · 헤더 `<strong style="color:#4b5563;">` · 렌더링 시 `■` 제거)로만 렌더링됩니다. `--selftest`가 blockquote 0개·스타일 일치를 검사합니다.
- **홈판 길이**: `--selftest`가 공백 제외 1,000~1,300자(고지·출처 블록 포함)를 검사합니다.
- **카테고리 폴백**: 요청 카테고리(`짠테크·가계부`)가 블로그에 없으면 `defaults.categoryFallbacks`(`생활비·고지서 → 일상·생각 → 보험 → 짠테크·가계부`) 순서로 대체, 그래도 없으면 에디터 기본 카테고리 유지(멈추지 않음).

## 종료 코드

`0` 정상(발행/SKIP/dry-run/selftest/login OK) · `1` 일반 오류 · `2` 로그인 필요(180초 초과) · `3` 다른 계정 로그인 · `4` 브라우저 실패/PROFILE_BUSY · `5` 발행 결과 미확인(중복 방지 잠금) · `6` CAPTCHA
