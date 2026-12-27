import crypto from "node:crypto";

// token ของหน้า /embed ที่เว็บแม่ (เว็บที่ฝัง iframe) เซ็นเอง: เว็บแม่ตัดสินว่าใครอ่านได้ ระบบเราแค่ตรวจลายเซ็น
// เป็น JWT แบบ HS256 เซ็นด้วย EMBED_TOKEN_SECRET (ตกลงกันกับเว็บแม่) claims:
//   doc  (ต้องมี) slug ของเอกสารที่อ่านได้ เช่น 2026-12-17 หรือ magazine-0001
//   exp  (ต้องมี) วินาที unix ห้ามเกิน MAX_TTL_S จากตอนนี้
//   sub  (ต้องมี) รหัสผู้อ่านในเว็บแม่ ใช้นับ rate limit
//   name (ไม่บังคับ) ข้อความลายน้ำบนหน้า แทน sub
//   wm   (ไม่บังคับ) ลายน้ำ: "hidden" (ค่าเริ่ม มองไม่เห็นตอนอ่าน แต่ดึงกลับจากภาพแคปได้) | "visible" | "none"
// หน้า embed ขอ token ใหม่จากเว็บแม่ผ่าน postMessage เมื่อหมดอายุ (frontend/src/lib/embed.js)
const MAX_TTL_S = 24 * 60 * 60;
const CLOCK_SKEW_S = 60;
export const WATERMARK_MODES = new Set(["hidden", "visible", "none"]);
const b64 = (buf) => Buffer.from(buf).toString("base64url");

export function bearerToken(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "");
  return m?.[1] ?? null;
}

const secret = () => {
  const s = process.env.EMBED_TOKEN_SECRET;
  if (!s || s.length < 32) throw new Error("EMBED_TOKEN_SECRET must be at least 32 characters");
  return s;
};

const parse = (part) => {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
};

// คืน claims ถ้าลายเซ็นถูกต้องและยังไม่หมดอายุ ไม่อย่างนั้น null
function verifyClaims(token, now) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;

  // รับเฉพาะ HS256 กัน alg=none และการสลับอัลกอริทึม
  const header = parse(h);
  if (header?.alg !== "HS256") return null;

  const expected = crypto.createHmac("sha256", secret()).update(`${h}.${p}`).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  const c = parse(p);
  if (!c || typeof c !== "object") return null;
  if (!Number.isInteger(c.exp) || c.exp + CLOCK_SKEW_S <= now || c.exp > now + MAX_TTL_S + CLOCK_SKEW_S) return null;
  return c;
}

const nowS = () => Math.floor(Date.now() / 1000);

// token ที่เซิร์ฟเวอร์ของเว็บแม่ใช้ขอรายการเอกสาร (scope: "catalog") อ่านหน้าเอกสารไม่ได้ เพราะไม่มี sub/doc
// ผู้อ่านไม่มี token นี้ และ token ของผู้อ่านใช้แทนไม่ได้
export const verifyCatalogToken = (token, now = nowS()) => verifyClaims(token, now)?.scope === "catalog";

// คืน { sub, name, doc, wm } ถ้า token ของผู้อ่านใช้ได้ ไม่อย่างนั้น null
export function verifyEmbedToken(token, now = nowS()) {
  const c = verifyClaims(token, now);
  if (!c || c.scope !== undefined) return null;
  if (typeof c.sub !== "string" || !c.sub || c.sub.length > 200) return null;
  if (typeof c.doc !== "string" || !c.doc || c.doc.length > 100) return null;
  const name = typeof c.name === "string" && c.name.trim() ? c.name.trim().slice(0, 100) : null;
  if (c.wm !== undefined && !WATERMARK_MODES.has(c.wm)) return null;
  return { sub: c.sub, name, doc: c.doc, wm: c.wm ?? "hidden" };
}

// สำหรับทดสอบ/ตัวอย่างฝั่งเว็บแม่
export function signEmbedToken(claims) {
  const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64(JSON.stringify(claims));
  return `${h}.${p}.${b64(crypto.createHmac("sha256", secret()).update(`${h}.${p}`).digest())}`;
}
