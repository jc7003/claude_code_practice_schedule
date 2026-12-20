// encrypt.mjs 與 decrypt.mjs 共用：路徑、密碼、金鑰、保留天數
import fs from "node:fs";
import path from "node:path";
import { webcrypto as crypto } from "node:crypto";

export const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const dataDir = path.join(root, "data");
export const privateDir = path.join(root, "private");
export const indexPath = path.join(dataDir, "index.json");

// 同仁姓名對照表：明文已 gitignore，加密後放在 data/ 給雲端 session 用
export const staffPlain = path.join(root, ".claude/skills/staff-names/SKILL.md");
export const staffData = path.join(dataDir, "staff-names.json");

export const b64 = u8 => Buffer.from(u8).toString("base64");
export const unb64 = s => new Uint8Array(Buffer.from(s, "base64"));
export const isDay = f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f);

// 密碼：環境變數 SITE_PASSWORD 優先（雲端），否則讀 .password（本機）
export function readPassword() {
  const env = process.env.SITE_PASSWORD?.trim();
  if (env) return env;
  const f = path.join(root, ".password");
  if (!fs.existsSync(f)) throw new Error("找不到密碼：請設定環境變數 SITE_PASSWORD，或在專案根目錄建立 .password");
  const password = fs.readFileSync(f, "utf8").trim();
  if (!password) throw new Error(".password 是空的");
  return password;
}

export async function deriveKey(password, salt, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  return { iv: b64(iv), ct: b64(ct) };
}

export async function decryptText(key, { iv, ct }) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
}
