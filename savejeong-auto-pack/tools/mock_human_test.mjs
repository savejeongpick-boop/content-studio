#!/usr/bin/env node
// tools/mock_human_test.mjs — savejeong 사람형 입력 모드 모의 E2E 테스트
//   실제 발행기(publish_savejeong.mjs)의 제목·본문·태그 입력 함수를 그대로 불러와
//   headless Chromium + 모의 SmartEditor ONE 페이지에서 HUMAN_TYPING=1(사람형) / 0(fast) 두 모드로 실행하고,
//   두 모드의 결과(제목·본문 텍스트·에디터 HTML·태그)가 완전히 같은지 비교한다.
//   실제 네이버에는 접속하지 않는다.
//
// 사용: node tools/mock_human_test.mjs
//   필요: playwright-core (pack/node_modules 또는 PW_NODE_MODULES 또는 /workspace/.tmp/pwtest/node_modules) + Chromium
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SETTINGS = { prefix: "SAVEJEONG", script: "publish_savejeong.mjs", eventLog: "savejeong_events.log", tag: "savejeong" };

const RUNNER_SRC = String.raw`// runner.mjs — 모의 SmartEditor ONE + 발행기 함수 직접 호출 (사람형 입력 모드 E2E)
// tools/mock_human_test.mjs 가 임시 폴더에 복사해 실행한다. 실제 네이버에는 접속하지 않는다.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const MODE = process.env.MOCK_MODE === "fast" ? "fast" : "human";
const TMP = process.env.TEST_TMP;
const PACK_SRC = process.env.MOCK_PACK_SRC;
const PREFIX = process.env.MOCK_ENV_PREFIX; // SAVEJEONG | MYUNGLI
const SCRIPT_NAME = process.env.MOCK_SCRIPT_NAME;
const EVENT_LOG = process.env.MOCK_EVENT_LOG;

const results = [];
let pass = 0;
let fail = 0;
function ok(cond, name) {
  if (cond) {
    pass += 1;
    results.push("  PASS " + name);
  } else {
    fail += 1;
    results.push("  FAIL " + name);
  }
}

const HOME = path.join(TMP, MODE + "-home");
const LIB = path.join(TMP, "lib-" + MODE + ".mjs");
await fsp.rm(HOME, { recursive: true, force: true });
await fsp.cp(PACK_SRC, HOME, {
  recursive: true,
  filter: (s) => !/[\\/]node_modules(?:[\\/]|$)/.test(s) && !/[\\/]logs(?:[\\/]|$)/.test(s) && !/state\.json$/.test(s),
});

process.env[PREFIX + "_HOME"] = HOME;
process.env[PREFIX + "_PROFILE"] = path.join(TMP, MODE + "-profile");
process.env[PREFIX + "_TEST_NO_SANDBOX"] = "1";
process.env[PREFIX + "_TIMEOUT_SCALE"] = "0.2";

let code = await fsp.readFile(path.join(HOME, SCRIPT_NAME), "utf8");
const idx = code.lastIndexOf("\nmain();");
if (idx < 0) throw new Error("main(); not found in " + SCRIPT_NAME);
code =
  code.slice(0, idx) +
  "\nexport { fillTitle, fillBodyAndImages, setTags, docState, loadPost, loadQueue, blocksToHtml, blocksToPlain, blocksStatsLocal, humanStats, HUMAN_ON, HUMAN_CFG, logHumanMode, humanStatsLine, readTitleText, chunkBlocksHuman, selectNext, hardGapHoursFor, gapHoursFor, loadState };\n";
await fsp.writeFile(LIB, code, "utf8");
const mod = await import(pathToFileURL(LIB).href);
const wantHuman = MODE === "human";
ok(mod.HUMAN_ON === wantHuman, "HUMAN_ON=" + mod.HUMAN_ON + " (MODE=" + MODE + ")");

const queue = await mod.loadQueue();
const entry = queue.posts[0];
const post = await mod.loadPost(entry);
const textBlocks = post.blocks.filter((b) => b.type !== "image");
const imgBlocks = post.blocks.filter((b) => b.type === "image");
const quoteBlocks = post.blocks.filter((b) => b.type === "quote");
const tagList = post.tags.slice(0, 30);

const EDITOR_HTML = [
  '<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>',
  "body{font-family:sans-serif;margin:10px;min-height:2400px}",
  ".se-documentTitle{font-size:22px;border:1px solid #ddd;padding:8px;min-height:34px}",
  ".se-main-container{border:1px solid #ddd;padding:8px;min-height:500px}",
  ".se-component{margin:6px 0;border-left:2px solid #eee;padding-left:6px}",
  ".se-quotation{background:#eef3f9}",
  "button{margin:4px 0}",
  "</style></head><body>",
  '<button class="se-image-toolbar-button" data-name="image" type="button">사진</button>',
  '<input id="se-file" type="file" accept="image/*" style="display:none">',
  '<input id="tag-input" type="text" placeholder="태그 입력">',
  '<div id="tag-list"></div>',
  '<div class="se-documentTitle" data-a11y-title="제목" contenteditable="true"><p class="se-text-paragraph"><br></p></div>',
  '<div class="se-main-container" contenteditable="true">',
  '  <div class="se-component se-text"><div class="se-module se-module-text"><p class="se-text-paragraph"><br></p></div></div>',
  "</div>",
  "<script>",
  "(function(){",
  "  var container = document.querySelector('.se-main-container');",
  "  var fileInput = document.getElementById('se-file');",
  "  var imgSeq = 0;",
  "  function isBodyPara(el){ return !!(el && el.closest && el.closest('.se-main-container') && el.classList && el.classList.contains('se-text-paragraph')); }",
  "  function lastBodyPara(){ var list = container.querySelectorAll('.se-text-paragraph'); return list.length ? list[list.length - 1] : null; }",
  "  function setCaretAtEnd(el){ var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }",
  "  document.addEventListener('paste', function(e){",
  "    var ae = document.activeElement;",
  "    if (ae && ae.closest && ae.closest('.se-documentTitle')) return;",
  "    if (!e.clipboardData) return;",
  "    var html = e.clipboardData.getData('text/html');",
  "    if (!html) return;",
  "    e.preventDefault();",
  "    var doc = new DOMParser().parseFromString(html, 'text/html');",
  "    var blocks = Array.prototype.slice.call(doc.body.children);",
  "    if (!blocks.length) return;",
  "    var sel = window.getSelection();",
  "    var anchor = sel && sel.rangeCount ? sel.anchorNode : null;",
  "    var ael = anchor && anchor.nodeType === 1 ? anchor : (anchor ? anchor.parentElement : null);",
  "    var p = ael ? ael.closest('.se-text-paragraph') : null;",
  "    if (!isBodyPara(p)) p = lastBodyPara();",
  "    var comp = p ? p.closest('.se-component') : null;",
  "    var emptyPara = !!(p && String(p.textContent || '').trim() === '');",
  "    var beforeRef = (emptyPara && comp) ? comp : null;",
  "    var afterRef = (emptyPara && comp) ? null : comp;",
  "    var made = [];",
  "    blocks.forEach(function(b){",
  "      var wrap = document.createElement('div');",
  "      wrap.className = 'se-component ' + (b.tagName === 'BLOCKQUOTE' ? 'se-quotation' : 'se-text');",
  "      var md = document.createElement('div');",
  "      md.className = 'se-module se-module-text';",
  "      md.appendChild(document.importNode(b, true));",
  "      wrap.appendChild(md);",
  "      if (beforeRef) container.insertBefore(wrap, beforeRef);",
  "      else if (afterRef) { container.insertBefore(wrap, afterRef.nextSibling); afterRef = wrap; }",
  "      else container.appendChild(wrap);",
  "      made.push(wrap);",
  "    });",
  "    var last = made[made.length - 1];",
  "    var lastP = last.querySelector('p,h2,h3,li,blockquote,table') || last;",
  "    container.focus();",
  "    setCaretAtEnd(lastP);",
  "  }, true);",
  "  document.querySelector('.se-image-toolbar-button').addEventListener('click', function(){ fileInput.value = ''; fileInput.click(); });",
  "  fileInput.addEventListener('change', function(){",
  "    var files = Array.prototype.slice.call(fileInput.files || []);",
  "    files.forEach(function(file){",
  "      imgSeq += 1;",
  "      var comp = document.createElement('div');",
  "      comp.className = 'se-component se-image';",
  "      var img = document.createElement('img');",
  "      img.className = 'se-image-resource';",
  "      img.setAttribute('src', 'https://mock.pstatic.net/img/' + imgSeq + '/' + encodeURIComponent(file.name));",
  "      img.setAttribute('alt', '');",
  "      comp.appendChild(img);",
  "      container.appendChild(comp);",
  "      var tail = document.createElement('div');",
  "      tail.className = 'se-component se-text';",
  "      tail.innerHTML = '<div class=\"se-module se-module-text\"><p class=\"se-text-paragraph\"><br></p></div>';",
  "      container.appendChild(tail);",
  "      container.focus();",
  "      setCaretAtEnd(tail.querySelector('.se-text-paragraph'));",
  "    });",
  "    fileInput.value = '';",
  "  });",
  "  var tagInput = document.getElementById('tag-input');",
  "  tagInput.addEventListener('keydown', function(e){",
  "    if (e.key !== 'Enter') return;",
  "    e.preventDefault();",
  "    var v = String(tagInput.value || '').trim();",
  "    if (!v) return;",
  "    var chip = document.createElement('span');",
  "    chip.className = 'tag-chip';",
  "    chip.textContent = v;",
  "    document.getElementById('tag-list').appendChild(chip);",
  "    tagInput.value = '';",
  "  });",
  "})();",
  "</" + "script></body></html>",
].join("\n");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: "ko-KR" });
  page.on("dialog", async (d) => {
    try {
      await d.accept();
    } catch (e) {}
  });
  await page.setContent('<!doctype html><html><body style="margin:0"><iframe id="mainFrame" name="mainFrame" style="width:1320px;height:840px;border:1px solid #ccc"></iframe></body></html>');
  await page.evaluate((html) => {
    document.getElementById("mainFrame").srcdoc = html;
  }, EDITOR_HTML);
  await page.waitForFunction(() => {
    const f = document.getElementById("mainFrame");
    return !!(f.contentDocument && f.contentDocument.querySelector(".se-main-container"));
  });
  const frame = page.frames().find((f) => f !== page.mainFrame());
  ok(!!frame, "모의 SmartEditor ONE iframe#mainFrame 준비");
  ok(post.blocks.length >= 10 && textBlocks.length >= 8, "테스트 원고 준비: " + entry.id + " blocks=" + post.blocks.length + " (text " + textBlocks.length + ", image " + imgBlocks.length + ", quote " + quoteBlocks.length + ")");

  mod.logHumanMode(); // dry-run/live 처럼 [HUMAN] enabled=... 한 줄 기록

  // 1) 제목 — 1자씩 insertText + 값 정확 일치
  await mod.fillTitle(page, frame, post.title);
  const titleRead = await mod.readTitleText(frame);
  const norm = (s) => String(s || "").replace(/[\s\u200b]+/g, "");
  ok(norm(titleRead) === norm(post.title), "제목 값 정확 일치 (" + norm(titleRead).length + "/" + norm(post.title).length + "자)");

  // 2) 본문 + 이미지 (사람형은 청크 분할, fast 는 한 번에)
  const chunksBefore = mod.humanStats.chunks;
  const docAfter = await mod.fillBodyAndImages(page, frame, post);
  const humanChunks = mod.humanStats.chunks - chunksBefore;
  ok(!!docAfter && docAfter.images === imgBlocks.length, "이미지 " + (docAfter ? docAfter.images : "?") + "/" + imgBlocks.length + " 삽입");
  ok(!!docAfter && docAfter.quotes === quoteBlocks.length, "인용구 " + (docAfter ? docAfter.quotes : "?") + "/" + quoteBlocks.length + " (se-quotation 컴포넌트)");
  if (wantHuman) ok(humanChunks >= 2, "사람형 본문 청크 수 >= 2 (실제 " + humanChunks + ")");
  else ok(humanChunks === 0, "fast 모드: 사람형 청크 미사용 (0)");

  const docInfo = await frame.evaluate(() => {
    const c = document.querySelector(".se-main-container");
    const quotes = Array.from(document.querySelectorAll(".se-main-container blockquote"));
    return {
      text: c ? String(c.innerText || "") : "",
      html: c ? c.innerHTML : "",
      quoteCount: quotes.length,
      quoteTexts: quotes.map((q) => String(q.innerText || "")),
    };
  });
  const flat = norm(docInfo.text);
  const htmlPlain = (b) =>
    norm(
      mod
        .blocksToHtml([b])
        .replace(/<[^>]+>/g, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
    );
  let cursor = 0;
  let ordered = true;
  let missing = "";
  for (const b of textBlocks) {
    const t = htmlPlain(b);
    const at = flat.indexOf(t, cursor);
    if (at < 0) {
      ordered = false;
      missing = String(b.text).slice(0, 24);
      break;
    }
    cursor = at + t.length;
  }
  ok(ordered, "본문 블록 " + textBlocks.length + "개 전부 순서·문자 그대로 삽입" + (ordered ? "" : " — 누락/불일치: " + missing));
  const srcBlock = textBlocks.find((b) => /기준과\s*출처/.test(String(b.text || "")));
  ok(!!srcBlock && flat.includes(htmlPlain(srcBlock)), "기준과 출처 블록이 그대로 존재");
  ok(docInfo.quoteCount === quoteBlocks.length && !docInfo.quoteTexts.some((t) => /기준과\s*출처/.test(t)), "blockquote 는 소제목 인용구 " + quoteBlocks.length + "개뿐 (출처는 blockquote 아님)");

  // 3) 태그
  const tagCount = await mod.setTags(page, frame, post.tags);
  const chips = await frame.evaluate(() => Array.from(document.querySelectorAll("#tag-list .tag-chip")).map((e) => String(e.textContent || "")));
  ok(tagCount === tagList.length && JSON.stringify(chips) === JSON.stringify(tagList), "태그 " + chips.length + "/" + tagList.length + " 순서·문자 일치");

  if (wantHuman) {
    const st = mod.humanStats;
    ok(st.fallbacks === 0, "사람형 폴백 0건 (fill/insertText 폴백 미사용)");
    ok(st.keysMin != null && st.keysMin >= 50 && st.keysMax <= 350, "문자별 지연 원값 50~350ms (min=" + Math.round(st.keysMin) + " max=" + Math.round(st.keysMax) + ")");
    ok(st.chars === post.title.length + tagList.join("").length, "사람형으로 친 글자 수 = 제목+태그 (" + st.chars + " = " + post.title.length + "+" + tagList.join("").length + ")");
    ok(st.images === imgBlocks.length, "사람형 이미지 페이싱 횟수 = " + st.images + "/" + imgBlocks.length);
    ok(st.blocks === textBlocks.length, "사람형 본문 블록 누적 = " + st.blocks + "/" + textBlocks.length);
    ok(st.chunks >= 2 && st.chunks <= st.blocks, "사람형 청크 수 = " + st.chunks + " (본문 블록 " + st.blocks + "개를 청크당 최대 " + mod.HUMAN_CFG.chunkBlocks + "블록/" + mod.HUMAN_CFG.chunkChars + "자로 분할)");
    ok(st.delayMin != null && st.delayMin >= 50 && st.delayMax <= 3200 && st.delays > st.keys, "랜덤 대기 원값 범위 50~3200ms + 문자 지연 외 블록/이미지/청크 대기 기록 (min=" + Math.round(st.delayMin) + " max=" + Math.round(st.delayMax) + " delays=" + st.delays + " keys=" + st.keys + ")");
  }

  // 이벤트 로그 확인
  const evLog = fs.readFileSync(path.join(HOME, "logs", EVENT_LOG), "utf8");
  if (wantHuman) {
    ok(evLog.includes("[HUMAN] enabled=true"), "이벤트 로그 [HUMAN] enabled=true");
    ok(/\[HUMAN\] title typed chars=\d+ exact=OK/.test(evLog), "로그: 제목 1자씩 입력 + exact=OK");
    ok(/\[HUMAN\] body textSegment=1 blocks=\d+ chunks=\d+/.test(evLog), "로그: 본문 textSegment 청크 기록");
    ok(/\[HUMAN\] images uploaded=\d+\/\d+/.test(evLog), "로그: 이미지 업로드 페이싱 기록");
    ok(/\[HUMAN\] tags entered=\d+\/\d+ keys=\d+/.test(evLog), "로그: 태그 사람형 입력 기록");
  } else {
    ok(evLog.includes("[HUMAN] enabled=false"), "이벤트 로그 [HUMAN] enabled=false (fast 모드)");
  }

  await fsp.writeFile(
    path.join(TMP, "result-" + MODE + ".json"),
    JSON.stringify({ title: titleRead, textFlat: flat, html: docInfo.html, tags: chips, quotes: docInfo.quoteCount, images: docAfter ? docAfter.images : null, chunks: humanChunks }, null, 2),
    "utf8"
  );
} finally {
  await browser.close();
}

console.log(results.join("\n"));
console.log("MOCK HUMAN TEST (" + MODE + "): " + pass + " PASS / " + fail + " FAIL");
process.exit(fail ? 1 : 0);
`;

