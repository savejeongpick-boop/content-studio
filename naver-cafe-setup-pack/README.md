# 네이버 카페 2종 개설 보조 + 초기 글 5편 등록 스크립트 팩

원영님 PC에서 **한 번에** 아래 두 카페의 개설 확인/입력 보조와 초기 글 5편(공지 1 + 가입인사 안내 1 + 씨앗 글 3) 등록을 처리합니다.

| 카페 | 주소 | 사용 프로필 | 정본 데이터 |
|---|---|---|---|
| 돈이 되는 부업·재테크 노트 | https://cafe.naver.com/moneysidejob_note | `C:\myungli-profile` | `data/moneysidejob_note.json` |
| 알면 아끼는 보험·청구 노트 | https://cafe.naver.com/savejeong_ins | `C:\savejeong-profile` | `data/savejeong_ins.json` |

두 프로필은 기존에 로그인해 둔 세션을 그대로 재사용합니다(스크립트가 아이디·비밀번호를 입력하지 않음).

---

## 1. 원영님 PC 실행 명령어 (PowerShell 1줄)

**① myungli 카페 (moneysidejob_note)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe myungli
```

**② savejeong 카페 (savejeong_ins)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe savejeong
```

**③ 두 카페 순차 실행 (하나씩 창이 열리고 닫힘)**
```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-setup-pack/setup_cafe.ps1" -OutFile "$env:TEMP\setup_cafe.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe.ps1" -Cafe all
```

설치 폴더는 `C:\naver-cafe-setup\` 이고, 이미 있는 `state.json`·`logs\`·프로필은 보존됩니다. 같은 명령을 다시 실행해도 이미 올린 글은 자동으로 건너뜁니다.

---

## 2. 스크립트 팩 구성

```
naver-cafe-setup-pack/
├─ setup_cafe.ps1        ← 원클릭 설치/실행기 (pure ASCII, PowerShell 5.1)
├─ cafe_setup.mjs        ← 본체: 개설 확인→입력 보조→초기 글 5편 등록 (멱등성/진단 포함)
├─ data/
│  ├─ moneysidejob_note.json   ← 런칭팩 .md 에서 파싱한 정본 (글 5편 + 게시판 7 + 검색어 10)
│  └─ savejeong_ins.json       ← 런칭팩 .md 에서 파싱한 정본 (글 5편 + 게시판 6 + 검색어 10)
├─ tools/
│  ├─ build_data.mjs     ← .md → JSON 변환기 (재현용)
│  ├─ mock_browser.mjs   ← Playwright mock (브라우저 없이 흐름 검증)
│  └─ mock_test.mjs      ← mock 시나리오 테스트 A~G
└─ README.md
```

`setup_cafe.ps1` 이 하는 일: 팩 다운로드 → JSON 검증 → `node --check` → `playwright-core` 재사용 확인(`C:\myungli-publisher\node_modules` → `C:\savejeong-publisher\node_modules` 순, 없으면 브라우저 다운로드 없이 `npm install playwright-core` 만) → `--selftest` → `--plan` → 선택 카페 실행.

---

## 3. `cafe_setup.mjs` 동작

### 3-1. 단계 1 — 카페 존재 확인 & 개설 보조 (멱등)

1. `https://cafe.naver.com/{slug}` 접속 → HTTP 404/“존재하지 않는 카페” 문구면 **미개설**, `cafeId`·f-e/cafes 경로가 보이면 **이미 개설**로 판정하고 개설을 건너뜁니다.
2. 미개설이면 `https://cafe.naver.com/ca-fe/home/create`(네이버 PC 카페 만들기 실제 라우트 — 2026-12-23 JS 번들로 확인)로 이동해 **가능한 범위에서 자동 입력**:
   - 카페 이름(정본 값) · 카페 주소(slug) — 입력 후 “사용 가능한 이름/주소입니다.” 확인
   - 카페 주제(대분류 → 소분류) — 경제·금융 → 재테크 / 생활·건강 → 금융·보험
   - 카페 공개 설정 — **공개(가입 승인)** (실제 옵션 라벨은 ‘공개 카페(가입 승인)’라 키워드로 매칭)
   - 카페 타입 — 기본값 **일반 카페** 유지
   - 후보 주소(`/ca-fe/home/create` → `/ca-fe/create` → `section.cafe.naver.com/ca-fe/home/create`)를 차례로 시도하고, `#app`이 빈 화면(SPA 라우트 미매칭)이면 30초를 기다리지 않고 다음 후보로 넘어갑니다.
