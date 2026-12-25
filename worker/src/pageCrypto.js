import { createCipheriv, createHmac, randomBytes } from "node:crypto";

// เข้ารหัสภาพหน้าก่อนอัปขึ้น R2 (AES-256-GCM) ไฟล์ = iv (12 ไบต์) + ข้อมูล + tag (16 ไบต์)
// แต่ละไฟล์ใช้คีย์ของตัวเอง สร้างจากคีย์ของเวอร์ชัน (issues.encKey) กับ key ของไฟล์ใน R2
// ได้คีย์ของหน้าหนึ่งไปจึงเปิดหน้าอื่นไม่ได้
// ฝั่งถอดรหัสอยู่ที่ backend/src/pageCrypto.js รูปแบบต้องตรงกัน (ทดสอบด้วย npm run test:page-crypto ใน backend)
export const newEncKey = () => randomBytes(32).toString("base64");

export function encryptPage(encKey, objectKey, data) {
  const key = createHmac("sha256", Buffer.from(encKey, "base64")).update(objectKey).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}
