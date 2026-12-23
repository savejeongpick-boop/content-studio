#!/usr/bin/env node
// tools/design_mock_test.mjs
// cafe_design_setup.mjs 를 mock Playwright(tools/design_mock_browser.mjs)로 검증한다.
//
//   A. fresh        : myungli 카페 → 타이틀·대문·아이콘 3종 업로드/적용/검증 + state + layout
//   A2. rerun       : 같은 home 재실행 → 업로드 0 (타이틀·대문·아이콘 existing skip, 멱등성)
//   B. savejeong    : savejeong 카페 → savejeong 자산·프로필 확인
//   C. all          : --cafe all → 두 카페 6장, 프로필 2개 각각 사용
//   D. dry-run      : --dry-run → 업로드/적용/저장 0, 계획만
//   E. titleexists  : 기존 타이틀(주인 확인 불가) → exit 9 차단 + 명시 로그 + diag + state blocked
//   F. replaceTitle : 같은 상황 + --replace-title → 강제 교체 exit 0
//   G. titleold     : state 에 "우리 이전 시안" 기록 + 기존 타이틀 → 교체 허용 exit 0
//   H. spaslow      : SPA 로딩 지연(타이틀 disabled·Studio 기본 정보 크롬만) → 결정 상태까지 대기 후 성공
//   H2. cropslow    : 크롭 대화상자 '완료' disabled 지연 → 활성화까지 대기 후 성공
//   I. titleapplydisabled : '바로적용' 이 계속 disabled → exit 7 + diag (즉시 실패 아님, 대기 후 실패)
//   J. titleuploadfail    : 업로드 실패 알림 → exit 7 + diag
//   K. notitlebtn   : 타이틀 화면에 버튼·파일입력 없음 → 후보 순회 후 exit 7 + diag(tried)
//   L. gatefail     : 대문 저장 실패 알림 → exit 7 + diag
//   M. gateentry    : 대문 목록('대문 만들기') → 진입 → 편집 → 저장 → 레이아웃
//   N. nolayout     : 레이아웃에 대문 선택 항목 없음 → exit 0 + layout-skipped 경고
//   O. iconuploadfail : 크롭 '완료' 후 업로드 실패 알림 → exit 7 + diag
//   P. iconsavefail   : 기본 정보 저장 실패 → exit 7 + diag
//   Q. iconphony      : 저장 성공 알림만 뜨고 반영 안 됨 → exit 8 + state unverified
//   R. noiconbtn      : Studio 기본 정보에 편집 버튼 없음 → 후보 순회 후 exit 7 + diag
//   S. legacyicon     : Studio 기본 정보 불가 → 레거시 ManageBaseInformation.nhn 폴백으로 성공
//   T. nologin        : NID_AUT/NID_SES 없음 → exit 2 (페이지 이동 0)
//   U. loginredirect  : 관리 페이지가 로그인으로 이동 → exit 2 + diag
//   V. diagstuck      : 모든 후보가 작업 UI 없음 → exit 7 + diag 구조(frames·tried·스냅샷) 회귀
//   W. noasset        : assets/design 없는 폴더의 스크립트 사본 → exit 3 (파일 없음)
//   X. selftest       : --selftest 통과
//   Y. 실측 진단 3종 회귀 (2026-12-23 diag_design_savejeongins_title/gate/icon JSON 구조 그대로 재현)
//     Y1 realtitle   : 타이틀 — '사진 첨부하기'(clickables 에 없음 label) · input#uploadLogo · 업로드 전에도 활성인 '바로적용'
//                       · 업로드 미리보기 지연 · 결과는 네이티브 alert()(DOM alertdialog 아님) → 업로드 기다린 뒤 적용 + 재조회 검증 OK
//     Y2 realtitle 재실행 → existing(skip), 업로드 0
//     Y3 realtitleours : state 없이 이미 우리 타이틀만 적용된 상태(파일명 확인) → exit 9 가 아니라 skip(OK)
//     Y4 realgate    : 대문 — 프레임6 '사진' 링크 → 포토업로더 팝업 창에서 파일 선택·'올리기' → 프레임9 삽입 → 메인 '바로적용' 저장 → 레이아웃 대문 사용
//     Y5 realgate 재실행 → skip, 업로드/저장 0
//     Y6 realicon    : 아이콘 — 저장 버튼은 '수정하기', 함정 '등록'(검색어) 은 클릭하지 않음 → 저장·재조회 검증 OK
//     Y7 realicon 재실행 → skip
//     Y8 realiconintro : 소개 필수 검증 알림이 뜨면 카페 데이터 소개로 채우고 재저장 (2차: 저장 전 미리 채움)
//   Z. 2차 실측 진단 회귀 (2026-12-23T11:25~11:27Z diag_round2)
//     Z1 titleopaque        : 타이틀 img src 깨짐(undefined) + 카페 메인에 우리 파일명 → skip(OK), 교체 0
//     Z2 titleopaquenoimg   : 카페 메인엔 우리 파일명 없음 + state 시도 기록(stage=title-apply, 같은 sha) + '등록한 사진' 신호 → ours-attempted skip
//     Z3 titleopaqueunknown : 위 근거 전무 → 기존처럼 exit 9 차단
//     Z4 realgate2          : 포토업로더 팝업 확인 버튼이 이미지 링크(ariaLabel '확인' 만) → 눌러서 업로드·삽입·저장
//     Z5 realiconr2         : 소개 칸 라벨 '카페 설명 *' · 빈 채로 저장하면 조용히 실패 → 저장 전에 미리 채우고 성공
//     Z6 realiconr2 재실행 → skip
//
// 사용: node tools/design_mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_design_setup.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "design_mock_browser.mjs");
const SETUP_MOD = await import(pathToFileURL(SCRIPT).href);

const FILES = {
  myungli: { title: "myungli-title-1080x260.png", gate: "myungli-gate-860x380.png", icon: "myungli-icon-300.png" },
  savejeong: { title: "savejeong-title-1080x260.png", gate: "savejeong-gate-860x380.png", icon: "savejeong-icon-300.png" },
};
const SLUG = { myungli: "moneysidejobnote", savejeong: "savejeongins" };

