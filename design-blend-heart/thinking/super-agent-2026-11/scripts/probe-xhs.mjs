// 探针：解析小红书分享短链，看未登录状态能拿到什么
// 用法: node probe-xhs.mjs <shortUrl>
const UA_D =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const UA_M =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const short = process.argv[2] || "https://xhslink.cn/o/5DvADpJ20Zo";

async function main() {
  const r0 = await fetch(short, { redirect: "follow", headers: { "user-agent": UA_D } });
  const final = r0.url;
  console.log("FINAL_URL:", final.slice(0, 220));
  const q = new URL(final).searchParams.get("redirectPath");
  if (!q) throw new Error("no redirectPath in final url");
  const note = decodeURIComponent(q);
  console.log("NOTE_URL:", note.slice(0, 200));

  for (const [tag, ua] of [
    ["desktop", UA_D],
    ["mobile", UA_M],
  ]) {
    const r = await fetch(note, {
      headers: { "user-agent": ua, "accept-language": "zh-CN,zh;q=0.9" },
    });
    const t = await r.text();
    console.log(`\n--- ${tag} status=${r.status} len=${t.length}`);
    const metas = t.match(/<meta[^>]+>/gi) || [];
    for (const m of metas) {
      if (/og:title|og:description|"description"|twitter:title|twitter:description/i.test(m)) {
        console.log("META:", m.slice(0, 300));
      }
    }
    const idx = t.indexOf("__INITIAL_STATE__");
    console.log("INITIAL_STATE at", idx);
    if (idx >= 0) {
      console.log(t.slice(idx, idx + 800));
    }
    const ti = t.match(/<title>([\s\S]*?)<\/title>/i);
    console.log("TITLE:", ti ? ti[1].slice(0, 200) : "(none)");
  }
}

main().catch((e) => console.log("ERR", e.message));
