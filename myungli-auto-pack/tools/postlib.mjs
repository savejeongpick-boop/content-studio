// postlib.mjs - myungli auto publisher pack
// Parses a warm-up style naver.md (front-matter + block markers) into
// structured blocks that publish_myungli.mjs can paste into SmartEditor ONE.
//
// naver.md conventions
//   ---
//   title: "..."
//   category: 비즈니스·경제
//   tags: tag1,tag2,...
//   ---
//   (optional "## 제목 3안" section until the next --- line is ignored)
//   ▶ [사진 1] NV_01.png — description      -> image block
//   [인용구] quote text                      -> quote block
//   other non-blank lines (paragraph)        -> paragraph block
//   blank line                               -> paragraph boundary
//
// Pure ESM, no dependencies. Node 18+.

export function unquoteYaml(raw) {
  let s = String(raw == null ? "" : raw).trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  } else if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    s = s.slice(1, -1).replace(/''/g, "'");
  }
  return s.trim();
}

export function parseNaverMd(text) {
  let t = String(text == null ? "" : text);
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  t = t.replace(/\r\n?/g, "\n");
  const lines = t.split("\n");

  // 1. front matter
  const meta = { title: "", category: "", tags: [] };
  let i = 0;
  if (lines[0] && lines[0].trim() === "---") {
    i = 1;
    while (i < lines.length && lines[i].trim() !== "---") {
      const ln = lines[i];
      const m = ln.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
      if (m) {
        const key = m[1].toLowerCase();
        const val = m[2];
        if (key === "title") meta.title = unquoteYaml(val);
        else if (key === "category") meta.category = unquoteYaml(val);
        else if (key === "tags") {
          meta.tags = val
            .split(",")
            .map((x) => unquoteYaml(x).replace(/^#/, "").trim())
            .filter(Boolean);
        }
      }
      i += 1;
    }
    if (i < lines.length && lines[i].trim() === "---") i += 1;
  }

  // 2. skip the "## 제목 3안" helper section up to the next --- separator
  let bodyStart = i;
  for (let j = i; j < lines.length; j += 1) {
    if (/^##\s*제목/.test(lines[j].trim())) {
      let k = j + 1;
      while (k < lines.length && lines[k].trim() !== "---") k += 1;
      if (k < lines.length) {
        bodyStart = k + 1;
        break;
      }
    }
  }

  // 3. blocks
  const blocks = [];
  let buf = [];
  const flush = () => {
    if (buf.length) {
      blocks.push({ type: "paragraph", text: buf.join("\n") });
      buf = [];
    }
  };
  for (let j = bodyStart; j < lines.length; j += 1) {
    const raw = lines[j];
    const trim = raw.trim();
    if (trim === "") {
      flush();
      continue;
    }
    if (trim === "---") {
      // stray horizontal separator between header sections: treat as boundary only
      flush();
      continue;
    }
    const img = trim.match(/^▶?\s*\[?\s*사진\s*([0-9]+)\s*\]?\s*(.*)$/);
    if (img) {
      flush();
      const fm = trim.match(/(NV_[0-9A-Za-z_\-]+\.(?:png|jpe?g|webp))/i);
      const file = fm ? fm[1] : "NV_" + String(img[1]).padStart(2, "0") + ".png";
      blocks.push({ type: "image", file: file });
      continue;
    }
    const q = trim.match(/^\[\s*인용구\s*\]\s*(.*)$/);
    if (q) {
      flush();
      let quote = q[1].trim();
      if (quote === "") {
        const parts = [];
        while (j + 1 < lines.length && lines[j + 1].trim() !== "") {
          j += 1;
          parts.push(lines[j].trim());
        }
        quote = parts.join(" ");
      }
      if (quote !== "") blocks.push({ type: "quote", text: quote });
      continue;
    }
    buf.push(raw.trimEnd());
  }
  flush();

  return { meta: meta, blocks: blocks };
}

export function blocksStats(blocks) {
  let charsNoSpace = 0;
  let charsWithSpace = 0;
  let quotes = 0;
  let images = 0;
  const imageFiles = [];
  for (const b of blocks) {
    if (b.type === "image") {
      images += 1;
      imageFiles.push(b.file);
    } else if (b.type === "quote") {
      quotes += 1;
      charsWithSpace += b.text.length;
      charsNoSpace += b.text.replace(/\s/g, "").length;
    } else {
      charsWithSpace += b.text.length;
      charsNoSpace += b.text.replace(/\s/g, "").length;
    }
  }
  return {
    charsNoSpace: charsNoSpace,
    charsWithSpace: charsWithSpace,
    quoteCount: quotes,
    imageCount: images,
    imageFiles: imageFiles,
  };
}

export function findForbidden(blocks, tags) {
  const problems = [];
  const allText = blocks
    .map((b) => (b.type === "image" ? b.file : b.text))
    .join("\n");
  if (/내돈내산/.test(allText)) problems.push("body contains 내돈내산");
  if ((tags || []).some((t) => /내돈내산/.test(t))) problems.push("tags contain 내돈내산");
  return problems;
}
