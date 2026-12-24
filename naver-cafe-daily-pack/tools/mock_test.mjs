#!/usr/bin/env node
// tools/mock_test.mjs
// cafe_daily_publish.mjs 를 mock Playwright(tools/mock_browser.mjs)로 검증한다 (브라우저 없음).
//   A. --selftest / --plan
//   B. 슬롯 게이팅 + 멱등성 + 3일치 12편 소진 + QUEUE_EMPTY + publishing 선기록
//   C. --cafe all → myungli → savejeong 순차 1편씩
//   D. 카페 미개설 → [NOT_OPENED] exit 0 (크래시·게시 없음)
//   E. 캡차 → exit 6 + state failed(CAPTCHA) + err_*.png / diag_*.json
//   F. 게시판 없음 → BOARD_FALLBACK (기본 게시판)
//   G. 밀린 슬롯 catch-up 우선순위 + 최소 간격 GAP_WAIT
//   H. SmartEditor ONE 노이즈(\r\n·\u00A0·\u200B·\uFEFF, +1.2%) → 정규화 92~108% 통과
//   I. savejeong 실제 흐름 (첫 슬롯 1편)
//   J. 잘못된 --now → exit 1
//   K. 2026-12-23 두 번째 실측 DOM(.se-main-container 없음 + rect[-9999] 함정 + 1px about:blank iframe 포커스) → 게시 1편
//   L. 본문 확인 실패 → diag.editableInfo(IFRAME activeElement·offscreen 함정) · bodySelector(.se-component.se-text .se-text-paragraph)
//   M. 이전 본문 남음 → Control+A+Backspace 는 iframe 본문만 비우고 제목 유지
//   N. 글쓰기 화면 게시판 버튼이 '자유게시판선택됨'으로 시작 → 목록에서 목표 게시판 클릭
//   O. 게시판 목록에 목표 게시판이 없음 → 현재 게시판(자유게시판)으로 BOARD_FALLBACK 안전 등록
//   P. 2026-12-23 16:23 진단(diag_editor_savejeongins_notice_20261223-162312.json — hasBody:false, bodySelector:null) 재현 —
//      SE ONE 본문 래퍼 data-a11y-title="본문" + 제목 영역(data-a11y-title="제목") 문단 decoy 가 있어도 본문 문단을 골라 1편 게시
//      (값 없는 [data-a11y-title] 제외이면 전부 걸러져 exit 7 editor-not-found)
//   Q. 2026-12-24 savejeong 계정 통합 — --cafe all 이 두 카페 모두 savejeong 프로필로 순차 실행 (myungli 프로필 0건)
//   R. 공지(운영진 전용) 게시판 글쓰기 화면이 권한 없음으로 막히면 → [SKIP_MANAGER_ONLY] 로 건너뛰고 같은 실행에서 다음 일반 글 1편 게시
//   S. 공지 게시판이 메뉴에 안 보여도 → 기본 게시판으로 옮기지 않고 건너뜀 · 일반 게시판이 없으면 기존처럼 BOARD_FALLBACK
//   T. 건너뛴 글은 --retry-skipped 로만 다시 시도 (권한 생긴 뒤 수동 재시도)
//   U. 2026-12-24 유튜브 자료화 10편 편입 — savejeongins Day4~6(12-26~12-28) 이어서 발행: 첫 새 글은 국가건강검진(12-26 19:00),
//      4편/일 슬롯 순서, 마지막 날은 19/20시 2편만(22편), 저축성보험 롱폼(01)·쇼츠(08)는 다른 날, 10편 소진 뒤 [QUEUE_EMPTY]
//
// 사용: node tools/mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_daily_publish.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "mock_browser.mjs");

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-daily-" + name + "-"));
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  return dir;
}
function dataOf(slug) {
  return JSON.parse(fs.readFileSync(path.join(PACK_ROOT, "data", slug + "-queue.json"), "utf8"));
}
function uniqueBoards(queue) {
  const out = [];
  for (const p of queue.posts) if (!out.includes(p.board)) out.push(p.board);
  return out;
}
function runCase(name, { scenario = "existing", args, home, extraEnv = {} }) {
  const logPath = path.join(home, "ev_" + name + ".jsonl");
  const env = {
    ...process.env,
    ...extraEnv,
    CAFE_DAILY_HOME: home,
    CAFE_DAILY_MOCK_BROWSER: MOCK,
    CAFE_DAILY_MOCK_SCENARIO: scenario,
    CAFE_DAILY_MOCK_LOG: logPath,
    CAFE_DAILY_MOCK_STATE: path.join(home, "state.json"),
    CAFE_DAILY_TIMEOUT_SCALE: "0.003",
    CAFE_DAILY_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_DAILY_PROFILE_SAVEJEONG: path.join(home, "savejeong-profile"),
    CAFE_DAILY_HEADLESS: "1",
  };
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8", timeout: 60000 });
  let events = [];
  try {
    events = fs.readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) {}
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));
  } catch (e) {}
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state };
}
const pubs = (r) => r.events.filter((e) => e.type === "publish");

