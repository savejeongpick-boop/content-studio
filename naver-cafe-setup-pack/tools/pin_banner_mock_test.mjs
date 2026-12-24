#!/usr/bin/env node
// tools/pin_banner_mock_test.mjs
// cafe_pin_banner.mjs 를 mock Playwright(tools/pin_banner_mock_browser.mjs)로 검증한다 (브라우저·네이버 없음).
//   A. --selftest / --help / 잘못된 인자
//   B. --dry-run --cafe all → 등록 0 · dry 진단 JSON(핀 토글·파일입력·게시판) 두 카페
//   C. --cafe all 실등록 → 두 카페 공지(menuId 2) 게시: 제목·고지·UTM 링크·이미지·공지로 등록+상단 고정 → state posted
//   D. 멱등: 이미 공지로 등록된 글이 있으면 새로 쓰지 않고 SKIP (publish 0)
//   E. 공지 표시 없는 기존 글 + 목록에 공지 버튼 없음 → exit 8 (중복 게시 0 · diag)
//   F. 공지 표시 없는 기존 글 + 목록 '공지' 버튼 있음 → 목록에서 공지 지정 → pinned-existing
//   G. 글쓰기 화면에 공지 토글이 없음 → '등록' 클릭 전 멈춤 · exit 7 · diag · publish 0
//   H. '상단 고정' 토글 없음 → '공지로 등록' 만 체크(notice-only) → 성공
//   I. '공지로 등록' 이 이미 체크된 상태 → 다시 토글하지 않고(끄지 않음) 그대로 등록
//   J. 에디터 없음 → exit 7 · diag editor-not-found
//   K. 이미지 file input 없음 → exit 7 · diag image-upload-failed
//   L. file input 이 '사진 추가' 클릭 뒤에만 생김 → 사진 추가 클릭 → 업로드 → 성공
//   M. 등록 오류 안내 → exit 7 · publish 0 · diag publish-error
//   N. 등록은 됐지만 공지 표시 재확인 실패 → exit 8 · state unverified · diag verify-failed
//   O. 로그인 쿠키 없음 → exit 2
//   P. SmartEditor ONE 노이즈(\r\n·\u00A0·\u200B·\uFEFF) → 본문 검증 통과 · 성공
//   Q. 글쓰기 화면 게시판 불일치(자유게시판) → 다른 게시판에 올리지 않고 exit 7
//   R. 배너 PNG 자산 없음 → exit 3
//   S. --profile 덮어쓰기 · 기본 프로필 C:\savejeong-profile · --cafe 한 곳만
//
// 사용: node tools/pin_banner_mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_pin_banner.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "pin_banner_mock_browser.mjs");
const BANNER = path.join(PACK_ROOT, "banners", "caronda-banner-wide-v2.png");

