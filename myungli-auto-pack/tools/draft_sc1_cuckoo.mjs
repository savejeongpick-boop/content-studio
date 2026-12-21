// C:\myungli-publisher\tools\draft_sc1_cuckoo.mjs
// myungli '#1 쿠쿠 음식물처리기' 다듬어진 원고 자동 입력 + 쇼핑커넥트 패널 오픈 (발행 버튼 절대 클릭 안 함!)
// C:\myungli-profile 전용 (savejeong / ego-browser 절대 건드리지 않음)

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE_DIR = "C:\\myungli-profile";
const LOG_DIR = path.join(BASE, "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });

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
    log(`[DIALOG] ${d.type()}: ${d.message()} -> DISMISS`);
    await d.dismiss().catch(() => {});
  });

  try {
    log("Opening SmartEditor ONE (myungli)...");
    await page.goto("https://blog.naver.com/myungli?Redirect=Write&", {
      waitUntil: "domcontentloaded",
      timeout: 35000,
    });
    await sleep(5000);

    // Find SmartEditor frame
    const frames = [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame())];
    let ef = page.mainFrame();
    for (const f of frames) {
      const ok = await f.evaluate(() => Boolean(document.querySelector(".se-toolbar, .se-documentTitle"))).catch(() => false);
      if (ok) { ef = f; break; }
    }
    log("Editor frame: " + ef.url());

    // Close existing draft / help popups safely
    for (const lbl of ["취소", "닫기"]) {
      const hit = await ef.evaluate((t) => {
        const b = Array.from(document.querySelectorAll(".se-popup button, .se-help-panel button")).find((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && ((x.innerText || "") + " " + (x.getAttribute("aria-label") || "")).includes(t);
        });
        if (b) { b.click(); return true; }
        return false;
      }, lbl).catch(() => false);
      if (hit) { log(`Closed popup (${lbl})`); await sleep(700); }
    }

    // 1. Fill Title
    const titleLoc = ef.locator(".se-documentTitle .se-text-paragraph").first();
    await titleLoc.click({ timeout: 10000 });
    await sleep(300);
    await page.keyboard.insertText(TITLE);
    await sleep(500);
    log("Title filled.");

    // 2. Click Body (outside .se-documentTitle) & type BODY_BEFORE_CARD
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
    await page.keyboard.insertText("▼ [쇼핑커넥트] 쿠쿠 CFD-DNL301DCW 카드 위치 ▼");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(BODY_AFTER_CARD);
    await sleep(800);
    log("Body filled cleanly (split around card marker).");

    // 3. Click '저장' (Draft Save ONLY — NEVER click 발행!)
    const saved = await ef.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter((b) => {
        const r = b.getBoundingClientRect();
        const t = (b.innerText || "").replace(/\s+/g, " ").trim();
        return r.width > 0 && r.height > 0 && /^저장$/.test(t);
      });
      if (!btns.length) return false;
      btns[0].click();
      return true;
    }).catch(() => false);
    await sleep(2500);
    log("Draft saved (임시저장): " + saved);

    // 4. Open shopping-connect toolbar button for convenience
    const scOpen = await ef.evaluate(() => {
      const b = document.querySelector("button[data-name='shopping-connect']");
      if (b) { b.click(); return true; }
      return false;
    }).catch(() => false);
    await sleep(2000);
    log("Opened shopping-connect panel: " + scOpen);

    await page.screenshot({ path: path.join(LOG_DIR, "sc1_draft_ready.png") }).catch(() => {});
    log("DONE! 임시저장 완료 — Chrome 창에서 카드만 쏙 넣고 검수 후 직접 발행하세요 (30초 뒤 자동 종료).");
    await sleep(30000);
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
