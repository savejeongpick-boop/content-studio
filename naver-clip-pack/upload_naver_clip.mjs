// C:\naver-publisher\upload_naver_clip.mjs
// 네이버 클립 크리에이터 PC 웹 단일 통합 자동 업로더 (ego-browser v2.3.1+)
// 특징:
//  - C:\naver-publisher\clips\queue.json 에서 미업로드 다음 1편만 선택
//  - clip_state.json 기록으로 최소 간격(기본 6시간, 하한 4시간) 미만이면 자동 건너뜀
//  - 업로드 → 설명/해시태그 → AI 활용 표시(ON 시도) → 등록(또는 --dry-run 검증)
//  - 화면 구조가 예상과 다르면 C:\naver-publisher\logs\clip_diag_*.json 에 자동 진단 덤프 저장
//
// 실행(미리보기): ego-browser nodejs -e "globalThis.CLIP_DRY_RUN=true; await import('file:///C:/naver-publisher/upload_naver_clip.mjs')"
// 실행(실제 등록): ego-browser nodejs -e "await import('file:///C:/naver-publisher/upload_naver_clip.mjs')"

const fs = await import("node:fs/promises");
const path = await import("node:path");

const BASE = "C:/naver-publisher";
const CLIPS_DIR = path.join(BASE, "clips");
const QUEUE_PATH = path.join(CLIPS_DIR, "queue.json");
const STATE_PATH = path.join(CLIPS_DIR, "clip_state.json");
const LOGS_DIR = path.join(BASE, "logs");

const SPACE_NAME = "naver-clip-auto";
const DRY_RUN = !!globalThis.CLIP_DRY_RUN;
const HARD_MIN_GAP_HOURS = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureDirs() {
  await fs.mkdir(CLIPS_DIR, { recursive: true });
  await fs.mkdir(LOGS_DIR, { recursive: true });
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    return fallback;
  }
}

async function writeJson(filePath, obj) {
  await fs.writeFile(filePath, JSON.stringify(obj, null, 2), "utf8");
}

async function dumpDiag(tag, page, extra = {}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(LOGS_DIR, `clip_diag_${tag}_${stamp}.json`);
  let dom = null;
  try {
    dom = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      bodySample: ((document.body && document.body.innerText) || "").replace(/\s+/g, " ").slice(0, 600),
      controls: Array.from(document.querySelectorAll("button, a, input, textarea, [contenteditable='true'], [role='switch'], [role='checkbox']"))
        .map((el) => ({
          tag: el.tagName,
          type: el.getAttribute("type") || "",
          role: el.getAttribute("role") || "",
          text: (el.innerText || el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 60),
          cls: (el.className || "").toString().slice(0, 60),
          visible: el.offsetParent !== null || el.getAttribute("type") === "file",
        }))
        .filter((x) => x.visible)
        .slice(0, 45),
    }));
  } catch (e) {
    dom = { evalError: String(e) };
  }
  await writeJson(outPath, { tag, time: new Date().toISOString(), extra, dom });
  console.log(`  [DIAG] 저장됨: ${outPath}`);
  return outPath;
}

async function openSpace() {
  let entry = null;
  try {
    const list = await listTaskSpaces();
    entry = (list || []).find((s) => s.name === SPACE_NAME) || null;
  } catch (e) {}
  if (!entry) return await createTaskSpace(SPACE_NAME);
  if (entry.ownership === "agentDelegatedToUser") return await takeOverTaskSpace(SPACE_NAME);
  return await useTaskSpace(SPACE_NAME);
}

