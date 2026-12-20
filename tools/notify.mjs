// 班表上線後，推播「班表已更新」給所有開啟通知的裝置（Firebase Cloud Messaging）
// 用法：node tools/notify.mjs 2026-12-01 2026-12-02 …
// 憑證：環境變數 FIREBASE_SA_B64（金鑰 JSON 的 base64，雲端用），否則讀專案根目錄的 .firebase-sa.json（已 gitignore）。
// 只用 Node 內建模組。
// 通知內容只有日期，不含任何姓名。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SITE = "https://jc7003.github.io/claude_code_practice_schedule/";

const dates = process.argv.slice(2).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
if (!dates.length) { console.error("用法：node tools/notify.mjs YYYY-MM-DD …"); process.exit(2); }

const saPath = path.join(root, ".firebase-sa.json");
const saB64 = process.env.FIREBASE_SA_B64?.trim();
if (!saB64 && !fs.existsSync(saPath)) { console.error("找不到 Firebase 服務帳戶金鑰（FIREBASE_SA_B64 或 .firebase-sa.json）"); process.exit(2); }
let sa;
try { sa = JSON.parse(saB64 ? Buffer.from(saB64, "base64").toString("utf8") : fs.readFileSync(saPath, "utf8")); }
catch { console.error("Firebase 服務帳戶金鑰格式錯誤，無法解析"); process.exit(2); }
const project = sa.project_id;

const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const body = dates.length <= 3
  ? `新增 ${dates.map(md).join("、")} 的班表`
  : `新增 ${md(dates[0])}～${md(dates.at(-1))} 共 ${dates.length} 天的班表`;

// 服務帳戶 → OAuth access token（JWT RS256）
const b64u = b => Buffer.from(b).toString("base64url");
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({
    iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore"
  }));
  const sig = crypto.createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`取得 access token 失敗：${j.error_description || j.error || r.status}`);
  return j.access_token;
}

const token = await accessToken();
const auth = { authorization: `Bearer ${token}` };
const FS = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;

// 列出所有裝置 token（文件 id 就是 token）
const docs = [];
let pageToken = "";
do {
  const u = new URL(`${FS}/pushTokens`);
  u.searchParams.set("pageSize", "300");
  u.searchParams.set("mask.fieldPaths", "createdAt");
  if (pageToken) u.searchParams.set("pageToken", pageToken);
  const r = await fetch(u, { headers: auth });
  const j = await r.json();
  if (!r.ok) throw new Error(`讀取 pushTokens 失敗：${j.error?.message || r.status}`);
  docs.push(...(j.documents || []).map(d => d.name));
  pageToken = j.nextPageToken || "";
} while (pageToken);

let ok = 0, fail = 0, removed = 0;
for (const name of docs) {
  const t = decodeURIComponent(name.split("/").pop());
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
    method: "POST", headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ message: { token: t,
      data: { title: "班表已更新", body, url: SITE },
      webpush: { headers: { Urgency: "high", TTL: "86400" } } } })
  });
  if (r.ok) { ok++; continue; }
  const j = await r.json().catch(() => ({}));
  const code = (j.error?.details || []).map(x => x.errorCode).find(Boolean) || j.error?.status;
  if (r.status === 404 || code === "UNREGISTERED" || code === "INVALID_ARGUMENT") {
    await fetch(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE", headers: auth });
    removed++;
  } else {
    fail++;
    console.error(`送出失敗（${r.status} ${code || ""}）`);
  }
}
console.log(`通知「${body}」：${docs.length} 台裝置，成功 ${ok}，失敗 ${fail}，清除失效 ${removed}`);