// ---------------------------------------------------------------- A. selftest / plan
{
  results.push("[A] --selftest / --plan");
  const s = spawnSync(process.execPath, [SCRIPT, "--selftest"], { encoding: "utf8", timeout: 30000 });
  assert(s.status === 0 && /SELFTEST OK/.test(s.stdout), "--selftest exit 0 + SELFTEST OK");
  assert(/posts=34 \(12\+22\)/.test(s.stdout), "34편(12+22) 검사");
  assert(/slots=4\/day x 6days/.test(s.stdout), "6일 슬롯(4편/일, savejeongins 마지막 날은 2편) 검사");
  assert(/banned\(savejeong\)=0/.test(s.stdout), "금소법 금지어 0건");
  assert(/bodyVerify=92~108%/.test(s.stdout), "본문 검증 92~108% 기준 표기");

  const home = freshHome("A");
  const p = spawnSync(process.execPath, [SCRIPT, "--plan", "--cafe", "all", "--now", "2026-12-23 15:00"], {
    encoding: "utf8",
    timeout: 30000,
    env: { ...process.env, CAFE_DAILY_HOME: home, CAFE_DAILY_TIMEOUT_SCALE: "0.003" },
  });
  assert(p.status === 0, "--plan exit 0");
  assert(p.stdout.includes("moneysidejobnote") && p.stdout.includes("savejeongins"), "--plan 두 카페 출력");
  assert(p.stdout.includes("다음 실행"), "--plan '다음 실행' 출력");
  assert(p.stdout.includes("대기"), "--plan 15:00 에서는 대기(첫 슬롯 전)");
}