3. 아래는 스크립트가 하지 않고 **눈에 보이는 Chrome 창에서 원영님이 직접** 합니다(최대 180초 대기하며 개설 완료를 자동 감지):
   - 실명 확인(본인인증) — 안내가 뜨면 `[실명 확인하기]` 직접 클릭
   - 약관 동의·캡차·최종 **[만들기]** 버튼 클릭
   - 캡차 자동 풀이·본인인증 우회는 절대 하지 않습니다.
4. **방탄 폴백(2026-12-23 추가)**: 폼을 자동으로 찾지 못해도 바로 `exit 7`로 죽지 않습니다. 열린 창에서 카페 이름(`data.name`)·주소(`data.slug`)를 직접 입력해 [만들기]를 누르라는 안내를 띄우고 최대 180초 더 기다립니다. 입력 화면이 보이면 이름·주소 등은 그때 다시 자동으로 채워 드립니다. 개설이 확인되면 그대로 글 등록으로 이어지고, 끝내 확인되지 않을 때만 `exit 5`(개설 미확인)로 끝납니다.
5. 개설 완료를 감지하면(원래 탭 URL 변경 또는 공개 주소 HTTP 확인) `state.json`에 `created=true` 기록 후 바로 글 등록 단계로 넘어갑니다.

> 2026-12-23 이전 버전의 `code=7` 원인: `https://cafe.naver.com/ca-fe/create` 는 라우트가 매칭되지 않는 주소여서 `#app`이 `<!---->` 빈 화면으로 끝났습니다(입력 폼도 실명확인 블록도 없음). 실제 라우트는 `/ca-fe/home/create` 입니다.

> 참고: 네이버 카페 만들기 화면에는 ‘한 줄 소개·상세 소개·검색어·가입 질문’ 입력란이 없습니다(개설 후 카페 관리에서 설정). 이 값들은 JSON에 정리해 두었고, 마지막에 수동 설정 안내로 출력됩니다.

### 3-2. 단계 2 — 초기 글 5편 자동 등록

- 글 순서: `notice`(공지) → `welcome`(가입인사 안내) → `seed1` → `seed2` → `seed3`
- 게시판은 카페 홈의 메뉴 링크(`/menus/{id}`, `menuid=`)에서 이름을 매칭해 해당 메뉴의 글쓰기 화면(`/ca-fe/cafes/{cafeId}/menus/{menuId}/articles/write`)으로 이동합니다.
- **게시판이 아직 없으면**(기본 게시판만 있으면) `BOARD_FALLBACK` 로그를 남기고 사용 가능한 게시판(자유게시판 등)에 안전하게 올립니다 (`keepDefaultBoardIfMissing`). 이 경우 `state.json`의 `boardFallback=true`와 마지막 수동 안내에 표시됩니다.
- 입력: 제목(`textarea[placeholder*="제목"]`) → 본문(SmartEditor ONE `contenteditable`, 모든 프레임 탐색) → 클립보드 붙여넣기 → `insertText` → 줄 단위 타이핑 순 폴백, 길이/앞부분 검증 후 `등록` 클릭.
- **멱등성**(`state.json`):
  - 게시 전 `attempting` 기록 → 실패 시 `failed`(재실행 시 재시도) → 성공 시 `posted`(+글 주소) → 이후 재실행은 `SKIP`.
  - 결과를 확인하지 못하면 `unverified`로 저장해 자동 재시도를 막습니다(중복 방지). 카페에서 확인 후 정말 안 올라갔을 때만 `--retry-unverified`.
- **즉시 멈춤 + 진단**: 캡차 감지 → exit 6, 에디터/등록버튼/제목·본문 입력 실패 → exit 7, 결과 미확인 → exit 8. 이때 `logs\err_*.png`(스크린샷)와 `logs\diag_*.json`(URL·버튼·입력칸·본문 샘플)을 남깁니다.
- **프로필 충돌 가드**: `C:\myungli-profile` / `C:\savejeong-profile`을 쥐고 있는 Chrome 프로세스가 있으면 시작 전에 `PROFILE_BUSY`(exit 4)로 멈춥니다.

### 3-3. 옵션

| 명령 | 설명 |
|---|---|
| `--cafe myungli` / `savejeong` / `all` | 처리할 카페 (별칭 `moneysidejob_note`, `savejeong_ins` 가능) |
| `--seed-only` | 개설은 건너뛰고 글만 등록 (카페가 없으면 오류) |
| `--selftest` | JSON 구조·본문 글자수·`✔` 0건·금지어·출처 2~3줄·멱등성 로직 검사 (브라우저 안 띄움) |
| `--plan` | 현재 `state.json` 기준 상태와 다음 할 일 출력 |
| `--retry-unverified` | `unverified` 글도 다시 시도 |