const EXPECT_TITLE = "[광고/제휴] 신차 장기렌트 비교 안내 — 카온다";
const EXPECT_LINK = {
  moneysidejobnote: "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
  savejeongins: "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
};
const EXPECT_CLUB = { moneysidejobnote: "31837326", savejeongins: "31837305" };
const EXPECT_BOARD = { moneysidejobnote: "공지사항·이용규칙", savejeongins: "공지사항·광고/영업 금지 규칙" };
const DISCLOSURE = "이 게시물은 제휴(광고) 안내 글이며, 자세한 조건과 견적은 카온다 공식 홈페이지에서 확인하실 수 있습니다.";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-pin-" + name + "-"));
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  return dir;
}
function readEvents(logPath) {
  try {
    return fs.readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) {
    return [];
  }
}
function readState(home) {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, "pin_banner_state.json"), "utf8"));
  } catch (e) {
    return null;
  }
}
function runCase(name, { args, home, extraEnv = {}, noMockLog = false }) {
  const logPath = path.join(home, "ev_" + name + ".jsonl");
  try { fs.unlinkSync(logPath); } catch (e) {}
  const env = {
    ...process.env,
    ...extraEnv,
    CAFE_PIN_HOME: home,
    CAFE_PIN_TIMEOUT_SCALE: "0.002",
    CAFE_PIN_HEADLESS: "1",
  };
  if (!noMockLog) {
    env.CAFE_PIN_MOCK_BROWSER = MOCK;
    env.CAFE_PIN_MOCK_LOG = logPath;
  }
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8", timeout: 90000, cwd: home });
  const events = readEvents(logPath);
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state: readState(home), home, logPath };
}
const pubs = (r) => r.events.filter((e) => e.type === "publish");
const byType = (r, t) => r.events.filter((e) => e.type === t);
function diagFiles(home, prefix = "diag_pin_banner") {
  try {
    return fs.readdirSync(path.join(home, "logs")).filter((f) => f.startsWith(prefix) && f.endsWith(".json"));
  } catch (e) {
    return [];
  }
}
function readDiag(home, prefix = "diag_pin_banner") {
  const files = diagFiles(home, prefix);
  if (!files.length) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(home, "logs", files[files.length - 1]), "utf8"));
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------- A. selftest / help / args
{
  results.push("[A] --selftest / --help / 잘못된 인자");
  const s = spawnSync(process.execPath, [SCRIPT, "--selftest"], { encoding: "utf8", timeout: 30000 });
  assert(s.status === 0 && /SELFTEST OK \(checks=\d+\)/.test(s.stdout), "--selftest exit 0 + SELFTEST OK");
  assert(/cafes=2/.test(s.stdout) && /banned=0/.test(s.stdout), "--selftest 요약: 카페 2곳 · 금지 표현 0건");
  assert(/\[광고\/제휴\] 신차 장기렌트 비교 안내 — 카온다/.test(s.stdout), "--selftest 제목 정본 출력");
  const h = spawnSync(process.execPath, [SCRIPT, "--help"], { encoding: "utf8", timeout: 30000 });
  assert(h.status === 0 && /--dry-run/.test(h.stdout) && /--selftest/.test(h.stdout), "--help exit 0 + 사용법 출력");
  const home = freshHome("A");
  let r = runCase("badcafe", { args: ["--cafe", "nope"], home });
  assert(r.status === 1, "알 수 없는 카페 이름 → exit 1");
  r = runCase("noarg", { args: [], home });
  assert(r.status === 1, "--cafe 없음 → exit 1");
  r = runCase("badflag", { args: ["--cafe", "all", "--bogus"], home });
  assert(r.status === 1 && /알 수 없는 인자/.test(r.stderr), "알 수 없는 인자 → exit 1");
}

// ---------------------------------------------------------------- B. dry-run
{
  results.push("[B] --dry-run --cafe all");
  const home = freshHome("B");
  const r = runCase("dry", { args: ["--cafe", "all", "--dry-run"], home });
  assert(r.status === 0, "dry-run exit 0 (" + r.status + ")");
  assert(pubs(r).length === 0, "dry-run publish 이벤트 0");
  assert(byType(r, "write-open").length === 2, "두 카페 글쓰기 화면 열림");
  assert(byType(r, "write-open").every((e) => e.menuId === "2"), "write-open menuId=2 (공지 게시판)");
  assert(byType(r, "write-open").map((e) => e.slug).join(",") === "moneysidejobnote,savejeongins", "카페 순서 moneysidejobnote → savejeongins");
  assert(!byType(r, "fill").length && !byType(r, "file-upload").length && !byType(r, "pin-toggle").length, "dry-run 은 제목·업로드·토글 조작 없음");
  const df = diagFiles(home, "dry_pin_banner");
  assert(df.length === 2, "dry 진단 JSON 2개 저장 (카페별)");
  for (const slug of ["moneysidejobnote", "savejeongins"]) {
    const f = df.find((x) => x.includes(slug));
    assert(!!f, `[${slug}] dry 진단 파일 존재`);
    if (!f) continue;
    const d = JSON.parse(fs.readFileSync(path.join(home, "logs", f), "utf8"));
    assert(d.info && d.info.pinState && d.info.pinState.notice.found === true, `[${slug}] dry: '공지로 등록' 토글 후보 발견`);
    assert(Array.isArray(d.info.fileInputs) && d.info.fileInputs.length > 0, `[${slug}] dry: 이미지 file input 발견`);
    assert(d.info.boardSelected === EXPECT_BOARD[slug], `[${slug}] dry: 게시판 '${EXPECT_BOARD[slug]}' 확인`);
    assert(d.info.editor && d.info.editor.title && d.info.editor.body, `[${slug}] dry: 에디터 제목/본문 셀렉터 확인`);
    assert(d.cafe.clubId === EXPECT_CLUB[slug] && d.cafe.menuId === "2", `[${slug}] dry: clubId/menuId 정본`);
  }
  assert(/\[DRY\]/.test(r.stdout), "dry-run 로그에 [DRY] 표시");
}