// ---------------------------------------------------------------- B. 슬롯 게이팅 + 멱등 + 12편 소진 + QUEUE_EMPTY
{
  results.push("[B] 슬롯 게이팅 / 멱등성 / 12편 소진 / QUEUE_EMPTY");
  const home = freshHome("B");
  const q = dataOf("moneysidejobnote");
  const ubs = uniqueBoards(q);

  // 15:00 — 첫 슬롯 전
  let r = runCase("b_1500", { args: ["--cafe", "myungli", "--now", "2026-12-23 15:00"], home });
  assert(r.status === 0, "15:00 exit 0");
  assert(/\[WAIT\]/.test(r.stdout), "15:00 [WAIT] 로그");
  assert(r.events.filter((e) => e.type === "launch").length === 0, "15:00 브라우저 미실행");
  assert(pubs(r).length === 0, "15:00 게시 0건");

  // 19:00 — 첫 글
  r = runCase("b_1900", { args: ["--cafe", "myungli", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, "19:00 exit 0");
  let pp = pubs(r);
  assert(pp.length === 1, `19:00 게시 1건 (got ${pp.length})`);
  assert(pp[0].title === q.posts[0].title, "19:00 첫 글 제목이 큐 0번과 일치");
  assert(pp[0].menuId === "3000" && ubs[0] === q.posts[0].board, "19:00 게시판 = 배당·주식·세금 정리 (menuId 3000)");
  assert(pp[0].stateStatusAtClick === "publishing", "등록 클릭 순간 state.status = publishing (선기록)");
  assert(pp[0].slug === "moneysidejobnote", "slug moneysidejobnote");
  assert(r.state.cafes.moneysidejobnote.posts[q.posts[0].id].status === "posted", "state posted 기록");
  assert(r.state.cafes.moneysidejobnote.lastPostedAt === "2026-12-23T10:00:00.000Z", "lastPostedAt 기록(19:00 KST)");

  // 19:20 — 같은 슬롯 재실행 → 아직 다음 슬롯 전
  r = runCase("b_1920", { args: ["--cafe", "myungli", "--now", "2026-12-23 19:20"], home });
  assert(r.status === 0 && pubs(r).length === 0 && /\[WAIT\]/.test(r.stdout), "19:20 재실행 → 게시 0 / [WAIT]");
  assert(r.events.filter((e) => e.type === "launch").length === 0, "19:20 브라우저 미실행");

  // 20:00 / 21:00 / 22:00 — 나머지 3편
  for (const [idx, hm] of [[1, "20:00"], [2, "21:00"], [3, "22:00"]]) {
    r = runCase("b_" + hm.replace(":", ""), { args: ["--cafe", "myungli", "--now", "2026-12-23 " + hm], home });
    const p = pubs(r);
    assert(r.status === 0 && p.length === 1 && p[0].title === q.posts[idx].title, `12-23 ${hm} → 큐 ${idx}번 1편 (got ${p.length})`);
    assert(p[0].menuId === String(3000 + ubs.indexOf(q.posts[idx].board)), `12-23 ${hm} 게시판 메뉴 일치(${q.posts[idx].board})`);
  }

  // 22:30 — 다음 날 슬롯 대기
  r = runCase("b_2230", { args: ["--cafe", "myungli", "--now", "2026-12-23 22:30"], home });
  assert(r.status === 0 && /\[WAIT\]/.test(r.stdout) && /2026-12-24 19:00/.test(r.stdout), "22:30 → [WAIT] 다음 슬롯 2026-12-24 19:00");

  // Day2, Day3 — 19/20/21/22
  let expectedIdx = 4;
  for (const d of ["2026-12-24", "2026-12-25"]) {
    for (const hm of ["19:00", "20:00", "21:00", "22:00"]) {
      r = runCase("b_" + d + "_" + hm.replace(":", ""), { args: ["--cafe", "myungli", "--now", d + " " + hm], home });
      const p = pubs(r);
      assert(r.status === 0 && p.length === 1 && p[0].title === q.posts[expectedIdx].title, `${d} ${hm} → 큐 ${expectedIdx}번 (got ${p.length})`);
      expectedIdx++;
    }
  }
  const cs = r.state.cafes.moneysidejobnote;
  assert(q.posts.every((p) => cs.posts[p.id].status === "posted"), "12편 모두 posted");
  assert(expectedIdx === 12, "총 12편 소진(4편×3일)");

  // 큐 소진 후 → QUEUE_EMPTY, exit 0, 브라우저 미실행
  r = runCase("b_empty", { args: ["--cafe", "myungli", "--now", "2026-12-26 19:00"], home });
  assert(r.status === 0 && /\[QUEUE_EMPTY\]/.test(r.stdout), "큐 소진 → [QUEUE_EMPTY] exit 0");
  assert(pubs(r).length === 0 && r.events.filter((e) => e.type === "launch").length === 0, "큐 소진 시 게시·브라우저 0");
  assert(/QUEUE_EMPTY/.test(r.stdout) && /all|모두|모든|12/.test(r.stdout), "QUEUE_EMPTY 요약 문구");
}

// ---------------------------------------------------------------- C. --cafe all 순차
{
  results.push("[C] --cafe all → myungli → savejeong 순차");
  const home = freshHome("C");
  const qm = dataOf("moneysidejobnote");
  const qs = dataOf("savejeongins");
  const r = runCase("c_all", { args: ["--cafe", "all", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, "exit 0");
  const pp = pubs(r);
  assert(pp.length === 2, `카페당 1편 → 총 2건 (got ${pp.length})`);
  assert(pp[0] && pp[0].slug === "moneysidejobnote" && pp[0].title === qm.posts[0].title, "1번째는 myungli 첫 글");
  assert(pp[1] && pp[1].slug === "savejeongins" && pp[1].title === qs.posts[0].title, "2번째는 savejeong 첫 글");
  assert(r.state.cafes.moneysidejobnote.posts[qm.posts[0].id].status === "posted", "myungli state posted");
  assert(r.state.cafes.savejeongins.posts[qs.posts[0].id].status === "posted", "savejeong state posted");
  assert(/moneysidejobnote: POSTED/.test(r.stdout) && /savejeongins: POSTED/.test(r.stdout), "SUMMARY 두 카페 POSTED");
  const cLaunches = r.events.filter((e) => e.type === "launch");
  assert(cLaunches.length === 2 && cLaunches.every((e) => /savejeong-profile$/.test(e.profile)), "두 카페 모두 savejeong 프로필");
}

// ---------------------------------------------------------------- D. 카페 미개설 → NOT_OPENED exit 0
{
  results.push("[D] 카페 미개설 → [NOT_OPENED] exit 0");
  const home = freshHome("D");
  const r = runCase("d_notopened", { scenario: "notopened", args: ["--cafe", "myungli", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  assert(/\[NOT_OPENED\]/.test(r.stdout), "[NOT_OPENED] 안내 로그");
  assert(pubs(r).length === 0, "게시 시도 0건");
  assert(!r.state || r.state.cafes.moneysidejobnote.posts["msj-d1-1900"].status === "pending", "state 는 pending 그대로(attempts 0)");
  const st = r.state && r.state.cafes.moneysidejobnote.posts["msj-d1-1900"];
  assert(!st || st.attempts === 0, "미개설 시 attempts 증가 없음");
  assert(!/FATAL/.test(r.stdout + r.stderr), "크래시 없음");
  assert(/NOT_OPENED/.test(r.stdout), "SUMMARY NOT_OPENED");
}

// ---------------------------------------------------------------- E. 캡차 → exit 6 + 진단 파일
{
  results.push("[E] 캡차 → exit 6 + state failed(CAPTCHA) + err/diag");
  const home = freshHome("E");
  const q = dataOf("moneysidejobnote");
  const r = runCase("e_captcha", { scenario: "captcha", args: ["--cafe", "myungli", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 6, `exit 6 (got ${r.status})`);
  const st = r.state.cafes.moneysidejobnote.posts[q.posts[0].id];
  assert(st.status === "failed" && st.lastError === "CAPTCHA", "state failed(CAPTCHA)");
  assert(r.state.cafes.moneysidejobnote.posts[q.posts[1].id].status === "pending", "다음 글은 pending 유지");
  const logs = fs.readdirSync(path.join(home, "logs"));
  assert(logs.some((f) => /^err_captcha_.*\.png$/.test(f)), "err_captcha_*.png 저장");
  assert(logs.some((f) => /^diag_captcha_.*\.json$/.test(f)), "diag_captcha_*.json 저장");
  assert(pubs(r).length === 0, "등록 클릭 0건");
}

// ---------------------------------------------------------------- F. 기본 게시판 폴백
{
  results.push("[F] BOARD_FALLBACK");
  const home = freshHome("F");
  const q = dataOf("moneysidejobnote");
  const r = runCase("f_fallback", { args: ["--cafe", "myungli", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY: "1" } });
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].menuId === "3000", "기본 게시판(자유게시판) 3000 으로 1편 게시");
  const st = r.state.cafes.moneysidejobnote.posts[q.posts[0].id];
  assert(st.boardFallback === true && st.boardUsed === "자유게시판", "state boardFallback=true / boardUsed=자유게시판");
  assert(/BOARD_FALLBACK/.test(r.stdout), "BOARD_FALLBACK 로그");
}

// ---------------------------------------------------------------- G. catch-up 우선순위 + 최소 간격 GAP_WAIT
{
  results.push("[G] 밀린 슬롯 catch-up 우선순위 + GAP_WAIT");
  const home = freshHome("G");
  const q = dataOf("moneysidejobnote");
  // 12-24 19:30 — Day1 네 편을 모두 놓친 상태: 가장 이른 미발행(12-23 19:00)부터 1편
  let r = runCase("g_1", { args: ["--cafe", "myungli", "--now", "2026-12-24 19:30"], home });
  let p = pubs(r);
  assert(r.status === 0 && p.length === 1 && p[0].title === q.posts[0].title, "놓친 슬롯 중 가장 이른 글(12-23 19:00)부터 1편");
  // 12-24 19:45 — 직전 발행 15분 뒤 → 최소 간격(50분) 부족 → GAP_WAIT, 게시 0
  r = runCase("g_2", { args: ["--cafe", "myungli", "--now", "2026-12-24 19:45"], home });
  assert(r.status === 0 && /\[GAP_WAIT\]/.test(r.stdout), "15분 뒤 재실행 → [GAP_WAIT] exit 0");
  assert(pubs(r).length === 0 && r.events.filter((e) => e.type === "launch").length === 0, "GAP_WAIT 시 게시·브라우저 0");
  assert(r.state.cafes.moneysidejobnote.posts[q.posts[1].id].status === "pending", "간격 대기 중에는 다음 글이 pending 유지");
  // 20:30 — 60분 경과 → 다음 밀린 글 1편
  r = runCase("g_3", { args: ["--cafe", "myungli", "--now", "2026-12-24 20:30"], home });
  p = pubs(r);
  assert(r.status === 0 && p.length === 1 && p[0].title === q.posts[1].title, "60분 뒤 → 다음 밀린 글(12-23 20:00) 1편");
}

// ---------------------------------------------------------------- H. SmartEditor ONE 노이즈 정규화
{
  results.push("[H] SmartEditor ONE 노이즈(\\r\\n·\\u00A0·\\u200B·\\uFEFF) → 정규화 92~108% 통과");
  const home = freshHome("H");
  const q = dataOf("moneysidejobnote");
  const expected = q.posts[0].body.replace(/\s/g, "").length;
  const r = runCase("h_noise", { args: ["--cafe", "myungli", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_NOISE: "1" } });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-400) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1, "노이즈가 섞여도 게시 1건");
  const rawRatio = p[0] ? p[0].rawCompactLen / expected : 0;
  assert(p[0] && rawRatio > 1.005 && rawRatio < 1.03, `노이즈가 실제로 섞임 (raw ratio ${rawRatio.toFixed(3)}, +${Math.round((rawRatio - 1) * 1000) / 10}%)`);
  assert(/본문 입력 완료 \(paste, .*비율 1\)/.test(r.stdout), "정규화 후 비율 1 로 검증 통과");
  assert(r.state.cafes.moneysidejobnote.posts[q.posts[0].id].status === "posted", "state posted");
}

// ---------------------------------------------------------------- I. savejeong 흐름
{
  results.push("[I] savejeong 첫 슬롯 (금소법 안전선 유지)");
  const home = freshHome("I");
  const q = dataOf("savejeongins");
  const r = runCase("i_sj", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-400) + r.stderr.slice(-200) : ""}`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].title === q.posts[0].title, "savejeong 19:00 첫 글 1편");
  assert(p[0].slug === "savejeongins" && p[0].menuId === "3000", "slug savejeongins · 첫 게시판(보험금 청구·서류 체크리스트) 3000");
  assert(r.events.some((e) => e.type === "launch" && /savejeong-profile$/.test(e.profile)), "C:\\savejeong-profile 프로필 사용");
}

// ---------------------------------------------------------------- J. 잘못된 --now
{
  results.push("[J] 잘못된 --now → exit 1");
  const home = freshHome("J");
  const r = runCase("j_badnow", { args: ["--cafe", "myungli", "--now", "not-a-date"], home });
  assert(r.status === 1, `exit 1 (got ${r.status})`);
  assert(pubs(r).length === 0, "게시 0건");
}

// ---------------------------------------------------------------- K. 실측 DOM(두 번째 diag) — .se-main-container 없음 · -9999 함정 · 1px iframe 포커스
{
  results.push("[K] 카페 SE ONE 실측 DOM(.se-main-container 없음·-9999 함정·1px about:blank iframe 포커스)");
  const home = freshHome("K");
  const q = dataOf("savejeongins");
  const r = runCase("k_seone", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1, `게시 1건 (got ${p.length})`);
  assert(p[0] && p[0].title === q.posts[0].title && p[0].bodyLen === q.posts[0].body.length, "제목·본문이 정본과 일치");
  assert(p[0] && p[0].board === q.posts[0].board, `게시판 일치 (got ${p[0] && p[0].board})`);
  assert(
    r.stdout.includes("에디터 발견: 제목=textarea[placeholder*=\"제목\"] / 본문=.se-component.se-text .se-text-paragraph (se-one)"),
    "본문 타깃 = .se-component.se-text .se-text-paragraph (se-one), .se-main-container 없음"
  );
  assert(!/\.se-main-container/.test(r.stdout), "로그에 .se-main-container 없음");
  assert(r.events.some((e) => e.type === "click" && e.target === "se-text-paragraph"), "문단 클릭으로 포커스 진입");
  const ctrlV = r.events.filter((e) => e.type === "keyboard" && /Control\+V/i.test(e.keys));
  assert(ctrlV.length === 1 && ctrlV[0].focus === "body", "Control+V 는 숨은 iframe 본문 포커스에서만");
  assert(!r.events.some((e) => e.type === "keyboard" && /Control\+A/i.test(e.keys)), "빈 본문에서는 Control+A 를 누르지 않음");
  assert(/본문 입력 완료 \(paste/.test(r.stdout), "paste 경로로 본문 입력");
}

// ---------------------------------------------------------------- L. 본문 확인 실패 → diag.editableInfo
{
  results.push("[L] SE ONE 본문 확인 실패 → exit 7 + diag.editableInfo(IFRAME activeElement·offscreen 함정)·bodySelector");
  const home = freshHome("L");
  const r = runCase("l_diag", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_SE_ONE_FAIL: "1" } });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  const logs = fs.readdirSync(path.join(home, "logs"));
  const diagFile = logs.find((f) => /^diag_body_savejeongins_sji-d1-1900_.*\.json$/.test(f));
  assert(!!diagFile, "diag_body_savejeongins_sji-d1-1900_*.json 저장");
  let diag = null;
  if (diagFile) {
    try {
      diag = JSON.parse(fs.readFileSync(path.join(home, "logs", diagFile), "utf8"));
    } catch (e) {}
  }
  assert(!!diag, "diag JSON 파싱");
  const info = (diag && diag.editableInfo) || [];
  assert(Array.isArray(info) && info.length > 0, "diag.editableInfo 비어있지 않음");
  assert(info.some((x) => /se-text-paragraph/.test(String(x.cls || ""))), "editableInfo 에 .se-text-paragraph 포함");
  assert(info.some((x) => x.activeElement && x.tag === "IFRAME" && x.inIframe === true && x.iframeBodyEditable === true), "activeElement = 1px about:blank IFRAME(iframeBodyEditable=true)");
  assert(info.some((x) => x.contenteditable === "true" && x.offscreen === true && x.rect && x.rect[0] === -9999), "rect[-9999] 오프스크린 contenteditable 함정(offscreen=true) 기록");
  assert(diag && diag.extra && diag.extra.bodySelector === ".se-component.se-text .se-text-paragraph", `bodySelector 고정 (got ${diag && diag.extra && diag.extra.bodySelector})`);
  assert(diag && diag.extra && diag.extra.bodyKind === "se-one", "bodyKind=se-one");
  assert(diag && diag.extra && diag.extra.bodyRes && diag.extra.bodyRes.ok === false, "bodyRes.ok=false");
}

// ---------------------------------------------------------------- M. 이전 본문 남음 → Control+A+Backspace 는 iframe 본문만
{
  results.push("[M] 이전 본문 남음 → Control+A+Backspace 는 숨은 iframe 본문만 비우고 제목 유지");
  const home = freshHome("M");
  const q = dataOf("savejeongins");
  const r = runCase("m_prefill", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_PREFILL_BODY: "1" } });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].title === q.posts[0].title, "제목이 정본과 일치(제목이 지워지지 않음)");
  assert(p[0] && p[0].bodyLen === q.posts[0].body.length, "이전 본문은 지워지고 새 본문만 남음");
  const ctrlA = r.events.filter((e) => e.type === "keyboard" && /Control\+A/i.test(e.keys));
  const back = r.events.filter((e) => e.type === "keyboard" && /^Backspace$/i.test(e.keys));
  assert(ctrlA.length > 0 && ctrlA.every((e) => e.focus === "body"), "Control+A 는 본문 포커스(focus=body)에서만");
  assert(back.length > 0 && back.every((e) => e.focus === "body"), "Backspace 도 본문 포커스에서만");
}

// ---------------------------------------------------------------- N. 글쓰기 화면 게시판 버튼이 '자유게시판선택됨' → 목록에서 목표 게시판 클릭
{
  results.push("[N] 글쓰기 화면 게시판 버튼(자유게시판선택됨) → 목록을 열어 목표 게시판 클릭");
  const home = freshHome("N");
  const q = dataOf("savejeongins");
  const r = runCase("n_board", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_BOARD_FORCE_DEFAULT: "1" } });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].board === q.posts[0].board, `목표 게시판으로 게시 (got ${p[0] && p[0].board})`);
  assert(r.events.some((e) => e.type === "click" && e.target === "board-button") && r.events.some((e) => e.type === "click" && e.target === "board-option"), "게시판 버튼 클릭 → 옵션 클릭");
  assert(/글쓰기 화면 게시판 확인: 목표='.*' 선택='.*' matched=true changed=true/.test(r.stdout), "게시판 확인 로그 matched=true changed=true");
  const st = r.state.cafes.savejeongins.posts[q.posts[0].id];
  assert(st.boardUsed === q.posts[0].board && st.boardFallback === false, "state boardUsed=목표 게시판 · boardFallback=false");
}

// ---------------------------------------------------------------- O. 게시판 목록에 목표 게시판이 없음 → 자유게시판으로 BOARD_FALLBACK 안전 등록
{
  results.push("[O] 글쓰기 화면 게시판 목록에 목표 게시판이 없음 → 자유게시판으로 BOARD_FALLBACK 안전 등록");
  const home = freshHome("O");
  const q = dataOf("savejeongins");
  const r = runCase("o_fallback", { args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"], home, extraEnv: { CAFE_DAILY_MOCK_BOARD_FORCE_DEFAULT: "1", CAFE_DAILY_MOCK_BOARD_DROPDOWN_DEFAULT_ONLY: "1" } });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].board === "자유게시판", `현재 선택된 자유게시판으로 게시 (got ${p[0] && p[0].board})`);
  assert(/BOARD_FALLBACK\(글쓰기 화면\)/.test(r.stdout), "BOARD_FALLBACK(글쓰기 화면) 경고 로그");
  const st = r.state.cafes.savejeongins.posts[q.posts[0].id];
  assert(st.boardFallback === true && st.boardUsed === "자유게시판", "state boardFallback=true · boardUsed=자유게시판");
}

// ---------------------------------------------------------------- P. 2026-12-23 16:23 진단 재현: data-a11y-title="본문" 래퍼 + 제목 영역 문단 decoy → 본문 문단으로 게시
{
  results.push("[P] SE ONE data-a11y-title=\"본문\" 래퍼 + 제목 영역 문단 decoy → 본문 문단을 골라 1편 게시(제목 보호 유지)");
  const home = freshHome("P");
  const q = dataOf("savejeongins");
  const r = runCase("p_title_decoy", {
    args: ["--cafe", "savejeong", "--now", "2026-12-23 19:00"],
    home,
    extraEnv: { CAFE_DAILY_MOCK_SE_ONE_TITLE_DECOY: "1" },
  });
  assert(r.status === 0, `exit 0 (got ${r.status} — 값 없는 [data-a11y-title] 이면 여기서 exit 7) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1, `게시 1건 (got ${p.length})`);
  assert(p[0] && p[0].title === q.posts[0].title, "제목이 정본과 일치(제목 영역 보호 유지)");
  assert(p[0] && p[0].bodyLen === q.posts[0].body.length, "본문이 정본과 일치(decoy 문단이 아니라 본문 문단에 입력)");
  assert(
    r.stdout.includes("에디터 발견: 제목=textarea[placeholder*=\"제목\"] / 본문=.se-component.se-text .se-text-paragraph (se-one)"),
    "본문 타깃 = .se-component.se-text .se-text-paragraph (se-one)"
  );
  assert(!/본문 입력을 확인하지 못했습니다/.test(r.stdout + r.stderr), "본문 검증 실패 없음");
}

// ---------------------------------------------------------------- Q. savejeong 계정 통합: --cafe all → 두 카페 모두 savejeong 프로필
{
  results.push("[Q] --cafe all → 두 카페 모두 savejeong 프로필(C:\\savejeong-profile)로 순차 실행");
  const home = freshHome("Q");
  const qm = dataOf("moneysidejobnote");
  const qs = dataOf("savejeongins");
  const r = runCase("q_both_sj", { args: ["--cafe", "all", "--now", "2026-12-23 19:00"], home });
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  const launches = r.events.filter((e) => e.type === "launch");
  assert(launches.length === 2, `브라우저 2회 실행 (got ${launches.length})`);
  assert(launches.every((e) => /savejeong-profile$/.test(e.profile)), "두 실행 모두 savejeong 프로필 사용");
  assert(!launches.some((e) => /myungli-profile/.test(String(e.profile || ""))), "myungli 프로필 사용 0건");
  const pp = pubs(r);
  assert(pp.length === 2 && pp[0].slug === "moneysidejobnote" && pp[1].slug === "savejeongins", "moneysidejobnote → savejeongins 순서로 각 1편");
  assert(pp[0] && pp[0].title === qm.posts[0].title && pp[1] && pp[1].title === qs.posts[0].title, "각 카페 첫 글 제목 일치");
  assert(/profile=.*savejeong-profile/.test(r.stdout), "로그에 savejeong 프로필 표시");
  assert(/계정 savejeong/.test(r.stdout), "로그에 계정 savejeong 표시");
  assert(r.state.cafes.moneysidejobnote.account === "savejeong" && r.state.cafes.savejeongins.account === "savejeong", "state 두 카페 account=savejeong");
}

// ---------------------------------------------------------------- R~T. 공지(운영진 전용) 게시판 — 권한 없으면 건너뛰고 일반 글은 정상 게시
function tempDataWithNoticeFirst(home) {
  const dir = path.join(home, "data-copy");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["moneysidejobnote-queue.json", "savejeongins-queue.json"]) {
    fs.copyFileSync(path.join(PACK_ROOT, "data", f), path.join(dir, f));
  }
  const jp = path.join(dir, "savejeongins-queue.json");
  const q = JSON.parse(fs.readFileSync(jp, "utf8"));
  const NOTICE = "공지사항·광고/영업 금지 규칙";
  q.posts[0].board = NOTICE;
  fs.writeFileSync(jp, JSON.stringify(q, null, 2) + "\n", "utf8");
  return { dir, q, NOTICE };
}
{
  results.push("[R] 공지 게시판 글쓰기 권한 없음 → [SKIP_MANAGER_ONLY] 건너뛰고 같은 실행에서 다음 일반 글 1편 게시");
  const home = freshHome("R");
  const { dir, q, NOTICE } = tempDataWithNoticeFirst(home);
  const r = runCase("r_notice_denied", {
    args: ["--cafe", "savejeongins", "--now", "2026-12-23 20:10"],
    home,
    extraEnv: { CAFE_DAILY_DATA_DIR: dir, CAFE_DAILY_MOCK_DENY_BOARD: NOTICE },
  });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  assert(/\[SKIP_MANAGER_ONLY\]/.test(r.stdout), "[SKIP_MANAGER_ONLY] 경고 로그");
  const p = pubs(r);
  assert(p.length === 1 && p[0].title === q.posts[1].title, `건너뛴 뒤 다음 일반 글 1편 게시 (got ${p.length})`);
  assert(p[0] && p[0].board === q.posts[1].board, "일반 게시판 글은 원래 게시판 그대로 게시");
  const st0 = r.state.cafes.savejeongins.posts[q.posts[0].id];
  const st1 = r.state.cafes.savejeongins.posts[q.posts[1].id];
  assert(st0.status === "skipped_permission" && st0.skipReason === "manager-only-write-denied", "공지 글 state=skipped_permission(manager-only-write-denied)");
  assert(st1.status === "posted", "다음 글 state=posted");
  assert(!r.state.cafes.savejeongins.posts[q.posts[2].id] || r.state.cafes.savejeongins.posts[q.posts[2].id].status === "pending", "그 뒤 글은 pending 유지(1회 1편)");
  assert(r.events.some((e) => e.type === "write-denied" && e.board === NOTICE), "공지 게시판 글쓰기 화면 권한 거부 이벤트");
  assert(/건너뜀/.test(r.stdout), "SUMMARY 에 건너뜀 표시");
}
{
  results.push("[S] 공지 게시판이 메뉴에 안 보이면 기본 게시판으로 옮기지 않고 건너뜀 · 일반 글은 BOARD_FALLBACK 으로 정상 게시");
  const home = freshHome("S");
  const { dir, q } = tempDataWithNoticeFirst(home);
  const r = runCase("s_notice_invisible", {
    args: ["--cafe", "savejeongins", "--now", "2026-12-23 20:10"],
    home,
    extraEnv: { CAFE_DAILY_DATA_DIR: dir, CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY: "1" },
  });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  assert(/\[SKIP_MANAGER_ONLY\]/.test(r.stdout), "[SKIP_MANAGER_ONLY] 로그");
  const p = pubs(r);
  assert(p.length === 1 && p[0].title === q.posts[1].title && p[0].board === "자유게시판", "공지 글이 아니라 다음 일반 글이 자유게시판으로 1편 게시");
  const st0 = r.state.cafes.savejeongins.posts[q.posts[0].id];
  assert(st0.status === "skipped_permission" && st0.skipReason === "manager-only-board-unavailable", "공지 글은 기본 게시판 대체 없이 skipped_permission");
  const st1 = r.state.cafes.savejeongins.posts[q.posts[1].id];
  assert(st1.status === "posted" && st1.boardFallback === true && st1.boardUsed === "자유게시판", "일반 글은 기존 BOARD_FALLBACK 동작 유지");
  assert(/BOARD_FALLBACK/.test(r.stdout), "일반 글 BOARD_FALLBACK 로그 유지");
}
{
  results.push("[T] 건너뛴 공지 글은 --retry-skipped 로만 다시 시도");
  const home = freshHome("T");
  const { dir, q, NOTICE } = tempDataWithNoticeFirst(home);
  let r = runCase("t_deny", {
    args: ["--cafe", "savejeongins", "--now", "2026-12-23 20:10"],
    home,
    extraEnv: { CAFE_DAILY_DATA_DIR: dir, CAFE_DAILY_MOCK_DENY_BOARD: NOTICE },
  });
  assert(r.state.cafes.savejeongins.posts[q.posts[0].id].status === "skipped_permission", "준비: 첫 글 skipped_permission");
  // 평소 실행(22:30) — 건너뛴 공지 글(19:00)은 다시 시도하지 않고, 그동안 밀린 다음 일반 글(21:00)이 나간다
  r = runCase("t_normal", { args: ["--cafe", "savejeongins", "--now", "2026-12-23 22:30"], home, extraEnv: { CAFE_DAILY_DATA_DIR: dir } });
  assert(r.status === 0 && pubs(r).length === 1 && pubs(r)[0].title === q.posts[2].title, "일반 실행에서는 건너뛴 글 대신 다음 일반 글(21:00)이 게시");
  assert(r.state.cafes.savejeongins.posts[q.posts[0].id].status === "skipped_permission", "건너뛴 공지 글은 skipped_permission 유지");
  assert(/건너뜀 1건/.test(r.stdout), "로그에 건너뜀 1건 표시");
  // --retry-skipped(다음 날 19:00, 권한 허용된 mock) → 건너뛴 공지 글이 게시됨
  r = runCase("t_retry", { args: ["--cafe", "savejeongins", "--retry-skipped", "--now", "2026-12-24 19:00"], home, extraEnv: { CAFE_DAILY_DATA_DIR: dir } });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  const p = pubs(r);
  assert(p.length === 1 && p[0].title === q.posts[0].title && p[0].board === NOTICE, "--retry-skipped 로 공지 글 1편 게시");
  assert(r.state.cafes.savejeongins.posts[q.posts[0].id].status === "posted", "state posted 전환");
  assert(r.state.cafes.savejeongins.posts[q.posts[1].id].status === "posted" && r.state.cafes.savejeongins.posts[q.posts[2].id].status === "posted", "이전에 올린 일반 글 기록 유지");
}

// ---------------------------------------------------------------- U. 유튜브 자료화 10편 편입 (savejeongins Day4~6)
{
  results.push("[U] 유튜브 자료화 10편 편입 — savejeongins 12-26~12-28 슬롯 순서 · 첫 새 글 국가건강검진 · 마지막 날 2편");
  const home = freshHome("U");
  const q = dataOf("savejeongins");
  assert(q.posts.length === 22, `savejeongins 큐 22편 (got ${q.posts.length})`);
  assert(q.posts.slice(0, 12).every((p) => /^sji-d[123]-/.test(p.id)), "기존 12편(sji-d1~d3)이 앞에 그대로");
  assert(q.posts.slice(12).every((p) => /^sji-yt-\d\d$/.test(p.id)), "새 10편은 sji-yt-01~10");
  const first = q.posts[12];
  assert(first.slotDate === "2026-12-26" && first.slotTime === "19:00" && first.day === 4 && /국가건강검진/.test(first.title), "첫 새 글 = 12-26 19:00 국가건강검진(12/31 마감)");
  const s01 = q.posts.find((p) => p.id === "sji-yt-01");
  const s08 = q.posts.find((p) => p.id === "sji-yt-08");
  assert(!!s01 && !!s08 && s01.slotDate !== s08.slotDate && Date.parse(s01.slotDate) < Date.parse(s08.slotDate), "저축성보험 롱폼(01)·쇼츠(08)는 다른 날, 01 이 먼저");
  assert(q.posts.slice(12).every((p) => !/https?:\/\/|www\./i.test(p.body) && !/https?:\/\/|www\./i.test(p.sourceSummary)), "새 10편 본문·sourceSummary 에 외부 URL 0건");

  // Day1~3 12편은 이미 게시된 상태로 state.json 준비 → Day4~6 10편만 순서대로 남음
  const seed = {
    version: 1,
    cafes: {
      savejeongins: {
        slug: "savejeongins",
        account: "savejeong",
        cafeId: "31837305",
        lastPostedAt: "2026-12-25T13:00:00.000Z",
        posts: Object.fromEntries(q.posts.slice(0, 12).map((p) => [p.id, { status: "posted", attempts: 1, articleUrl: "u-" + p.id }])),
      },
    },
  };
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify(seed, null, 2), "utf8");
  const plan = [
    ["2026-12-26 19:00", 12], ["2026-12-26 20:00", 13], ["2026-12-26 21:00", 14], ["2026-12-26 22:00", 15],
    ["2026-12-27 19:00", 16], ["2026-12-27 20:00", 17], ["2026-12-27 21:00", 18], ["2026-12-27 22:00", 19],
    ["2026-12-28 19:00", 20], ["2026-12-28 20:00", 21],
  ];
  let allOk = true;
  let r = null;
  for (let i = 0; i < plan.length; i++) {
    const [now, idx] = plan[i];
    r = runCase("u_" + i, { args: ["--cafe", "savejeongins", "--now", now], home });
    const p = pubs(r);
    const exp = q.posts[idx];
    const good = r.status === 0 && p.length === 1 && p[0].title === exp.title && p[0].board === exp.board && p[0].slug === "savejeongins";
    if (!good) {
      allOk = false;
      assert(false, `${now} → ${exp.id} 1편 게시 (got ${p.length}건 ${p[0] ? p[0].title : ""})`);
      break;
    }
  }
  assert(allOk, "12-26 19:00 ~ 12-28 20:00, 10편이 19/20/21/22 슬롯 순서대로 1편씩 게시");
  if (allOk && r) {
    assert(q.posts.slice(12).every((p) => r.state.cafes.savejeongins.posts[p.id] && r.state.cafes.savejeongins.posts[p.id].status === "posted"), "새 10편 모두 state posted");
    assert(q.posts.slice(0, 12).every((p) => r.state.cafes.savejeongins.posts[p.id].articleUrl === "u-" + p.id), "기존 12편 발행 기록 유지");
  }
  // 12-28 22:00 슬롯은 글 없음 — 21:00 에 돌려도 큐가 비어 [QUEUE_EMPTY] (브라우저 미실행)
  r = runCase("u_empty", { args: ["--cafe", "savejeongins", "--now", "2026-12-28 21:00"], home });
  assert(r.status === 0 && /\[QUEUE_EMPTY\]/.test(r.stdout), "10편 소진 뒤 → [QUEUE_EMPTY] exit 0");
  assert(pubs(r).length === 0 && r.events.filter((e) => e.type === "launch").length === 0, "소진 뒤 게시·브라우저 0");
}

console.log(results.join("\n"));
console.log("");
console.log(failures === 0 ? "MOCK TEST OK (A~U 전체 통과)" : `MOCK TEST FAILED: ${failures}건`);
process.exit(failures === 0 ? 0 : 1);