let failures = 0;
const results = [];

function assert(cond, msg) {
  if (cond) results.push("  PASS " + msg);
  else {
    failures++;
    results.push("  FAIL " + msg);
  }
}

function freshHome(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-design-mock-" + name + "-"));
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  return dir;
}

function listFiles(dir, prefix, ext) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && (!ext || f.endsWith(ext)))
      .map((f) => path.join(dir, f));
  } catch (e) {
    return [];
  }
}

function runCase(name, { scenario, args, home, extraEnv, script }) {
  const logPath = path.join(home, "mock_events_" + name + ".jsonl");
  const env = {
    ...process.env,
    ...(extraEnv || {}),
    CAFE_DESIGN_HOME: home,
    CAFE_DESIGN_MOCK_BROWSER: MOCK,
    CAFE_DESIGN_MOCK_SCENARIO: scenario,
    CAFE_DESIGN_MOCK_LOG: logPath,
    CAFE_DESIGN_TIMEOUT_SCALE: "0.01",
    CAFE_DESIGN_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_DESIGN_PROFILE_SAVEJEONG: path.join(home, "savejeong-profile"),
    CAFE_DESIGN_HEADLESS: "1",
  };
  delete env.CAFE_DESIGN_DIR;
  const r = spawnSync(process.execPath, [script || SCRIPT, ...args], { env, encoding: "utf8", timeout: 60000, cwd: home });
  let events = [];
  try {
    events = fs
      .readFileSync(logPath, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch (e) {}
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));
  } catch (e) {}
  let store = null;
  try {
    store = JSON.parse(fs.readFileSync(path.join(home, "design_mock_store.json"), "utf8"));
  } catch (e) {}
  const diag = listFiles(path.join(home, "logs"), "diag_design_", ".json");
  const png = listFiles(path.join(home, "logs"), "err_design_", ".png");
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state, store, home, diag, png, logPath };
}

function countEvents(events, type) {
  return events.filter((e) => e.type === type).length;
}
function ofType(events, type) {
  return events.filter((e) => e.type === type);
}
function tailOf(r) {
  return (r.stderr || "").slice(-600) + " | " + (r.stdout || "").slice(-900);
}
function partState(r, cafeKey, part) {
  try {
    return r.state.cafes[SLUG[cafeKey]].designSetup.parts[part];
  } catch (e) {
    return null;
  }
}

