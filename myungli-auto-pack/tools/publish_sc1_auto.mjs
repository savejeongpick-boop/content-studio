// C:\myungli-publisher\tools\publish_sc1_auto.mjs
// myungli '#1 쿠쿠 음식물처리기' — 공식 쇼핑커넥트 카드(사진+가격+링크) 자동 삽입 + 카테고리 + 태그 + 공개 발행
// 안전장치: 쇼핑커넥트 카드 삽입 확인 실패 시 발행 절대 중단 + 스크린샷 저장!
// 기본: --dry-run (발행 직전 패널까지만 확인). 실제 발행: --publish

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE_DIR = "C:\\myungli-profile";
const LOG_DIR = path.join(BASE, "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });

const DO_PUBLISH = process.argv.includes("--publish");
const CATEGORY = "돈이되는 기사";
const CARD_QUERY = "CFD-DNL301DCW";
const TAGS = [
  "쿠쿠음식물처리기",
  "CFD-DNL301DCW",
  "건조분쇄식음식물처리기",
  "에코웨일",
  "음식물처리기추천",
  "주방가전",
  "음식물쓰레기처리",
  "2.6L음식물처리기",
  "쿠쿠가전",
  "음식물처리기할인",
];

const TITLE = `"949,000원 → 599,000원" 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?`;

const BODY_BEFORE_CARD = `이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.

매일 음식물 쓰레기봉투 묶어서 내보내는 게 지치셨다면, 쿠쿠 에코웨일 건조분쇄형 음식물처리기 'CFD-DNL301DCW'(노블화이트)를 한 번 살펴보셔도 좋을 것 같아요. 공개된 공식 스펙과 가격 기준으로 정리했습니다. 직접 사용한 후기는 아닙니다.`;

const BODY_AFTER_CARD = `지금 가격이 괜찮은 이유

쿠쿠전자 브랜드 스토어 기준 정가 949,000원에서 36% 내려간 599,000원이고 무료배송이에요. 평점은 4.88점, 리뷰는 1,116개로 4점 이상 비율이 98%입니다.

크기와 처리 성능, 딱 이것만 보세요

내부 용량은 2.6L, 한 번에 처리하는 최대량은 1.3kg이에요. 하루 음식물 양이 1.3kg을 넘지 않는 2~3인 가정이라면 무리 없이 쓰실 만한 크기예요.

크기는 가로 277mm, 깊이 444mm, 높이 380mm이고 무게는 약 14kg입니다. 주방에 올려 둘 자리와 콘센트 위치만 먼저 재 보시는 게 좋아요.

고온으로 수분을 99% 건조한 뒤 분쇄해서 부피를 최대 95%까지 줄여 준다고 안내돼 있어요. 1회 처리 공정은 약 1시간 40분이고, 소비전력은 720W입니다.

밤에 돌려도 거슬릴까?

평균 소음은 23.3dB로 일상생활에 방해가 적은 수준이라고 안내돼 있어요.

활성탄 1,250g이 들어간 4단계 탈취 시스템이 들어 있고, 상부 투입에 작동 중 추가 투입도 가능해요. 자동 보관·자동 세척·잠금 기능과 분리형 내통까지 갖춰져 있어서 관리 부담을 줄이는 데 초점이 맞춰진 구성이에요.

사기 전에 꼭 확인할 세 가지

첫째, 활성탄 필터는 소모품이에요. 500g 기준 하루 1회 투입 시 3~4개월마다 교체 안내가 있으니, 유지비까지 같이 계산해 보시면 좋아요.

둘째, 큰 동물 뼈나 조개껍데기, 달걀 껍데기처럼 단단한 건 투입이 제한돼요. 우리 집 식습관과 잘 맞는지 먼저 확인해 주세요.

셋째, 현재 할인 가격과 혜택은 시기에 따라 달라질 수 있어요. 아래 공식 링크에서 최종 조건과 필터 교체 비용을 꼭 확인해 보시길 바랍니다.

쿠쿠 건조분쇄형 음식물처리기 노블화이트 CFD-DNL301DCW → https://naver.me/GowsiS5W

■ 이 글의 기준과 출처
쿠쿠 공식몰(2026.12.21), 사용설명서 요약, 쿠쿠전자 브랜드 스토어 상품정보, 브랜드커넥트 상품 화면
확인일 2026-12-21`;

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
    log(`[DIALOG] ${d.type()}: ${d.message()} -> ACCEPT`);
    await d.accept().catch(() => {});
  });

  try {
    log(`Opening SmartEditor ONE (publish=${DO_PUBLISH})...`);
    await page.goto("https://blog.naver.com/myungli?Redirect=Write&", {
      waitUntil: "domcontentloaded",
      timeout: 35000,
    });
    await sleep(5000);

    const frames = [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame())];
    let ef = page.mainFrame();
    for (const f of frames) {
      const ok = await f.evaluate(() => Boolean(document.querySelector(".se-toolbar, .se-documentTitle"))).catch(() => false);
      if (ok) { ef = f; break; }
    }

    // Close existing draft / help popups safely
    for (const lbl of ["취소", "닫기"]) {
      await ef.evaluate((t) => {
        const b = Array.from(document.querySelectorAll(".se-popup button, .se-help-panel button")).find((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && ((x.innerText || "") + " " + (x.getAttribute("aria-label") || "")).includes(t);
        });
        if (b) b.click();
      }, lbl).catch(() => {});
      await sleep(500);
    }

    // 1. Title
    await ef.locator(".se-documentTitle .se-text-paragraph").first().click({ timeout: 10000 });
    await sleep(300);
    await page.keyboard.insertText(TITLE);
    await sleep(400);
    log("Title OK.");

    // 2. Body before card
    const bodyPoint = await ef.evaluate(() => {
      const cands = Array.from(document.querySelectorAll(".se-component.se-text .se-text-paragraph, .se-module.se-module-text"));
      for (const el of cands) {
        if (el.closest(".se-documentTitle")) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 20 && r.height > 10) return { x: r.left + 20, y: r.top + r.height / 2 };
      }
      return null;
    });
    if (!bodyPoint) throw new Error("Body paragraph not found");
    await page.mouse.click(bodyPoint.x, bodyPoint.y);
    await sleep(300);
    await page.keyboard.insertText(BODY_BEFORE_CARD);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    log("Body (part 1) OK.");

    // 3. Open Shopping Connect card panel & insert official card
    const scBtn = ef.locator("button[data-name='shopping-connect']").first();
    await scBtn.click({ timeout: 10000 });
    await sleep(2500);

    // Try unified search input inside shopping-connect panel
    const searchInput = ef.locator("input.se-flayer-unified-search-input, input[placeholder*='검색']").first();
    let cardInserted = false;
    if (await searchInput.count()) {
      await searchInput.click().catch(() => {});
      await searchInput.fill(CARD_QUERY).catch(() => {});
      await page.keyboard.press("Enter");
      await sleep(3000);
    }
    await page.screenshot({ path: path.join(LOG_DIR, "sc1_auto_01_panel.png") }).catch(() => {});

    // Click matching product row / add button inside layer/panel
    const addRes = await ef.evaluate((kw) => {
      const isVis = (el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 10 && r.height > 10 && st.display !== "none" && st.visibility !== "hidden";
      };
      // Prefer explicit 추가/선택/삽입 button near matching product text
      const btns = Array.from(document.querySelectorAll("button, a")).filter((el) => {
        if (!isVis(el)) return false;
        const t = (el.innerText || "").replace(/\s+/g, " ").trim();
        return /^(추가|추가하기|선택|삽입|첨부|확인)$/.test(t);
      });
      for (const b of btns) {
        const row = b.closest("li, tr, div[class*='item'], div[class*='card'], div[class*='product']") || b.parentElement;
        const rt = row ? (row.innerText || "") : "";
        if (rt.includes(kw) || rt.includes("쿠쿠") || rt.includes("음식물처리기")) {
          b.click();
          return { clicked: (b.innerText || "").trim(), match: rt.replace(/\s+/g, " ").slice(0, 60) };
        }
      }
      // Second attempt: click list item row directly containing keyword/쿠쿠
      const rows = Array.from(document.querySelectorAll("li, div[class*='item'], div[class*='result'], a")).filter((el) => {
        if (!isVis(el)) return false;
        const t = (el.innerText || "");
        return (t.includes(kw) || (t.includes("쿠쿠") && t.includes("음식물처리기"))) && t.length < 240;
      });
      if (rows.length) {
        rows[0].click();
        return { clickedRow: rows[0].innerText.replace(/\s+/g, " ").slice(0, 60) };
      }
      return null;
    }, CARD_QUERY).catch(() => null);

    log("Card click attempt: " + JSON.stringify(addRes));
    await sleep(2500);

    // Confirm if an extra '추가'/'확인' button appears after row click
    if (addRes && addRes.clickedRow) {
      await ef.evaluate(() => {
        const b = Array.from(document.querySelectorAll("button")).find((el) => {
          const r = el.getBoundingClientRect();
          const t = (el.innerText || "").trim();
          return r.width > 10 && r.height > 10 && /^(추가|추가하기|선택|확인|첨부)$/.test(t);
        });
        if (b) b.click();
      }).catch(() => {});
      await sleep(2000);
    }

    // Verify a shopping/oglink/commerce card component appeared in editor document
    const cardStats = await ef.evaluate(() => {
      const comps = document.querySelectorAll(".se-component").length;
      const og = document.querySelectorAll(".se-oglink, .se-shopping, [class*='shopping-connect'], [class*='commerce'], .se-material").length;
      return { comps, og };
    }).catch(() => ({ comps: 0, og: 0 }));
    log("Editor card stats: " + JSON.stringify(cardStats));
    cardInserted = Boolean(addRes) && (cardStats.og > 0 || cardStats.comps >= 3);

    if (!cardInserted) {
      await page.screenshot({ path: path.join(LOG_DIR, "sc1_auto_card_fail.png") }).catch(() => {});
      log("[SAFE STOP] 공식 쇼핑커넥트 카드 자동 삽입 미확인 — 깨진 글 방지 위해 발행 중단! (임시저장도 X, 스크린샷 확인)");
      throw new Error("CARD_INSERT_NOT_CONFIRMED — check logs/sc1_auto_01_panel.png & sc1_auto_card_fail.png");
    }

    // 4. Move to end of editor & insert BODY_AFTER_CARD
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(BODY_AFTER_CARD);
    await sleep(1000);
    log("Body (part 2) OK.");

    // 5. Open publish panel
    const pubOpen = await ef.evaluate(() => {
      const b = Array.from(document.querySelectorAll("button")).find((el) => {
        const r = el.getBoundingClientRect();
        const t = (el.innerText || "").replace(/\s+/g, " ").trim();
        return r.width > 0 && r.height > 0 && /^발행$/.test(t);
      });
      if (b) { b.click(); return true; }
      return false;
    });
    if (!pubOpen) throw new Error("Publish toolbar button not found");
    await sleep(2200);

    // Select category '돈이되는 기사'
    await ef.evaluate((cat) => {
      const trigger = document.querySelector("button[class*='selectbox_button'], [aria-label*='카테고리']");
      if (trigger) trigger.click();
    }, CATEGORY).catch(() => {});
    await sleep(800);
    const catPicked = await ef.evaluate((cat) => {
      const opts = Array.from(document.querySelectorAll("label, li, button, span")).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (el.innerText || "").replace(/\s+/g, " ").trim() === cat;
      });
      if (opts.length) { opts[opts.length - 1].click(); return true; }
      return false;
    }, CATEGORY).catch(() => false);
    log(`Category '${CATEGORY}': ${catPicked}`);

    // Set public visibility (전체공개)
    await ef.evaluate(() => {
      const pub = document.querySelector("input#open_public, label[for='open_public']");
      if (pub) pub.click();
    }).catch(() => {});
    await sleep(400);

    // Enter 10 tags
    const tagInput = ef.locator("input#tag-input, input[placeholder*='태그']").first();
    if (await tagInput.count()) {
      await tagInput.click().catch(() => {});
      for (const tg of TAGS) {
        await page.keyboard.insertText(tg);
        await page.keyboard.press("Enter");
        await sleep(180);
      }
      log(`Tags entered: ${TAGS.length}`);
    }

    await page.screenshot({ path: path.join(LOG_DIR, "sc1_auto_02_before_publish.png") }).catch(() => {});

    if (!DO_PUBLISH) {
      log("[DRY-RUN OK] 발행 직전까지 완료! 실제 발행은 --publish 플래그 붙여서 실행하세요.");
      return;
    }

    // 6. Click final publish button inside layer
    const finalClicked = await ef.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button[class*='confirm_btn'], button[data-testid='seOnePublishBtn'], .layer_publish button")).filter((el) => {
        const r = el.getBoundingClientRect();
        const t = (el.innerText || "").replace(/\s+/g, " ").trim();
        return r.width > 0 && r.height > 0 && /^발행$/.test(t);
      });
      if (btns.length) { btns[btns.length - 1].click(); return true; }
      return false;
    });
    log("Final publish clicked: " + finalClicked);
    await sleep(6000);
    await page.screenshot({ path: path.join(LOG_DIR, "sc1_auto_03_published.png") }).catch(() => {});
    log("LIVE URL: " + page.url());
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