function findPwNodeModules() {
  const cands = [path.join(PACK_ROOT, "node_modules"), process.env.PW_NODE_MODULES || "", "/workspace/.tmp/pwtest/node_modules", "/workspace/work/sysroot/pw/node_modules"].filter(Boolean);
  for (const c of cands) {
    try {
      if (fs.existsSync(path.join(c, "playwright-core", "package.json"))) return c;
    } catch (e) {}
  }
  return null;
}

const nm = findPwNodeModules();
if (!nm) {
  console.log("MOCK HUMAN TEST SKIP: playwright-core 를 찾지 못했습니다 (pack/node_modules 또는 PW_NODE_MODULES).");
  process.exit(2);
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "human-mock-"));
try {
  fs.symlinkSync(nm, path.join(tmpRoot, "node_modules"), "dir");
} catch (e) {
  fsp.cp(nm, path.join(tmpRoot, "node_modules"), { recursive: true }).catch(() => {});
}
fs.writeFileSync(path.join(tmpRoot, "runner.mjs"), RUNNER_SRC, "utf8");

const lines = [];
let pass = 0;
let fail = 0;
function ok(cond, name) {
  if (cond) {
    pass += 1;
    lines.push("  PASS " + name);
  } else {
    fail += 1;
    lines.push("  FAIL " + name);
  }
}
function section(name) {
  lines.push("\n== " + name + " ==");
}
function check(label, cond, name) {
  ok(cond, label + ": " + name);
}

