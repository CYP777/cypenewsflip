import Reader from "./Reader";
import { needsParentToken, useParentToken } from "@/lib/embed";

// /embed/:id: ฝังใน iframe ของเว็บอื่น ต้องรอ token จากเว็บแม่ก่อนเรียก API (ดู lib/embed.js)
// เปิดตรง ๆ หรือฝังในโดเมนเดียวกันจะใช้ cookie ตามปกติ
export default function Embed() {
  return needsParentToken ? <WithParentToken /> : <Reader embed />;
}

function WithParentToken() {
  const token = useParentToken();
  if (!token) return <p className="p-6 text-center text-muted-foreground">กำลังเชื่อมต่อ…</p>;
  // token ใหม่ (หลังหมดอายุ) โหลดเอกสารใหม่
  return <Reader embed key={token} />;
}