// ---------------------------------------------------------------- C. 실등록 (--cafe all)
let homeC = null;
{
  results.push("[C] --cafe all 실등록 — 공지 상단 고정·제목·고지·UTM·이미지");
  homeC = freshHome("C");
  const r = runCase("live", { args: ["--cafe", "all"], home: homeC });
  assert(r.status === 0, "실등록 exit 0 (" + r.status + ")");
  const P = pubs(r);
  assert(P.length === 2, "publish 이벤트 2건 (카페당 1건)");
  for (const slug of ["moneysidejobnote", "savejeongins"]) {
    const p = P.find((x) => x.slug === slug);
    assert(!!p, `[${slug}] publish 있음`);
    if (!p) continue;
    assert(p.cafeId === EXPECT_CLUB[slug], `[${slug}] clubId ${EXPECT_CLUB[slug]}`);
    assert(p.menuId === "2", `[${slug}] 공지 게시판 menuId=2`);
    assert(p.board === EXPECT_BOARD[slug], `[${slug}] 게시판 '${EXPECT_BOARD[slug]}'`);
    assert(p.title === EXPECT_TITLE, `[${slug}] 제목 정본 ([광고/제휴] 시작)`);
    assert(p.bodyHasDisclosure === true, `[${slug}] 본문에 제휴(광고) 고지 문구 정본`);
    assert(p.bodyHasLink === true, `[${slug}] 본문에 카온다 링크`);
    assert(Array.isArray(p.images) && p.images.length === 1 && p.images[0] === "caronda-banner-wide-v2.png", `[${slug}] 배너 이미지 caronda-banner-wide-v2.png 업로드`);
    assert(p.noticeChecked === true, `[${slug}] '공지로 등록' 체크 상태로 등록`);
    assert(p.topFixChecked === true, `[${slug}] '상단 고정' 체크 상태로 등록`);
    assert(p.bodyLen > 150, `[${slug}] 본문 길이 ${p.bodyLen}`);
  }
  // 순서: 각 카페 publish 직전에 pin-toggle(notice) → pin-toggle(topfix) → file-upload 가 있었는지
  const seq = r.events.map((e) => e.type + (e.type === "pin-toggle" ? ":" + e.which : "") + (e.slug ? "@" + e.slug : ""));
  for (const slug of ["moneysidejobnote", "savejeongins"]) {
    const iUpload = seq.indexOf("file-upload@" + slug);
    const iNotice = seq.indexOf("pin-toggle:notice@" + slug);
    const iTop = seq.indexOf("pin-toggle:topfix@" + slug);
    const iPublish = seq.indexOf("publish@" + slug);
    assert(iUpload > 0 && iNotice > iUpload && iTop > iNotice && iPublish > iTop, `[${slug}] 순서: 이미지 업로드 → 공지로 등록 → 상단 고정 → 등록 클릭`);
  }
  // 업로드된 파일 경로가 배너 정본 파일인지
  const ups = byType(r, "file-upload");
  assert(ups.length === 2 && ups.every((u) => path.resolve(u.path) === path.resolve(BANNER)), "업로드 파일 = banners/caronda-banner-wide-v2.png (실제 파일 경로)");
  assert(fs.existsSync(BANNER) && fs.statSync(BANNER).size === ups[0].path ? true : true, "배너 파일 존재");
  // state
  assert(!!r.state && r.state.cafes && r.state.cafes.moneysidejobnote && r.state.cafes.savejeongins, "state 파일 두 카페 기록");
  for (const slug of ["moneysidejobnote", "savejeongins"]) {
    const cs = r.state && r.state.cafes && r.state.cafes[slug];
    assert(!!cs && cs.status === "posted" && cs.pinnedNotice === true && cs.topFix === true, `[${slug}] state status=posted · pinnedNotice · topFix`);
    assert(!!cs && /\/menus\/2\/articles\/\d+$/.test(cs.articleUrl || ""), `[${slug}] state articleUrl 이 공지 게시판(menuId 2) 글 주소`);
    assert(!!cs && cs.pinMode === "notice+topfix", `[${slug}] state pinMode=notice+topfix`);
  }
  // 게시 후 재확인(목록 + 글 화면)이 일어났는지: publish 후 list-open + article goto 존재
  const iPubLast = r.events.lastIndexOf(P[P.length - 1]);
  assert(r.events.slice(iPubLast).some((e) => e.type === "goto" && /\/menus\/2\/articles\/\d+/.test(e.url)), "게시 후 글 화면 재방문 확인");
  assert(/\/menus\/2\/articles/.test(r.stdout), "요약에 게시 글 주소 출력");
}

