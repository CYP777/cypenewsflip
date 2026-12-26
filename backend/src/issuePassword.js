import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// รหัสผ่านของเอกสาร (การมองเห็นแบบ "เข้ารหัส") เป็นชั้นเพิ่มจาก token ของเว็บแม่/login
// เก็บเป็น "<salt>.<scrypt>.<สำเนาเข้ารหัส>" (base64url) ไม่มี = สาธารณะ
// ตรวจรหัสด้วย scrypt ส่วนสำเนา (AES-256-GCM) ไว้ให้ Admin เปิดดู/คัดลอกไปส่งให้ผู้อ่าน
// คีย์ของสำเนามาจาก EMBED_TOKEN_SECRET ข้อมูลในฐานข้อมูลอย่างเดียวจึงถอดไม่ได้ (เปลี่ยน secret = ดูรหัสเดิมไม่ได้ แต่ยังใช้อ่านได้)
const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 32;
const GRANT_TTL_S = 12 * 60 * 60;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 100;

export const validPassword = (v) => typeof v === "string" && v.length >= PASSWORD_MIN && v.length <= PASSWORD_MAX;
export const accessOf = (doc) => (doc?.passwordHash ? "restrict_password" : "open");

const copyKey = () => {
  const secret = process.env.EMBED_TOKEN_SECRET;
  return secret ? Buffer.from(hkdfSync("sha256", secret, "", "issue-password", 32)) : null;
};

function sealPassword(password) {
  const key = copyKey();
  if (!key) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([iv, cipher.update(password, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

// รหัสผ่านตัวจริงสำหรับแสดงในหน้า Admin เท่านั้น, null = ไม่มีรหัสหรือถอดไม่ได้
export function readPassword(stored) {
  const sealed = stored?.split(".")[2];
  const key = copyKey();
  if (!sealed || !key) return null;
  try {
    const buf = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(buf.subarray(-16));
    return Buffer.concat([decipher.update(buf.subarray(12, -16)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH);
  return `${salt.toString("base64url")}.${hash.toString("base64url")}.${sealPassword(password)}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(".").map((s) => Buffer.from(s, "base64url"));
  return timingSafeEqual(await scryptAsync(password, salt, KEY_LENGTH), hash);
}

// ใบผ่านหลังใส่รหัสถูก: ใช้ได้เฉพาะผู้อ่านและเอกสารนั้น
// เซ็นด้วย hash ของรหัสผ่าน เปลี่ยนรหัสเมื่อไหร่ใบเก่าจึงใช้ไม่ได้ทันที
const sign = (issue, memberId, exp) =>
  createHmac("sha256", issue.passwordHash).update(JSON.stringify([String(issue._id), memberId, exp])).digest();

const nowS = () => Math.floor(Date.now() / 1000);

export function createGrant(issue, memberId, now = nowS()) {
  const exp = now + GRANT_TTL_S;
  return `${exp}.${sign(issue, memberId, exp).toString("base64url")}`;
}

// เอกสารสาธารณะผ่านเสมอ
export function hasAccess(issue, memberId, grant, now = nowS()) {
  if (!issue.passwordHash) return true;
  const [, expText, mac] = /^(\d{1,12})\.([\w-]{43})$/.exec(grant ?? "") ?? [];
  const exp = Number(expText);
  return Boolean(mac) && exp > now && timingSafeEqual(Buffer.from(mac, "base64url"), sign(issue, memberId, exp));
}
