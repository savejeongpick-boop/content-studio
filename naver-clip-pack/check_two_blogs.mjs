// C:\naver-publisher\check_two_blogs.mjs
// Read-only comparison for savejeong & myungli via ego-browser v2.3.1+
// Uses ONLY verified ego-browser globals: listTaskSpaces / createTaskSpace / useTaskSpace / takeOverTaskSpace / task.page("p1")

const fs = await import("node:fs/promises");

const BASE = "C:/naver-publisher";
const OUT_FILE = BASE + "/two-blogs-report.txt";
const SPACE_NAME = "naver-two-blogs-audit";
const BLOGS = ["savejeong", "myungli"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function inspectBlog(page, blogId) {
  const out = { blogId };

  // 1) Public mobile profile
  try {
    await page.goto(`https://m.blog.naver.com/${blogId}`);
    await sleep(2200);
    out.mobile = await page.evaluate(() => {
      const text = (document.body && document.body.innerText) || "";
      const todayM = text.match(/오늘\s*([\d,]+)/);
      const totalM = text.match(/전체\s*([\d,]+)/);
      const budM = text.match(/이웃\s*([\d,]+)/);
      return {
        url: location.href,
        title: document.title,
        today: todayM ? todayM[1] : null,
        total: totalM ? totalM[1] : null,
        neighbors: budM ? budM[1] : null,
        head: text.replace(/\s+/g, " ").trim().slice(0, 220),
      };
    });
  } catch (e) {
    out.mobile = { error: String(e).slice(0, 120) };
  }

  // 2) RSS latest 3 posts (fetched inside browser context)
  try {
    const rssXml = await page.evaluate(async (id) => {
      const r = await fetch(`https://rss.blog.naver.com/${id}.xml`);
      return await r.text();
    }, blogId);
    const items = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = re.exec(rssXml)) && items.length < 3) {
      const block = m[1];
      const title = ((block.match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>/) || [])[1]
        || (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").trim();
      const link = ((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "").trim();
      const pubDate = ((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "").trim();
      items.push({ title, link, pubDate });
    }
    out.latestPosts = items;
  } catch (e) {
    out.latestPosts = [];
  }

  // 3) Naver search index check for latest 3 post titles
  out.indexChecks = [];
  for (const item of out.latestPosts) {
    if (!item.title) continue;
    const logNo = ((item.link.match(/\/(\d+)(?:\?|$)/) || [])[1] || "");
    const q = encodeURIComponent(`"${item.title}"`);
    try {
      await page.goto(`https://search.naver.com/search.naver?where=blog&query=${q}`);
      await sleep(1800);
      const hit = await page.evaluate(({ id, ln }) => {
        const html = (document.body && document.body.innerHTML) || "";
        const text = (document.body && document.body.innerText) || "";
        return {
          hasBlogId: html.includes(`blog.naver.com/${id}`),
          hasLogNo: ln ? html.includes(ln) : false,
          noResult: text.includes("검색결과가 없습니다") || text.includes("일치하는 결과가 없습니다"),
        };
      }, { id: blogId, ln: logNo });
      out.indexChecks.push({ title: item.title, logNo, pubDate: item.pubDate, ...hit });
    } catch (e) {
      out.indexChecks.push({ title: item.title, logNo, error: String(e).slice(0, 80) });
    }
  }

  // 4) Admin stat/today (accessible only if logged in as that blog owner)
  try {
    await page.goto(`https://admin.blog.naver.com/${blogId}/stat/today`);
    await sleep(2500);
    out.adminStat = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      snippet: ((document.body && document.body.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 400),
    }));
  } catch (e) {
    out.adminStat = { error: String(e).slice(0, 120) };
  }

  return out;
}

await fs.mkdir(BASE, { recursive: true });
const task = await openSpace();
const page = task.page("p1");

const report = { checkedAt: new Date().toISOString(), blogs: {}, adpost: null };

for (const id of BLOGS) {
  report.blogs[id] = await inspectBlog(page, id);
}

try {
  await page.goto("https://adpost.naver.com/");
  await sleep(2000);
  report.adpost = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    snippet: ((document.body && document.body.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 320),
  }));
} catch (e) {
  report.adpost = { error: String(e).slice(0, 120) };
}

const outText = JSON.stringify(report, null, 2);
await fs.writeFile(OUT_FILE, outText, "utf8");
console.log("===TWO_BLOGS_REPORT_START===");
console.log(outText);
console.log("===TWO_BLOGS_REPORT_END===");
