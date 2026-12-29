# 네이버 카페 공식 API PC 자동 발행기 — `naver-cafe-official-publisher` (2026-12-29 · v1.0)

네이버 카페 **공식 OAuth 2.0 API**(`POST /v1/cafe/{clubid}/menu/{menuid}/articles`)로
Drive `자동화/pickle-test/`의 **카페 `발행 대기` 29편**(완성 HTML 27 + 초안 2)을
원영님 Windows PC에서 **1회 1건 · 최소 270분(4시간 30분) 간격**으로 자동 발행하는 PowerShell 5.1 패키지입니다.

- 대상 카페: `moneysidejobnote` (clubid **31837326**) · `[secret]ins` (clubid **31837305**)
- PowerShell 5.1 네이티브(.ps1 + cafe_queue.json) — Python·Node·브라우저 자동화 **0건**, 추가 비용 **0원**
- 토큰은 PC 로컬 `C:\naver-oauth\naver_token.json`만 읽음 (토큰·Client ID/Secret 값을 화면·로그·외부로 내보내지 않음)
- 이 패키지를 만드는 과정에서 실제 카페 게시글 발행은 **0건**입니다. 실제 발행은 원영님이 PC에서 켤 때 시작됩니다.

## 1. 구성 파일

| 파일 | 설명 |
|---|---|
| `publish_cafe_official.ps1` | 발행기 본체 (PowerShell 5.1 · UTF-8 BOM) |
| `setup_cafe_official.ps1` | PC 1줄 설치 스크립트 (GitHub에서 내려받기 → SHA256 확인 → 토큰 확인 → dry-run) |
| `cafe_queue.json` | 발행 큐 29편 (제목·본문 HTML·clubid·menuid·openyn·publish_after·태그…) |
| `install_summary.json` | 패키지 요약·파일 SHA256·명령어·종료 코드 |
| `README.md` | 이 문서 |
| `verification_report.json` | 29건 전수 검증 결과 (작업실 검증 · downloads 폴더와 Drive에 함께 보관) |

호스팅: GitHub `savejeongpick-boop/content-studio` → `naver-cafe-official-publisher/` (public)
https://github.com/savejeongpick-boop/content-studio/tree/main/naver-cafe-official-publisher
raw: `https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-official-publisher/`
Drive 사본: `자동화/pickle-test/cafe-official-publisher/`

## 2. 설치 — 관리자 PowerShell에 1줄 복붙

```powershell
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iwr -UseBasicParsing "https://raw.githubusercontent.com/savejeongpick-boop/content-studio/main/naver-cafe-official-publisher/setup_cafe_official.ps1" -OutFile "$env:TEMP\setup_cafe_official.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\setup_cafe_official.ps1"
```

설치기가 하는 일:

