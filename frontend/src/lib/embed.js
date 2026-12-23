import { useEffect, useState } from "react";

// P2.1: หน้า /embed ถูกฝังใน iframe ของเว็บอื่น ส่ง cookie ข้ามโดเมนไม่ได้ (Safari บล็อก)
// จึงขอ token ที่เซิร์ฟเวอร์ของเว็บแม่เซ็นเอง (JWT HS256, ดู backend/src/auth/bearer.js) ผ่าน postMessage:
//   iframe -> แม่  { type: "flipbook:ready" }          เมื่อโหลดเสร็จ
//   iframe -> แม่  { type: "flipbook:token_expired" }  เมื่อ API ตอบ 401
//   แม่ -> iframe  { type: "flipbook:token", token }
// รับเฉพาะข้อความจาก origin ใน VITE_EMBED_ORIGINS (คั่นด้วย ,)
const ORIGINS = (import.meta.env.VITE_EMBED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const isFramed = window.self !== window.top;
// ถูกฝังในเว็บที่อนุญาต: ต้องรอ token จากเว็บแม่
export const needsParentToken = isFramed && ORIGINS.length > 0;

let token = null;
export const embedToken = () => token;

// ส่งไปทุก origin ที่อนุญาต เบราว์เซอร์จะส่งถึงเฉพาะ origin ที่ตรงกับเว็บแม่จริง
export function notifyParent(type) {
  if (!needsParentToken) return;
  for (const origin of ORIGINS) window.parent.postMessage({ type }, origin);
}

// คืน token ล่าสุดจากเว็บแม่ (null ระหว่างรอ)
export function useParentToken() {
  const [current, setCurrent] = useState(token);

  useEffect(() => {
    const onMessage = (e) => {
      if (e.source !== window.parent || !ORIGINS.includes(e.origin)) return;
      const { type, token: t } = e.data ?? {};
      if (type !== "flipbook:token" || typeof t !== "string" || !t) return;
      token = t;
      setCurrent(t);
    };
    window.addEventListener("message", onMessage);
    notifyParent("flipbook:ready");
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return current;
}