### 3-4. 종료 코드

`0` OK · `1` 일반 오류 · `2` 로그인 필요 · `4` 브라우저 실패/PROFILE_BUSY · `5` 개설 미확인(시간 초과) · `6` 캡차/수동 확인 · `7` 에디터/UI 셀렉터 실패 · `8` 게시 결과 미확인

---

## 4. 콘텐츠 안전 기준 (정본 그대로)

- `savejeong_ins` 글은 **금소법 제22조 안전 원칙**에 따라 씨앗 글 3편·가입인사 안내에 **특정 보험회사명·상품명·전화번호·카톡·상담·견적·연락처 등 0건**입니다. (공지사항은 금지 규칙을 설명하는 운영 규칙 글이라 ‘상담·연락처’ 같은 단어가 규칙 문맥에서만 나오며, 회사명·전화번호는 0건입니다.)
- 출처 블록은 원영님 피드백대로 **`이 글의 기준과 출처 (YYYY.MM.DD 기준)` + 핵심 기관·법령 2줄(총 3줄)** 로 단순화했습니다. 긴 URL 나열·장문 설명 없음.
- `✔` 나열 0건, 모든 씨앗 글에 `이 글의 기준과 출처` 포함.
- `moneysidejob_note` 씨앗2는 맨 위에 “이 글에는 직접 제작·판매 중인 엑셀 템플릿 안내가 포함되어 있습니다.” 한 줄이 들어갑니다.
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

1. **실명확인(본인인증)·약관 동의·캡차·최종 [만들기] 클릭** — 창에서 직접. 스크립트는 입력값을 미리 채우고 최대 180초 대기하며 완료를 감지합니다.
2. **게시판 만들기(7개/6개)** — 개설 직후에는 기본 게시판만 자동 생성됩니다. 런칭팩의 게시판 이름·설명대로 카페 관리에서 만든 뒤, 기본 게시판에 임시 등록된 글(`BOARD_FALLBACK`)이 있으면 해당 게시판으로 옮겨 주세요.
3. **공지·가입인사 글 상단 고정** — 글 등록은 자동이지만 ‘상단 고정’은 카페 관리에서 직접 해 주세요.
4. **카페 소개·검색어·가입 질문·등업 기준 설정** — 개설 화면에 없는 항목이라 카페 관리에서 JSON 값 그대로 입력해 주세요.
5. **글 5편을 하루에 몰아 올린 경우** — 런칭팩 권장은 “씨앗 글을 하루 1편씩”이지만, 스크립트는 한 번에 5편을 등록합니다. 필요하면 `data/*.json`의 `posts` 순서를 조정하거나 등록 후 일부를 숨김 처리하세요.
6. **네이버 UI가 바뀐 경우** — 셀렉터가 안 맞으면 즉시 멈추고 `logs\diag_*.json`을 남깁니다. 그 파일을 바탕으로 셀렉터를 보정해야 합니다.

---

## 6. 검증 결과 (이 PC에서 실행한 검증)

- `node --check cafe_setup.mjs` · `tools/build_data.mjs` · `tools/mock_browser.mjs` · `tools/mock_test.mjs` 통과
- `node cafe_setup.mjs --selftest` → `SELFTEST OK: cafes=2 posts=10 (5+5) banned(savejeong seed+welcome)=0 sourceBlocks=2~3lines`
- `node tools/mock_test.mjs` → `MOCK TEST OK (A~H 전체 통과)`
  - A. existing → 5편 등록 → 재실행 시 전부 skip
  - B. not exists → 개설 폼 자동 입력(이름/주소/대분류/소분류/공개설정) → 개설 감지 → 5편 등록 → 재실행 skip (`/ca-fe/home/create` 이동 확인)
  - C. `--seed-only` + 미개설 → 개설·게시 없이 exit 1
  - D. 캡차 → exit 6 · `state=failed(CAPTCHA)` · `err_*.png`/`diag_*.json` 생성
  - E. savejeong existing → 5편 등록
  - G. 기본 게시판만 있을 때 `BOARD_FALLBACK`으로 등록 + 수동 안내 출력
  - H. 폼 미발견(manualform) → exit 7이 아니라 수동 개설 안내 배너 → 개설 감지 → 5편 등록
  - F. `--selftest` / `--plan` 정상

> 실제 네이버 대상 실행은 이 환경에서 하지 않았습니다(PC 전용 원칙). 실제 첫 실행은 열린 창에서 실명확인/만들기 버튼을 직접 눌러 주세요.
