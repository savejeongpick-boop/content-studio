#!/usr/bin/env node
// tools/build_data.mjs
// 런칭팩 .md (원본 정본) -> data/moneysidejobnote.json / data/savejeongins.json 변환기
//
// 사용:
//   node tools/build_data.mjs <moneysidejob-note-launch-pack.md> <savejeong-ins-launch-pack.md> [outDir]
//
// 출력 JSON 구조:
//   { slug, name, cafeUrl, account, profile, operatorName, category, summary, description,
//     joinPolicy, levelUpRule, readPermission, visibility, theme, openTypeLabel, tags[], boards[],
//     posts[{ id, kind, board, pin, title, tags[], body, disclaimer? }] }
//
// 2026-12-23: 카페 주소는 영문 소문자+숫자만(밑줄·대문자·하이픈 불가), 최대 20바이트(SectionCreateCafe 번들 maxByteCafeUrl=20).
//   가입 설정은 자동승인(공개 카페(바로 가입)) — openTypeLabel 은 "공개(바로 가입)".
//   카페 주제는 실제 네이버 테마 API(v2/themecafes → v1/directories/{id}/sub-directories)에 있는 이름만 쓴다:
//     경제/금융 > 재테크(myungli), 경제/금융 > 보험(savejeong).
//
// 규칙:
//   - 본문은 원문 그대로(공백 정규화 외 편집 없음). ✔ 0건.
//   - "※ 본문 맨 위에 한 줄을 넣습니다: \"...\"" 안내가 있으면 그 문장을 본문 맨 위에 넣는다.
//   - 출처 블록은 "이 글의 기준과 출처 (YYYY.MM.DD 기준)" + 2줄 이내 요약 형식만 허용한다.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");

export const CAFE_SLUG_RE = /^[a-z0-9]{2,30}$/;
export const CAFE_SLUG_MAX_BYTES = 20;

const CAFE_DEFS = {
  moneysidejobnote: {
    account: "myungli",
    profile: "C:\\myungli-profile",
    // 네이버 카페 만들기 실제 테마(2026-12-23 API 확인): 대분류 "경제/금융" → 소분류 "재테크"
    theme: { parentKeywords: ["경제/금융", "경제", "금융"], childKeywords: ["재테크"] },
    openTypeLabel: "공개(바로 가입)",
  },
  savejeongins: {
    account: "savejeong",
    profile: "C:\\savejeong-profile",
    // 네이버 카페 만들기 실제 테마(2026-12-23 API 확인): 대분류 "경제/금융" → 소분류 "보험"
    // (기존 "생활/건강" 은 소분류가 맛집·요리·인테리어 등뿐이라 "보험·금융" 이 없어 소분류가 비었다.)
    theme: { parentKeywords: ["경제/금융", "경제", "금융"], childKeywords: ["보험"] },
    openTypeLabel: "공개(바로 가입)",
  },
};

