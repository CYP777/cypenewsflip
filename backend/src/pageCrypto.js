import { constants, createDecipheriv, createHmac, createPublicKey, publicEncrypt } from "node:crypto";
import { signGet } from "./r2.js";

// ภาพหน้าใน R2 ถูกเข้ารหัสโดย worker (รูปแบบไฟล์และที่มาของคีย์ดู worker/src/pageCrypto.js)
const pageKey = (encKey, objectKey) => createHmac("sha256", Buffer.from(encKey, "base64")).update(objectKey).digest();

export function decryptPage(encKey, objectKey, data) {
  const buf = Buffer.from(data);
  const decipher = createDecipheriv("aes-256-gcm", pageKey(encKey, objectKey), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(-16));
  return Buffer.concat([decipher.update(buf.subarray(12, -16)), decipher.final()]);
}

// ห่อคีย์ของไฟล์ด้วย public key (RSA-2048 SPKI base64url) ที่เบราว์เซอร์สร้างใหม่ทุกครั้งที่เปิดหน้าอ่าน
// คำตอบของ API จึงใช้ได้เฉพาะแท็บที่ขอ คัดลอก URL + คีย์ไปเปิดที่อื่นไม่ได้
// คืน null ถ้า public key ไม่ถูกต้อง
export function wrapPageKey(encKey, objectKey, publicKey) {
  if (typeof publicKey !== "string" || publicKey.length > 500) return null;
  let key;
  try {
    key = createPublicKey({ key: Buffer.from(publicKey, "base64url"), format: "der", type: "spki" });
  } catch {
    return null;
  }
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength !== 2048) return null;
  return publicEncrypt(
    { key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
    pageKey(encKey, objectKey)
  ).toString("base64");
}

// ที่อยู่ของภาพหน้า -> { url, key } (key = null ถ้าฉบับนั้นไม่ได้เข้ารหัส) หรือ null ถ้า public key ไม่ถูกต้อง
export async function signPage(issue, objectKey, publicKey, expiresIn) {
  const key = issue.encKey ? wrapPageKey(issue.encKey, objectKey, publicKey) : null;
  if (issue.encKey && !key) return null;
  return { url: await signGet(objectKey, expiresIn), key };
}