let childFail = 0;
for (const mode of [
  { name: "human", env: { HUMAN_TYPING: "1", HUMAN_TYPING_SCALE: "0.002" } },
  { name: "fast", env: { HUMAN_TYPING: "0" } },
]) {
  section("A. 사람형 입력 모드 모의 E2E (" + mode.name + ")" + (mode.name === "human" ? " — HUMAN_TYPING=1" : " — HUMAN_TYPING=0"));
  const r = spawnSync(process.execPath, [path.join(tmpRoot, "runner.mjs")], {
    cwd: tmpRoot,
    env: Object.assign({}, process.env, mode.env, {
      TEST_TMP: tmpRoot,
      MOCK_MODE: mode.name,
      MOCK_PACK_SRC: PACK_ROOT,
      MOCK_ENV_PREFIX: SETTINGS.prefix,
      MOCK_SCRIPT_NAME: SETTINGS.script,
      MOCK_EVENT_LOG: SETTINGS.eventLog,
    }),
    encoding: "utf8",
    timeout: 240000,
  });
  const out = String(r.stdout || "");
  const resLines = out.split(/\r?\n/).filter((l) => /^  (PASS|FAIL) |^MOCK HUMAN TEST /.test(l));
  for (const l of resLines) {
    if (/^  PASS /.test(l)) pass += 1;
    else if (/^  FAIL /.test(l)) fail += 1;
    if (!/^MOCK HUMAN TEST /.test(l)) lines.push(l);
  }
  if (r.status !== 0) {
    if (!resLines.some((l) => /^  FAIL /.test(l))) {
      fail += 1;
      childFail += 1;
      lines.push("  FAIL runner exit=" + r.status + " (출력 없음/크래시)");
      lines.push(String(r.stderr || "").slice(-800));
    }
  }
}

