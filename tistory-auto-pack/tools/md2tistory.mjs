#!/usr/bin/env node
// tools/md2tistory.mjs — 티스토리 발행용 마크다운 → HTML 변환기 (의존성 0)
//
// 왜 필요한가: 티스토리 에디터(기본모드/HTML 모드)는 마크다운 파이프(|) 표를 해석하지 않는다.
// 그래서 원고(.md)를 실제 <table>·<h2>·<h3>·<p>·<ol>/<ul> HTML 로 변환해 post.json 에 넣는다.
//
// 변환 규칙 (2026-12-18/19 실제 티스토리 발행에서 검증된 붙여넣기용 서식과 동일):
//   - 첫 "# 제목" 줄 → title (본문 맨 위에는 <h2>제목</h2> 로도 한 번 넣는다 — 기존 티스토리 글과 같은 구조)
//   - "## " → <h2>, "### " → <h3>
//   - "| a | b |" + "| --- | --- |" 표 → <table><thead><tr><td><strong>…</strong></td>…</tr></thead><tbody>…</tbody></table>
//       (티스토리는 테이블 헤더 <th>·<caption> 를 붙여넣기에서 지우는 경우가 있어 <td><strong> 로 통일한다)
//   - "1. " 목록 → <ol><li>, "- "/"* " 목록 → <ul><li>
//   - "> " 인용 → <blockquote><p>
//   - **굵게** → <strong>, [글](url) → <a href target=_blank rel=noopener>, `코드` → <code>
//   - 나머지 줄 → <p> (연속 줄은 공백으로 이어 붙임)
//
// 사용법:
//   node tools/md2tistory.mjs <input.md> --out posts/<id>/post.json --id <id> --category <카테고리> --tags "a,b,c"
//   node tools/md2tistory.mjs --check posts/<id>/post.json     (기존 post.json 재검사)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORBIDDEN_WORDS = ["무조건", "100%"];
export const MIN_CHARS_NO_SPACE = 2000; // 티스토리 검색형 원고 기준 (공백 제외 2,000자+)

export function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function decodeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
}

// 인라인 마크다운: 먼저 HTML 이스케이프한 뒤 **굵게** / `코드` / [글](url) 만 치환
export function mdInline(text) {
  let s = escapeHtml(String(text || "").trim());
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s;
}

function splitTableRow(line) {
  let t = String(line).trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|")) t = t.slice(0, -1);
  return t.split("|").map((c) => c.trim());
}