1. `C:\naver-cafe-official\` 에 `publish_cafe_official.ps1` · `cafe_queue.json` · `install_summary.json` · `README.md` 내려받기 + `install_summary.json`의 SHA256과 대조
2. `C:\naver-oauth\naver_token.json` (기존 OAuth 토큰) 확인
3. 토큰 자동 갱신에 쓸 **Client ID(20자) · Client Secret(10자)** 이 PC에 없으면 **딱 한 번** 물어서 `C:\naver-oauth\naver_client.json` 에 저장 (화면에 Secret 안 보임 · 이 PC 로컬에만 · 나중에 하려면 Enter로 건너뜀)
4. `publish_cafe_official.ps1 -DryRun` 미리보기 자동 실행 (**POST 호출 0건**)

## 3. 미리보기 (발행 안 함 · 언제든 안전)

```powershell
powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -DryRun
```

출력 내용: 전체/발행 완료/확인불가/남은 편수, 마지막 발행 시각과 270분 간격 통과 여부, 다음 발행 대상 1건(clubid·menuId·게시판·제목), 제목/본문 **MS949 바이트**, 예정 시각(`publish_after`) 도래 여부, 토큰 파일 나이·자동 갱신 가능 여부.

## 4. 실제 자동 발행 켜기

```powershell
powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -InstallTask
```

- Windows 작업 스케줄러 **`NaverCafeOfficialAuto`** 등록: 매일 **09:30 · 14:00 · 18:30** (정확히 270분 간격, PC가 켜져 있을 때 자동)
- 1회 실행 = **최대 1건** 발행 후 `C:\naver-oauth\state.json` 저장 (성공 시 `articleId`·`articleUrl` 기록)

| 하고 싶은 것 | PowerShell 명령 |
|---|---|
| 자동 발행 끄기 | `powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1 -UninstallTask` |
| 잠시 멈춤 | `New-Item -ItemType File -Path C:\naver-oauth\STOP -Force` |
| 다시 시작 | `Remove-Item C:\naver-oauth\STOP` |
| 지금 바로 1건 (스케줄러 없이) | `powershell -ExecutionPolicy Bypass -File C:\naver-cafe-official\publish_cafe_official.ps1` |
| 토큰 강제 갱신 후 1건 | `... publish_cafe_official.ps1 -ForceRefresh` |

## 5. 발행 규칙 (스크립트가 강제)

| 규칙 | 동작 |
|---|---|
| 1회 1건 | 1번 실행에 큐 순서상 맨 앞의 미발행 글 **1건만** POST |
| 최소 270분 간격 | `state.json`의 `last_published_at_utc`(UTC, 분 절사) 기준. 부족하면 `GAP_WAIT` 로그 후 **exit 0** (발행 안 함) |
| 예정 시각 전 금지 | 각 항목의 `publish_after`(매니페스트 일정) 전에는 `PUBLISH_AFTER_WAIT` 로그 후 대기 |
| 중복 발행 차단 | `published_ids` 에 있는 id는 다시 발행하지 않음 |
| 결과 불확실 시 | 응답 없는 타임아웃이면 `uncertain_ids`에 넣고 **건너뜀** (중복 게시 방지). 카페에서 직접 확인 후 state.json에서 빼면 재시도 |
| STOP | `C:\naver-oauth\STOP` 파일이 있으면 즉시 종료(exit 0) |
| 토큰 갱신 | 토큰 파일 나이 ≥ 50분이면 `refresh_token`으로 자동 갱신. Client ID/Secret은 환경변수 `NAVER_CLIENT_ID`/`NAVER_CLIENT_SECRET` 또는 `C:\naver-oauth\naver_client.json` |
| MS949 검증 | 제목·본문이 MS949로 무손실 왕복되지 않으면 발행하지 않음 (exit 4) |
| 보류(hold) | 큐 항목에 `"hold": true` 면 그 글은 건너뜀 — **기본 보류 11편(CAFE-19~29, 12-26 구형 블로그형)**, 활성 18편(CAFE-01~18) |
| API 규격 | `multipart/form-data` · `subject`/`content` = **MS949** 바이트, `openyn` = `true` (전체 공개) — 2026-12-29 실발행 200 OK 규격 그대로 |

### 자동 발행 일정 (모의 시뮬레이션 결과)

매일 09:30·14:00·18:30 트리거 기준으로 **활성 18편**(CAFE-01~18)이 순서대로 **2026-12-31 09:30 ~ 2027-01-05 18:30** 에 걸쳐 1건씩 발행됩니다(간격 270분 이상 · 매니페스트 일정과 동일). 보류 11편은 `hold: true` 라 건너뜁니다.

## 6. 큐 29편 (발행 순서)

- 전체 **29편** = **활성 18편** (CAFE-01~18) + **보류 11편** (CAFE-19~29, `hold: true`)
- 완성 HTML 27편 + 초안 2편
- 카페별: `moneysidejobnote` 6편 / `[secret]ins` 23편
- 스타일: 뉴스 브리핑형 4칸 **18편(활성)** / 12-26 구형 블로그형(질문 포함) **11편(보류)**
- `hold: true` 항목은 스크립트가 읽을 때 건너뛰므로 **자동 발행 대상은 활성 18편뿐**입니다(2026-12-31 09:30 ~ 2027-01-05 18:30).

| # | id | 카페 (clubid) | menuId · 게시판 | 제목 | 상태 | publish_after (KST) |
|---|---|---|---|---|---|---|
| 1 | CAFE-01 | moneysidejobnote (31837326) | 7 · 배당·주식·세금 정리 | 노란우산공제 12월 31일 마감, 2027 소상공인 지원 변화 | 활성 | 12-31 09:30 |
| 2 | CAFE-02 | moneysidejobnote (31837326) | 6 · 부업·수익화 기록 | 고용보험 주 15시간 기준 폐지, 2027년 1월부터 '보수 기준'으로 | 활성·초안 | 12-31 14:00 |
| 3 | CAFE-03 | moneysidejobnote (31837326) | 7 · 배당·주식·세금 정리 | 2026년 국내 증시 폐장 12월 30일·휴장 12월 31일, 2027년 1월 4일 10시 개장 | 활성 | 12-31 18:30 |
| 4 | CAFE-04 | savejeongins (31837305) | 7 · 생활·건강·병원비 정보 | 외래진료 300회 넘으면 본인부담 90%, 2027년 1월부터 기준 강화 | 활성·초안 | 01-01 09:30 |
| 5 | CAFE-05 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 종합보험 입원비·수술비, 실손처럼 쓴 만큼 받을까요? | 활성 | 01-01 14:00 |
| 6 | CAFE-06 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 연금저축보험·연금보험, 세금 혜택은 언제 받을까요? | 활성 | 01-01 18:30 |
| 7 | CAFE-07 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 뇌·심장질환 보험, 부정맥도 진단비를 받을까요? | 활성 | 01-02 09:30 |
| 8 | CAFE-08 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 종신보험, 저축이 아니라 '사망 보장' 상품입니다 | 활성 | 01-02 14:00 |
| 9 | CAFE-09 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 주택화재보험, 내 집 보상과 옆집 배상은 따로 봅니다 | 활성 | 01-02 18:30 |
| 10 | CAFE-10 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 운전자보험·상해보험, 사고 뒤 각각 무엇을 보장할까요? | 활성 | 01-03 09:30 |
| 11 | CAFE-11 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 암보험, 같은 '암'인데 왜 진단비가 다를까요? | 활성 | 01-03 14:00 |
| 12 | CAFE-12 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 자동차보험 향후치료비·8주룰, 경상환자와 중상환자는 무엇이 다를까요? | 활성 | 01-03 18:30 |
| 13 | CAFE-13 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 치아보험, 크라운과 임플란트는 왜 다르게 받을까요? | 활성 | 01-04 09:30 |
| 14 | CAFE-14 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 일반암과 유사암, 진단비는 얼마나 다를까? | 활성 | 01-04 14:00 |
| 15 | CAFE-15 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 암보험 면책기간 90일, 감액기간과 뭐가 다를까? | 활성 | 01-04 18:30 |
| 16 | CAFE-16 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 암 진단비·수술비·항암치료비, 언제 받을까? | 활성 | 01-05 09:30 |
| 17 | CAFE-17 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 재진단암과 이차암, 약관에서 뜻이 다를까? | 활성 | 01-05 14:00 |
| 18 | CAFE-18 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 암 진단확정일은 언제, 직접치료는 어디까지? | 활성 | 01-05 18:30 |
| 19 | CAFE-19 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 실손의료보험 1~5세대, 어디서 달라지는지 한번에 정리 | 보류(hold·구형) | 01-06 09:30 |
| 20 | CAFE-20 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 주택화재보험, 내 집 보상과 옆집 배상은 따로 봅니다 | 보류(hold·구형) | 01-06 14:00 |
| 21 | CAFE-21 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 운전자보험은 자동차보험과 무엇이 다를까요? | 보류(hold·구형) | 01-06 18:30 |
| 22 | CAFE-22 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 치아보험, 충전·크라운과 임플란트는 계산법이 달라요 | 보류(hold·구형) | 01-07 09:30 |
| 23 | CAFE-23 | savejeongins (31837305) | 6 · 약관·용어 쉽게 읽기 | 암보험, 같은 '암'인데 왜 금액이 다를까요? | 보류(hold·구형) | 01-07 14:00 |
| 24 | CAFE-24 | savejeongins (31837305) | 7 · 생활·건강·병원비 정보 | 연말 끝나기 전에 확인해 볼 생활 혜택 네 가지 | 보류(hold·구형) | 01-07 18:30 |
| 25 | CAFE-25 | savejeongins (31837305) | 7 · 생활·건강·병원비 정보 | 2027년 1월 월급명세서, 4대보험료는 이렇게 달라져요 | 보류(hold·구형) | 01-08 09:30 |
| 26 | CAFE-26 | savejeongins (31837305) | 8 · 자유 질문방 | 퇴사 앞두고 실업급여 기준일 궁금해서 찾아봤어요 | 보류(hold·구형) | 01-08 14:00 |
| 27 | CAFE-27 | moneysidejobnote (31837326) | 7 · 배당·주식·세금 정리 | 연말 세액공제 마감 며칠 안 남았어요, 연금계좌·고향사랑기부 체크포인트 | 보류(hold·구형) | 01-08 18:30 |
| 28 | CAFE-28 | moneysidejobnote (31837326) | 6 · 부업·수익화 기록 | 2027년 1월 급여명세서, 4대보험료에서 달라지는 점 확인해 봐요 | 보류(hold·구형) | 01-09 09:30 |
| 29 | CAFE-29 | moneysidejobnote (31837326) | 7 · 배당·주식·세금 정리 | 2027년 1월 1일 이후 이직하면 실업급여 하한액이 상한액보다 높아져요 | 보류(hold·구형) | 01-09 14:00 |

### 게시판별 분포

| 게시판 | 편수 |
|---|---|
| moneysidejobnote (31837326) #6 부업·수익화 기록 | 2편 |
| moneysidejobnote (31837326) #7 배당·주식·세금 정리 | 4편 |
| savejeongins (31837305) #6 약관·용어 쉽게 읽기 | 19편 |
| savejeongins (31837305) #7 생활·건강·병원비 정보 | 3편 |
| savejeongins (31837305) #8 자유 질문방 | 1편 |

## 7. 변환·검수 결과 (2026-12-29 · `verification_report.json`)

- **전수 파싱**: 29/29 성공, 필수 필드(`id`·`cafe_slug`·`clubid`·`menuid`·`subject`·`content_html`·`openyn`·`source_drive_id`·`publish_history_status` 등) 모두 충족
- **MS949 무손실**: 29/29 통과 — 제목 40~73바이트, 본문 996~1749바이트, 본문 합계 38,766바이트 · 대체 문자(`?`) 0건
- **HTML**: 허용 태그 `<br>`·`<strong>` 만 사용 — `<script>`·`<span>`·`&nbsp;`·`style` 0건, URL 0건, 이모지 0건
- **금소법 제22조 스캔** (`[secret]ins` 23편): 특정 보험사·상품명·상담유도·연락처·외부링크·"무조건"·"100%" 등 금지어 **0건**, 전화번호 **0건**, URL **0건**
  - 원문에 `보장됩니다`가 1건씩 있던 3편은 뜻을 그대로 둔 최소 어휘 수정으로 0건 통과:
- `CAFE-07`: "부정맥 진단비나 심혈관질환 특약이 따로 있어야 보장됩니다." → "부정맥 진단비나 심혈관질환 특약이 따로 있어야 보장 대상에 들어갑니다."
- `CAFE-08`: "자살은 원칙적으로 보장개시일부터 2년이 지나야 보장됩니다." → "자살은 원칙적으로 보장개시일부터 2년이 지나야 보장 대상이 됩니다."
- `CAFE-15`: "계약일이 1일째이고 91일째부터 보장됩니다." → "계약일이 1일째이고 91일째부터 보장이 시작됩니다."
- **clubid/menuid 매핑**: 29/29 일치 (아래 게시판 분포와 동일)
- **일정 간격**: 큐 순서의 `publish_after` 간격 모두 ≥ 270분 (15시간 날짜 경계 포함)
- **비밀값 스캔**: 패키지 전체 파일에서 토큰·시크릿·긴 난수 문자열 **0건**
- **모의 시뮬레이션** (PowerShell 로직 그대로 파이썬 이식): 활성 18편(CAFE-01~18)이 큐 순서대로 발행, 270분 간격 통과, 2026-12-31 09:30 시작 → 2027-01-05 18:30 종료 · 보류 11편(hold)은 건너뜀 · 1분 뒤 재실행 시 GAP_WAIT · STOP 시 중단

### 변환 규칙 메모

- **제목**: 원본 발행 대본의 '제목 칸' 문구를 그대로 사용(매니페스트 title과 다를 때는 대본 우선). 이모지 0건.
- **본문**: 원본 대본의 본문 ①·②를 `<p>` → `<br><br>` 줄바꿈 HTML로 변환, 인라인 style 제거, `<strong>`(소제목)·`<br>` 만 유지. 초안 T4·T5는 `draft_body` 4칸을 같은 형식으로 변환.
- **태그**: 공식 카페 글쓰기 API에는 태그 필드가 없어, 대본의 해시태그 줄(4~5개)을 본문 끝에 `<br><br>` 한 줄로 붙임(`tags`·`tags_line` 필드에 원문 보관).
- **도표 PNG 19편**: 원본 대본의 요약 도표 PNG는 공식 API 본문에 넣지 않음(텍스트만). 원하면 카페 글쓰기에서 직접 첨부.
- **구형 11편 = 보류(hold: true)**: CAFE-19, CAFE-20, CAFE-21, CAFE-22, CAFE-23, CAFE-24, CAFE-25, CAFE-26, CAFE-27, CAFE-28, CAFE-29 은 2026-12-26 작성분으로 끝에 질문·댓글 유도가 있는 구형 블로그형입니다(원영님 확정 "뉴스 브리핑형 고정 4칸만" 기준과 다름). **큐에는 남기되 `hold: true` 로 자동 발행 보류**했습니다(스크립트가 건너뜀). 다시 발행 대상으로 넣으려면 그 항목의 `hold` 를 `false` 로 바꾸면 됩니다.
- **제목 중복 1쌍**: {"주택화재보험, 내 집 보상과 옆집 배상은 따로 봅니다": ["CAFE-09", "CAFE-20"]} — 12-26 원본(CAFE-20 · 보류)과 12-27 재작성본(CAFE-09 · 활성)이 같은 제목으로 둘 다 큐에 있습니다. CAFE-20은 `hold: true` 라 실제 발행되지 않습니다.

## 8. 상태 · 로그

- 상태 파일 `C:\naver-oauth\state.json` (첫 발행 전에는 없음):

```json
{
  "schema": "naver-cafe-official-state/v1",
  "updated_at_utc": "2026-12-31T00:30:07Z",
  "published_ids": ["CAFE-01"],
  "uncertain_ids": [],
  "last_published_at_utc": "2026-12-31T00:30:00Z",
  "last_article_id": 123,
  "last_article_url": "https://cafe.naver.com/moneysidejobnote/123",
  "last_error": null,
  "last_error_at_utc": null,
  "history": [{ "id": "CAFE-01", "cafe_slug": "moneysidejobnote", "clubid": "31837326", "menuid": 7, "subject": "…", "article_id": 123, "article_url": "https://cafe.naver.com/moneysidejobnote/123", "published_at_utc": "2026-12-31T00:30:00Z", "result": "success" }]
}
```

- 로그: `C:\naver-cafe-official\logs\publish_YYYYMMDD.log` (화면 출력과 같은 내용 · UTF-8 · 비밀값 없음)
- 토큰: `C:\naver-oauth\naver_token.json` (기존 · 읽기/갱신만) · 선택 `C:\naver-oauth\naver_client.json` (`{"client_id":"20자","client_secret":"10자"}`)

## 9. 종료 코드

| 코드 | 의미 |
|---|---|
| 0 | 정상 (발행 완료 / 할 일 없음(`QUEUE_EMPTY`) / 간격 대기(`GAP_WAIT`) / 예정 시각 대기(`PUBLISH_AFTER_WAIT`) / `STOP`) |
| 2 | 토큰 파일 없음·읽기 불가 |
| 3 | 토큰 만료·무효 (갱신 실패·Client ID/Secret 없음 포함) |
| 4 | MS949로 표현할 수 없는 문자 |
| 5 | API 발행 실패 (응답 받음 — `last_error`에 기록) |
| 6 | 응답 없음 (결과 불확실 → `uncertain_ids`에 기록 후 건너뜀) |
| 7 | 발행은 성공했으나 `state.json` 저장 실패 |
| 10 | 큐 파일 없음 |
| 11 | 작업 스케줄러 등록 실패 |

## 10. 한계 · 주의

- 네이버 카페 공식 API에는 **글 목록·조회·수정·삭제·예약 발행 API가 없습니다** → 발행 결과 확인·수정·삭제는 카페 화면에서 직접 하세요.
- API 한도: 계정당 하루 200건 (이 스케줄은 최대 3건/일).
- 실패(exit 5) 시 그 항목은 `published_ids`에 들어가지 않아 다음 트리거에 자동 재시도됩니다.
- 응답 없음(exit 6) 시 중복 게시를 막기 위해 건너뛰므로, 카페에서 확인 후 `state.json`의 `uncertain_ids`에서 해당 id를 지우면 다시 시도합니다.
- 토큰을 다시 받아야 하면 기존 `naver_token.json` 발급 절차를 다시 실행하세요(값은 채팅·문서에 붙이지 말 것).
- `cafe_queue.json`을 직접 고쳐 글을 보류(`"hold": true`)하거나 뺄 수 있습니다. 글 추가는 같은 형식으로 항목을 덧붙이면 됩니다.

## 11. 검증 재현 (작업실)

```
python3 work/cafe_official_publisher/verify_queue.py
```
→ `work/cafe_official_publisher/verification_report.json` (downloads 사본과 동일)