section("B. 사람형(human) vs 즉시입력(fast) 결과 동일성 비교");
try {
  const h = JSON.parse(fs.readFileSync(path.join(tmpRoot, "result-human.json"), "utf8"));
  const f = JSON.parse(fs.readFileSync(path.join(tmpRoot, "result-fast.json"), "utf8"));
  ok(h.title === f.title, "제목 완전 동일 (" + h.title.length + "자)");
  ok(h.textFlat === f.textFlat && h.textFlat.length > 800, "본문 텍스트 완전 동일 (공백제외 " + h.textFlat.length + "자)");
  ok(h.html === f.html && h.html.length > 3000, "에디터 본문 HTML 완전 동일 (문자열 " + h.html.length + "자) — 표·인용구·출처·이미지 구조 유지");
  ok(JSON.stringify(h.tags) === JSON.stringify(f.tags), "태그 " + h.tags.length + "개 완전 동일");
  ok(h.quotes === f.quotes && h.images === f.images, "인용구 " + h.quotes + "개 / 이미지 " + h.images + "장 동일");
  ok(h.chunks >= 2 && f.chunks === 0, "사람형은 본문 청크 분할(" + h.chunks + "청크), fast 는 청크 0");
} catch (e) {
  ok(false, "결과 파일 비교 실패: " + (e && e.message ? e.message : e));
}

