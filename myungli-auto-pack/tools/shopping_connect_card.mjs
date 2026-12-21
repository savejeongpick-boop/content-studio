// C:\myungli-publisher\tools\shopping_connect_card.mjs
// SmartEditor ONE '쇼핑커넥트' 공식 상품 카드 삽입 프로브/도우미 (C:\myungli-profile 전용)
// 기본 동작: --probe (발행 버튼 절대 클릭 안 함! 툴바·검색·추가 버튼 DOM 진단 + 스크린샷 3장)
// 실행 예시:
//   node "C:\myungli-publisher\tools\shopping_connect_card.mjs" --query "SA4001K0"
//   node "C:\myungli-publisher\tools\shopping_connect_card.mjs" --query "SA4001K0" --insert

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE_DIR = "C:\\myungli-profile";
const LOG_DIR = path.join(BASE, "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const QUERY = getArg("--query", "SA4001K0");
const DO_INSERT = args.includes("--insert");
const KEEP_OPEN_SEC = Number(getArg("--wait", DO_INSERT ? "8" : "3"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function main() {
  const chromeExe = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => fs.existsSync(p));
  if (!chromeExe) throw new Error("Chrome not found");

  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: chromeExe,
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1440, height: 920 },
    args: ["--disable-blink-features=AutomationControlled", "--lang=ko-KR"],
  });

  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on("dialog", async (d) => {
    log(`[DIALOG] ${d.type()}: ${d.message()} -> DISMISS`);
    await d.dismiss().catch(() => {});
  });

  const dump = {
    mode: DO_INSERT ? "insert" : "probe",
    query: QUERY,
    ts: new Date().toISOString(),
    toolbarButtons: [],
    scClicked: null,
    panelSearch: null,
    panelItems: [],
    insertResult: null,
  };

  const saveDump = () => {
    const out = path.join(LOG_DIR, "sc_probe.json");
    fs.writeFileSync(out, JSON.stringify(dump, null, 2), "utf8");
    return out;
  };

  try {
    log(`Opening SmartEditor ONE for myungli (query="${QUERY}", insert=${DO_INSERT})...`);
    await page.goto("https://blog.naver.com/myungli?Redirect=Write&", {
      waitUntil: "domcontentloaded",
      timeout: 35000,
    });
    await sleep(5000);

    // Find SmartEditor frame (mainFrame or #mainFrame iframe)
    const frames = [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame())];
    let editorFrame = page.mainFrame();
    for (const f of frames) {
      const hasToolbar = await f
        .evaluate(() => Boolean(document.querySelector(".se-toolbar, [data-name='shopping-connect'], button[class*='se-']")))
        .catch(() => false);
      if (hasToolbar) {
        editorFrame = f;
        break;
      }
    }
    log(`Editor frame URL: ${editorFrame.url()}`);

    // Close '작성 중인 글이 있습니다' / help popups safely (Cancel / Close only)
    for (const label of ["취소", "닫기"]) {
      const closed = await editorFrame
        .evaluate((lbl) => {
          const btns = Array.from(document.querySelectorAll(".se-popup button, .se-help-panel button")).filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (b.innerText || b.getAttribute("aria-label") || "").includes(lbl);
          });
          if (btns.length) {
            btns[0].click();
            return (btns[0].innerText || btns[0].getAttribute("aria-label") || "").trim();
          }
          return null;
        }, label)
        .catch(() => null);
      if (closed) {
        log(`Closed popup: ${closed}`);
        await sleep(800);
      }
    }

    await page.screenshot({ path: path.join(LOG_DIR, "sc_01_toolbar.png") }).catch(() => {});

    // Scan ALL visible toolbar buttons
    const tb = await editorFrame
      .evaluate(() => {
        return Array.from(document.querySelectorAll(".se-toolbar button, header button, [role='toolbar'] button, button"))
          .map((el, idx) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return null;
            const txt = (el.innerText || "").replace(/\s+/g, " ").trim();
            const aria = el.getAttribute("aria-label") || "";
            const name = el.getAttribute("data-name") || "";
            const cls = (el.className || "").toString().slice(0, 60);
            if (!txt && !aria && !name && !/shopping|connect|link|commerce/i.test(cls)) return null;
            return { idx, name, txt: txt.slice(0, 40), aria: aria.slice(0, 40), cls, y: Math.round(r.y) };
          })
          .filter(Boolean)
          .filter((x) => x.y < 260 || /쇼핑|커넥트|shopping|connect|상품|제휴|더보기/i.test(x.txt + x.aria + x.name + x.cls));
      })
      .catch(() => []);

    dump.toolbarButtons = tb;
    log(`Toolbar buttons scanned: ${tb.length}`);
    const scMatches = tb.filter((x) => /쇼핑|커넥트|shopping|connect|상품/i.test(x.txt + x.aria + x.name + x.cls));
    log(`Direct shopping-connect matches: ${JSON.stringify(scMatches)}`);

    // Click direct '쇼핑커넥트' button if present
    let clicked = await editorFrame
      .evaluate(() => {
        const cands = Array.from(document.querySelectorAll("button, a")).filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          const all = ((el.innerText || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("data-name") || "") + " " + (el.className || "")).replace(/\s+/g, " ");
          return /쇼핑\s*커넥트|shopping[-_ ]?connect/i.test(all);
        });
        if (!cands.length) return null;
        const t = cands[0];
        t.click();
        return { txt: (t.innerText || "").trim(), aria: t.getAttribute("aria-label") || "", name: t.getAttribute("data-name") || "" };
      })
      .catch(() => null);

    // Fallback: click '더보기' toolbar button then re-scan
    if (!clicked) {
      const more = await editorFrame
        .evaluate(() => {
          const b = Array.from(document.querySelectorAll("button")).find((el) => {
            const r = el.getBoundingClientRect();
            const all = (el.innerText || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("data-name") || "");
            return r.width > 0 && r.height > 0 && r.y < 260 && /더보기|more/i.test(all);
          });
          if (!b) return null;
          b.click();
          return (b.innerText || b.getAttribute("aria-label") || b.getAttribute("data-name") || "").trim();
        })
        .catch(() => null);
      if (more) {
        log(`Clicked more toolbar button: ${more}`);
        await sleep(1200);
        clicked = await editorFrame
          .evaluate(() => {
            const cands = Array.from(document.querySelectorAll("button, a, li")).filter((el) => {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) return false;
              const all = (el.innerText || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("data-name") || "");
              return /쇼핑\s*커넥트|shopping[-_ ]?connect/i.test(all);
            });
            if (!cands.length) return null;
            cands[0].click();
            return { txt: (cands[0].innerText || "").trim(), via: "more-menu" };
          })
          .catch(() => null);
      }
    }

    dump.scClicked = clicked;
    log(`Shopping-connect button click: ${JSON.stringify(clicked)}`);
    await sleep(2500);
    await page.screenshot({ path: path.join(LOG_DIR, "sc_02_panel.png") }).catch(() => {});

    // Inspect ALL frames for opened shopping-connect panel/modal/search input
    const allFrames = [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame())];
    let panelFrame = null;
    for (const f of allFrames) {
      const inputs = await f
        .evaluate(() =>
          Array.from(document.querySelectorAll("input[type='text'], input[type='search'], input:not([type])"))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 60 && r.height > 16;
            })
            .map((el, i) => ({
              i,
              ph: el.getAttribute("placeholder") || "",
              id: el.id || "",
              cls: (el.className || "").toString().slice(0, 50),
            }))
        )
        .catch(() => []);
      const hit = inputs.find((x) => /상품|검색|링크|커넥트|product|search/i.test(x.ph + x.id + x.cls));
      if (hit) {
        panelFrame = f;
        dump.panelSearch = { url: f.url(), hit, allInputs: inputs };
        log(`Found search input in panel: ${JSON.stringify(hit)}`);
        await f.locator("input[type='text'], input[type='search'], input:not([type])").nth(hit.i).fill(QUERY);
        await page.keyboard.press("Enter");
        await sleep(3000);
        break;
      }
    }

    // List candidate items & '추가'/'선택'/'삽입' buttons inside panelFrame
    if (panelFrame) {
      const items = await panelFrame
        .evaluate(() => {
          const btns = Array.from(document.querySelectorAll("button, a")).filter((el) => {
            const r = el.getBoundingClientRect();
            const t = (el.innerText || "").replace(/\s+/g, " ").trim();
            return r.width > 0 && r.height > 0 && /^(추가|추가하기|선택|삽입|적용|첨부)$/.test(t);
          });
          return btns.slice(0, 12).map((b, i) => {
            const row = b.closest("li, tr, div[class*='item'], div[class*='card'], div[class*='product']") || b.parentElement;
            const label = row ? (row.innerText || "").replace(/\s+/g, " ").trim().slice(0, 90) : "";
            return { i, btnText: (b.innerText || "").trim(), rowText: label };
          });
        })
        .catch(() => []);
      dump.panelItems = items;
      log(`Panel insert buttons found: ${items.length}`);
      if (items.length) log(`First item: ${JSON.stringify(items[0])}`);

      if (DO_INSERT && items.length > 0) {
        const res = await panelFrame
          .evaluate(() => {
            const btns = Array.from(document.querySelectorAll("button, a")).filter((el) => {
              const r = el.getBoundingClientRect();
              const t = (el.innerText || "").replace(/\s+/g, " ").trim();
              return r.width > 0 && r.height > 0 && /^(추가|추가하기|선택|삽입|적용|첨부)$/.test(t);
            });
            if (!btns.length) return null;
            btns[0].click();
            return (btns[0].innerText || "").trim();
          })
          .catch(() => null);
        dump.insertResult = res;
        log(`Clicked first insert button: ${JSON.stringify(res)} (publish NOT clicked!)`);
        await sleep(3000);
      }
    } else {
      log("Panel search input NOT found yet — inspect sc_02_panel.png & sc_probe.json");
    }

    await page.screenshot({ path: path.join(LOG_DIR, "sc_03_after_add.png") }).catch(() => {});
    const p = saveDump();
    log(`Saved probe report -> ${p}`);
    if (KEEP_OPEN_SEC > 0) await sleep(KEEP_OPEN_SEC * 1000);
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