async function main() {
  await ensureDirs();

  const queue = await readJson(QUEUE_PATH, { minGapHours: 6, items: [] });
  const state = await readJson(STATE_PATH, { lastUploadedAt: null, uploaded: {} });

  const minGapHours = Math.max(HARD_MIN_GAP_HOURS, Number(queue.minGapHours) || 6);
  const items = Array.isArray(queue.items) ? queue.items : [];
  const pending = items.filter((it) => it && it.id && !state.uploaded[it.id]);

  console.log(`=== 네이버 클립 자동 업로더 (DRY_RUN=${DRY_RUN}) ===`);
  console.log(`대기열: 전체 ${items.length}건 / 미업로드 ${pending.length}건 / 최소 간격 ${minGapHours}시간`);

  if (pending.length === 0) {
    console.log("ℹ️ 업로드할 대기 영상이 없습니다.");
    return;
  }

  // 최소 간격 체크 (4시간 절대 하한)
  if (state.lastUploadedAt && !DRY_RUN) {
    const elapsedH = (Date.now() - new Date(state.lastUploadedAt).getTime()) / 36e5;
    if (elapsedH < minGapHours) {
      const remain = (minGapHours - elapsedH).toFixed(1);
      console.log(`⏳ 최소 간격(${minGapHours}시간) 미충족 — 경과 ${elapsedH.toFixed(1)}h, 남은 시간 ${remain}h. 이번 실행은 건너뜁니다.`);
      return;
    }
  }

  const item = pending[0];
  const videoPath = path.isAbsolute(item.file) ? item.file : path.join(CLIPS_DIR, item.file);
  try {
    const st = await fs.stat(videoPath);
    if (!st.isFile() || st.size < 10000) throw new Error("파일 크기가 너무 작음");
    console.log(`▶ 선택된 영상: [${item.id}] ${item.title || item.file} (${(st.size / 1048576).toFixed(2)} MB)`);
  } catch (e) {
    console.log(`❌ 영상 파일 없음/오류: ${videoPath} (${e})`);
    return;
  }

  const captionText = [
    item.description || "",
    Array.isArray(item.hashtags) ? item.hashtags.join(" ") : (item.hashtags || ""),
  ]
    .filter(Boolean)
    .join("\n\n")
    .trim();

  if (DRY_RUN) {
    console.log("  [DRY-RUN] 업로드 예정 파일:", videoPath);
    console.log("  [DRY-RUN] 본문/태그:\n" + captionText);
    console.log("  [DRY-RUN] AI 활용 표시 권장:", item.aiGenerated !== false);
  }

  const task = await openSpace();
  const page = task.page("p1");

  try {
    await page.goto("https://clipcreators.naver.com/web/dashboard");
    await sleep(3500);

    const curUrl = await page.url().catch(() => "");
    if (/nidlogin\.naver\.com|nid\.naver\.com\/nidlogin/i.test(curUrl)) {
      console.log("❌ 네이버 로그인 필요 — ego-browser 에서 savejeong 계정 로그인 후 재실행하세요.");
      return;
    }

    // 1) 상단 "업로드" 버튼 클릭
    const clickedUpload = await page.evaluate(() => {
      const btn =
        document.querySelector("button.UploadButton_trigger__NK5Ik") ||
        Array.from(document.querySelectorAll("button")).find(
          (el) => el.offsetParent !== null && /^업로드$/.test((el.innerText || "").replace(/\s+/g, " ").trim())
        );
      if (!btn) return false;
      btn.click();
      return true;
    }).catch(() => false);

    if (!clickedUpload) {
      await dumpDiag("no-upload-btn", page);
      console.log("❌ 상단 '업로드' 버튼을 찾지 못했습니다.");
      return;
    }
    await sleep(1400);

    // 2) FileChooser 대기 준비 후 "동영상 업로드" 클릭
    const chooserP = typeof page.waitForFileChooser === "function"
      ? page.waitForFileChooser().then((c) => ({ chooser: c })).catch((e) => ({ err: String(e) }))
      : Promise.resolve({ err: "no-waitForFileChooser" });

    const clickedVideo = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div, button, a, li, [role='menuitem']"));
      const target = els.find(
        (el) => el.offsetParent !== null && /^동영상 업로드$/.test((el.innerText || "").replace(/\s+/g, " ").trim())
      );
      if (!target) return false;
      target.click();
      return true;
    }).catch(() => false);

    if (!clickedVideo) {
      await dumpDiag("no-video-menu", page);
      console.log("❌ '동영상 업로드' 메뉴를 찾지 못했습니다.");
      return;
    }
    await sleep(1500);

    if (DRY_RUN) {
      await dumpDiag("dryrun-upload-screen", page, { itemId: item.id });
      console.log("✅ [DRY-RUN] 업로드 화면 진입 확인 완료 (실제 파일 전송/등록 안 함).");
      return;
    }

    // 3) 파일 선택 (FileChooser 우선, 실패 시 <input type="file"> 직접 클릭 재시도)
    let chooserRes = await Promise.race([
      chooserP,
      sleep(4500).then(() => ({ timeout: true })),
    ]);

    if (!chooserRes || !chooserRes.chooser) {
      const chooserP2 = typeof page.waitForFileChooser === "function"
        ? page.waitForFileChooser().then((c) => ({ chooser: c })).catch((e) => ({ err: String(e) }))
        : Promise.resolve({ err: "no-waitForFileChooser" });

      const triggered = await page.evaluate(() => {
        const fi = document.querySelector('input[type="file"]');
        if (fi) { fi.click(); return "input-file"; }
        const btn = Array.from(document.querySelectorAll("button, label, div")).find((el) => {
          const t = (el.innerText || "").replace(/\s+/g, " ").trim();
          return el.offsetParent !== null && /파일 선택|동영상 선택|업로드할 파일/.test(t);
        });
        if (btn) { btn.click(); return "btn-select"; }
        return null;
      }).catch(() => null);

      if (triggered) {
        chooserRes = await Promise.race([
          chooserP2,
          sleep(6000).then(() => ({ timeout: true })),
        ]);
      }
    }

    if (!chooserRes || !chooserRes.chooser) {
      await dumpDiag("no-file-chooser", page, { itemId: item.id, chooserRes });
      console.log("❌ 파일 선택 창(FileChooser)을 열지 못했습니다. logs 진단 파일을 확인해 주세요.");
      return;
    }

    await chooserRes.chooser.setFiles(videoPath);
    console.log("  · 영상 파일 전송 시작 — 인코딩/폼 로드 대기 중...");
    await sleep(6000);

    // 폼(설명 입력란)이 나타날 때까지 최대 60초 대기
    let formReady = false;
    for (let i = 0; i < 20; i++) {
      formReady = await page.evaluate(() => {
        const ta = document.querySelector('textarea, [contenteditable="true"]');
        return !!(ta && ta.offsetParent !== null);
      }).catch(() => false);
      if (formReady) break;
      await sleep(3000);
    }

    if (!formReady) {
      await dumpDiag("form-timeout", page, { itemId: item.id });
      console.log("❌ 업로드 후 설명 입력 폼이 열리지 않았습니다. 진단 로그 저장됨.");
      return;
    }

    // 4) 설명·해시태그 입력
    const descLoc = await page.evaluate(() => {
      const candidates = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]')).filter(
        (el) => el.offsetParent !== null
      );
      if (!candidates.length) return null;
      const preferred = candidates.find((el) => /설명|내용|해시태그|소개/.test(el.getAttribute("placeholder") || el.getAttribute("aria-label") || "")) || candidates[0];
      try { preferred.scrollIntoView({ block: "center" }); } catch (e) {}
      const r = preferred.getBoundingClientRect();
      return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + Math.min(20, r.height / 2)) };
    }).catch(() => null);

    if (descLoc && captionText) {
      await page.mouse.click(descLoc.x, descLoc.y);
      await sleep(250);
      await page.keyboard.insertText(captionText);
      await sleep(600);
      console.log("  · 설명 및 해시태그 입력 완료");
    }

    // 5) AI 활용 표시 토글 ON 시도 (item.aiGenerated !== false)
    if (item.aiGenerated !== false) {
      const aiToggled = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll("label, div, span, p")).filter((el) => {
          const t = (el.innerText || "").replace(/\s+/g, " ").trim();
          return t.length > 0 && t.length <= 40 && /AI.*활용|생성형\s*AI|AI\s*콘텐츠/.test(t);
        });
        for (const lbl of labels) {
          const box = lbl.closest("div, section, li") || lbl.parentElement;
          if (!box) continue;
          const sw = box.querySelector('input[type="checkbox"], [role="switch"], [role="checkbox"]');
          if (!sw) continue;
          const isOn = sw.checked === true || sw.getAttribute("aria-checked") === "true";
          if (!isOn) sw.click();
          return true;
        }
        return false;
      }).catch(() => false);
      console.log("  · AI 활용 표시:", aiToggled ? "ON 설정 완료" : "자동 토글 미감지(등록 후 앱에서 확인 권장)");
    }

    // 6) "등록" / "게시" / "완료" 버튼 대기 및 클릭
    let submitted = false;
    for (let i = 0; i < 20; i++) {
      const res = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("button")).filter((el) => el.offsetParent !== null);
        const pub = btns.find((el) => /^(등록|등록하기|게시|업로드 완료|발행)$/.test((el.innerText || "").replace(/\s+/g, " ").trim()));
        if (!pub) return "not-found";
        if (pub.disabled || pub.getAttribute("aria-disabled") === "true") return "disabled";
        pub.click();
        return "clicked:" + (pub.innerText || "").trim();
      }).catch(() => "err");

      if (String(res).startsWith("clicked:")) {
        submitted = true;
        console.log("  · 등록 버튼 클릭:", res);
        break;
      }
      await sleep(3000);
    }

    if (!submitted) {
      await dumpDiag("submit-not-clicked", page, { itemId: item.id });
      console.log("❌ 등록 버튼을 누르지 못했습니다(인코딩 중이거나 버튼명 상이). 진단 로그 저장됨.");
      return;
    }

    await sleep(5000);
    // 확인 모달이 떠 있을 경우 1회 클릭
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter((el) => el.offsetParent !== null);
      const ok = btns.find((el) => /^(확인|등록|게시)$/.test((el.innerText || "").replace(/\s+/g, " ").trim()));
      if (ok) ok.click();
    }).catch(() => {});
    await sleep(3000);

    // 7) 상태 기록
    const nowIso = new Date().toISOString();
    state.lastUploadedAt = nowIso;
    state.uploaded[item.id] = {
      file: item.file,
      title: item.title || item.id,
      uploadedAt: nowIso,
    };
    await writeJson(STATE_PATH, state);
    await dumpDiag("after-submit", page, { itemId: item.id });
    console.log(`✅ 업로드 완료 및 상태 기록: [${item.id}] (${nowIso})`);
  } finally {
    try { await task.finish({ keep: [] }); } catch (e) {}
  }
}

await main();
