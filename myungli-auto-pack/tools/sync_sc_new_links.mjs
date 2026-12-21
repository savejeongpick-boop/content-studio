#!/usr/bin/env node
// C:\myungli-publisher\tools\sync_sc_new_links.mjs
// Brand Connect 발급 링크 목록(brandconnect_links.json)에서 "아직 sc_queue.json / sc_state.json 에 없는
// 새 링크"만 골라 C:\myungli-publisher\sc_new_links.json 으로 뽑아 준다.
//
//  - 입력: C:\myungli-publisher\brandconnect_links.json  (tools/sync_brandconnect_links.mjs 가 갱신)
//          C:\myungli-publisher\tools\sc_queue.json      (원고 큐 — 읽기만 함, 수정하지 않음)
//          C:\myungli-publisher\sc_state.json            (발행 기록 — 있으면 읽기만 함)
//  - 출력: C:\myungli-publisher\sc_new_links.json        (신규 링크만! 이미 큐에 있거나 발행된 상품은 제외)
//  - 원고가 없는 신규 링크는 "pending_draft" 표시만 하고 절대 발행되지 않는다.
//    (publish_sc_queue.mjs 는 ready/published 가 아닌 항목과 blocks/title 이 없는 항목을 발행하지 않음)
//
// 사용:
//   node sync_sc_new_links.mjs                (신규 링크만 sc_new_links.json 에 기록 + 요약 출력)
//   node sync_sc_new_links.mjs --json         (요약을 JSON 으로만 출력)
//   node sync_sc_new_links.mjs --links <path> --queue <path> --state <path> --out <path>
//
// 종료 코드: 0 정상(신규 0개 포함), 1 입력 파일 오류

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HOME_DIR = process.env.MYUNGLI_HOME || "C:\\myungli-publisher";
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function argValue(flag) {
  const args = process.argv.slice(2);
  const i = args.indexOf(flag);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")) return args[i + 1];
  const eq = args.find((a) => a.startsWith(flag + "="));
  return eq ? eq.slice(flag.length + 1) : "";
}

const LINKS_FILE = argValue("--links") || process.env.MYUNGLI_BRANDCONNECT_JSON || path.join(HOME_DIR, "brandconnect_links.json");
const QUEUE_FILE = argValue("--queue") || process.env.MYUNGLI_SC_QUEUE || path.join(SCRIPT_DIR, "sc_queue.json");
const STATE_FILE = argValue("--state") || process.env.MYUNGLI_SC_STATE || path.join(HOME_DIR, "sc_state.json");
const OUT_FILE = argValue("--out") || process.env.MYUNGLI_SC_NEW_LINKS || path.join(HOME_DIR, "sc_new_links.json");
const JSON_ONLY = process.argv.includes("--json");
const NAVER_ME_RE = /https?:\/\/naver\.me\/[A-Za-z0-9]+/i;

function readJson(file, label, required) {
  let raw = null;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (required) throw new Error(label + " 을 읽지 못했습니다: " + file + " — " + (e && e.message ? e.message : e));
    return null;
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(label + " JSON 형식 오류: " + file + " — " + (e && e.message ? e.message : e));
  }
}

function isoKst(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 19) + "+09:00";
}

function normalize(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/[^0-9a-z가-힣]+/g, " ")
    .trim();
}

function tokensOf(s) {
  return normalize(s)
    .split(" ")
    .filter((t) => t.length >= 2);
}

