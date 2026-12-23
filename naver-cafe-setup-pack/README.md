# 네이버 카페 2종 개설 보조 + 초기 글 5편 등록 + 게시판(관리>메뉴) 자동 생성 스크립트 팩

원영님 PC에서 **한 번에** 아래 두 카페의 개설 확인/입력 보조와 초기 글 5편(공지 1 + 가입인사 안내 1 + 씨앗 글 3) 등록을 처리합니다.

| 카페 | 주소 | 사용 프로필 | 정본 데이터 |
|---|---|---|---|
| 돈이 되는 부업·재테크 노트 | https://cafe.naver.com/moneysidejobnote | `C:\myungli-profile` | `data/moneysidejobnote.json` |
| 알면 아끼는 보험·청구 노트 | https://cafe.naver.com/savejeongins | `C:\savejeong-profile` | `data/savejeongins.json` |

두 프로필은 기존에 로그인해 둔 세션을 그대로 재사용합니다(스크립트가 아이디·비밀번호를 입력하지 않음).

---

## 1. 원영님 PC 실행 명령어 (PowerShell 1줄)

**① myungli 카페 (moneysidejobnote)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe myungli
```

**② savejeong 카페 (savejeongins)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe savejeong
```

**③ 두 카페 순차 실행 (하나씩 창이 열리고 닫힘)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe all
```

설치 폴더는 `C:\naver-cafe-setup\` 이고, 이미 있는 `state.json`·`logs\`·프로필은 보존됩니다. 같은 명령을 다시 실행해도 이미 올린 글은 자동으로 건너뜁니다.

---

## 1-B. 게시판(관리 > 메뉴) 자동 생성 — `cafe_menu_setup.mjs`

`moneysidejobnote`(8개) · `savejeongins`(7개) 카페의 **Cafe studio > 게시판·글 > 게시판 관리** 메뉴를 자동 생성합니다. 게시판 이름은 `naver-cafe-daily-pack/cafe_daily_publish.mjs` 의 `boards[]` 와 글자 하나까지 같습니다.

**① 두 카페 순차 실행 (권장)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/cafe_menu_setup.mjs" -OutFile "$env:TEMP\cafe_menu_setup.mjs"; node "$env:TEMP\cafe_menu_setup.mjs" --cafe all
```

**② myungli 카페만**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/cafe_menu_setup.mjs" -OutFile "$env:TEMP\cafe_menu_setup.mjs"; node "$env:TEMP\cafe_menu_setup.mjs" --cafe myungli
```

**③ savejeong 카페만**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/cafe_menu_setup.mjs" -OutFile "$env:TEMP\cafe_menu_setup.mjs"; node "$env:TEMP\cafe_menu_setup.mjs" --cafe savejeong
```

**④ 먼저 미리보기만 (`--dry-run`: 관리 페이지 진입·현재 메뉴 읽기만, 추가/저장 안 함)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/cafe_menu_setup.mjs" -OutFile "$env:TEMP\cafe_menu_setup.mjs"; node "$env:TEMP\cafe_menu_setup.mjs" --cafe all --dry-run
```

- 기존 프로필(`C:\myungli-profile` / `C:\savejeong-profile`)의 네이버 로그인 세션을 그대로 재사용합니다(아이디·비밀번호 입력·재로그인 없음).
- `C:\naver-cafe-setup\state.json` 의 `cafes[<slug>].cafeId` 를 자동으로 읽고, 없으면 카페 공개 페이지에서 조회해 저장합니다.
- 이미 같은 이름의 메뉴가 있으면 **SKIP**(재실행해도 중복 0). 실제 관리 화면은 `https://studio.cafe.naver.com/@<cafeId>/article/board` 입니다(구경로 `ManageMenu.nhn`, `ca-fe/.../manage...`, 카페 메인 `카페관리` 버튼 폴백도 순서대로 시도).
- 메뉴마다: `메뉴 추가: 통합 게시판` 클릭 → `메뉴명` 입력 → `글쓰기`/`댓글쓰기`/`읽기` 선택 → `저장하기` → `성공적으로 반영되었습니다.` 확인 → 메뉴 목록에서 이름 재확인.
- 권한: `공지사항·이용규칙/광고·영업 금지 규칙` = 읽기 전체 / 쓰기 매니저·스탭, `가입인사`·`출석체크` = 읽기·쓰기 전체(최저 등급), `무료 자료·템플릿` = 읽기 일반회원 이상 / 쓰기 매니저·스탭, 나머지 = 읽기·쓰기 일반회원 이상. 댓글쓰기 칸이 보이면 `읽기` 등급과 같게 맞춥니다(앱의 `읽기 ≤ 댓글쓰기 ≤ 글쓰기` 검증 규칙).
- **등급(멤버등급)을 아직 켜지 않은 카페**에서는 글쓰기/읽기 선택칸이 안 보일 수 있습니다. 이때는 메뉴만 만들고 **권한 미확인(exit 8)** 으로 경고를 출력합니다 — 게시판 관리에서 권한을 직접 설정하거나 등급 사용 설정 후 다시 확인해 주세요.
- 실패(추가 버튼/메뉴명 입력칸/저장 버튼을 못 찾음, 저장 오류 등) 시 가짜 성공 없이 `logs\diag_menu_<slug>_<ts>.json` + `logs\err_menu_<slug>_<ts>.png` 를 남기고 **exit 7**. 저장 성공 신호는 났지만 목록에서 메뉴가 확인되지 않으면 **exit 8**.
- 지원 플래그: `--cafe all|myungli|savejeong`, `--selftest`, `--dry-run`, `--help`.

---

## 1-C. 카온다(caronda) 배너 v2 + 카페별 UTM 링크 자동 등록 — `cafe_banner_setup.mjs`

`moneysidejobnote` · `savejeongins` 두 카페에 **카온다 배너 v2 2장**(가로형 1080×240 · 정사각 640×640)을 **카페별 UTM 링크**와 함께 등록합니다.

