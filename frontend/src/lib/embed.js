import { useEffect, useState } from "react";

// P2.1: หน้า /embed ถูกฝังใน iframe ของเว็บอื่น ส่ง cookie ข้ามโดเมนไม่ได้ (Safari บล็อก)
// จึงขอ token ที่เซิร์ฟเวอร์ของเว็บแม่เซ็นเอง (JWT HS256, ดู docs/embed.md) ผ่าน postMessage:
//   iframe -> แม่  { type: "flipbook:ready" }          เมื่อโหลดเสร็จ
//   iframe -> แม่  { type: "flipbook:token_expired" }  เมื่อ API ตอบ 401
//   iframe -> แม่  { type: "flipbook:loaded" }         เมื่อเล่ม (หรือข้อความ error/ช่องรหัสผ่าน) ขึ้นแล้ว
//   แม่ -> iframe  { type: "flipbook:token", token, shareUrl? }  shareUrl = หน้าอ่านเอกสารนี้ในเว็บแม่ ใช้กับปุ่มแชร์
// รับเฉพาะข้อความจาก origin ใน VITE_EMBED_ORIGINS (คั่นด้วย ,)
const ORIGINS = (import.meta.env.VITE_EMBED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const isFramed = window.self !== window.top;
// ถูกฝังในเว็บที่อนุญาต: ต้องรอ token จากเว็บแม่
export const needsParentToken = isFramed && ORIGINS.length > 0;
// /embed/<slug>?bg=transparent: ให้เห็นพื้นหลังของเว็บแม่รอบเล่ม อ่านครั้งเดียวตอนโหลด เพราะ URL อาจถูกเปลี่ยนเป็น slug หลัก
export const transparentEmbed = isFramed && new URLSearchParams(location.search).get("bg") === "transparent";
if (transparentEmbed) document.body.style.background = "transparent";

const REFRESH_TIMEOUT_MS = 15_000;
let token = null;
let shareUrl = null;
const listeners = new Set(); // เรียกทุกครั้งที่ได้ token ใหม่
let refreshing = null;

export const embedToken = () => token;
// ลิงก์สำหรับปุ่มแชร์ (null = เว็บแม่ไม่ได้ส่งมา)
export const embedShareUrl = () => shareUrl;

// รับเฉพาะลิงก์ในเว็บแม่เอง
const ownUrl = (url, origin) => (typeof url === "string" && URL.canParse(url) && new URL(url).origin === origin ? url : null);

// ส่งไปทุก origin ที่อนุญาต เบราว์เซอร์จะส่งถึงเฉพาะ origin ที่ตรงกับเว็บแม่จริง
function notifyParent(type) {
  for (const origin of ORIGINS) window.parent.postMessage({ type }, origin);
}

// บอกเว็บแม่ว่าพ้นช่วงโหลดแล้ว เว็บแม่ที่แสดงจอโหลดของตัวเองจะได้ซ่อน
export function notifyLoaded() {
  if (needsParentToken) notifyParent("flipbook:loaded");
}

if (needsParentToken) {
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || !ORIGINS.includes(e.origin)) return;
    const { type, token: t, shareUrl: url } = e.data ?? {};
    if (type !== "flipbook:token" || typeof t !== "string" || !t) return;
    token = t;
    shareUrl = ownUrl(url, e.origin);
    for (const fn of listeners) fn(t);
  });
}

// ขอ token ใหม่เมื่อ API ตอบ 401 คืน token ใหม่ หรือ null ถ้าเว็บแม่ไม่ตอบภายในเวลา
// request หลายตัวที่ 401 พร้อมกันรอ token เดียวกัน
export function refreshToken() {
  if (!needsParentToken) return Promise.resolve(null);
  refreshing ??= new Promise((resolve) => {
    const done = (t) => {
      listeners.delete(done);
      clearTimeout(timer);
      refreshing = null;
      resolve(t);
    };
    const timer = setTimeout(() => done(null), REFRESH_TIMEOUT_MS);
    listeners.add(done);
    notifyParent("flipbook:token_expired");
  });
  return refreshing;
}

// รอ token แรกจากเว็บแม่ (null ระหว่างรอ)
export function useParentToken() {
  const [first, setFirst] = useState(token);

  useEffect(() => {
    if (token) return;
    const onToken = (t) => {
      listeners.delete(onToken);
      setFirst(t);
    };
    listeners.add(onToken);
    notifyParent("flipbook:ready");
    return () => listeners.delete(onToken);
  }, []);

  return first;
}