// 상품명 유사도 — "새 링크를 숨기는" 과다 매칭을 피하도록 엄격하게:
//   완전 일치 1.0 · 모델코드(영문+숫자 4자+) 일치 0.95 · 포함(길이 75% 이상 비슷) 0.90 · 토큰 4개 이상 & 60% 이상 겹침 0.80
//   그 외는 0 (신규 링크로 본다 — 놓치는 것보다 새 링크로보여 주는 편이 안전)
function matchScore(itemTitle, productName) {
  const na = normalize(itemTitle).replace(/ /g, "");
  const nb = normalize(productName).replace(/ /g, "");
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = tokensOf(itemTitle);
  const tb = tokensOf(productName);
  const setB = new Set(tb);
  const shared = ta.filter((t) => setB.has(t));
  const modelA = ta.filter((t) => /[a-z]/.test(t) && /\d/.test(t) && t.length >= 4);
  if (modelA.some((t) => setB.has(t))) return 0.95;
  if (na.includes(nb) || nb.includes(na)) {
    const shorter = Math.min(na.length, nb.length);
    const longer = Math.max(na.length, nb.length);
    if (shorter >= 10 && shorter / longer >= 0.75) return 0.9;
    return 0;
  }
  const denom = Math.max(ta.length, tb.length);
  if (shared.length >= 4 && denom > 0 && shared.length / denom >= 0.6) {
    return Math.round((shared.length / denom) * 100) / 100;
  }
  return 0;
}

function normUrl(u) {
  const m = String(u || "").match(NAVER_ME_RE);
  if (!m) return "";
  let s = m[0].toLowerCase();
  s = s.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  return s;
}

function extractUrl(item) {
  if (item == null) return null;
  if (typeof item === "string") {
    const m = item.match(NAVER_ME_RE);
    return m ? m[0] : null;
  }
  if (typeof item === "object") {
    const pref = ["url", "shortUrl", "shortLink", "link", "affiliateUrl", "naverMe", "issuedUrl", "issuedLink", "href", "linkUrl", "copyUrl"];
    for (const k of pref) {
      if (typeof item[k] === "string") {
        const m = item[k].match(NAVER_ME_RE);
        if (m) return m[0];
      }
    }
    for (const k of Object.keys(item)) {
      if (typeof item[k] === "string") {
        const m = item[k].match(NAVER_ME_RE);
        if (m) return m[0];
      }
    }
  }
  return null;
}

function keyOf(title) {
  return "bc-" + crypto.createHash("sha1").update(normalize(title)).digest("hex").slice(0, 12);
}

