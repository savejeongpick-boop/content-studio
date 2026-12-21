// append_posts.mjs - add a post folder (warm-up style naver.md + NV_*.png) to an existing
// myungli-publisher pack: copies post.json + images into <pack>/posts/<id>/ and updates <pack>/queue.json.
//
//   node tools/append_posts.mjs --pack <packDir> --src <postFolder> --id <post-id> --publish-after 2026-12-29T09:30:00+09:00
//        [--min-gap 7] [--category "비즈니스·경제"] [--dry-run]
//   (--min-gap 을 생략하면 queue.json defaults.minGapHours 를 쓰고, 하한 defaults.minGapHardMinHours(기본 6h) 이상으로 맞춘다)
//
// <postFolder> must contain naver.md (same conventions as the warm-up posts) and the NV_*.png files.
// Re-running with an existing --id replaces that queue entry in place (keeps published state untouched).
import fs from "node:fs";
import path from "node:path";
import { parseNaverMd, blocksStats, findForbidden } from "./postlib.mjs";

function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1];
  const eq = process.argv.find((x) => x.startsWith("--" + name + "="));
  if (eq) return eq.slice(name.length + 3);
  return def;
}
const has = (name) => process.argv.includes("--" + name);

const packDir = arg("pack", "");
const srcDir = arg("src", "");
const id = arg("id", "");
const publishAfter = arg("publish-after", "");
const minGapRaw = arg("min-gap", "");
const categoryOverride = arg("category", "");

const problems = [];
if (!packDir) problems.push("--pack is required");
if (!srcDir) problems.push("--src is required");
if (!id) problems.push("--id is required");
if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) problems.push("--id must be [a-z0-9._-]+");
if (!Number.isFinite(Date.parse(publishAfter))) problems.push("--publish-after must be ISO date-time (e.g. 2026-12-29T09:30:00+09:00)");
if (problems.length) {
  console.error("ERROR: " + problems.join("; "));
  process.exit(1);
}

const queuePath = path.join(packDir, "queue.json");
if (!fs.existsSync(queuePath)) {
  console.error("ERROR: queue.json not found in " + packDir);
  process.exit(1);
}
const queue = JSON.parse(fs.readFileSync(queuePath, "utf8").replace(/^\uFEFF/, ""));
if (!Array.isArray(queue.posts)) queue.posts = [];
const hardFloor = Math.max(1, Math.round(Number(queue.defaults && queue.defaults.minGapHardMinHours != null ? queue.defaults.minGapHardMinHours : 6)) || 6);
const defaultGap = Number(queue.defaults && queue.defaults.minGapHours != null ? queue.defaults.minGapHours : 7);
const minGapNum = minGapRaw === "" ? defaultGap : Number(minGapRaw);
const minGap = Math.max(hardFloor, Math.min(24 * 30, Math.round(Number.isFinite(minGapNum) ? minGapNum : defaultGap)));
const mdPath = path.join(srcDir, "naver.md");
if (!fs.existsSync(mdPath)) {
  console.error("ERROR: naver.md not found in " + srcDir);
  process.exit(1);
}

const { meta, blocks } = parseNaverMd(fs.readFileSync(mdPath, "utf8"));
const stats = blocksStats(blocks);
const forbidden = findForbidden(blocks, meta.tags);
if (forbidden.length) {
  console.error("ERROR: forbidden content: " + forbidden.join("; "));
  process.exit(1);
}
if (!meta.title) {
  console.error("ERROR: title missing in front matter of " + mdPath);
  process.exit(1);
}

const missing = stats.imageFiles.filter((f) => !fs.existsSync(path.join(srcDir, f)) || fs.statSync(path.join(srcDir, f)).size < 1000);
if (missing.length) {
  console.error("ERROR: missing/empty image files in " + srcDir + ": " + missing.join(", "));
  process.exit(1);
}

const destDir = path.join(packDir, "posts", id);
const entry = {
  id: id,
  title: meta.title,
  category: categoryOverride || meta.category || "비즈니스·경제",
  tags: meta.tags,
  publishAfter: publishAfter,
  minGapHours: minGap,
  dir: "posts\\" + id,
  blocksFile: "post.json",
  images: stats.imageFiles,
  expected: { charsNoSpace: stats.charsNoSpace, quoteCount: stats.quoteCount, imageCount: stats.imageCount },
};

if (has("dry-run")) {
  console.log("DRY-RUN: would write " + destDir + " and queue entry:");
  console.log(JSON.stringify(entry, null, 2));
  process.exit(0);
}

fs.mkdirSync(destDir, { recursive: true });
for (const f of stats.imageFiles) fs.copyFileSync(path.join(srcDir, f), path.join(destDir, f));
fs.writeFileSync(path.join(destDir, "post.json"), JSON.stringify({ id, title: meta.title, category: entry.category, blocks }, null, 2) + "\n", "utf8");

const idx = queue.posts.findIndex((p) => p.id === id);
if (idx >= 0) queue.posts[idx] = entry;
else queue.posts.push(entry);
queue.posts.sort((a, b) => Date.parse(a.publishAfter) - Date.parse(b.publishAfter));
queue.generatedAt = new Date().toISOString();
fs.writeFileSync(queuePath, JSON.stringify(queue, null, 2) + "\n", "utf8");
console.log(
  "APPENDED " + id + ": titleLen=" + entry.title.length + " charsNoSpace=" + stats.charsNoSpace + " quotes=" + stats.quoteCount + " images=" + stats.imageCount + " tags=" + entry.tags.length + " minGap=" + minGap + "h publishAfter=" + publishAfter + " | queue posts=" + queue.posts.length
);
