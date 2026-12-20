// 把 private/*.json（明文）加密成 data/*.json，並重寫 data/index.json
// 用法：node tools/encrypt.mjs（密碼來自環境變數 SITE_PASSWORD 或 .password）
import fs from "node:fs";
import path from "node:path";
import { webcrypto as crypto } from "node:crypto";
import { dataDir, privateDir, indexPath, staffPlain, staffData, b64, unb64, isDay,
  readPassword, deriveKey, encryptText, decryptText } from "./common.mjs";

const ITER = 600000;
const password = readPassword();

let old = {};
try { old = JSON.parse(fs.readFileSync(indexPath, "utf8")); } catch {}
const salt = old.kdf?.salt ? unb64(old.kdf.salt) : crypto.getRandomValues(new Uint8Array(16));
const iter = old.kdf?.iter || ITER;
const key = await deriveKey(password, salt, iter);

// 用舊的 check 驗證密碼沒打錯，避免同一組 salt 混用不同密碼
if (old.check) {
  try { await decryptText(key, old.check); }
  catch { throw new Error("密碼與現有 data/index.json 不符；若要換密碼，先刪除 data/index.json 再執行"); }
}

// 網站只保留最近 30 天（含今天，台北時間）；更早的日期不加密，data/ 裡的舊檔刪除。private/ 不動
const KEEP_DAYS = 30;
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
const cutoff = new Date(Date.parse(today + "T00:00:00Z") - (KEEP_DAYS - 1) * 864e5).toISOString().slice(0, 10);

const plainDays = fs.existsSync(privateDir) ? fs.readdirSync(privateDir).filter(isDay) : [];
const dataDays = fs.readdirSync(dataDir).filter(isDay);

// 線上有、private/ 卻沒有的日期會從網站消失，所以先中止（在改動 data/ 之前）
const missing = dataDays.filter(f => f.slice(0, 10) >= cutoff && !plainDays.includes(f)).map(f => f.slice(0, 10));
if (fs.existsSync(staffData) && !fs.existsSync(staffPlain)) missing.push("staff-names");
if (missing.length) {
  console.error(`private/ 缺少線上已有的資料：${missing.join(", ")}\n先執行 node tools/decrypt.mjs 還原，再重新加密。data/ 沒有變動。`);
  process.exit(1);
}

const files = plainDays.filter(f => f.slice(0, 10) >= cutoff).sort();
const removed = dataDays.filter(f => f.slice(0, 10) < cutoff);
for (const f of removed) fs.unlinkSync(path.join(dataDir, f));
for (const f of files) {
  const text = fs.readFileSync(path.join(privateDir, f), "utf8");
  JSON.parse(text); // 格式錯誤就直接中止
  fs.writeFileSync(path.join(dataDir, f), JSON.stringify({ v: 1, ...(await encryptText(key, text)) }) + "\n");
}
if (fs.existsSync(staffPlain)) {
  fs.writeFileSync(staffData, JSON.stringify({ v: 1, ...(await encryptText(key, fs.readFileSync(staffPlain, "utf8"))) }) + "\n");
}
const index = { dates: files.map(f => f.slice(0, 10)), kdf: { salt: b64(salt), iter }, check: await encryptText(key, "schedule-ok") };
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
console.log(`已加密 ${files.length} 天（保留 ${cutoff} 以後）：${index.dates.join(", ")}`);
if (removed.length) console.log(`已從網站移除超過 ${KEEP_DAYS} 天的班表：${removed.map(f => f.slice(0, 10)).join(", ")}`);
