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
6. **오늘 A1(버거킹) 1편 즉시 발행** (`-PublishNow`) — 오늘 이미 발행했으면 `state.json` 중복 방지 가드로 안전하게 SKIP

## 폴더/파일

| 파일 | 설명 |
|---|---|
| `publish_savejeong.mjs` | savejeong 전용 발행기 (`--login`, `--check-login`, `--publish-now`, `--dry-run [--rehearse]`, `--selftest`, `--plan`, `--post <id>`) |
| `run_savejeong.ps1` | PowerShell 래퍼 (로그 `logs\savejeong_run.log`, 클립 작업 실행 중이면 최대 120초 대기 후 안전 SKIP, 프로필 락 사전 점검 → `PROFILE_BUSY` exit 4 + 스크린샷) |
| `setup_savejeong.ps1` | 원클릭 설치기 (위 1줄이 내려받아 실행) |
| `queue.json` | savejeong 발행 큐 (첫 항목 `a1-20261222-burgerking`, 매일 1편 `dailyLimit`, 하드 갭 6h, 카테고리 폴백) |
| `posts/a1-20261222-burgerking/` | A1 원고 `post.json` + 카드 이미지 `NV_01.png`~`NV_04.png` |

## 안전장치

- **프로필 분리**: `C:\savejeong-profile` 만 사용. `C:\myungli-profile`, `C:\naver-publisher`(클립 `ego-browser`)와 100% 별개.
- **실행 시각**: `SavejeongBlogAuto` 매일 **09:00** (클립 `09:00`과 같은 시각이지만 전용 프로필 `C:\savejeong-profile`로 완전 분리). 래퍼는 `NaverClipAutoUpload`가 `Running`이면 최대 120초 대기 후 그래도 실행 중이면 exit 0으로 안전 종료.
- **PROFILE_BUSY**: Windows에서 `C:\savejeong-profile`을 쥔 chrome.exe command line 사전 점검 + Playwright `ProcessSingleton` 오류 감지 → exit 4 + `logs\profile_busy-*.png` 스크린샷.
- **로그인 풀림**: exit 2로 튕기지 않고 headed 로그인 창을 열어 최대 180초 대기, 실패 시 `logs\login-timeout-*.png` 저장 후 exit 2.
- **중복 방지**: `state.json` 발행 이력 + 하루 1편(`dailyLimit: 1`) 가드 — `--publish-now`도 오늘 이미 발행했으면 SKIP.
- **순수 정보글**: `내돈내산`·대가성/광고 문구·`shopping-` 글은 `loadPost`에서 차단 (애드포스트 보류 상태라 광고 문구 미사용).
- **카테고리 폴백**: 요청 카테고리(`짠테크·가계부`)가 블로그에 없으면 `defaults.categoryFallbacks`(`생활비·고지서 → 일상·생각 → 보험 → 짠테크·가계부`) 순서로 대체, 그래도 없으면 에디터 기본 카테고리 유지(멈추지 않음).

## 종료 코드

`0` 정상(발행/SKIP/dry-run/selftest/login OK) · `1` 일반 오류 · `2` 로그인 필요(180초 초과) · `3` 다른 계정 로그인 · `4` 브라우저 실패/PROFILE_BUSY · `5` 발행 결과 미확인(중복 방지 잠금) · `6` CAPTCHA