// ---- 3) 오늘(2026-12-24) 여행 커넥트 2편 3시간 간격 큐 타이밍 검증 (실제 selectNext 로직) ----
section("C. savejeong 3시간 간격 여행 커넥트 큐 타이밍 (selectNext)");
try {
  process.env.SAVEJEONG_HOME = path.join(tmpRoot, "human-home");
  const lib = await import(pathToFileURL(path.join(tmpRoot, "lib-human.mjs")).href);
  const q = await lib.loadQueue();
  check("세픽기획", q.blogId === "savejeong" ? "savejeong" : String(q.blogId), "queue.blogId=savejeong (세픽기획)");
  check("3h default", lib.gapHoursFor(null, q) === 3 && lib.hardGapHoursFor(q) === 3, "defaults minGap=3h / hard=3h (실제 " + lib.gapHoursFor(null, q) + "h/" + lib.hardGapHoursFor(q) + "h)");
  check("daily 3", Number(q.defaults && q.defaults.dailyLimit) === 3, "defaults dailyLimit=3 (실제 " + String(q.defaults && q.defaults.dailyLimit) + ")");
  const ids = ["a1-20261222-burgerking", "a1-20261223-xmas-mart", "a1-20261224-npay-cake"];
  const titles = {};
  for (const p of q.posts) titles[p.id] = p.title;
  const baseState = {
    blogId: "savejeong",
    lastPublishedAt: "2026-12-24T10:07:54+09:00",
    published: [
      { id: "a1-20261222-burgerking", title: titles["a1-20261222-burgerking"], url: "https://blog.naver.com/savejeong/224526033585", publishedAt: "2026-12-22T08:34:20+09:00" },
      { id: "a1-20261223-xmas-mart", title: titles["a1-20261223-xmas-mart"], url: "https://blog.naver.com/savejeong/224527917825", publishedAt: "2026-12-23T14:16:34+09:00" },
      { id: "a1-20261224-npay-cake", title: titles["a1-20261224-npay-cake"], url: "https://blog.naver.com/savejeong/224528963658", logNo: "224528963658", publishedAt: "2026-12-24T10:07:54+09:00" },
    ],
  };
  const sel = (iso, state) => lib.selectNext(q, state, Date.parse(iso), {});
  let s = sel("2026-12-24T17:29:00+09:00", baseState);
  check("17:29", s.action === "skip" && s.reason === "WAIT_PUBLISH_AFTER" && s.post.id === "travel-20270111-fukuoka", "17:29 → WAIT_PUBLISH_AFTER (fukuoka 17:30 전)");
  s = sel("2026-12-24T17:30:30+09:00", baseState);
  check("17:30", s.action === "publish" && s.post.id === "travel-20270111-fukuoka" && s.minGapHours === 3, "17:30 → fukuoka 발행 가능 (npay 10:07:54 이후 7h22m ≥ 3h, 오늘 1편 < 3편)");
  const afterFirst = JSON.parse(JSON.stringify(baseState));
  afterFirst.published.push({ id: "travel-20270111-fukuoka", title: titles["travel-20270111-fukuoka"], url: "https://blog.naver.com/savejeong/224529000001", publishedAt: "2026-12-24T17:40:00+09:00" });
  afterFirst.lastPublishedAt = "2026-12-24T17:40:00+09:00";
  s = sel("2026-12-24T20:30:00+09:00", afterFirst);
  check("20:30", s.action === "skip" && s.reason === "WAIT_MIN_GAP" && s.post.id === "travel-20270121-tsushima", "20:30 → tsushima WAIT_MIN_GAP (1편 17:40 이후 2h50m < 3h)");
  s = sel("2026-12-24T20:40:01+09:00", afterFirst);
  check("20:40", s.action === "publish" && s.post.id === "travel-20270121-tsushima" && s.minGapHours === 3, "20:40:01 → tsushima 발행 가능 (1편 17:40 이후 3h00m01s ≥ 3h, 오늘 2편 < 3편)");
  const afterSecond = JSON.parse(JSON.stringify(afterFirst));
  afterSecond.published.push({ id: "travel-20270121-tsushima", title: titles["travel-20270121-tsushima"], url: "https://blog.naver.com/savejeong/224529000002", publishedAt: "2026-12-24T20:45:00+09:00" });
  afterSecond.lastPublishedAt = "2026-12-24T20:45:00+09:00";
  s = sel("2026-12-24T21:00:00+09:00", afterSecond);
  check("21:00", s.action === "skip" && s.reason === "WAIT_PUBLISH_AFTER" && s.post.id === "travel-20270131-taiwan", "21:00 → WAIT_PUBLISH_AFTER (다음 타깃 taiwan 12-25 09:00, 오늘 3편 소진)");
  const stateDaily = JSON.parse(JSON.stringify(afterSecond));
  stateDaily.lastPublishedAt = "2026-12-25T06:00:00+09:00";
  stateDaily.published = stateDaily.published.concat([
    { id: "x-extra-1", publishedAt: "2026-12-25T01:00:00+09:00" },
    { id: "x-extra-2", publishedAt: "2026-12-25T03:00:00+09:00" },
    { id: "x-extra-3", publishedAt: "2026-12-25T06:00:00+09:00" },
  ]);
  s = sel("2026-12-25T09:00:00+09:00", stateDaily);
  check("daily", s.action === "skip" && s.reason === "DAILY_LIMIT", "12-25 09:00 이미 3편 발행된 날 → DAILY_LIMIT (dailyLimit 3)");
  s = sel("2026-12-25T09:00:00+09:00", afterSecond);
  check("next day", s.action === "publish" && s.post.id === "travel-20270131-taiwan" && s.minGapHours === 3, "12-25 09:00 → taiwan 발행 가능 (새 날 0편, 간격 12h15m ≥ 3h)");
  const pk = {};
  for (const p of q.posts) pk[p.id] = p;
  check("after", pk["travel-20270111-fukuoka"].publishAfter === "2026-12-24T17:30:00+09:00" && pk["travel-20270121-tsushima"].publishAfter === "2026-12-24T20:30:00+09:00" && pk["travel-20270131-taiwan"].publishAfter === "2026-12-25T09:00:00+09:00", "travel 3편 publishAfter = fukuoka 12-24 17:30 / tsushima 12-24 20:30 / taiwan 12-25 09:00");
  check("minGap3", ["travel-20270111-fukuoka", "travel-20270121-tsushima", "travel-20270131-taiwan"].every((id) => pk[id].minGapHours === 3), "travel 3편 minGapHours=3");
  check("old6", ["a1-20261222-burgerking", "a1-20261223-xmas-mart", "a1-20261224-npay-cake"].every((id) => pk[id].minGapHours === 6), "기존 a1 3편 minGapHours=6 유지");
} catch (e) {
  ok(false, "큐 타이밍 검증 중 오류: " + (e && e.message ? e.message : e));
}

console.log(lines.join("\n"));
console.log("\n=======================================");
console.log("MOCK HUMAN TEST (savejeong): " + pass + " PASS / " + fail + " FAIL");
console.log("=======================================");
try {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
} catch (e) {}
process.exit(fail ? 1 : 0);
