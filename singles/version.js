// Run before publishing the singles pages:  node singles/version.js   (--check only reports, and fails if a page is out of date)
// Puts a version from each shared file's contents on its links (app.js?v=1a2b3c4d), so browsers never mix an old file with a new page.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const dir = path.join(__dirname, "../docs/singles"), check = process.argv.includes("--check");
const read = f => fs.readFileSync(path.join(dir, f), "utf8");
const ver = f => crypto.createHash("sha256").update(read(f).replace(/\r\n/g, "\n")).digest("hex").slice(0, 8); // same version on Windows and Linux
let stale = 0;
for (const page of fs.readdirSync(dir).filter(f => f.endsWith(".html"))) {
  const old = read(page);
  const now = old.replace(/((?:src|href)="|import\("\.\/)(app\.js|app\.css|config\.js|smash\.js|bearing\.js|flick\.js|charge\.js|splash\.js)(?:\?v=\w+)?"/g, (_, start, f) => `${start}${f}?v=${ver(f)}"`);
  if (now === old) continue;
  stale++; console.log((check ? "out of date: " : "updated: ") + page);
  if (!check) fs.writeFileSync(path.join(dir, page), now);
}
if (!stale) console.log("all pages up to date");
process.exitCode = check && stale ? 1 : 0;