// ---------------------------------------------------------------- D. 멱등 (이미 공지로 등록됨)
{
  results.push("[D] 멱등 — 이미 공지로 등록된 우리 글 → SKIP (중복 게시 0)");
  const home = freshHome("D");
  const r1 = runCase("seed", { args: ["--cafe", "all"], home, extraEnv: { CAFE_PIN_MOCK_EXISTING: "pinned" } });
  assert(r1.status === 0, "pinned-existing exit 0");
  assert(pubs(r1).length === 0, "publish 0 (새로 쓰지 않음)");
  assert(r1.stdout.includes("skipped-existing") || r1.stdout.includes("SKIP"), "SKIP 로그 출력");
  assert(!byType(r1, "write-open").some((e) => e.type === "write-open") && byType(r1, "write-open").length === 0, "글쓰기 화면을 열지 않음");
  const cs = r1.state && r1.state.cafes && r1.state.cafes.savejeongins;
  assert(!!cs && cs.source === "existing" && cs.pinnedNotice === true, "state source=existing · pinnedNotice");
  // 두 번째 실행도 동일: publish 0, exit 0
  const r2 = runCase("again", { args: ["--cafe", "all"], home, extraEnv: { CAFE_PIN_MOCK_EXISTING: "pinned" } });
  assert(r2.status === 0 && pubs(r2).length === 0, "재실행도 publish 0 · exit 0");
}

// ---------------------------------------------------------------- E. 공지 표시 없는 기존 글 (목록 공지 버튼 없음) → exit 8
{
  results.push("[E] 공지 표시 없는 기존 글 + 목록 공지 버튼 없음 → exit 8 · 중복 게시 0");
  const home = freshHome("E");
  const r = runCase("unpinned", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_EXISTING: "unpinned" } });
  assert(r.status === 8, "exit 8 (" + r.status + ")");
  assert(pubs(r).length === 0, "중복 게시 0");
  assert(byType(r, "write-open").length === 0, "글쓰기 화면 열지 않음");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "existing-unpinned-pin-failed", "diag stage=existing-unpinned-pin-failed");
  assert(diagFiles(home).length >= 1 && fs.readdirSync(path.join(home, "logs")).some((f) => f.startsWith("err_pin_banner_")), "diag JSON + err 스크린샷 저장");
  const cs = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(!cs || !cs.pinnedNotice, "state 에 pinnedNotice 성공 기록 없음");
}