function main() {
  const doc = readJson(LINKS_FILE, "brandconnect_links.json", true);
  const items = Array.isArray(doc) ? doc : Array.isArray(doc.items) ? doc.items : Array.isArray(doc.links) ? doc.links : null;
  if (!items) throw new Error("brandconnect_links.json 에 items 배열이 없습니다: " + LINKS_FILE);

  const queue = readJson(QUEUE_FILE, "sc_queue.json", true);
  if (!queue || !Array.isArray(queue.posts)) throw new Error("sc_queue.json 형식이 잘못되었습니다(posts 없음): " + QUEUE_FILE);
  const scState = readJson(STATE_FILE, "sc_state.json", false) || { published: [] };

  // 이미 알고 있는 상품(원고 큐 + 발행 기록) — 상품명 / 링크 둘 다 대조
  const known = [];
  for (const p of queue.posts) {
    if (!p) continue;
    for (const pr of p.products || []) {
      if (pr && pr.name) known.push({ postId: p.id, postStatus: p.status || "ready", product: String(pr.name) });
    }
    if (p.title && p.status !== "pending_draft") {
      // 상품명이 따로 없는 기존 글은 제목으로도 대조한다
      if (!(p.products || []).length) known.push({ postId: p.id, postStatus: p.status || "ready", product: String(p.title) });
    }
  }
  const knownUrls = new Map();
  for (const p of queue.posts) {
    if (!p) continue;
    for (const u of Array.isArray(p.ogUrls) ? p.ogUrls : p.ogUrls ? [p.ogUrls] : []) {
      const n = normUrl(u);
      if (n) knownUrls.set(n, p.id);
    }
  }
  for (const r of scState.published || []) {
    const n = normUrl(r && r.url);
    if (n) knownUrls.set(n, r.id || "state");
  }

  const newLinks = [];
  const knownHits = [];
  let knownCount = 0;
  for (const it of items) {
    const title = String((it && (it.title || it.name || it.productName || it.raw)) || "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    const url = extractUrl(it);
    const nUrl = normUrl(url);

    // 1) URL 일치
    if (nUrl && knownUrls.has(nUrl)) {
      knownCount += 1;
      knownHits.push({ title: title, matchedPostId: knownUrls.get(nUrl), matchedBy: "url", score: 1, url: url });
      continue;
    }
    // 2) 상품명 유사도
    let best = null;
    for (const k of known) {
      const s = matchScore(title, k.product);
      if (!best || s > best.score) best = { postId: k.postId, product: k.product, postStatus: k.postStatus, score: s };
    }
    if (best && best.score >= 0.5) {
      knownCount += 1;
      knownHits.push({ title: title, matchedPostId: best.postId, matchedBy: "title", score: best.score, url: url });
      continue;
    }
    newLinks.push({
      key: keyOf(title),
      title: title,
      store: (it && it.store) || "",
      priceRaw: (it && it.priceRaw) || "",
      rate: (it && it.rate) || "",
      estProfit: (it && it.estProfit) || "",
      status: (it && it.status) || "",
      issuedAt: (it && it.issuedAt) || "",
      url: url || null,
      draftStatus: "pending_draft",
    });
  }

  // 이전 sc_new_links.json 이 있으면 firstSeenAt 유지
  const prev = readJson(OUT_FILE, "sc_new_links.json", false);
  const prevMap = new Map();
  if (prev && Array.isArray(prev.newLinks)) for (const x of prev.newLinks) if (x && x.key) prevMap.set(x.key, x);
  const nowIso = isoKst(Date.now());
  for (const x of newLinks) {
    const old = prevMap.get(x.key);
    x.firstSeenAt = old && old.firstSeenAt ? old.firstSeenAt : nowIso;
    x.lastSeenAt = nowIso;
  }

  const payload = {
    schema: 1,
    generatedAt: nowIso,
    source: LINKS_FILE,
    sourceSyncedAt: (doc && doc.syncedAt) || null,
    queue: QUEUE_FILE,
    totalItems: items.length,
    knownCount: knownCount,
    newCount: newLinks.length,
    note: "신규 링크만 담는다. draftStatus=pending_draft 인 항목은 원고 작성 후 sc_queue.json 에 추가되기 전까지 절대 발행되지 않는다.",
    newLinks: newLinks,
    known: knownHits,
  };
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2) + "\n", "utf8");

  if (JSON_ONLY) {
    console.log(JSON.stringify(payload, null, 2));
    return 0;
  }
  console.log("[SYNC-SC] brandconnect_links.json " + items.length + "개 (syncedAt " + (payload.sourceSyncedAt || "?") + ")");
  console.log("  이미 큐/발행됨: " + knownCount + "개 · 신규 링크: " + newLinks.length + "개");
  newLinks.forEach((x, i) => {
    console.log("  NEW " + (i + 1) + ". " + x.title);
    console.log("         수수료율 " + (x.rate || "?") + " · 예상 " + (x.estProfit || "?") + " · 상태 " + (x.status || "?") + " · 링크 " + (x.url || "(brandconnect_links.json 에 URL 필드 없음)"));
  });
  if (!newLinks.length) console.log("  → 새로 추가된 링크가 없습니다. sc_queue.json / sc_state.json 그대로 유지.");
  console.log("[OUT] " + OUT_FILE + " (신규 " + newLinks.length + "개, pending_draft)");
  console.log("  → 신규 링크는 원고를 작성해 sc_queue.json 에 status=ready 로 추가하기 전에는 발행되지 않습니다.");
  return 0;
}

try {
  process.exit(main());
} catch (e) {
  console.error("[SYNC-SC FAIL] " + (e && e.message ? e.message : e));
  process.exit(1);
}
