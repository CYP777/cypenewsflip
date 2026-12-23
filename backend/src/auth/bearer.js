import crypto from "node:crypto";
import { client, getOidcConfig } from "./oidc.js";
import { upsertOAuthUser } from "./user.js";

// หน้า /embed ในเว็บอื่นส่ง cookie มาไม่ได้ (Safari บล็อก cookie ข้ามโดเมน) เว็บแม่จึงส่ง
// access token ของ OAuth องค์กรเข้ามาทาง postMessage และหน้าเราส่งต่อเป็น Authorization: Bearer
// ตรวจกับ userinfo ของ IdP แล้ว cache สั้น ๆ ไม่ให้ถาม IdP ทุก request
// (token ที่ถูกเพิกถอนจึงใช้ต่อได้อีกไม่เกิน CACHE_TTL_MS)
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map(); // sha256(token) -> { userId, expiresAt }

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of cache) if (v.expiresAt <= now) cache.delete(k);
}, CACHE_TTL_MS).unref();

export function bearerToken(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "");
  return m?.[1] ?? null;
}

// คืน id ของสมาชิกที่ token นี้เป็นของ หรือ null ถ้า IdP ไม่รับ token
export async function userIdFromBearer(token) {
  const key = crypto.createHash("sha256").update(token).digest("hex");
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.userId;

  let claims;
  try {
    claims = await client.fetchUserInfo(await getOidcConfig(), token, client.skipSubjectCheck);
  } catch (e) {
    // IdP ตอบว่า token ใช้ไม่ได้/หมดอายุ; ปัญหาอื่น (IdP ล่ม ฯลฯ) ให้เป็น 500
    if (e instanceof client.WWWAuthenticateChallengeError || e instanceof client.ResponseBodyError) return null;
    throw e;
  }
  if (!claims?.sub || !claims.email) return null;

  const user = await upsertOAuthUser(claims);
  cache.set(key, { userId: user._id, expiresAt: Date.now() + CACHE_TTL_MS });
  return user._id;
}
