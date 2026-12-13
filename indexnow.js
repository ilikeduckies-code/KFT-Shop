// Tells Bing (and so ChatGPT/Copilot search) which pages changed. Reads changed docs/ paths on stdin, one per line.
const { INDEXNOW_KEY } = require("./build.js");
const urls = require("fs").readFileSync(0, "utf8").split("\n").filter(p => /^docs\/(.*\/)?index\.html$/.test(p))
  .map(p => "https://shop.kungfuteacalgary.ca/" + p.replace(/^docs\//, "").replace(/index\.html$/, ""));
if (!urls.length) { console.log("IndexNow: nothing to send"); process.exit(0); }
fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: "shop.kungfuteacalgary.ca", key: INDEXNOW_KEY, keyLocation: `https://shop.kungfuteacalgary.ca/${INDEXNOW_KEY}.txt`, urlList: urls }) })
  .then(r => { console.log(`IndexNow: ${urls.length} URLs, HTTP ${r.status}`); if (r.status >= 400) process.exit(1); });