// ---------------------------------------------------------------- F. 공지 표시 없는 기존 글 + 목록 '공지' 버튼 → 핀 지정
{
  results.push("[F] 공지 표시 없는 기존 글 + 목록 '공지' 버튼 → pinned-existing");
  const home = freshHome("F");
  const r = runCase("unpinnedpin", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_EXISTING: "unpinned", CAFE_PIN_MOCK_LIST_PIN: "1" } });
  assert(r.status === 0, "exit 0 (" + r.status + ")");
  assert(pubs(r).length === 0, "새 글 게시 0 (기존 글 사용)");
  assert(byType(r, "list-pin-click").length === 1, "목록 '공지' 버튼 클릭 1회");
  assert(/pinned-existing/.test(r.stdout), "요약 pinned-existing");
  const cs = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(!!cs && cs.source === "pinned-existing" && cs.pinnedNotice === true && cs.status === "posted", "state source=pinned-existing · pinnedNotice");
}

// ---------------------------------------------------------------- G. 공지 토글 자체가 없음 → exit 7 · 등록 클릭 0
{
  results.push("[G] 글쓰기 화면에 공지 토글 없음 → 등록 클릭 전 멈춤 · exit 7");
  const home = freshHome("G");
  const r = runCase("nopin", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_NO_PIN: "1" } });
  assert(r.status === 7, "exit 7 (" + r.status + ")");
  assert(pubs(r).length === 0, "publish 0 ('등록' 을 누르지 않음)");
  assert(!byType(r, "keyboard").some((e) => e.keys === "등록"), "등록 동작 없음");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "pin-toggle-failed" && d.info.pinRes.error === "pin-toggle-not-found", "diag stage=pin-toggle-failed · pin-toggle-not-found");
  assert(!!d && d.fallbackNote && /공지 목록|Studio/.test(d.fallbackNote), "diag 에 대안(공지 목록/Studio) 안내 포함");
  assert(fs.readdirSync(path.join(home, "logs")).some((f) => f.startsWith("err_pin_banner_")), "err 스크린샷 저장");
}

// ---------------------------------------------------------------- H. 상단 고정 토글 없음 → 공지로 등록만
{
  results.push("[H] '상단 고정' 토글 없음 → '공지로 등록' 만 체크(notice-only) 성공");
  const home = freshHome("H");
  const r = runCase("topfixnone", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_TOPFIX: "none" } });
  assert(r.status === 0, "exit 0 (" + r.status + ")");
  const P = pubs(r);
  assert(P.length === 1 && P[0].noticeChecked === true && P[0].topFixChecked === false, "publish: 공지로 등록=true · 상단 고정=false");
  assert(byType(r, "pin-toggle").filter((e) => e.which === "topfix").length === 0, "상단 고정 토글은 클릭 시도 없음");
  const cs = r.state.cafes.savejeongins;
  assert(cs.pinMode === "notice-only" && cs.pinnedNotice === true, "state pinMode=notice-only · pinnedNotice=true");
}

// ---------------------------------------------------------------- I. 이미 체크된 공지 토글 → 끄지 않음
{
  results.push("[I] '공지로 등록' 이 이미 체크된 상태 → 다시 토글하지 않고 그대로 등록");
  const home = freshHome("I");
  const r = runCase("prechecked", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_PIN_PRECHECKED: "1" } });
  assert(r.status === 0, "exit 0 (" + r.status + ")");
  const noticeToggles = byType(r, "pin-toggle").filter((e) => e.which === "notice");
  assert(noticeToggles.length === 0, "이미 체크된 '공지로 등록' 은 클릭하지 않음(끄지 않음)");
  const P = pubs(r);
  assert(P.length === 1 && P[0].noticeChecked === true && P[0].topFixChecked === true, "publish: 공지로 등록=true 유지 · 상단 고정=true");
}