function isTableSep(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isTableLine(line) {
  return /^\s*\|.*\|\s*$/.test(line);
}

export function mdToHtml(md) {
  const text = String(md == null ? "" : md).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const out = [];
  let title = "";
  let i = 0;

  const closePara = () => {};
  void closePara;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // H1 — 제목. 첫 H1 만 title 로 쓰고, 본문에는 <h2> 로 넣는다 (기존 티스토리 글과 동일 서식)
    if (/^#\s+/.test(trimmed) && !/^##/.test(trimmed)) {
      const t = trimmed.replace(/^#\s+/, "").trim();
      if (!title) title = t;
      out.push("<h2>" + mdInline(t) + "</h2>");
      i += 1;
      continue;
    }

    // 소제목
    if (/^###\s+/.test(trimmed)) {
      out.push("<h3>" + mdInline(trimmed.replace(/^###\s+/, "")) + "</h3>");
      i += 1;
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      out.push("<h2>" + mdInline(trimmed.replace(/^##\s+/, "")) + "</h2>");
      i += 1;
      continue;
    }

    // 표
    if (isTableLine(line) && i + 1 < lines.length && isTableLine(lines[i + 1])) {
      const block = [];
      let j = i;
      while (j < lines.length && isTableLine(lines[j])) {
        block.push(lines[j]);
        j += 1;
      }
      const rows = block.map(splitTableRow);
      const sepIdx = rows.findIndex(isTableSep);
      if (sepIdx === 1 && rows.length >= 2) {
        const head = rows[0];
        const body = rows.slice(2).filter((r) => !isTableSep(r));
        const parts = [];
        parts.push("<table>");
        parts.push("<thead>");
        parts.push("<tr>");
        for (const c of head) parts.push("<td><strong>" + mdInline(c) + "</strong></td>");
        parts.push("</tr>");
        parts.push("</thead>");
        parts.push("<tbody>");
        for (const r of body) {
          parts.push("<tr>");
          for (let k = 0; k < head.length; k++) parts.push("<td>" + mdInline(r[k] == null ? "" : r[k]) + "</td>");
          parts.push("</tr>");
        }
        parts.push("</tbody>");
        parts.push("</table>");
        out.push(parts.join("\n"));
        i = j;
        continue;
      }
    }

    // 순서 목록
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      let j = i;
      while (j < lines.length && /^\s*\d+\.\s+/.test(lines[j])) {
        items.push(lines[j].trim().replace(/^\d+\.\s+/, ""));
        j += 1;
      }
      out.push("<ol>\n" + items.map((x) => "<li>" + mdInline(x) + "</li>").join("\n") + "\n</ol>");
      i = j;
      continue;
    }

    // 글머리 목록
    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      let j = i;
      while (j < lines.length && /^\s*[-*]\s+/.test(lines[j])) {
        items.push(lines[j].trim().replace(/^[-*]\s+/, ""));
        j += 1;
      }
      out.push("<ul>\n" + items.map((x) => "<li>" + mdInline(x) + "</li>").join("\n") + "\n</ul>");
      i = j;
      continue;
    }

    // 인용
    if (/^>\s?/.test(trimmed)) {
      const items = [];
      let j = i;
      while (j < lines.length && /^\s*>\s?/.test(lines[j])) {
        items.push(lines[j].trim().replace(/^>\s?/, ""));
        j += 1;
      }
      out.push("<blockquote>\n" + items.map((x) => "<p>" + mdInline(x) + "</p>").join("\n") + "\n</blockquote>");
      i = j;
      continue;
    }

    // 일반 문단: 다음 빈 줄/특수 줄 전까지 이어 붙임
    const para = [trimmed];
    let j = i + 1;
    while (j < lines.length) {
      const t2 = lines[j].trim();
      if (!t2) break;
      if (/^(#{1,6}\s|\d+\.\s+|[-*]\s+|>\s?)/.test(t2)) break;
      if (isTableLine(lines[j])) break;
      para.push(t2);
      j += 1;
    }
    out.push("<p>" + mdInline(para.join(" ")) + "</p>");
    i = j;
  }

  return { title: title.trim(), html: out.join("\n\n") };
}

// HTML → 화면에 보이는 글자만 (태그 제거 + 엔티티 복원 + 공백 정리)
export function htmlToPlain(html) {
  let s = String(html || "");
  s = s.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|h[1-6]|tr|li|blockquote|div|table|thead|tbody)>/gi, "\n");
  s = s.replace(/<\/t[dh]>/gi, " ");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeHtml(s);
  return s.replace(/[ \t\f\v]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

export function analyzeHtml(html) {
  const h = String(html || "");
  const plain = htmlToPlain(h);
  const charsNoSpace = plain.replace(/\s/g, "").length;
  const count = (re) => (h.match(re) || []).length;
  const tables = count(/<table[\s>]/gi);
  const tableRows = count(/<tr[\s>]/gi);
  const h2 = count(/<h2[\s>]/gi);
  const h3 = count(/<h3[\s>]/gi);
  const ol = count(/<ol[\s>]/gi);
  const ul = count(/<ul[\s>]/gi);
  const li = count(/<li[\s>]/gi);
  const faq = count(/<h[23][^>]*>\s*Q\d+[.)]/gi);
  const hasSource = plain.indexOf("이 글의 기준과 출처") >= 0;
  const rawMdTable = /^\s*\|.*\|\s*$/m.test(h);
  const rawMdHeading = /^#{1,6}\s/m.test(h);
  const rawMdBold = /\*\*[^*]+\*\*/.test(plain);
  const forbidden = FORBIDDEN_WORDS.filter((w) => plain.indexOf(w) >= 0 || h.indexOf(w) >= 0);
  const captionCount = count(/<caption[\s>]/gi);
  const thCount = count(/<th[\s>]/gi);
  return {
    charsNoSpace: charsNoSpace,
    tables: tables,
    tableRows: tableRows,
    h2: h2,
    h3: h3,
    ol: ol,
    ul: ul,
    li: li,
    faq: faq,
    hasSource: hasSource,
    rawMdTable: rawMdTable,
    rawMdHeading: rawMdHeading,
    rawMdBold: rawMdBold,
    forbidden: forbidden,
    captionCount: captionCount,
    thCount: thCount,
    plainSample: plain.slice(0, 120),
  };
}

// post.json 검사 — 문제 문자열 배열 반환 (빈 배열이면 통과)
export function validatePostDoc(doc, opts) {
  const o = opts || {};
  const problems = [];
  if (!doc || typeof doc !== "object") return ["post.json 형식 오류"];
  if (!doc.id) problems.push("id 없음");
  if (!doc.title || !String(doc.title).trim()) problems.push("title 없음");
  if (!doc.html || typeof doc.html !== "string" || doc.html.length < 200) problems.push("html 없음/너무 짧음");
  const st = analyzeHtml(doc.html || "");
  if (st.charsNoSpace < (o.minChars || MIN_CHARS_NO_SPACE)) {
    problems.push("본문 글자 수 부족(공백 제외 " + st.charsNoSpace + " < " + (o.minChars || MIN_CHARS_NO_SPACE) + ")");
  }
  if (st.rawMdTable) problems.push("원문 마크다운 표(| --- |)가 HTML 에 그대로 남음");
  if (st.rawMdHeading) problems.push("원문 마크다운 제목(#)이 HTML 에 그대로 남음");
  if (st.rawMdBold) problems.push("원문 마크다운 굵게(**)가 HTML 에 그대로 남음");
  if (st.captionCount > 0) problems.push("<caption> 사용(" + st.captionCount + ") — 티스토리 붙여넣기에서 제거되므로 쓰지 않음");
  if (st.thCount > 0) problems.push("<th> 사용(" + st.thCount + ") — <td><strong> 로 통일");
  if (st.forbidden.length) problems.push("금지어 포함: " + st.forbidden.join(", "));
  if (!st.hasSource) problems.push("'이 글의 기준과 출처' 섹션 없음");
  if (st.tables < 1) problems.push("표(<table>) 없음");
  if (st.faq < 1) problems.push("FAQ(Q1…) 없음");
  const exp = doc.expected || {};
  if (exp.charsNoSpace != null && Math.abs(st.charsNoSpace - Number(exp.charsNoSpace)) > Math.max(5, Math.round(Number(exp.charsNoSpace) * 0.02))) {
    problems.push("expected.charsNoSpace 불일치: expected=" + exp.charsNoSpace + " actual=" + st.charsNoSpace);
  }
  if (exp.tables != null && st.tables !== Number(exp.tables)) problems.push("expected.tables 불일치: expected=" + exp.tables + " actual=" + st.tables);
  if (exp.faq != null && st.faq !== Number(exp.faq)) problems.push("expected.faq 불일치: expected=" + exp.faq + " actual=" + st.faq);
  if (Array.isArray(doc.tags) && doc.tags.length > 10) problems.push("태그가 10개를 넘음 (" + doc.tags.length + ") — 티스토리 입력칸은 10개에서 닫힘");
  for (const t of Array.isArray(doc.tags) ? doc.tags : []) {
    if (!t || String(t).indexOf("#") >= 0) problems.push("잘못된 태그: " + JSON.stringify(t));
  }
  return problems;
}

// ------------------------------------------------------------------ CLI

function parseCli(argv) {
  const a = { input: "", out: "", id: "", category: "", tags: "", check: "" };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--out") a.out = argv[++i] || "";
    else if (x === "--id") a.id = argv[++i] || "";
    else if (x === "--category") a.category = argv[++i] || "";
    else if (x === "--tags") a.tags = argv[++i] || "";
    else if (x === "--check") a.check = argv[++i] || "";
    else if (!x.startsWith("--") && !a.input) a.input = x;
  }
  return a;
}

function main() {
  const a = parseCli(process.argv.slice(2));
  if (a.check) {
    const doc = JSON.parse(fs.readFileSync(a.check, "utf8").replace(/^\uFEFF/, ""));
    const problems = validatePostDoc(doc, {});
    const st = analyzeHtml(doc.html);
    if (problems.length) {
      console.log("CHECK FAIL: " + problems.join(" | "));
      process.exit(1);
    }
    console.log(
      "CHECK OK: id=" + doc.id + " charsNoSpace=" + st.charsNoSpace + " tables=" + st.tables + " rows=" + st.tableRows +
        " h2=" + st.h2 + " h3=" + st.h3 + " faq=" + st.faq + " ol=" + st.ol + " ul=" + st.ul + " source=" + st.hasSource
    );
    return;
  }
  if (!a.input) {
    console.log("usage: node tools/md2tistory.mjs <input.md> --out <post.json> --id <id> --category <카테고리> --tags \"a,b,c\"");
    process.exit(1);
  }
  const md = fs.readFileSync(a.input, "utf8");
  const { title, html } = mdToHtml(md);
  const st = analyzeHtml(html);
  const doc = {
    id: a.id || path.basename(a.input).replace(/\.md$/i, ""),
    title: title,
    category: a.category || "",
    tags: a.tags ? a.tags.split(",").map((s) => s.trim()).filter(Boolean) : [],
    html: html,
    expected: { charsNoSpace: st.charsNoSpace, tables: st.tables, faq: st.faq, h2: st.h2, h3: st.h3 },
  };
  const problems = validatePostDoc(doc, {});
  if (a.out) {
    fs.mkdirSync(path.dirname(a.out), { recursive: true });
    fs.writeFileSync(a.out, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log("WROTE " + a.out + " | charsNoSpace=" + st.charsNoSpace + " tables=" + st.tables + " h2=" + st.h2 + " h3=" + st.h3 + " faq=" + st.faq);
  } else {
    process.stdout.write(html + "\n");
    console.log("STATS " + JSON.stringify({ charsNoSpace: st.charsNoSpace, tables: st.tables, faq: st.faq }));
  }
  if (problems.length) {
    console.log("VALIDATE FAIL: " + problems.join(" | "));
    process.exit(2);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