**① 두 카페 순차 실행 (권장)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $b="https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack"; New-Item -ItemType Directory -Force "C:\naver-cafe-setup\banners" | Out-Null; iwr -UseBasicParsing "$b/banners/caronda-banner-wide-v2.png" -OutFile "C:\naver-cafe-setup\banners\caronda-banner-wide-v2.png"; iwr -UseBasicParsing "$b/banners/caronda-banner-square-v2.png" -OutFile "C:\naver-cafe-setup\banners\caronda-banner-square-v2.png"; iwr -UseBasicParsing "$b/cafe_banner_setup.mjs" -OutFile "C:\naver-cafe-setup\cafe_banner_setup.mjs"; node "C:\naver-cafe-setup\cafe_banner_setup.mjs" --cafe all
```

**② myungli 카페만**: 같은 줄에서 마지막만 `--cafe myungli`
**③ savejeong 카페만**: 같은 줄에서 마지막만 `--cafe savejeong`
**④ 먼저 미리보기만 (`--dry-run`)**: 같은 줄에서 마지막만 `--cafe all --dry-run` (업로드/저장 안 함)

- 카페별 연결 URL (정본 — 글자 하나까지 그대로):
  - `moneysidejobnote` → `https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe`
  - `savejeongins` → `https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe`
- 대체 텍스트(alt): `[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기`
- **실측 기반 경로 탐색**(순서대로 실제로 열어 보며 배너 입력 UI를 찾음):
  1. `https://studio.cafe.naver.com/@<cafeId>/article/form` — 2026-12-23 Cafe studio v26.1221.0 번들에서 확인한 유일한 '배너' 입력 UI (**글양식 > 배너**)
     - 목록: 탭 칩 `통합게시판`/`상품등록게시판`(role=tab) · `글양식 만들기` 버튼 · 양식 행(제목 버튼·`수정`·`삭제`). **데이터 로딩 중에는 `글양식 만들기`가 disabled로 렌더링**되고 사이드바의 레거시 꾸미기 링크(글양식·스킨·타이틀·카페 대문·지난 카페 대문)만 보임
     - **2026-12-23 실측 진단(`diag_banner_savejeongins_20261223-183807.json`) 반영**: 첫 스캔이 로딩 중 사이드바 링크만 잡고 `status="links"`로 즉시 건너뛰던 문제 → 이제 '결정 상태'(목록/편집/배너 대화상자/배너 진입/로그인)가 될 때까지 **폴링 대기**(글양식 후보 15초). 로딩 중(`글양식 만들기` disabled)은 `loading`으로 분류해 계속 기다림
     - 편집 화면은 `FullPageDialog`(role="dialog") 안에 렌더링(편집 버튼·입력칸은 inDialog=true). 배너 스위치 `button[role="switch"][aria-label="배너"]` → `이미지 추가`/`이미지 수정` → 대화상자 "이미지 추가"
     - 파일 `input[type=file][aria-label="배너 이미지 파일 선택"]` + `선택` 버튼 · URL `#banner-url-<id>` (`http:// 또는 https://로 시작하는 URL`) · 대체 텍스트 `#banner-alt-<id>` (`배너 내용과 동일한 텍스트 문구 입력`, 최대 200자) → `추가하기` → `저장하기` → 알림(role=alertdialog) `글양식이 저장되었습니다.`
     - 새 글양식 이름은 **`카온다 제휴 배너`**(이미 있으면 그 양식을 수정 — 멱등). 게시판은 `적용 게시판` 행의 **`추가`** 버튼 → `적용 게시판 선택` 대화상자(체크박스 role=checkbox, 이름은 `label[for]`)에서 다른 글양식이 없는 게시판을 자동 선택(`--no-apply-boards` 로 끔)
  1b. `https://studio.cafe.naver.com/@<cafeId>/article/form?tab=general&formId=new` — 편집 화면 **직접 URL**(목록이 안 뜰 때의 폴백; Studio 라우트 `formId=new|N`)
  2. `.../@<cafeId>/creator/home-design` (크리에이터 카페 '홈 꾸미기')
  3. `.../@<cafeId>/decorate/...` (`decorate/banner` · `banners` · `widget` · `layout` · `decorate`) — 번들에 아직 없는 후보 라우트, 생기면 그대로 사용
  4. 레거시 꾸미기: `ManageLayout.nhn?clubid=` · `ManageHome.nhn?clubid=` · `ManageSkin.nhn?search.clubid=` · `ManageWidget.nhn?search.clubid=`
  5. Studio 홈(`/@<cafeId>`) 좌측 메뉴에서 꾸미기/배너/위젯/레이아웃/스킨/타이틀/카페 대문/글양식 **링크 href** 수집 → 이어서 방문
  6. 카페 메인(`cafe.naver.com/<slug>`)의 관리 링크 수집
- 같은 UTM 링크 배너가 이미 있으면 다시 올리지 않음(재실행해도 중복 0).
- 기존 프로필(`C:\myungli-profile` / `C:\savejeong-profile`)의 네이버 로그인 세션을 그대로 재사용합니다(재로그인 없음).
- 실패(배너 폼/파일 입력/링크 입력/저장 버튼을 못 찾음, 저장 오류 등) 시 `logs\diag_banner_<slug>_<ts>.json` + `logs\err_banner_<slug>_<ts>.png` 를 남기고 **exit 7**. 저장 성공 신호 후 다시 열어 확인했을 때 링크·대체 텍스트가 보이지 않으면 **exit 8**. 로그인 세션 없음은 **exit 2**, 배너 PNG 자산 없음은 **exit 3**.
- 지원 플래그: `--cafe all|myungli|savejeong`, `--banner all|wide|square`(기본 all), `--dry-run`, `--no-apply-boards`, `--selftest`, `--help`.
- ⚠️ **실화면 미검증**: 실제 네이버 로그인 세션으로 조작해 본 실행은 아직 없습니다. 화면 구조는 v26.1221.0 번들 + 2026-12-23 실측 진단 JSON 기준 mock으로 검증했고(`tools/banner_mock_test.mjs` A~U 151 PASS), 실패하면 diag 파일로 1회 보정하면 됩니다.
- 검증: `node --check` · `--selftest` (`checks=74`) · `node tools/banner_mock_test.mjs` → `MOCK TEST OK (A~U 전체 통과)` (실측 진단 JSON 재현 R~U 포함 · fixture `tools/fixtures/diag_banner_savejeongins_20261223-183807.json`).

---

## 1-D. 꾸미기 풀세트(타이틀 · 카페 대문 · 대표 아이콘) 자동 적용 — `cafe_design_setup.mjs`

`moneysidejobnote` · `savejeongins` 두 카페에 2026-12-23 제작한 **꾸미기 6장**(타이틀 1080×260 · 카페 대문 860×380 · 대표 아이콘 300×300 × 2카페, `assets/design/` 원본 그대로)을 적용합니다.

**① 두 카페 전체 실행 (권장)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/run_cafe_design.ps1" -OutFile "$env:TEMP\run_cafe_design.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\run_cafe_design.ps1" -Cafe all -Part all
```

**② 먼저 미리보기만 (`-DryRun`: 경로 탐색·화면 확인만, 업로드/저장 없음)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/run_cafe_design.ps1" -OutFile "$env:TEMP\run_cafe_design.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\run_cafe_design.ps1" -Cafe all -Part all -DryRun
```

**③ 카페/파트 지정**: 같은 줄에서 마지막만 바꿈 — `-Cafe myungli` / `-Cafe savejeong`, `-Part title` / `-Part gate` / `-Part icon`
**④ 타이틀 강제 교체**: 같은 줄에 `-ReplaceTitle` 를 붙임 (⚠ 기존 타이틀을 확인 없이 덮어씀 — 되돌릴 수 없음)
**⑤ 이미 git pull 한 폴더가 있으면**: `powershell -ExecutionPolicy Bypass -File "naver-cafe-setup-pack\run_cafe_design.ps1" -LocalDir "naver-cafe-setup-pack" -Cafe all -Part all` (다운로드 생략)

**런너 없이 raw 직접 실행 (NODE 한 줄)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $b="https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack"; New-Item -ItemType Directory -Force "C:\naver-cafe-setup\assets\design" | Out-Null; foreach($f in "myungli-title-1080x260.png","myungli-gate-860x380.png","myungli-icon-300.png","savejeong-title-1080x260.png","savejeong-gate-860x380.png","savejeong-icon-300.png"){ iwr -UseBasicParsing "$b/assets/design/$f" -OutFile "C:\naver-cafe-setup\assets\design\$f" }; iwr -UseBasicParsing "$b/cafe_design_setup.mjs" -OutFile "C:\naver-cafe-setup\cafe_design_setup.mjs"; node "C:\naver-cafe-setup\cafe_design_setup.mjs" --cafe all --part all
```
(미리보기: 마지막만 `--cafe all --part all --dry-run`)

- 자산(원본 그대로, `assets/design/`):
  - `moneysidejobnote`(31837326): `myungli-title-1080x260.png` · `myungli-gate-860x380.png` · `myungli-icon-300.png`
  - `savejeongins`(31837305): `savejeong-title-1080x260.png` · `savejeong-gate-860x380.png` · `savejeong-icon-300.png`
- **경로 탐색 (실제 근거)**:
  - 타이틀 → `https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=<id>` (실측 Studio 사이드바 '타이틀' 링크) → Studio 홈(@<id>) '타이틀' 링크 → 카페 메인 링크 순
  - 카페 대문 → `https://cafe.naver.com/ManageGateEditor.nhn?clubid=<id>` (실측 '카페 대문 꾸미기' 링크) → `ManageHome.nhn` → Studio 홈 → 카페 메인. 저장·재조회 뒤 **꾸미기 > 레이아웃**(`ManageLayout.nhn`)에서 '대문 사용' 선택 + '바로적용' 까지 이어서 처리(고객센터 15729 안내 경로). 레이아웃에서 대문 항목을 못 찾으면 `layout-skipped` 경고로 남기고 직접 선택을 안내.
  - 대표 아이콘 → `https://studio.cafe.naver.com/@<id>/operation/base-info` (Cafe studio v26.1221.0 '기본 정보' 라우트 — `button[aria-label="카페 아이콘 편집"]` → 숨은 `input[type=file]` → 대화상자 **대표사진 편집**(150×150 이상·20MB 미만, **완료**) → `cafeMobileIcon` 업로드 → **`수정하기`** → 알림 `성공적으로 반영되었습니다.`) → 레거시 `ManageBaseInformation.nhn?clubid=<id>` (실측 '카페 프로필 변경하기' 링크) → `creator/home-design` → Studio 홈 → 카페 메인
  - **2026-12-23 실측 진단 3종(`diag_design_savejeongins_title/gate/icon`) 반영 수정**:
    - **타이틀**: 실측은 `input#uploadLogo` + `a#submitBtn`('바로적용', 업로드 전에도 활성) + `'사진 첨부하기'`(버튼·링크가 아닌 label → `photoTriggers` 로 수집). 업로드 **미리보기(새 이미지/파일명/알림)** 가 나타날 때까지 기다린 뒤 '바로적용'을 누릅니다(예전에는 업로드 전에 눌러 결과 알림 없음 → code=7). 성공 결과는 DOM alertdialog 가 아니라 **네이티브 `alert()`**(`타이틀 이미지가 적용되었습니다.`) 로도 판별하고, 재조회(타이틀 이미지 파일명 = 자산 파일명) 로 검증합니다. 우리 자산 파일명이 이미 적용 중이면 state 기록이 없어도 **SKIP(OK)** 합니다.
    - **카페 대문**: 실측 편집기는 iframe(`Gate.nhn?...&m=viewEditorIframe`)의 **'사진' 링크** + `#elHtmlMode` 뿐이고 `input[type=file]` 이 없습니다. '사진' 클릭 → **포토업로더 팝업 창**(별도 page)을 잡아 파일 입력 → '올리기' → 창 닫힘을 처리하고, 편집 프레임(`common/editor/default.html`)에 새 이미지가 끼면 통과. 저장 버튼은 '저장' 이 아니라 메인 프레임의 **'바로적용'** 입니다. 이후 재조회 → 레이아웃 '대문 사용' + 바로적용까지 이어갑니다.
    - **아이콘**: 실측 저장 버튼은 **'수정하기'** (그 외 검색어 '등록' 버튼은 함정 — 문맥 `검색어` 로 제외). '저장하기' 가 없어도 '수정하기' 를 찾고, 저장 결과는 alertdialog/네이티브 대화상자/재조회로 확인합니다.
  - **2026-12-23 2차 실측 진단(`diag_round2`) 반영 수정**:
    - **타이틀**: 1차 실행에서 실제로는 적용이 성공했는데(화면 문구가 `사진 첨부하기` → `등록한 사진을 클릭하면 편집할 수 있습니다` + `사진변경` 으로 바뀜) 타이틀 관리 화면의 `<img alt="카페로고">` src 가 `https://cafeptthumb-phinf.pstatic.netundefined/` 로 깨져 나와 파일명 비교가 안 되어 `BLOCKED code=9` 로 막혔습니다. 이제 기존 타이틀 URL 이 **불투명(undefined·파일명 없음)** 이면 ① 타이틀 화면 DOM/HTML·CSS background-image ② 카페 메인(공개 화면)의 타이틀 이미지 URL ③ `state.json` 의 **`바로적용` 시도 기록**(`applying`/`stage=title-apply` + 같은 sha256) + '등록한 사진' 신호 로 우리 시안 여부를 확인하고, 확인되면 SKIP(OK). 어느 근거도 없으면 예전처럼 **차단(exit 9)** 합니다(교체 안 함). 되돌릴 수 없는 '바로적용' 클릭 직전에 `status:"applying"` 시도 기록을 `state.json` 에 남깁니다.
    - **카페 대문**: 포토업로더 팝업의 확인 버튼이 `<a><img alt="확인"></a>` 같은 **이미지 링크**라 innerText·aria-label 이 비어 스캔에 안 잡혔고, 파일만 넣고 확인을 못 눌러 `gate-upload-wait` 로 끝났습니다. 스캔이 자식 `img alt`·`input[type=image]` 까지 이름으로 읽고, 팝업 진행 버튼(`확인`/`올리기`/`삽입`…)을 role=dialog 여부와 무관하게 찾아 누릅니다(취소·닫기 제외). 대문 삽입 대기에서도 대화상자 밖 같은 이름 버튼을 누를 수 있게 했고, diag `info.gateUpload.method·popup` 에 경로·팝업 버튼 목록을 남깁니다.
    - **아이콘**: Studio 기본 정보의 소개 칸 실제 라벨은 `카페 소개 *` 가 아니라 **`카페 설명 *`** 이었고, 비어 있으면 저장이 **알림 없이** 반영되지 않았습니다(1차 코드는 `카페소개` 만 찾아 필드를 못 찾음). 이제 업로드 직후 빈 소개/설명 칸을 카페 데이터 한 줄 소개로 **미리 채우고** 저장하며, `aria-invalid`·일반 확인 대화상자·`수정하기` 뒤에 나타나는 추가 저장 버튼(`저장하기`/`완료` 등)까지 처리하고, 신호가 없을 때의 화면 흔적을 `info.iconSaveProbe` 에 남깁니다.
- **타이틀 안전장치 (삭제/미사용 전환 불가 대응 — 네이버 고객센터 15727)**:
  - 기존 타이틀이 없으면 → 새 시안 적용 (로그로 "적용 후 삭제/미사용 전환 불가" 명시)
  - `state.json` 에 기록된 **우리 시안이 그대로** 적용 중 → **SKIP** (재실행해도 중복 0)
  - `state.json` 에 기록된 **우리 이전 시안**과 다름 → 새 시안으로 교체 ("기존에 업로드한 시안을 새 시안으로 교체합니다" 로그)
  - 기존 타이틀이 있는데 우리 시안인지 확인 불가 → **교체하지 않고 exit 9** + 명시 로그. 정말 교체하려면 `--replace-title` / `-ReplaceTitle` (되돌릴 수 없음)
- **멱등성**: 대문·아이콘도 `state.json` 의 `cafes[<slug>].designSetup.parts.<part>` (file·sha256·appliedSrc) 와 화면이 일치하면 다시 올리지 않습니다. 업로드 이미지 URL 에 우리 자산 파일명이 있으면 state 기록이 없어도 우리 것으로 봅니다(타이틀 SKIP·진행 중 멱등).
- **진단**: 실패(또는 타이틀 교체 차단) 시 `logs\diag_design_<slug>_<part>_<ts>.json` (URL·title·frames(iframe 구조)·input[type=file]·버튼/링크 목록·입력칸·대화상자·이미지·편집영역·select) + `logs\err_design_<slug>_<part>_<ts>.png` 저장. 저장 성공 신호 후 재조회에서 확인되지 않으면 **exit 8**.
- 종료 코드: `0` OK · `2` 로그인 필요 · `3` PNG 자산 없음 · `4` 브라우저 실패/PROFILE_BUSY · `7` UI 실패(진단 저장) · `8` 저장 후 재확인 실패 · `9` 타이틀 교체 차단
- 지원 플래그: `--cafe all|myungli|savejeong` · `--part all|title|gate|icon` · `--dry-run` · `--replace-title` · `--selftest` · `--help`
- ⚠ **실화면 검증 범위**: 2026-12-23 실측 진단 1·2차(`title`·`gate`·`icon`, savejeongins)의 화면 구조·버튼·실패 지점을 그대로 재현한 mock 회귀(Y1~Y8 · 2차 Z1~Z6)까지 통과했습니다. 대문 포토업로더 팝업의 내부 DOM 전체(파일 선택 후 확인 버튼의 정확한 이름)는 진단에 안 잡힌 부분이라 'file input 또는 내 PC 버튼 → 이미지 링크 alt 포함 진행 버튼' 범용 패턴으로 처리합니다 — 실패하면 남는 diag JSON(`info.gateUpload.method·popup`) 으로 1회 보정하면 됩니다.
- 검증: `node --check cafe_design_setup.mjs` · `--selftest` (`checks=137`) · `node tools/design_mock_test.mjs` → `MOCK TEST OK (A~Z 전체 통과)` 231 PASS (기존 A~X + 1차 실측 회귀 Y1~Y8 + 2차 실측 회귀 Z1~Z6 포함).

---

## 2. 스크립트 팩 구성

```
naver-cafe-setup-pack/
├─ setup_cafe.ps1        ← 원클릭 설치/실행기 (pure ASCII, PowerShell 5.1)
├─ cafe_setup.mjs        ← 본체: 개설 확인→입력 보조→초기 글 5편 등록 (멱등성/진단 포함)
├─ cafe_menu_setup.mjs   ← 게시판(관리>메뉴) 자동 생성: 8개/7개, 멱등성·권한·진단 포함
├─ cafe_banner_setup.mjs ← 카온다 배너 v2 2장 + 카페별 UTM 링크 자동 등록(경로 탐색·진단 포함)
├─ cafe_design_setup.mjs ← 꾸미기 풀세트(타이틀·카페 대문·대표 아이콘) 자동 적용 — 타이틀 안전정책·레이아웃 대문 사용·진단 포함
├─ run_cafe_design.ps1   ← 꾸미기 실행기 (raw 다운로드 → node --check → --selftest → 실행, pure ASCII)
├─ banners/
│  ├─ caronda-banner-wide-v2.png   ← 가로형 1080×240
│  └─ caronda-banner-square-v2.png ← 정사각 640×640
├─ assets/design/
│  ├─ myungli-title-1080x260.png    ← 타이틀 1080×260
│  ├─ myungli-gate-860x380.png      ← 카페 대문 860×380
│  ├─ myungli-icon-300.png          ← 대표 아이콘 300×300
│  ├─ savejeong-title-1080x260.png
│  ├─ savejeong-gate-860x380.png
│  └─ savejeong-icon-300.png
├─ data/
│  ├─ moneysidejobnote.json    ← 런칭팩 .md 에서 파싱한 정본 (글 5편 + 게시판 8 + 검색어 10)
│  └─ savejeongins.json        ← 런칭팩 .md 에서 파싱한 정본 (글 5편 + 게시판 7 + 검색어 10)
├─ tools/
│  ├─ build_data.mjs     ← .md → JSON 변환기 (재현용)
│  ├─ mock_browser.mjs   ← Playwright mock (브라우저 없이 흐름 검증)
│  ├─ mock_test.mjs      ← cafe_setup.mjs mock 시나리오 테스트 A~S
│  ├─ menu_mock_browser.mjs ← Playwright mock (Cafe studio 게시판 관리 화면 모의)
│  ├─ menu_mock_test.mjs ← cafe_menu_setup.mjs mock 테스트 A~V
│  ├─ banner_mock_browser.mjs ← Playwright mock (Cafe studio 글양식 > 배너 화면 모의)
│  ├─ banner_mock_test.mjs ← cafe_banner_setup.mjs mock 테스트 A~U
│  ├─ design_mock_browser.mjs ← Playwright mock (타이틀·대문 편집·레이아웃·Studio 기본 정보 아이콘 화면 모의)
│  ├─ design_mock_test.mjs ← cafe_design_setup.mjs mock 테스트 A~Z (실측 진단 1·2차 회귀 Y1~Y8 · Z1~Z6 포함)
│  └─ fixtures/diag_banner_savejeongins_20261223-183807.json ← 2026-12-23 실측 진단 JSON (회귀 테스트 고정본)
└─ README.md
```

`setup_cafe.ps1` 이 하는 일: 팩 다운로드 → JSON 검증 → `node --check` → `playwright-core` 재사용 확인(`C:\myungli-publisher\node_modules` → `C:\savejeong-publisher\node_modules` 순, 없으면 브라우저 다운로드 없이 `npm install playwright-core` 만) → `--selftest` → `--plan` → 선택 카페 실행.

---

## 3. `cafe_setup.mjs` 동작

### 3-1. 단계 1 — 카페 존재 확인 & 개설 보조 (멱등)

1. `https://cafe.naver.com/{slug}` 접속 → HTTP 404/“존재하지 않는 카페” 문구면 **미개설**, `cafeId`·f-e/cafes 경로가 보이면 **이미 개설**로 판정하고 개설을 건너뜁니다.
2. 미개설이면 `https://cafe.naver.com/ca-fe/home/create`(네이버 PC 카페 만들기 실제 라우트 — 2026-12-23 JS 번들로 확인)로 이동해 **가능한 범위에서 자동 입력**:
   - 카페 이름(정본 값) · 카페 주소(slug) — 입력 후 “사용 가능한 이름/주소입니다.” 확인
   - **카페 주소 규칙(2026-12-23 확인)**: 영문 소문자와 숫자만 — 밑줄(`_`)·대문자·하이픈 불가(`카페 주소는 영문 소문자와 숫자만 사용 가능합니다.`). 최대 20바이트(`maxByteCafeUrl = 20`, `글자수가 초과되었습니다.`).
     - `--selftest` 가 `/^[a-z0-9]{2,30}$/` + 20바이트 이하를 검사하고, 폼을 채우기 전에도 한 번 더 막습니다.
     - 정본 주소: `moneysidejobnote`(16자) / `savejeongins`(12자). 옛 `moneysidejob_note`·`savejeong_ins` 는 `--cafe` 별칭으로만 호환(주소로는 사용 안 함).
   - 카페 주제(대분류 → 소분류) — **경제/금융 → 재테크**(myungli) / **경제/금융 → 보험**(savejeong). 2026-12-23 실제 네이버 테마 API(`v2/themecafes` → `v1/directories/{id}/sub-directories`)에 있는 정확한 이름입니다.
     - 대분류를 고르면 소분류 목록을 비동기로 불러오고, 그동안 소분류 콤보박스는 `disabled`·옵션 0개입니다 → 활성화되고 옵션이 붙을 때까지 기다렸다가(최대 15초, 재시도) 고릅니다.
     - (기존 `생활·건강 > 금융·보험` 은 실제 테마에 없는 이름이라 소분류가 `미입력`이 되었습니다. `생활` 하위는 맛집·요리·인테리어 등뿐이고 `보험`은 `경제/금융` 하위에 있습니다.)
   - 카페 공개 설정 — **공개(바로 가입)** = 자동승인 (실제 옵션 라벨은 ‘공개 카페(바로 가입)’ / 설명 ‘누구나 바로 가입할 수 있습니다.’, 기본값 `IMMEDIATELY_JOIN`)
     - 이미 ‘공개(바로 가입)’면 클릭 없이 already 로 끝나고, ‘공개(가입 승인)’ 등 다른 값이면 `바로 가입` 키워드로 바꿉니다.
   - 카페 타입 — 기본값 **일반 카페** 유지
   - 후보 주소(`/ca-fe/home/create` → `/ca-fe/create` → `section.cafe.naver.com/ca-fe/home/create`)를 차례로 시도하고, `#app`이 빈 화면(SPA 라우트 미매칭)이면 30초를 기다리지 않고 다음 후보로 넘어갑니다.
3. 아래는 스크립트가 하지 않고 **눈에 보이는 Chrome 창에서 원영님이 직접** 합니다(최대 300초=5분 대기하며 개설 완료를 자동 감지):
   - 실명 확인(본인인증) — 안내가 뜨면 `[실명 확인하기]` 직접 클릭
   - 약관 동의·캡차·최종 **[만들기]** 버튼 클릭
   - 캡차 자동 풀이·본인인증 우회는 절대 하지 않습니다.
4. **방탄 폴백(2026-12-23 추가)**: 폼을 자동으로 찾지 못해도 바로 `exit 7`로 죽지 않습니다. 열린 창에서 카페 이름(`data.name`)·주소(`data.slug`)를 직접 입력해 [만들기]를 누르라는 안내를 띄우고 최대 300초(5분) 더 기다립니다. 입력 화면이 보이면 이름·주소 등은 그때 다시 자동으로 채워 드립니다. 개설이 확인되면 그대로 글 등록으로 이어지고, 끝내 확인되지 않을 때만 `exit 5`(개설 미확인)로 끝납니다.
5. 개설 완료를 감지하면(원래 탭 URL 변경 또는 공개 주소 HTTP 확인) `state.json`에 `created=true` 기록 후 바로 글 등록 단계로 넘어갑니다.

> 2026-12-23 이전 버전의 `code=7` 원인: `https://cafe.naver.com/ca-fe/create` 는 라우트가 매칭되지 않는 주소여서 `#app`이 `<!---->` 빈 화면으로 끝났습니다(입력 폼도 실명확인 블록도 없음). 실제 라우트는 `/ca-fe/home/create` 입니다.

> 참고: 네이버 카페 만들기 화면에는 ‘한 줄 소개·상세 소개·검색어·가입 질문’ 입력란이 없습니다(개설 후 카페 관리에서 설정). 이 값들은 JSON에 정리해 두었고, 마지막에 수동 설정 안내로 출력됩니다.

> 2026-12-23 추가 수정: ① 카페 주소 밑줄(`_`) 제거 → `moneysidejobnote`·`savejeongins`(영문 소문자·숫자만, 20바이트 이하 검사) ② `savejeong` 소분류 미입력 원인 = 없는 테마(생활/건강) → `경제/금융 > 보험` 으로 수정 ③ 가입 설정 `공개(가입 승인)` → `공개(바로 가입)` 자동승인 ④ 가입·등업 기준 확정(아래 3-5) ⑤ 개설 완료 HTTP 확인이 euc-kr not-found 페이지를 UTF-8로 읽어 ‘개설됨’으로 오판하던 버그 수정 ⑥ 게시 결과 확인이 클릭 뒤의 새 alert 를 보지 못하던 버그 수정.

### 3-2. 단계 2 — 초기 글 5편 자동 등록

- 글 순서: `notice`(공지) → `welcome`(가입인사 안내) → `seed1` → `seed2` → `seed3`
- 게시판은 카페 홈의 메뉴 링크(`/menus/{id}`, `menuid=`)에서 이름을 매칭해 해당 메뉴의 글쓰기 화면(`/ca-fe/cafes/{cafeId}/menus/{menuId}/articles/write`)으로 이동합니다.
- **읽기 권한**: 새싹회원은 공지사항·가입인사·출석체크만, 일반회원(등업) 이상만 정보·씨앗 게시판을 읽고 씁니다(카페 관리 > 게시판 설정에서 읽기 권한 지정).
- **게시판이 아직 없으면**(기본 게시판만 있으면) `BOARD_FALLBACK` 로그를 남기고 사용 가능한 게시판(자유게시판 등)에 안전하게 올립니다 (`keepDefaultBoardIfMissing`). 이 경우 `state.json`의 `boardFallback=true`와 마지막 수동 안내에 표시됩니다.
- 입력: 제목(`textarea[placeholder*="제목"]`) → 본문(**카페 SmartEditor ONE 실측 구조**, `.se-component.se-text .se-text-paragraph` 우선 → `.se-text-paragraph` → `.se-component.se-text [contenteditable='true']`(제목 영역·화면 밖 rect.x < -1000 제외) → 문단도 없고 placeholder 만 있으면 `.se-placeholder`) → 스크롤 + 실제 마우스 클릭으로 커서 활성화(포커스가 1px `about:blank` iframe 의 `body[contenteditable="true"]` 로 들어가거나 `.se-component.se-text` 내부·화면 안 contenteditable 이면 OK) → 클립보드 붙여넣기 → `insertText` → 줄 단위 타이핑 순 폴백, 검증 후 `등록` 클릭.
  - **`.se-main-container` 는 쓰지 않습니다** — 네이버 카페 SmartEditor ONE 실측(`diag_editor_savejeongins_notice_20261223-154840.json`)에 없습니다(블로그 SE ONE 과 다름).
  - 화면 밖 `div[contenteditable="true"]`(rect x = -9999) 함정은 `isUsableOnScreen`(visible + boundingBox x ≥ -1000·w>0·h>0)으로 절대 클릭·읽기 대상이 되지 않습니다.
  - **게시판 선택 확인**: 글쓰기 화면의 게시판 버튼(`aria-label="<게시판>선택됨"`, 실측 `자유게시판선택됨`)을 읽어 목표 게시판과 다르면 버튼을 한 번 클릭해 목록(`role=option` 우선, 다음 `li`/`button`)에서 목표 게시판을 클릭하고 다시 읽어 확인합니다. 목록에 없으면(아직 게시판을 만들지 않음) 현재 게시판으로 `BOARD_FALLBACK(글쓰기 화면)` 경고와 함께 안전 등록하고 `state.boardFallback=true`·`boardUsed=현재 게시판`으로 저장합니다.
  - **제목 보호**: 본문 비우기(`Control+A` → `Backspace`)는 포커스가 본문(숨은 iframe)일 때만 누르고, 직전에 포커스를 한 번 더 확인합니다. 제목 textarea 포커스(`isTitle`)이거나 본문 포커스가 아니면 키를 누르지 않으며, 본문 입력 뒤 제목 `inputValue` 를 다시 확인해 바뀌었으면 다시 입력합니다.
  - **읽기도 문단만**: `.se-component.se-text .se-text-paragraph` 들을 `\n` 으로 합쳐 읽고, `.se-placeholder` 가 붙은 빈 문단은 내용에서 제외하며 a11y 문구(`본문 컴포넌트 빈 줄`)는 지웁니다. **`document.body.innerText`(페이지 전체 GNB·툴바)나 숨은 iframe 입력 버퍼 글자는 본문 확인에 쓰지 않습니다**(반영 전 버퍼를 거짓 성공으로 읽지 않도록).
  - 범용 `[contenteditable='true']` 셀렉터는 SmartEditor ONE 표시(`.se-component.se-text`·`.se-text-paragraph`·`.se-placeholder`)가 전혀 없는 레거시(스마트에디터2 등) 화면에서만 씁니다.
  - 본문 검증은 비교 전에 NFC 정규화 + `\u200b`·`\uFEFF`·`\u00a0`·`\r`·연속 공백/개행을 제거한 뒤 비교합니다(SmartEditor ONE은 1,339자 입력을 1,361자로 읽음). 정규화 후 완전 일치하면 통과, 아니면 **길이 92~108% + 문자 유사도 95% 이상 + 첫 24자/끝 16자 일치**를 모두 만족해야 통과.
- **멱등성**(`state.json`):
  - 게시 전 `attempting` 기록 → 실패 시 `failed`(재실행 시 재시도) → 성공 시 `posted`(+글 주소) → 이후 재실행은 `SKIP`.
  - **등록 버튼을 누르기 직전** `publishing` 을 저장합니다(클릭 직후 결과 기록 전에 프로세스가 끊겨도 재실행이 중복 게시하지 않도록).
  - 결과를 확인하지 못하면 `unverified`로 저장해 자동 재시도를 막습니다(`publishing`·`unverified` 모두 자동 `SKIP`). 카페에서 확인 후 정말 안 올라갔을 때만 `--retry-unverified`.
  - 동시 실행 방지: 실행 중 `C:\naver-cafe-setup\run.lock` 을 만들고 끝나면 지웁니다. 다른 실행이 남아 있으면 `exit 4`(15분 지난 잠금은 무시).
  - 예전 슬러그(`moneysidejob_note`·`savejeong_ins`) 키로 저장된 `state.json` 은 새 슬러그로 자동 이전(양쪽 키가 있으면 새 키 우선 + 옛 키에만 있는 글 상태 합침).
- **즉시 멈춤 + 진단**: 캡차 감지 → exit 6, 에디터/등록버튼/제목·본문 입력 실패 → exit 7, 결과 미확인 → exit 8. 이때 `logs\err_*.png`(스크린샷)와 `logs\diag_*.json`(URL·버튼·입력칸·본문 샘플 + **`editableInfo`**: 찾은 `contenteditable`·`.se-text-paragraph`·`.se-placeholder` 요소들의 class·rect·text 샘플과 `activeElement`, 본문 실패 시 `bodySelector`·`bodyKind`)을 남깁니다.
- **프로필 충돌 가드**: `C:\myungli-profile` / `C:\savejeong-profile`을 쥐고 있는 Chrome 프로세스가 있으면 시작 전에 `PROFILE_BUSY`(exit 4)로 멈춥니다.

### 3-3. 옵션

| 명령 | 설명 |
|---|---|
| `--cafe myungli` / `savejeong` / `all` | 처리할 카페 (별칭 `moneysidejobnote`, `savejeongins` — 옛 `moneysidejob_note`·`savejeong_ins` 도 호환) |
| `--seed-only` | 개설은 건너뛰고 글만 등록 (카페가 없으면 오류) |
| `--selftest` | JSON 구조·본문 글자수·`✔` 0건·금지어·출처 2~3줄·멱등성 로직 검사 (브라우저 안 띄움) |
| `--plan` | 현재 `state.json` 기준 상태와 다음 할 일 출력 |
| `--retry-unverified` | `unverified` 글도 다시 시도 |

### 3-4. 종료 코드

`0` OK · `1` 일반 오류 · `2` 로그인 필요 · `4` 브라우저 실패/PROFILE_BUSY · `5` 개설 미확인(시간 초과) · `6` 캡차/수동 확인 · `7` 에디터/UI 셀렉터 실패 · `8` 게시 결과 미확인

### 3-5. 가입·등업 운영 기준 (2026-12-23 원영님 확정)

| 항목 | 기준 |
|---|---|
| 가입 설정 | **자동승인 = 공개 카페(바로 가입)** — 별도 승인·가입 질문 없음. 가입 즉시 ‘새싹회원’ |
| 읽기 권한 | **등업(일반회원) 이상**만 정보·씨앗 게시판 열람 가능. 새싹회원은 공지사항·가입인사·출석체크 게시판만 이용 |
| 등업 기준 | **가입인사(인사글) 1회 작성 + 출석체크 1회** (두 가지 모두) → 일반회원 |
| 게시판 | myungli 8개(출석체크 포함) / savejeong 7개(출석체크 포함). 공지·가입인사·출석체크는 전체(새싹 포함), 나머지 정보·씨앗 게시판은 일반회원 이상 |

- `data/*.json` 의 `joinPolicy` · `levelUpRule` · `readPermission` · `boards[].permission` · 공지·가입인사 안내 글 본문에 같은 기준이 들어 있습니다. `--selftest` 가 옛 문구(`24시간`·`세 줄`·`3줄`·`가입 승인`) 잔존을 차단합니다.

---

## 4. 콘텐츠 안전 기준 (정본 그대로)

- `savejeongins` 글은 **금소법 제22조 안전 원칙**에 따라 씨앗 글 3편·가입인사 안내에 **특정 보험회사명·상품명·전화번호·카톡·상담·견적·연락처 등 0건**입니다. (공지사항은 금지 규칙을 설명하는 운영 규칙 글이라 ‘상담·연락처’ 같은 단어가 규칙 문맥에서만 나오며, 회사명·전화번호는 0건입니다.)
- 출처 블록은 원영님 피드백대로 **`이 글의 기준과 출처 (YYYY.MM.DD 기준)` + 핵심 기관·법령 2줄(총 3줄)** 로 단순화했습니다. 긴 URL 나열·장문 설명 없음.
- `✔` 나열 0건, 모든 씨앗 글에 `이 글의 기준과 출처` 포함.
- `moneysidejobnote` 씨앗2는 맨 위에 “이 글에는 직접 제작·판매 중인 엑셀 템플릿 안내가 포함되어 있습니다.” 한 줄이 들어갑니다.
- 공정위 대가성 표기 원칙·금소법 안전 원칙 문구는 그대로 유지했습니다.

### 단순화된 출처 블록 (6편)

- **myungli seed1** (2026.12.23): 공정거래위원회 표시·광고 심사지침(예규 제499호) · 인공지능기본법 제31조 / 네이버 블로그·크몽·검로드·리틀리 고객센터 안내
- **myungli seed2** (2026.12.22): 국세청 해외주식 양도소득세·배당소득 원천징수 안내 · 한미 조세협약 / 2026년 증권사 해외주식 양도세 연말 결제일 공지 · Excel 함수 문서
- **myungli seed3** (2026.12.23): 공정거래위원회 표시·광고 심사지침(예규 제499호) · 인공지능기본법 제31조 / 네이버 브랜드커넥트 운영정책 · YouTube 유료 프로모션 안내
- **savejeong seed1** (2026.12.23): 금융위원회 실손보험 청구 전산화 보도자료(2024.10.25·2025.10.23) / 손해보험협회 실손 청구서류 기준 · 보험개발원 실손24 · 상법 제662조
- **savejeong seed2** (2026.12.23): 상법 제651·655조 · 금융소비자 보호에 관한 법률 제22조 제4항 / 손해보험협회 보험용어 안내 · 금융감독원 금융소비자 정보 안내
- **savejeong seed3** (2026.12.23): 생명보험협회·손해보험협회 ‘내보험 찾아줌’ · 한국신용정보원 ‘내보험 다보여’ / 금융위원회 실손보험 청구 전산화 보도자료 · 상법 제662조

---

## 5. 자동으로 안 되는 것 — 원영님이 직접 해 주세요

1. **실명확인(본인인증)·약관 동의·캡차·최종 [만들기] 클릭** — 창에서 직접. 스크립트는 입력값을 미리 채우고 최대 300초(5분) 대기하며 완료를 감지합니다.
2. **게시판 만들기(8개/7개, 출석체크 포함)** — `cafe_menu_setup.mjs --cafe all` 로 자동 생성할 수 있습니다. 자동 생성 후에도 **읽기/쓰기 권한**이 화면에 `exit 8` 경고로 남으면 `게시판 관리`에서 직접 맞춰 주세요(등급 미사용 카페는 등급 설정이 먼저 필요할 수 있음). 기본 게시판(`자유게시판`)에 임시 등록된 글(`BOARD_FALLBACK`)이 있으면 해당 게시판으로 옮겨 주세요.
3. **공지·가입인사 글 상단 고정** — 글 등록은 자동이지만 ‘상단 고정’은 카페 관리에서 직접 해 주세요.
4. **카페 소개·검색어·읽기 권한·등업 기준 설정** — 개설 화면에 없는 항목이라 카페 관리에서 JSON 값 그대로 입력해 주세요. 특히 게시판 읽기 권한(새싹회원: 공지·가입인사·출석체크만 / 일반회원 이상: 정보·씨앗 게시판)과 등업 기준(인사글 1회 + 출석체크 1회)을 맞춰 주세요.
5. **글 5편을 하루에 몰아 올린 경우** — 런칭팩 권장은 “씨앗 글을 하루 1편씩”이지만, 스크립트는 한 번에 5편을 등록합니다. 필요하면 `data/*.json`의 `posts` 순서를 조정하거나 등록 후 일부를 숨김 처리하세요.
6. **네이버 UI가 바뀐 경우** — 셀렉터가 안 맞으면 즉시 멈추고 `logs\diag_*.json`을 남깁니다. 그 파일을 바탕으로 셀렉터를 보정해야 합니다.

---

## 6. 검증 결과 (이 PC에서 실행한 검증)

- `node --check cafe_setup.mjs` · `tools/build_data.mjs` · `tools/mock_browser.mjs` · `tools/mock_test.mjs` 통과
- `node --check cafe_menu_setup.mjs` · `tools/menu_mock_browser.mjs` · `tools/menu_mock_test.mjs` 통과
- `node cafe_menu_setup.mjs --selftest` → `SELFTEST OK: checks=128 menus=15 (8+7) dailyCrossCheck=yes idempotent=OK permissions=OK` (게시판 이름·권한·MS949 40바이트·daily 팩과 100% 교차 확인 포함)
- `node tools/menu_mock_test.mjs` → `MOCK TEST OK (A~V 전체 통과)`
  - A. fresh myungli → 8개 생성(이름·순서·권한: 공지 읽기 전체/쓰기 스탭, 무료 자료 읽기 일반회원/쓰기 스탭, 나머지 일반회원) · state・cafeId・프로필 확인
  - B. 같은 home 재실행 → 전부 SKIP(추가/저장 0) · state의 cafeId 재사용
  - C. partial(가입인사·출석체크 이미 있음) → 6개만 생성
  - D. existing → 0개 생성
  - E. savejeong → 7개 생성
  - F. `--cafe all` → 두 카페 15개 · 프로필 2개 각각 사용
  - G. `--dry-run` → 추가/저장 0, 계획만 출력
  - H~L. 추가 버튼 없음 / 저장 버튼 없음 / 저장 오류 / 추가 후 입력칸 없음 → exit 7 + `diag_menu_*.json`·`err_menu_*.png`; 성공 알림만 뜨고 목록에 없음 → exit 8 + state unverified (가짜 성공 금지)
  - M~O. 등급 미사용(권한칸 없음) → 메뉴 8개 생성·exit 8 경고 / 읽기칸 없음 → exit 8 / 댓글칸 없음 → write·read만 적용·exit 0
  - P~R. 새싹멤버·일반멤버·매니저 이름 매핑 / 모바일 `메뉴 추가` 대화상자 경로 / 카페 메인 `카페관리` 폴백 경로
  - S~U. 로그인 세션 없음 → exit 2(로그인 페이지 이동 0) / 관리 페이지 로그인 리다이렉트 → exit 2 / 관리 API 500 → DOM 목록 대체 + 재실행 SKIP
  - V. `--selftest` 통과
- `node cafe_setup.mjs --selftest` → `SELFTEST OK: cafes=2 posts=10 (5+5) banned(savejeong seed+welcome)=0 sourceBlocks=2~3lines` (slug 정규식·20바이트, 실제 테마 이름, 공개(바로 가입), joinPolicy/levelUpRule/readPermission, 옛 문구 잔존, euc-kr not-found 판정, legacy state 마이그레이션까지 검사)
- `node tools/mock_test.mjs` → `MOCK TEST OK (A~R 전체 통과)`
  - A. existing → 5편 등록 → 재실행 시 전부 skip
  - B. not exists → 개설 폼 자동 입력(이름/주소/대분류/소분류/공개설정) → 개설 감지 → 5편 등록 → 재실행 skip (`/ca-fe/home/create` 이동 확인)
  - C. `--seed-only` + 미개설 → 개설·게시 없이 exit 1
  - D. 캡차 → exit 6 · `state=failed(CAPTCHA)` · `err_*.png`/`diag_*.json` 생성
  - E. savejeong existing → 5편 등록
  - G. 기본 게시판만 있을 때 `BOARD_FALLBACK`으로 등록 + 수동 안내 출력
  - H. 폼 미발견(manualform) → exit 7이 아니라 수동 개설 안내 배너 → 개설 감지 → 5편 등록
  - I. savejeong notexists → 경제/금융 > 보험 소분류·자동승인·slug `savejeongins` → 5편 등록
  - J. 가입 설정이 ‘공개(가입 승인)’로 돼 있으면 → ‘공개 카페(바로 가입)’ 옵션을 클릭해 변경
  - K. 소분류 로딩 지연(disabled 3회) → 기다렸다가 ‘재테크’ 선택
  - L. SmartEditor ONE 본문 `\u200b`·`\u00a0`·`\r` 팽창(1,339자→1,361자 오탐) → 오탐 없이 5편 등록
  - M. 실제 글쓰기 화면 재현 — 페이지 전체 450자(공백 제외, GNB·툴바·placeholder) + `.se-main-container` 없음 + rect[-9999] contenteditable 함정 + 1px about:blank iframe 포커스에서 `.se-component.se-text .se-text-paragraph` 만 읽고 써서 5편 등록(게시판 버튼 일치 포함)
  - N. SE ONE 본문 확인 실패 → exit 7 + `diag_body_*.json` 에 `editableInfo`(IFRAME activeElement·offscreen 함정)·`bodySelector`(.se-component.se-text .se-text-paragraph)·`bodyKind` 기록
  - O. 이전 본문이 남은 글쓰기 화면 → `Control+A`·`Backspace` 는 본문 포커스(focus=body, 숨은 iframe)에서만 눌리고 제목 5편은 그대로 유지
  - P. 글쓰기 화면 게시판 버튼이 `자유게시판선택됨` 으로 시작 → 버튼 클릭 → 목록에서 목표 게시판 5편 모두 선택
  - Q. 문단 없이 오프스크린 contenteditable 함정(rect -9999)만 있을 때 → 함정을 고르지 않고 placeholder 로(exit 7 + bodyKind=se-one-placeholder)
  - R. 글쓰기 화면 게시판 목록에 목표 게시판이 없음 → 현재 선택된 자유게시판으로 `BOARD_FALLBACK(글쓰기 화면)` 안전 등록
  - S. 2026-12-23 16:23 진단 재현 — SE ONE 본문 래퍼 `data-a11y-title="본문"` + 제목 영역(`data-a11y-title="제목"`) 문단 decoy → 제목 문단은 건너뛰고 본문 문단(`.se-component.se-text .se-text-paragraph`)을 골라 5편 등록(제목 보호 유지)
  - F. `--selftest` / `--plan` 정상

### 6-1. AI 교차검토 반영 (2026-12-23 — 4AI 실제 호출)

제미나이(무료 API `gemini-3.5-flash-lite`) · 지피티 웹 · 클로드 웹 · 퍼플렉시티 웹 4곳을 실제로 호출해 받은 검토 의견만 반영했습니다(원문: `downloads/naver-cafes-20261223/ai-cross-review-20261223.md`).

- 반영: ① `probeCafeViaHttp` euc-kr·utf-8 두 디코딩 모두에서 not-found 확인 + **cafeId 필수**(200+글자수만으로 성공 판정하지 않음) + fetch 6초 제한 ② 개설 화면 재이동 직전 HTTP 재확인 ③ manualMode 재입력은 빈 칸만(`keepExisting`) ④ 제목 영역 `contenteditable` 은 본문 후보에서 제외 ⑤ 본문 검증(정규화 후 일치 또는 92~108%+유사도 95%+앞 24자+뒤 16자), 폴백마다 매번 비우기 ⑥ 등록 직전 `publishing` 저장 → 재실행 자동 스킵 ⑦ `run.lock` 동시 실행 방지 ⑧ 금지어 NFC 정규화·공백 제거 검사 + 회사명 추가(신한·농협·롯데·라이나·AIA 등) ⑨ 임시저장 불러오기 dialog 는 취소.
- 2026-12-23 추가 수정(실행 로그 반영): ① 본문 입력 검증 오탐 수정 — SmartEditor ONE 이 `\u200b` 등으로 1,339자를 1,361자로 읽어 실패하던 문제(정규화 + 92~108%·유사도 95%·앞뒤 문구), mock L 회귀 테스트 추가 ② 카페 개설 완료 대기 180초 → **300초(5분)**.
- 2026-12-23 두 번째 실행 진단(`diag_body_savejeongins_notice_20261223-152457.json`) 반영: ③ 본문 타깃을 SmartEditor ONE 실측 구조 `.se-main-container .se-component.se-text .se-text-paragraph` 로 고정(placeholder 문단 우선 → `.se-placeholder[placeholder="내용을 입력해주세요"]` 부모 클릭 폴백) ④ 읽기가 페이지 전체 `document.body.innerText`(450자: GNB·툴바·안내문)로 폴백해 450/1,339 로 읽히던 것 수정 — 이제 `.se-text-paragraph` 들만 읽고 placeholder/.a11y 문구 제외 ⑤ 클릭 전 `scrollIntoViewIfNeeded` + 실제 마우스 클릭 + activeElement/placeholder 확인, diag 에 `editableInfo` 추가, mock M·N 회귀 테스트 추가.
- 2026-12-23 16:23 진단(`diag_editor_savejeongins_notice_20261223-154840.json`, editableInfo 실측) + 4AI(제미나이·지피트·클로드·퍼플렉시티) 교차검토 반영: ⑥ **`.se-main-container` 제거** — 카페 SE ONE에는 없어 `hasBody:false` 가 났음. 셀렉터를 `.se-component.se-text .se-text-paragraph` 로 고정 ⑦ **rect[-9999] contenteditable 함정 제외**(`isUsableOnScreen`) ⑧ **1px about:blank iframe 포커스 판정**(`isEditorFocusOk`: IFRAME → contentDocument.body/activeElement contenteditable, 제목·오프스크린은 제외) ⑨ **iframe 입력 버퍼 글자로 본문 검증하지 않음**(거짓 성공 방지 — 문단 DOM만 읽음), placeholder 제거는 `.se-placeholder` 가 붙은 문단에만 적용 ⑩ **본문 비우기 제목 보호**: `Control+A`·`Backspace` 직전 포커스 재확인·isTitle 차단, 누른 뒤 실제로 비었는지 재확인(`cleared` 정확히), 못 비우면 입력 중단(`clear-failed`) ⑪ 클릭 실패 시 문단 재탐색(fresh locator), 제목 포커스여도 placeholder 재시도 ⑫ **글쓰기 화면 게시판 확인**(`ensureWriteBoard`: 버튼 한 번 클릭 → `role=option` 우선 목록에서 목표 게시판 클릭 → 재확인, 없으면 `BOARD_FALLBACK(글쓰기 화면)`) ⑬ mock 회귀 O·P·Q·R + selftest 단위 검사 추가.
- 2026-12-23 16:23 진단(`diag_editor_savejeongins_notice_20261223-162312.json` — `hasBody:false, bodySelector:null`, 같은 시점 화면에 `.se-component.se-text`·`.se-text-paragraph`·`.se-placeholder`·1px iframe 이 모두 보이는데도) 반영: ⑭ **제목 제외 셀렉터의 값 없는 `[data-a11y-title]` 제거** — SmartEditor ONE 은 모든 컴포넌트 래퍼에 `data-a11y-title` 을 붙인다(제목=`제목`, 본문=`본문`, 구분선=`구분선` …). 값 없는 `[data-a11y-title]` 로 제외하니 본문 문단 조상의 `[data-a11y-title="본문"]` 까지 "제목 영역"으로 걸러져 `findSeOneBody` 가 null → 40초 타임아웃이 났다. 이제 `[data-a11y-title='제목']` 만 제외한다(`SE_ONE_TITLE_EXCLUDE` + `readSeOneBody`·`editorFocusState` 의 `TITLE`, 3곳). ⑮ mock SE ONE 부모 체인에 `data-a11y-title="본문"` 추가 + mock 이 `el.closest()` 를 실제 `parents` 체인으로 판정(예전에는 null→false 라 제외가 한 번도 동작하지 않음) + 회귀 **S**(제목 영역 `data-a11y-title="제목"` 문단 decoy 는 건너뜀) + selftest 가드 추가. 수정 전 코드에서는 mock M·N·O·P·R·S 가 실제와 같은 `code=7 제목=OK, 본문=없음` 로 실패(37 FAIL)했고, 수정 후 A~S 전부 통과.
- 확인된 것 / 남은 것: 실제 로그인 글쓰기 화면의 제목(`textarea[placeholder="제목을 입력해주세요"]`)·본문 영역(`내용을 입력해주세요` / `본문 컴포넌트 빈 줄` — SmartEditor ONE)·iframe 포커스·-9999 함정·게시판 버튼(`자유게시판선택됨`)·페이지 전체 테스트 450자·실패 지점은 `diag_*.json` 으로 확인했습니다. 다만 본문 입력 성공·등록 클릭·등록 후 URL·게시판 드롭다운 목록 DOM 은 아직 실제 네이버에서 미검증입니다(PC 전용 원칙). 다음 실행이 실패하면 `logs\diag_*.json` 의 `editableInfo` 로 바로 보정합니다.

> 실제 네이버 대상 실행은 이 환경에서 하지 않았습니다(PC 전용 원칙). 실제 첫 실행은 열린 창에서 실명확인/만들기 버튼을 직접 눌러 주세요.
>
> `cafe_menu_setup.mjs` 의 게시판 관리 화면 구조는 2026-12-23 **Cafe studio 프런트 번들**(`board.BeLMQUIC.js` 등)에서 확인한 실제 라우트·문구·aria-label·권한 검증 규칙을 기준으로 작성했습니다. 다만 **실제 네이버 로그인 세션으로 실화면 DOM을 조작한 검증은 아직 하지 않았습니다** — 첫 실행이 실패하면 `logs\diag_menu_<slug>_<ts>.json` 의 `clickables`·`inputs`·`comboboxes`·`dialogs` 로 1회 보정합니다.