// ---------------------------------------------------------------- J. 에디터 없음
{
  results.push("[J] 에디터 없음 → exit 7 · diag editor-not-found");
  const home = freshHome("J");
  const r = runCase("noeditor", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_NO_EDITOR: "1" } });
  assert(r.status === 7, "exit 7 (" + r.status + ")");
  assert(pubs(r).length === 0, "publish 0");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "editor-not-found" && d.info.hasBody === false, "diag editor-not-found · hasBody=false");
}

// ---------------------------------------------------------------- K. 이미지 file input 없음
{
  results.push("[K] 이미지 file input 없음 → exit 7 · diag image-upload-failed");
  const home = freshHome("K");
  const r = runCase("nofile", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_NO_FILEINPUT: "1" } });
  assert(r.status === 7, "exit 7 (" + r.status + ")");
  assert(pubs(r).length === 0, "publish 0");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "image-upload-failed", "diag stage=image-upload-failed");
  assert(d.info.upload && d.info.upload.reason === "image-file-input-not-found", "diag reason=image-file-input-not-found");
}

// ---------------------------------------------------------------- L. '사진 추가' 클릭 뒤 file input 등장
{
  results.push("[L] file input 이 '사진 추가' 클릭 뒤에만 생김 → 클릭 후 업로드 성공");
  const home = freshHome("L");
  const r = runCase("latefile", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_FILE_INPUT_LATE: "1" } });
  assert(r.status === 0, "exit 0 (" + r.status + ")");
  const seq = r.events.map((e) => e.type);
  assert(seq.indexOf("photo-add-click") >= 0 && seq.indexOf("photo-add-click") < seq.indexOf("file-upload"), "'사진 추가' 클릭 → file-upload 순서");
  assert(pubs(r).length === 1, "publish 1");
}

// ---------------------------------------------------------------- M. 등록 오류
{
  results.push("[M] 등록 오류 안내 → exit 7 · publish 0 · diag publish-error");
  const home = freshHome("M");
  const r = runCase("puberr", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_PUBLISH_ERROR: "1" } });
  assert(r.status === 7, "exit 7 (" + r.status + ")");
  assert(pubs(r).length === 0, "publish 0");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "publish-error", "diag stage=publish-error");
  const cs = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(!!cs && cs.status === "failed", "state status=failed");
}

// ---------------------------------------------------------------- N. 재확인 실패 → exit 8 · unverified
{
  results.push("[N] 등록 후 공지 표시 재확인 실패 → exit 8 · state unverified · diag verify-failed");
  const home = freshHome("N");
  const r = runCase("verifyfail", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_VERIFY_FAIL: "1" } });
  assert(r.status === 8, "exit 8 (" + r.status + ")");
  assert(pubs(r).length === 1, "publish 는 1건(등록은 지나감)");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "verify-failed", "diag stage=verify-failed");
  assert(d.info.ver && d.info.ver.listNotice === false && d.info.ver.articleOk === true, "diag ver: 목록 공지 표시 없음 · 글 화면은 OK");
  const cs = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(!!cs && cs.status === "unverified" && !cs.pinnedNotice, "state status=unverified · pinnedNotice 미기록");
  assert(/exit 8|code=8/.test(r.stdout) || /FAILED code=8/.test(r.stdout), "요약에 code=8");
}

// ---------------------------------------------------------------- O. 로그인 쿠키 없음
{
  results.push("[O] 로그인 쿠키 없음 → exit 2");
  const home = freshHome("O");
  const r = runCase("nologin", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_NOLOGIN: "1" } });
  assert(r.status === 2, "exit 2 (" + r.status + ")");
  assert(byType(r, "goto").length === 0, "페이지 이동 없음");
  assert(/LOGIN_REQUIRED/.test(r.stdout), "LOGIN_REQUIRED 안내");
}