function stripMd(s) {
  return String(s || "").replace(/\*\*/g, "").replace(/`/g, "").trim();
}

function parseTableRows(lines, startIdx) {
  const rows = [];
  let i = startIdx;
  while (i < lines.length) {
    const ln = lines[i].trim();
    if (!ln.startsWith("|")) {
      if (rows.length) break;
      i++;
      continue;
    }
    const cells = ln.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => stripMd(c));
    if (!/^(-+|:?-+:?)$/.test(cells[0]) && !cells.every((c) => /^-+$/.test(c))) rows.push(cells);
    i++;
  }
  return rows;
}

function findHeading(lines, re) {
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i;
  return -1;
}

function parseHeaderFields(blockText) {
  const lines = blockText.split(/\r?\n/);
  const out = {};
  let bodyStart = -1;
  let noteTop = null;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    let m;
    if ((m = ln.match(/^\*\*게시판:\*\*\s*(.+)$/))) out.boardRaw = stripMd(m[1]);
    else if ((m = ln.match(/^\*\*제목:\*\*\s*(.+)$/))) out.title = stripMd(m[1]);
    else if ((m = ln.match(/^\*\*태그:\*\*\s*(.+)$/))) out.tags = stripMd(m[1]).split(",").map((s) => s.trim()).filter(Boolean);
    else if (/^\*\*본문:\*\*\s*$/.test(ln.trim())) bodyStart = i + 1;
    else if ((m = ln.match(/^※\s*본문 맨 위에 한 줄을 넣습니다:\s*"(.+)"\s*$/))) noteTop = m[1].trim();
  }
  if (bodyStart < 0) return { out, body: "" };
  let bodyLines = lines.slice(bodyStart);
  // 섹션 구분선(---)에서 본문 종료
  const cut = bodyLines.findIndex((l) => /^\s*---\s*$/.test(l));
  if (cut >= 0) bodyLines = bodyLines.slice(0, cut);
  // 다음 제목(#)이 섞여 들어온 경우 방어
  const cut2 = bodyLines.findIndex((l) => /^#{2,3}\s/.test(l));
  if (cut2 >= 0) bodyLines = bodyLines.slice(0, cut2);
  let body = bodyLines.join("\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  if (noteTop) body = noteTop + "\n\n" + body;
  return { out, body };
}

export function parseLaunchPack(mdText, slug) {
  const lines = mdText.replace(/\r\n/g, "\n").split("\n");
  const def = CAFE_DEFS[slug];
  if (!def) throw new Error("unknown slug: " + slug);

  // --- 1. 개설 입력 정보 표
  const infoIdx = findHeading(lines, /^##\s+\d+\.\s*개설 입력 정보/);
  if (infoIdx < 0) throw new Error("개설 입력 정보 표를 찾지 못했습니다.");
  const infoRows = parseTableRows(lines, infoIdx + 1);
  const info = {};
  for (const r of infoRows) {
    if (r.length >= 2) info[stripMd(r[0])] = stripMd(r[1]);
  }
  const pick = (re) => {
    const k = Object.keys(info).find((x) => re.test(x));
    return k ? info[k] : "";
  };
  const name = pick(/^카페명$/);
  const cafeUrl = pick(/카페 주소/);
  let slugFromTable = pick(/주소 슬러그|슬러그/);
  if (!slugFromTable) {
    const m = cafeUrl.match(/cafe\.naver\.com\/([A-Za-z0-9_]+)/);
    slugFromTable = m ? m[1] : "";
  }
  if (slugFromTable !== slug) throw new Error(`슬러그 불일치: table=${slugFromTable} expected=${slug}`);
  if (!CAFE_SLUG_RE.test(slugFromTable)) throw new Error(`카페 주소 형식 오류(영문 소문자·숫자만): ${slugFromTable}`);
  if (Buffer.byteLength(slugFromTable, "utf8") > CAFE_SLUG_MAX_BYTES) throw new Error(`카페 주소가 ${CAFE_SLUG_MAX_BYTES}바이트를 넘습니다: ${slugFromTable}`);

  // --- 2. 검색어
  const tagIdx = findHeading(lines, /^###\s+검색어/);
  const tags = [];
  if (tagIdx >= 0) {
    for (let i = tagIdx + 1; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (!ln) { if (tags.length) break; else continue; }
      const m = ln.match(/^\d+\.\s+(.+)$/);
      if (!m) break;
      tags.push(stripMd(m[1]));
    }
  }

  // --- 3. 게시판 표
  const boardIdx = findHeading(lines, /^###\s+게시판\s+\d+개/);
  const boards = [];
  if (boardIdx >= 0) {
    const rows = parseTableRows(lines, boardIdx + 1);
    for (const r of rows) {
      if (r.length < 3) continue;
      if (/^번호$/.test(r[0])) continue;
      boards.push({ name: stripMd(r[1]), description: stripMd(r[2]), permission: stripMd(r[3] || "") });
    }
  }

  // --- 4. 글 5편 (공지 1, 가입인사 1, 씨앗 3)
  const posts = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^##\s+\d+\.\s*공지사항/.test(ln)) {
      let end = i + 1;
      while (end < lines.length && !/^(##\s|---\s*$|###\s)/.test(lines[end])) end++;
      const { out, body } = parseHeaderFields(lines.slice(i + 1, end).join("\n"));
      posts.push(makePost("notice", "notice", out, body));
    } else if (/^##\s+\d+\.\s*가입인사/.test(ln)) {
      let end = i + 1;
      while (end < lines.length && !/^(##\s|---\s*$|###\s)/.test(lines[end])) end++;
      const { out, body } = parseHeaderFields(lines.slice(i + 1, end).join("\n"));
      posts.push(makePost("welcome", "welcome", out, body));
    } else {
      const m = ln.match(/^###\s+씨앗\s+(\d+)\s*[—–-]\s*(.+)$/);
      if (m) {
        let end = i + 1;
        while (end < lines.length && !/^(###\s|##\s|---\s*$)/.test(lines[end])) end++;
        const { out, body } = parseHeaderFields(lines.slice(i + 1, end).join("\n"));
        posts.push(makePost("seed" + m[1], "seed", out, body));
      }
    }
  }

  // --- 5. 필수 값 확인
  if (!name) throw new Error("필수 항목 누락: 카페명");
  if (!cafeUrl) throw new Error("필수 항목 누락: 카페 주소");
  if (posts.length !== 5) throw new Error(`글 개수가 5편이 아닙니다: ${posts.length}`);
  for (const p of posts) {
    if (!p.title) throw new Error(`제목 누락: ${p.id}`);
    if (!p.body) throw new Error(`본문 누락: ${p.id}`);
    if (p.body.includes("✔")) throw new Error(`✔ 금지 문자 검출: ${p.id}`);
  }

  return {
    slug,
    name,
    cafeUrl: "https://cafe.naver.com/" + slug,
    account: def.account,
    profile: def.profile,
    operatorName: pick(/운영자/) || "",
    category: pick(/카테고리/) || "",
    summary: pick(/한 줄 소개/) || "",
    description: pick(/카페 소개/) || "",
    joinPolicy: pick(/가입 방식|가입 정책/) || "",
    levelUpRule: pick(/등업 기준/) || "",
    readPermission: pick(/글 읽기 권한|읽기 권한/) || "",
    visibility: pick(/공개 설정/) || "",
    theme: def.theme,
    openTypeLabel: def.openTypeLabel,
    tags,
    boards,
    posts,
  };
}

function makePost(id, kind, out, body) {
  const rawBoard = out.boardRaw || "";
  const pin = /상단\s*고정/.test(rawBoard);
  const board = rawBoard.replace(/\(.*?\)/g, "").replace(/\s*-\s*$/, "").trim();
  return {
    id,
    kind,
    board,
    pin,
    title: out.title || "",
    tags: out.tags || [],
    body,
  };
}

function pretty(obj) {
  return JSON.stringify(obj, null, 2) + "\n";
}

function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (args.length < 2) {
    console.error("Usage: node tools/build_data.mjs <moneysidejob-note-launch-pack.md> <savejeong-ins-launch-pack.md> [outDir]");
    process.exit(1);
  }
  const [myPath, sjPath] = args;
  const outDir = args[2] ? path.resolve(args[2]) : path.join(PACK_ROOT, "data");
  fs.mkdirSync(outDir, { recursive: true });

  const outputs = [
    ["moneysidejobnote", myPath],
    ["savejeongins", sjPath],
  ];
  for (const [slug, mdPath] of outputs) {
    const md = fs.readFileSync(mdPath, "utf8");
    const data = parseLaunchPack(md, slug);
    data.generatedFrom = path.basename(mdPath);
    const outFile = path.join(outDir, slug + ".json");
    fs.writeFileSync(outFile, pretty(data), "utf8");
    const chars = data.posts.map((p) => `${p.id}=${p.body.replace(/\s/g, "").length}`).join(" ");
    console.log(`WROTE ${path.relative(process.cwd(), outFile)} (${fs.statSync(outFile).size} bytes) posts=${data.posts.length} boards=${data.boards.length} tags=${data.tags.length} chars[${chars}]`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) { console.error("BUILD FAILED:", e.message); process.exit(1); }
}