// ---------------- A. fresh myungli
{
  const home = freshHome("A");
  const r = runCase("A", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const ut = ofType(r.events, "uploadTitle");
  const ug = ofType(r.events, "uploadGate");
  const ui = ofType(r.events, "uploadIcon");
  assert(ut.length === 1 && ut[0].fileName === FILES.myungli.title, `타이틀 업로드 1건 (${FILES.myungli.title})`);
  assert(ug.length === 1 && ug[0].fileName === FILES.myungli.gate, `대문 업로드 1건 (${FILES.myungli.gate})`);
  assert(ui.length === 1 && ui[0].fileName === FILES.myungli.icon && ui[0].via === "studio", `아이콘 업로드 1건 (${FILES.myungli.icon}, Studio base-info)`);
  assert(countEvents(r.events, "applyTitle") === 1 && countEvents(r.events, "saveGate") === 1 && countEvents(r.events, "saveIcon") === 1, "적용/저장: 타이틀 1 · 대문 1 · 아이콘 1");
  assert(countEvents(r.events, "layoutApplied") === 1, "레이아웃(대문 사용) 적용 1건");
  const st = r.store && r.store["31837326"];
  assert(!!st && st.title.applied && st.title.fileName === FILES.myungli.title, "store: 타이틀 적용됨");
  assert(!!st && st.gate.created && st.gate.fileName === FILES.myungli.gate && st.gate.layoutOn === true, "store: 대문 저장 + 레이아웃 대문 사용 ON");
  assert(!!st && st.icon.fileName === FILES.myungli.icon && st.icon.src.includes("cafeMobileIcon"), "store: 아이콘 반영됨");
  const pt = partState(r, "myungli", "title");
  const pg = partState(r, "myungli", "gate");
  const pi = partState(r, "myungli", "icon");
  assert(!!pt && pt.status === "done" && pt.file === FILES.myungli.title && /^[0-9a-f]{64}$/.test(pt.sha256 || ""), "state: title done + sha256");
  assert(!!pg && pg.status === "done" && pg.layoutApplied === true, "state: gate done + layoutApplied=true");
  assert(!!pi && pi.status === "done" && pi.appliedSrc.includes("cafeMobileIcon"), "state: icon done + appliedSrc");
  const launch = r.events.find((e) => e.type === "launch");
  assert(!!launch && launch.profile.endsWith("myungli-profile"), "launch 프로필 = myungli-profile");
  assert(r.stdout.includes("via=legacy-title"), "진입 경로 title = legacy-title (ManageLogoUserImageView.nhn)");
  assert(r.stdout.includes("via=legacy-gate-editor"), "진입 경로 gate = legacy-gate-editor (ManageGateEditor.nhn)");
  assert(r.stdout.includes("via=studio-base-info"), "진입 경로 icon = studio-base-info (/operation/base-info)");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
  assert(/SUMMARY/.test(r.stdout) && r.stdout.includes("myungli/title: OK") && r.stdout.includes("myungli/gate: OK") && r.stdout.includes("myungli/icon: OK"), "요약 출력 OK (3파트)");
  assert(r.stdout.includes("레이아웃(대문 사용): 적용"), "요약에 레이아웃(대문 사용) 적용 표시");
  assert(!JSON.stringify(r.store).includes("savejeong"), "myungli 실행에 savejeong 자산 없음");

  // ---------------- A2. rerun (idempotent)
  const r2 = runCase("A2", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  assert(r2.status === 0, `재실행 exit 0 (got ${r2.status}) ${r2.status !== 0 ? tailOf(r2) : ""}`);
  assert(ofType(r2.events, "uploadTitle").length === 0 && ofType(r2.events, "uploadGate").length === 0 && ofType(r2.events, "uploadIcon").length === 0, `재실행 업로드 0건 (got ${ofType(r2.events, "uploadTitle").length + ofType(r2.events, "uploadGate").length + ofType(r2.events, "uploadIcon").length})`);
  assert(countEvents(r2.events, "applyTitle") === 0 && countEvents(r2.events, "saveGate") === 0 && countEvents(r2.events, "saveIcon") === 0, "재실행 적용/저장 0건");
  assert(((r2.stdout.split("===== SUMMARY =====")[1] || "").match(/existing\(skip\)/g) || []).length === 3, "요약에 3파트 모두 existing(skip)");
  const st2 = r2.store["31837326"];
  assert(st2.title.fileName === FILES.myungli.title && st2.icon.fileName === FILES.myungli.icon, "재실행 후에도 값 그대로(중복 0)");
}

// ---------------- B. savejeong
{
  const home = freshHome("B");
  const r = runCase("B", { scenario: "fresh", args: ["--cafe", "savejeong"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const names = ofType(r.events, "uploadTitle").concat(ofType(r.events, "uploadGate")).concat(ofType(r.events, "uploadIcon")).map((e) => e.fileName);
  assert(JSON.stringify(names) === JSON.stringify([FILES.savejeong.title, FILES.savejeong.gate, FILES.savejeong.icon]), `savejeong 자산 3장 업로드 (${names.join(", ")})`);
  const launch = r.events.find((e) => e.type === "launch");
  assert(!!launch && launch.profile.endsWith("savejeong-profile"), "launch 프로필 = savejeong-profile");
  assert(r.store["31837305"] && r.store["31837305"].title.fileName === FILES.savejeong.title, "store(31837305): savejeong 타이틀");
  assert(partState(r, "savejeong", "icon") && partState(r, "savejeong", "icon").status === "done", "state.cafes.savejeongins.designSetup.parts.icon done");
  assert(!JSON.stringify(r.store["31837305"]).includes("myungli"), "savejeong 실행에 myungli 자산 없음");
}

// ---------------- C. all
{
  const home = freshHome("C");
  const r = runCase("C", { scenario: "fresh", args: ["--cafe", "all"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const ups = ofType(r.events, "uploadTitle").length + ofType(r.events, "uploadGate").length + ofType(r.events, "uploadIcon").length;
  assert(ups === 6, `두 카페 총 6장 업로드 (got ${ups})`);
  const launches = ofType(r.events, "launch").map((e) => e.profile);
  assert(launches.length === 2 && launches[0].endsWith("myungli-profile") && launches[1].endsWith("savejeong-profile"), "프로필 2개 각각 사용");
  assert(r.store["31837326"].title.fileName === FILES.myungli.title && r.store["31837305"].title.fileName === FILES.savejeong.title, "카페별 타이틀 자산 분리");
  assert(countEvents(r.events, "layoutApplied") === 2, "레이아웃 대문 사용 두 카페 각 1건");
}

// ---------------- D. dry-run
{
  const home = freshHome("D");
  const r = runCase("D", { scenario: "fresh", args: ["--cafe", "myungli", "--dry-run"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const ups = ofType(r.events, "uploadTitle").length + ofType(r.events, "uploadGate").length + ofType(r.events, "uploadIcon").length;
  assert(ups === 0 && countEvents(r.events, "applyTitle") === 0 && countEvents(r.events, "saveGate") === 0 && countEvents(r.events, "saveIcon") === 0 && countEvents(r.events, "layoutApplied") === 0, "--dry-run: 업로드/적용/저장/레이아웃 0");
  assert(!r.store || !r.store["31837326"] || (!r.store["31837326"].title.applied && !r.store["31837326"].gate.created), "--dry-run: store 반영 없음");
  assert(!r.state || !r.state.cafes || !r.state.cafes.moneysidejobnote || !r.state.cafes.moneysidejobnote.designSetup || Object.keys(r.state.cafes.moneysidejobnote.designSetup.parts || {}).length === 0, "--dry-run: state 완료 기록 없음");
  assert(r.stdout.includes("dry-run") && r.stdout.includes("myungli/title: OK (dry-run"), "요약에 dry-run 표시");
  assert(r.diag.length === 0, "--dry-run 성공 시 진단 파일 없음");
}

// ---------------- E. titleexists → exit 9 차단
{
  const home = freshHome("E");
  const r = runCase("E", { scenario: "titleexists", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 9, `exit 9 (got ${r.status}) ${r.status !== 9 ? tailOf(r) : ""}`);
  assert(ofType(r.events, "uploadTitle").length === 0 && countEvents(r.events, "applyTitle") === 0, "교체 차단: 업로드/적용 0");
  assert(r.diag.length === 1 && /diag_design_moneysidejobnote_title_\d{8}-\d{6}\.json$/.test(r.diag[0]), "logs/diag_design_<slug>_<part>_<ts>.json 생성");
  assert(r.png.length === 1 && /err_design_moneysidejobnote_title_\d{8}-\d{6}\.png$/.test(r.png[0]), "logs/err_design_<slug>_<part>_<ts>.png 생성");
  assert(partState(r, "myungli", "title") && partState(r, "myungli", "title").status === "blocked", "state: title status=blocked");
  assert(r.stdout.includes("삭제/미사용 전환") && r.stdout.includes("--replace-title"), "명시 로그: 삭제/미사용 전환 불가 + --replace-title 안내");
  assert(r.stdout.includes("BLOCKED code=9"), "요약 BLOCKED code=9");
  assert(r.store["31837326"].title.fileName === "legacy-title-2024.png", "store: 기존 타이틀 그대로 (덮어쓰지 않음)");
}

// ---------------- F. titleexists + --replace-title → 강제 교체
{
  const home = freshHome("F");
  const r = runCase("F", { scenario: "titleexists", args: ["--cafe", "myungli", "--part", "title", "--replace-title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(ofType(r.events, "uploadTitle").length === 1 && countEvents(r.events, "applyTitle") === 1, "--replace-title: 업로드 1 · 적용 1");
  assert(r.store["31837326"].title.fileName === FILES.myungli.title, "store: 새 타이틀로 교체됨");
  assert(r.stdout.includes("--replace-title") && r.stdout.includes("강제 교체"), "강제 교체 경고 로그");
  assert(partState(r, "myungli", "title").status === "done", "state: title done");
}

// ---------------- G. titleold (우리 이전 시안 → 교체 허용)
{
  const home = freshHome("G");
  const seed = {
    version: 1,
    cafes: {
      moneysidejobnote: {
        slug: "moneysidejobnote",
        name: "돈이 되는 부업·재테크 노트",
        cafeId: "31837326",
        designSetup: {
          parts: {
            title: {
              status: "done",
              via: "legacy-title",
              file: "myungli-title-old.png",
              sha256: "0".repeat(64),
              appliedSrc: "https://phinf.pstatic.net/cafe_title_31837326/old-design.png",
              appliedAt: "2026-12-23T10:00:00.000Z",
            },
          },
        },
      },
    },
  };
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify(seed, null, 2), "utf8");
  const r = runCase("G", { scenario: "titleold", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(ofType(r.events, "uploadTitle").length === 1 && countEvents(r.events, "applyTitle") === 1, "우리 이전 시안 → 업로드 1 · 적용 1");
  assert(r.stdout.includes("기존에 업로드한 시안") && r.stdout.includes("교체"), "교체 로그: 기존에 업로드한 시안 → 새 시안");
  const pt = partState(r, "myungli", "title");
  assert(!!pt && pt.status === "done" && pt.sha256 !== "0".repeat(64) && pt.appliedSrc.includes(FILES.myungli.title), "state: 새 sha256·appliedSrc 로 갱신");
}

// ---------------- H. spaslow (SPA 로딩 지연 → 결정 상태까지 대기)
{
  const home = freshHome("H");
  const r = runCase("H", { scenario: "spaslow", args: ["--cafe", "myungli"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 1 && countEvents(r.events, "uploadGate") === 1 && countEvents(r.events, "uploadIcon") === 1, "로딩 지연 후 3종 모두 업로드");
  assert(/대기 후 판별: title-ready/.test(r.stdout), "타이틀: disabled '사진 첨부하기'(loading) → 대기 후 title-ready");
  assert(/대기 후 판별: gate-editor/.test(r.stdout), "대문: disabled '대문 만들기'(loading) → 대기 후 gate-editor");
  assert(/대기 후 판별: studio-base-info/.test(r.stdout), "아이콘: Studio 크롬만(links) → 대기 후 studio-base-info");
  assert(r.stdout.includes("via=legacy-title") && r.stdout.includes("via=studio-base-info"), "진입 경로 정상");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- H2. cropslow (크롭 '완료' disabled 지연)
{
  const home = freshHome("H2");
  const r = runCase("H2", { scenario: "cropslow", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "chooseIconFile") === 1 && countEvents(r.events, "uploadIcon") === 1 && countEvents(r.events, "saveIcon") === 1, "크롭 '완료' 활성화 대기 후 업로드·저장");
  assert(r.diag.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- I. titleapplydisabled
{
  const home = freshHome("I");
  const r = runCase("I", { scenario: "titleapplydisabled", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 7, `exit 7 (got ${r.status}) ${r.status !== 7 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 1 && countEvents(r.events, "applyTitle") === 0, "업로드는 됐지만 적용 0건");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("바로적용") && r.stdout.includes("활성화"), "'바로적용' 버튼 활성화 안 됨 메시지");
  assert(partState(r, "myungli", "title") && partState(r, "myungli", "title").status === "failed", "state: title failed");
}

// ---------------- J. titleuploadfail
{
  const home = freshHome("J");
  const r = runCase("J", { scenario: "titleuploadfail", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(countEvents(r.events, "uploadFail") === 1 && countEvents(r.events, "uploadTitle") === 0, "업로드 실패 알림 1 · 업로드 성공 0");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("업로드 오류") || r.stdout.includes("실패"), "업로드 실패 메시지");
  assert(r.store["31837326"].title.applied === false, "store: 타이틀 적용 안 됨");
}

// ---------------- K. notitlebtn
{
  const home = freshHome("K");
  const r = runCase("K", { scenario: "notitlebtn", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  const EXPECTED = SETUP_MOD.designCandidates("title", "31837326", "moneysidejobnote").length;
  assert(!!d && d.part === "title" && d.info && Array.isArray(d.info.tried) && d.info.tried.length === EXPECTED, `diag.info.tried ${EXPECTED}개 후보 기록`);
  const vias = d && d.info && d.info.tried ? d.info.tried.map((t) => t.via) : [];
  assert(vias.includes("legacy-title") && vias.includes("studio-home-links") && vias.includes("cafe-main-links"), "후보 경로(legacy-title·studio-home-links·cafe-main-links) 모두 시도 기록");
  assert(!!d && d.info.tried[0].status === "none" && d.info.tried[1].status === "links", "tried[0]=none(타이틀 화면에 UI 없음) · tried[1]=links(Studio 홈 링크)");
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "가짜 성공 없음 (업로드/적용 0)");
}

// ---------------- L. gatefail
{
  const home = freshHome("L");
  const r = runCase("L", { scenario: "gatefail", args: ["--cafe", "myungli", "--part", "gate"], home });
  assert(r.status === 7, `exit 7 (got ${r.status}) ${r.status !== 7 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadGate") === 1 && countEvents(r.events, "saveGate") === 0 && countEvents(r.events, "gateSaveFail") === 1, "대문 업로드 1 · 저장 실패 1 · 저장 0");
  assert(r.diag.length === 1 && /diag_design_moneysidejobnote_gate_\d{8}-\d{6}\.json$/.test(r.diag[0]), "diag_design_<slug>_gate_<ts>.json");
  assert(countEvents(r.events, "openLayout") === 0, "저장 실패 시 레이아웃 단계로 넘어가지 않음");
  assert(r.store["31837326"].gate.created === false, "store: 대문 저장 안 됨(가짜 성공 없음)");
  assert(partState(r, "myungli", "gate") && partState(r, "myungli", "gate").status === "failed", "state: gate failed");
}

// ---------------- M. gateentry
{
  const home = freshHome("M");
  const r = runCase("M", { scenario: "gateentry", args: ["--cafe", "myungli", "--part", "gate"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "gateEntry") >= 1 && countEvents(r.events, "uploadGate") === 1 && countEvents(r.events, "saveGate") === 1, "대문 목록 '대문 만들기' → 편집 → 업로드 → 저장");
  assert(countEvents(r.events, "layoutApplied") === 1, "레이아웃(대문 사용) 적용 1");
  assert(r.stdout.includes("via=legacy-gate-editor") && r.stdout.includes("대문 만들기"), "진입·목록 버튼 로그");
}

// ---------------- N. nolayout (레이아웃에 대문 선택 항목 없음 → 경고 + exit 0)
{
  const home = freshHome("N");
  const r = runCase("N", { scenario: "nolayout", args: ["--cafe", "myungli", "--part", "gate"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "saveGate") === 1 && countEvents(r.events, "layoutApplied") === 0, "대문 저장 1 · 레이아웃 적용 0");
  assert(r.stdout.includes("layout-skipped") && r.stdout.includes("꾸미기 > 레이아웃"), "경고: layout-skipped + 직접 설정 안내");
  const pg = partState(r, "myungli", "gate");
  assert(!!pg && pg.status === "done" && pg.layoutApplied === false && pg.layoutSkipped === "no-control", "state: gate done + layoutApplied=false + layoutSkipped=no-control");
}

// ---------------- O. iconuploadfail
{
  const home = freshHome("O");
  const r = runCase("O", { scenario: "iconuploadfail", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 7, `exit 7 (got ${r.status}) ${r.status !== 7 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "chooseIconFile") === 1 && countEvents(r.events, "uploadIcon") === 0 && countEvents(r.events, "uploadFail") === 1, "파일 선택 1 · 업로드 실패 1 · 업로드 성공 0");
  assert(countEvents(r.events, "saveIcon") === 0, "업로드 실패 시 저장 0");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.store["31837326"].icon.fileName === "" || !r.store["31837326"].icon.fileName, "store: 아이콘 반영 안 됨");
}

// ---------------- P. iconsavefail
{
  const home = freshHome("P");
  const r = runCase("P", { scenario: "iconsavefail", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(countEvents(r.events, "uploadIcon") === 1 && countEvents(r.events, "iconSaveFail") === 1 && countEvents(r.events, "saveIcon") === 0, "업로드 1 · 저장 실패 1 · 저장 0");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(partState(r, "myungli", "icon") && partState(r, "myungli", "icon").status === "failed", "state: icon failed");
}

// ---------------- Q. iconphony
{
  const home = freshHome("Q");
  const r = runCase("Q", { scenario: "iconphony", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 8, `exit 8 (got ${r.status}) ${r.status !== 8 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "saveIcon") === 1 && ofType(r.events, "saveIcon")[0].phony === true, "성공 알림만 뜨고 저장 반영 없음");
  assert(!r.store["31837326"].icon.fileName, "store: 아이콘 비어 있음");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(partState(r, "myungli", "icon") && partState(r, "myungli", "icon").status === "unverified", "state: icon unverified");
  assert(!r.stdout.includes("myungli/icon: OK"), "OK 요약으로 오보하지 않음");
}

// ---------------- R. noiconbtn
{
  const home = freshHome("R");
  const r = runCase("R", { scenario: "noiconbtn", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && /diag_design_moneysidejobnote_icon_\d{8}-\d{6}\.json$/.test(r.diag[0]), "diag_design_<slug>_icon_<ts>.json");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  assert(!!d && d.info && d.info.tried[0].via === "studio-base-info" && d.info.tried[0].status === "none", "tried[0] = studio-base-info(none)");
  const vias = d ? d.info.tried.map((t) => t.via) : [];
  assert(vias.includes("legacy-base-info") && vias.includes("studio-home-design") && vias.includes("studio-home-links") && vias.includes("cafe-main-links"), "아이콘 후보 모두 시도 기록");
  assert(countEvents(r.events, "uploadIcon") === 0 && countEvents(r.events, "saveIcon") === 0, "업로드/저장 0");
}

// ---------------- S. legacyicon (Studio 불가 → 레거시 ManageBaseInformation.nhn 폴백)
{
  const home = freshHome("S");
  const r = runCase("S", { scenario: "legacyicon", args: ["--cafe", "myungli", "--part", "icon"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(r.stdout.includes("via=legacy-base-info"), "폴백 경로 = legacy-base-info (ManageBaseInformation.nhn)");
  const ui = ofType(r.events, "uploadIcon");
  const si = ofType(r.events, "saveIcon");
  assert(ui.length === 1 && ui[0].via === "legacy" && si.length === 1 && si[0].via === "legacy", "레거시 경로 업로드 1 · 저장 1");
  assert(r.store["31837326"].icon.fileName === FILES.myungli.icon, "store: 아이콘 반영");
  assert(partState(r, "myungli", "icon") && partState(r, "myungli", "icon").status === "done", "state: icon done");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- T. nologin
{
  const home = freshHome("T");
  const r = runCase("T", { scenario: "nologin", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(countEvents(r.events, "goto") === 0, "로그인 없으면 페이지 이동 안 함");
  assert(r.stdout.includes("LOGIN_REQUIRED"), "LOGIN_REQUIRED 메시지");
  assert(r.diag.length === 1 && /diag_design_moneysidejobnote_title_/.test(r.diag[0]), "진단 파일(파트별) 생성");
  assert(countEvents(r.events, "uploadTitle") === 0, "업로드 0");
}

// ---------------- U. loginredirect
{
  const home = freshHome("U");
  const r = runCase("U", { scenario: "loginredirect", args: ["--cafe", "myungli", "--part", "title"], home });
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "로그인 리다이렉트 시 진단 저장");
  assert(countEvents(r.events, "uploadTitle") === 0, "업로드 0건");
}

// ---------------- V. diagstuck (모든 후보가 작업 UI 없음 → diag 구조 회귀)
{
  const home = freshHome("V");
  const r = runCase("V", { scenario: "diagstuck", args: ["--cafe", "savejeong", "--part", "gate"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  const EXPECT = ["at", "cafe", "part", "home", "statePath", "url", "title", "shot", "info", "frames", "textSample", "clickables", "inputs", "fileInputs", "dialogs", "rows", "images", "editables", "selects"];
  assert(!!d && JSON.stringify(Object.keys(d)) === JSON.stringify(EXPECT), "진단 JSON 최상위 키 = 기대 구조 (frames·tried·input[type=file]·버튼/링크·iframe 구조 포함)");
  assert(!!d && d.part === "gate" && d.cafe.slug === "savejeongins" && d.cafe.clubId !== undefined && d.cafe.key === "savejeong", "diag.cafe·part 기록");
  assert(!!d && Array.isArray(d.frames) && d.frames.length >= 1, "diag.frames (iframe 구조) 기록");
  assert(!!d && d.info && d.info.code === 7 && d.info.stage === "discover", "info.code=7 · stage=discover");
  const EXPECTED = SETUP_MOD.designCandidates("gate", "31837305", "savejeongins").length;
  assert(!!d && d.info && d.info.tried.length === EXPECTED, `tried ${EXPECTED}개 후보 기록`);
  assert(!!d && typeof d.textSample === "string" && Array.isArray(d.clickables) && Array.isArray(d.fileInputs) && Array.isArray(d.editables), "diag 스냅샷 필드 기록");
  assert(countEvents(r.events, "uploadGate") === 0 && countEvents(r.events, "saveGate") === 0, "가짜 성공 없음(업로드/저장 0)");
}

// ---------------- W. noasset (assets/design 없는 스크립트 사본 → exit 3)
{
  const home = freshHome("W");
  const tmpScriptDir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-design-noasset-"));
  const scriptCopy = path.join(tmpScriptDir, "cafe_design_setup.mjs");
  fs.copyFileSync(SCRIPT, scriptCopy);
  const r = runCase("W", { scenario: "fresh", args: ["--cafe", "myungli"], home, script: scriptCopy });
  assert(r.status === 3, `exit 3 (got ${r.status}) ${r.status !== 3 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "launch") === 0 && countEvents(r.events, "goto") === 0, "자산 없음: 브라우저 실행/페이지 이동 0");
  assert(r.stdout.includes("자산을 찾지 못했습니다") || r.stdout.includes("ASSET"), "자산 없음 메시지");
  assert(!r.stdout.includes(": OK"), "성공 요약 없음");
  try {
    fs.rmSync(tmpScriptDir, { recursive: true, force: true });
  } catch (e) {}
}

// ---------------- X. selftest
{
  const r = spawnSync(process.execPath, [SCRIPT, "--selftest"], { env: { ...process.env }, encoding: "utf8", timeout: 60000 });
  assert(r.status === 0, `--selftest exit 0 (got ${r.status})`);
  assert(/SELFTEST OK/.test(r.stdout || ""), "--selftest OK 출력");
}

// ---------------- Y1. realtitle (실측 진단 그대로 — 타이틀)
{
  const home = freshHome("Y1");
  const r = runCase("Y1", { scenario: "realtitle", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 1 && ofType(r.events, "uploadTitle")[0].fileName === FILES.savejeong.title, "타이틀 업로드 1건 (savejeong-title-1080x260.png)");
  assert(countEvents(r.events, "clickTitlePhotoTrigger") === 1, "'사진 첨부하기' label 트리거 클릭 (clickables 밖 photoTriggers)");
  assert(countEvents(r.events, "titleApplyBlocked") === 0, "업로드 전 '바로적용' 클릭 0 (실측 실패: 업로드 전에 활성 버튼을 누름)");
  const types1 = r.events.map((e) => e.type);
  assert(types1.indexOf("uploadTitle") < types1.indexOf("applyTitle"), "업로드 → 미리보기 확인 → 바로적용 순서");
  assert(countEvents(r.events, "applyTitle") === 1, "'바로적용' 1회");
  const nd = ofType(r.events, "nativeDialog");
  assert(nd.length === 1 && /적용/.test(nd[0].message), "결과 신호는 네이티브 alert() (DOM alertdialog 없음 — 실측 그대로)");
  assert(ofType(r.events, "openTitle").length >= 2, "적용 후 타이틀 화면 재조회(openTitle 2회 이상) 로 검증");
  assert(!!r.store["31837305"] && r.store["31837305"].title.applied === true && r.store["31837305"].title.fileName === FILES.savejeong.title, "store: 타이틀 적용됨");
  const pt = partState(r, "savejeong", "title");
  assert(!!pt && pt.status === "done" && /savejeong-title-1080x260\.png/.test(pt.appliedSrc || ""), "state: title done + appliedSrc");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
  assert(r.stdout.includes("myungli") === false && r.stdout.includes("savejeong/title: OK"), "요약 savejeong/title OK");
}

// ---------------- Y2. realtitle 재실행 → skip
{
  const home = freshHome("Y2");
  runCase("Y2a", { scenario: "realtitle", args: ["--cafe", "savejeong", "--part", "title"], home });
  const r = runCase("Y2", { scenario: "realtitle", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 0, `재실행 exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "재실행 업로드/적용 0건 (멱등)");
  assert(r.stdout.includes("existing(skip)") && r.stdout.includes("savejeong/title: OK"), "요약 existing(skip)");
}

// ---------------- Y3. realtitleours — state 없이 이미 우리 타이틀만 적용돼 있는 상태 → exit 9 아님(OK skip)
{
  const home = freshHome("Y3");
  const r = runCase("Y3", { scenario: "realtitleours", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "이미 적용됨: 업로드/적용 0건 (가짜 교체 없음)");
  assert(r.stdout.includes("파일명으로 확인") && r.stdout.includes("existing(skip)"), "파일명으로 우리 시안 확인 → skip");
  const pt = partState(r, "savejeong", "title");
  assert(!!pt && pt.status === "done" && /savejeong-title-1080x260\.png/.test(pt.appliedSrc || ""), "state: title done + appliedSrc 기록");
}

// ---------------- Y4. realgate (실측 진단 그대로 — 대문)
{
  const home = freshHome("Y4");
  const r = runCase("Y4", { scenario: "realgate", args: ["--cafe", "savejeong", "--part", "gate"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "photoPopupOpen") === 1, "프레임6 '사진' 링크 클릭 → 포토업로더 팝업 창 열림 (filechooser 아님)");
  assert(countEvents(r.events, "chooseGatePhoto") === 1 && ofType(r.events, "chooseGatePhoto")[0].fileName === FILES.savejeong.gate, "팝업 창에서 대문 파일 선택");
  const up = ofType(r.events, "uploadGate");
  assert(up.length === 1 && up[0].via === "popup" && up[0].fileName === FILES.savejeong.gate, "업로드 1건 (팝업 경로)");
  const sv = ofType(r.events, "saveGate");
  assert(sv.length === 1 && sv[0].via === "바로적용" && sv[0].fileName === FILES.savejeong.gate, "저장은 '저장' 버튼이 아니라 '바로적용' (실측)");
  assert(countEvents(r.events, "layoutApplied") === 1, "레이아웃(대문 사용) 적용 1건");
  assert(!!r.store["31837305"] && r.store["31837305"].gate.created === true && r.store["31837305"].gate.layoutOn === true, "store: 대문 저장 + 레이아웃 대문 사용 ON");
  const pg = partState(r, "savejeong", "gate");
  assert(!!pg && pg.status === "done" && pg.layoutApplied === true && /savejeong-gate-860x380\.png/.test(pg.appliedSrc || ""), "state: gate done + layoutApplied + appliedSrc");
  assert(ofType(r.events, "openGate").length >= 2, "저장 후 대문 편집 화면 재조회(openGate 2회 이상) 로 검증");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- Y5. realgate 재실행 → skip
{
  const home = freshHome("Y5");
  runCase("Y5a", { scenario: "realgate", args: ["--cafe", "savejeong", "--part", "gate"], home });
  const r = runCase("Y5", { scenario: "realgate", args: ["--cafe", "savejeong", "--part", "gate"], home });
  assert(r.status === 0, `재실행 exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "photoPopupOpen") === 0 && countEvents(r.events, "uploadGate") === 0 && countEvents(r.events, "saveGate") === 0, "재실행: 팝업/업로드/저장 0건 (멱등)");
  assert(r.stdout.includes("existing(skip)"), "요약 existing(skip)");
}

// ---------------- Y6. realicon (실측 진단 그대로 — 아이콘)
{
  const home = freshHome("Y6");
  const r = runCase("Y6", { scenario: "realicon", args: ["--cafe", "savejeong", "--part", "icon"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "chooseIconFile") === 1 && countEvents(r.events, "uploadIcon") === 1, "아이콘 파일 선택 1 · 크롭 완료 후 업로드 1");
  const si = ofType(r.events, "saveIcon");
  assert(si.length === 1 && si[0].button === "수정하기" && si[0].fileName === FILES.savejeong.icon, "저장 버튼 = '수정하기' (실측 Studio 기본 정보)");
  assert(countEvents(r.events, "clickDecoy") === 0, "함정 '등록'(카페 검색어) 버튼 클릭 0");
  assert(!!r.store["31837305"] && r.store["31837305"].icon.fileName === FILES.savejeong.icon, "store: 아이콘 반영됨");
  const pi = partState(r, "savejeong", "icon");
  assert(!!pi && pi.status === "done" && /savejeong-icon-300\.png/.test(pi.appliedSrc || ""), "state: icon done + appliedSrc");
  assert(ofType(r.events, "openBaseInfo").length >= 2, "저장 후 기본 정보 재조회(openBaseInfo 2회 이상) 로 검증");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- Y7. realicon 재실행 → skip
{
  const home = freshHome("Y7");
  runCase("Y7a", { scenario: "realicon", args: ["--cafe", "savejeong", "--part", "icon"], home });
  const r = runCase("Y7", { scenario: "realicon", args: ["--cafe", "savejeong", "--part", "icon"], home });
  assert(r.status === 0, `재실행 exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "chooseIconFile") === 0 && countEvents(r.events, "uploadIcon") === 0 && countEvents(r.events, "saveIcon") === 0, "재실행: 파일 선택/업로드/저장 0건 (멱등)");
  assert(r.stdout.includes("existing(skip)"), "요약 existing(skip)");
}

// ---------------- Y8. realiconintro — 소개 필수 검증 알림이 뜨면 소개를 채우고 재저장 (2차: 저장 전에 미리 채움)
{
  const home = freshHome("Y8");
  const r = runCase("Y8", { scenario: "realiconintro", args: ["--cafe", "savejeong", "--part", "icon"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "iconSaveValidation") === 1 && countEvents(r.events, "fillIntro") === 1, "'카페 소개를 입력해 주세요.' 검증 1회 · 소개 칸 채움 1회");
  const filled = ofType(r.events, "fillIntro");
  assert(filled.length === 1 && String(filled[0].value).length > 0 && String(filled[0].value).length <= 50, "채운 소개는 50자 이내(cafe 데이터 요약)");
  const types8 = r.events.map((e) => e.type);
  assert(types8.indexOf("fillIntro") < types8.indexOf("iconSaveValidation") && types8.indexOf("iconSaveValidation") < types8.indexOf("saveIcon"), "소개 미리 채움 → 저장 시도 → 검증 오류 → 재저장 순서");
  assert(countEvents(r.events, "saveIcon") === 1 && ofType(r.events, "saveIcon")[0].button === "수정하기", "재시도 저장 1회 ('수정하기')");
  assert(partState(r, "savejeong", "icon").status === "done", "state: icon done");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ================ 2026-12-23 2차 실측 진단 (titleopaque / realgate2 / realiconr2) 회귀 ================
function sha256OfAsset(file) {
  const p = path.join(PACK_ROOT, "assets", "design", file);
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}
function seedTitleBlocked(home, slug, file, sha) {
  const state = {
    version: 1,
    cafes: {
      [slug]: {
        slug,
        name: slug,
        cafeId: slug === "savejeongins" ? "31837305" : "31837326",
        designSetup: {
          parts: {
            title: {
              status: "blocked",
              stage: "title-apply",
              reason: "unknown-existing",
              via: "legacy-title",
              file,
              sha256: sha,
              existingSrc: "https://cafeptthumb-phinf.pstatic.netundefined/",
              blockedAt: "2026-12-23T11:25:40.900Z",
              lastError: "타이틀 적용 결과(성공/오류 알림)를 확인하지 못했습니다.",
              failedAt: "2026-12-23T10:56:09.758Z",
            },
          },
        },
      },
    },
  };
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify(state, null, 2), "utf8");
}

// ---------------- Z1. titleopaque — 2차 실측: 타이틀 img src 가 깨져(undefined) 있고, 카페 메인에 우리 파일명이 렌더됨
{
  const home = freshHome("Z1");
  seedTitleBlocked(home, "savejeongins", FILES.savejeong.title, sha256OfAsset(FILES.savejeong.title));
  const r = runCase("Z1", { scenario: "titleopaque", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "깨진 기존 타이틀: 업로드/적용 0 (되돌릴 수 없는 교체 없음)");
  assert(r.stdout.includes("ours-by-cafe-main"), "카페 메인 화면 타이틀 이미지 URL 의 파일명으로 우리 시안 확인");
  assert(r.stdout.includes("existing(skip)"), "요약 existing(skip)");
  const pt = partState(r, "savejeong", "title");
  assert(!!pt && pt.status === "done" && pt.file === FILES.savejeong.title, "state: title done + file");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- Z2. titleopaquenoimg — 카페 메인에 우리 파일명은 없지만, state 에 '바로적용 시도' 기록 + '등록한 사진' 화면 신호 → skip
{
  const home = freshHome("Z2");
  seedTitleBlocked(home, "savejeongins", FILES.savejeong.title, sha256OfAsset(FILES.savejeong.title));
  const r = runCase("Z2", { scenario: "titleopaquenoimg", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "업로드/적용 0");
  assert(r.stdout.includes("ours-attempted"), "state 시도 기록(stage=title-apply, 같은 sha) + 등록된 사진 신호 → ours-attempted");
  assert(partState(r, "savejeong", "title").status === "done", "state: title done");
}

// ---------------- Z3. titleopaqueunknown — 깨진 기존 타이틀 + 우리 시안이라는 근거가 전혀 없음 → 기존처럼 exit 9 차단(안전)
{
  const home = freshHome("Z3");
  const r = runCase("Z3", { scenario: "titleopaqueunknown", args: ["--cafe", "savejeong", "--part", "title"], home });
  assert(r.status === 9, `exit 9 (got ${r.status}) ${r.status !== 9 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "uploadTitle") === 0 && countEvents(r.events, "applyTitle") === 0, "근거 없으면 교체하지 않음 (업로드/적용 0)");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("BLOCKED code=9") && r.stdout.includes("--replace-title"), "BLOCKED code=9 + --replace-title 안내");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  assert(!!d && d.info && d.info.titlePolicy && d.info.titlePolicy.action === "block", "diag: titlePolicy.action=block");
}

// ---------------- Z4. realgate2 — 2차 실측: 포토업로더 팝업의 확인 버튼이 이미지 링크(ariaLabel '확인' 만) → 눌러서 업로드·삽입
{
  const home = freshHome("Z4");
  const r = runCase("Z4", { scenario: "realgate2", args: ["--cafe", "savejeong", "--part", "gate"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "photoPopupOpen") === 1 && countEvents(r.events, "chooseGatePhoto") === 1, "프레임6 '사진' → 포토업로더 팝업 → 파일 선택 1");
  const up = ofType(r.events, "uploadGate");
  assert(up.length === 1 && up[0].via === "popup" && up[0].fileName === FILES.savejeong.gate, "이미지 링크 확인 버튼(ariaLabel) → 업로드 1 (팝업 경로)");
  assert(countEvents(r.events, "saveGate") === 1 && ofType(r.events, "saveGate")[0].via === "바로적용", "저장 = '바로적용' 1");
  assert(countEvents(r.events, "layoutApplied") === 1, "레이아웃(대문 사용) 적용 1");
  assert(partState(r, "savejeong", "gate").status === "done", "state: gate done");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- Z5. realiconr2 — 2차 실측: 소개 칸 라벨 '카페 설명 *' · 빈 채로 저장하면 조용히 실패 → 저장 전에 미리 채워 통과
{
  const home = freshHome("Z5");
  const r = runCase("Z5", { scenario: "realiconr2", args: ["--cafe", "savejeong", "--part", "icon"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "chooseIconFile") === 1 && countEvents(r.events, "uploadIcon") === 1, "아이콘 파일 선택 1 · 크롭 완료 후 업로드 1");
  const filled = ofType(r.events, "fillIntro");
  assert(filled.length === 1 && /보험금|보험/.test(String(filled[0].value || "")), "'카페 설명 *' 빈 칸을 카페 데이터 소개(보험)로 채움 1회");
  const t5 = r.events.map((e) => e.type);
  assert(t5.indexOf("fillIntro") < t5.indexOf("saveIcon"), "저장 클릭 전에 소개를 먼저 채움");
  assert(countEvents(r.events, "iconSaveValidationSilent") === 0, "조용한 검증 실패 없음");
  const si = ofType(r.events, "saveIcon");
  assert(si.length === 1 && si[0].button === "수정하기" && si[0].fileName === FILES.savejeong.icon, "저장 1회 ('수정하기')");
  assert(partState(r, "savejeong", "icon").status === "done", "state: icon done");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- Z6. realiconr2 재실행 → skip (멱등)
{
  const home = freshHome("Z6");
  runCase("Z6a", { scenario: "realiconr2", args: ["--cafe", "savejeong", "--part", "icon"], home });
  const r = runCase("Z6", { scenario: "realiconr2", args: ["--cafe", "savejeong", "--part", "icon"], home });
  assert(r.status === 0, `재실행 exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "chooseIconFile") === 0 && countEvents(r.events, "saveIcon") === 0, "재실행: 파일 선택/저장 0건 (멱등)");
  assert(r.stdout.includes("existing(skip)"), "요약 existing(skip)");
}

// ---------------- report
console.log("=== cafe_design_setup.mjs mock test ===");
for (const l of results) console.log(l);
console.log(`\n${failures === 0 ? "MOCK TEST OK (A~Z 전체 통과)" : "MOCK TEST FAILED"} — PASS ${results.filter((l) => l.includes("PASS")).length} / FAIL ${failures}`);
process.exit(failures === 0 ? 0 : 1);