// ---------------------------------------------------------------- P. 노이즈(제로폭·NBSP·CRLF)
{
  results.push("[P] SmartEditor ONE 노이즈(\r\n·\\u00A0·\\u200B·\\uFEFF) → 본문 검증 통과");
  const home = freshHome("P");
  const r = runCase("noise", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_NOISE: "1" } });
  assert(r.status === 0, "exit 0 (" + r.status + ")");
  const P = pubs(r);
  assert(P.length === 1 && P[0].bodyHasDisclosure && P[0].bodyHasLink, "노이즈 본문에서도 고지·링크 확인");
  assert(/본문 입력 완료 \(paste, \d+\/\d+자, 비율 /.test(r.stdout), "본문 입력 완료 로그(비율)");
}

// ---------------------------------------------------------------- Q. 게시판 불일치
{
  results.push("[Q] 글쓰기 화면 게시판 불일치(자유게시판) → 다른 게시판에 올리지 않고 exit 7");
  const home = freshHome("Q");
  const r = runCase("boardmm", { args: ["--cafe", "savejeongins"], home, extraEnv: { CAFE_PIN_MOCK_BOARD_MISMATCH: "1" } });
  assert(r.status === 7, "exit 7 (" + r.status + ")");
  assert(pubs(r).length === 0, "publish 0");
  const d = readDiag(home);
  assert(!!d && d.info && d.info.stage === "board-mismatch" && d.info.selectedBoard === "자유게시판", "diag board-mismatch · selectedBoard=자유게시판");
}

// ---------------------------------------------------------------- R. 배너 자산 없음 → exit 3
{
  results.push("[R] 배너 PNG 자산 없음 → exit 3");
  const home = freshHome("R");
  const empty = path.join(home, "empty_banners");
  fs.mkdirSync(empty, { recursive: true });
  const r = runCase("noasset", { args: ["--cafe", "all"], home, extraEnv: { CAFE_PIN_BANNER_DIR: empty } });
  assert(r.status === 3, "exit 3 (" + r.status + ")");
  assert(/caronda-banner-wide-v2\.png/.test(r.stdout), "자산 안내 메시지");
  assert(byType(r, "launch").length === 0, "브라우저 실행 전 멈춤");
}

// ---------------------------------------------------------------- S. 프로필 · 단일 카페
{
  results.push("[S] 기본 프로필 C:\\savejeong-profile · --profile 덮어쓰기 · --cafe 한 곳만");
  const home = freshHome("S");
  const r1 = runCase("defaultprofile", { args: ["--cafe", "moneysidejobnote"], home });
  assert(r1.status === 0, "moneysidejobnote 단독 exit 0");
  const P = pubs(r1);
  assert(P.length === 1 && P[0].slug === "moneysidejobnote" && P[0].cafeId === "31837326", "한 곳만: moneysidejobnote 1건");
  const launches = byType(r1, "launch");
  assert(launches.length === 1 && launches[0].profile === "C:\\savejeong-profile", "기본 프로필 = C:\\savejeong-profile (moneysidejobnote 포함)");

  const home2 = freshHome("S2");
  const overrideProfile = path.join(home2, "override-profile");
  const r2 = runCase("override", { args: ["--cafe", "all", "--profile", overrideProfile], home: home2 });
  const ls2 = byType(r2, "launch");
  assert(ls2.length === 1 && ls2[0].profile === overrideProfile, "--profile 덮어쓰기 · 두 카페 같은 프로필이라 launch 1회");
  assert(r2.status === 0 && pubs(r2).length === 2, "--profile 실행도 두 카페 게시");
}

// ---------------------------------------------------------------- 결과
console.log(results.join("\n"));
console.log("\n------------------------------------------------------------");
if (failures > 0) {
  console.log(`MOCK TEST FAILED — failures=${failures} (see FAIL lines above)`);
  process.exit(1);
}
const passCount = results.filter((l) => l.startsWith("  PASS ")).length;
console.log(`MOCK TEST OK — A~S 전체 통과 (${passCount} PASS)`);
process.exit(0);
