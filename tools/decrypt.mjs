// 把 data/ 的加密檔還原成明文：每日班表 → private/，姓名對照表 → staff-names skill
// 用法：node tools/decrypt.mjs [--force <YYYY-MM-DD|staff-names>…]
// 只補缺少的檔案；內容不同的只列出，不覆蓋，除非用 --force 指定。
import fs from "node:fs";
import path from "node:path";
import { dataDir, privateDir, indexPath, staffPlain, staffData, unb64, isDay,
  readPassword, deriveKey, decryptText } from "./common.mjs";

const args = process.argv.slice(2);
if (args.length && (args[0] !== "--force" || args.length < 2)) {
  console.error("用法：node tools/decrypt.mjs [--force <YYYY-MM-DD|staff-names>…]");
  process.exit(2);
}
const force = new Set(args.slice(1));

const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
const key = await deriveKey(readPassword(), unb64(index.kdf.salt), index.kdf.iter);
try { await decryptText(key, index.check); }
catch { console.error("密碼與 data/index.json 不符，沒有還原任何檔案"); process.exit(1); }

const items = fs.readdirSync(dataDir).filter(isDay).sort()
  .map(f => ({ id: f.slice(0, 10), src: path.join(dataDir, f), dest: path.join(privateDir, f) }));
if (fs.existsSync(staffData)) items.push({ id: "staff-names", src: staffData, dest: staffPlain });

const unknown = [...force].filter(id => !items.some(i => i.id === id));
if (unknown.length) { console.error(`data/ 沒有：${unknown.join(", ")}`); process.exit(2); }

const restored = [], replaced = [], differ = [];
let same = 0;
for (const { id, src, dest } of items) {
  const text = await decryptText(key, JSON.parse(fs.readFileSync(src, "utf8")));
  const exists = fs.existsSync(dest);
  if (exists && fs.readFileSync(dest, "utf8") === text) { same++; continue; }
  if (exists && !force.has(id)) { differ.push(id); continue; }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
  (exists ? replaced : restored).push(id);
}
console.log(`相同 ${same}；還原 ${restored.length}${restored.length ? "：" + restored.join(", ") : ""}`);
if (replaced.length) console.log(`已用線上版本覆蓋：${replaced.join(", ")}`);
if (differ.length) console.log(`內容不同，未覆蓋：${differ.join(", ")}（要改用線上版本：--force <日期>）`);
