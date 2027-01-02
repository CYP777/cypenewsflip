import Reader from "./Reader";
import { CenteredLoading } from "@/components/Status";
import { needsParentToken, useParentToken } from "@/lib/embed";

// /embed/:id: ฝังใน iframe ของเว็บอื่น ต้องรอ token แรกจากเว็บแม่ก่อนเรียก API (ดู lib/embed.js)
// token ที่หมดอายุระหว่างอ่าน api.js ขอใหม่แล้วลองซ้ำเอง หน้าที่อ่านอยู่จึงไม่หาย
// เปิดตรง ๆ หรือฝังในโดเมนเดียวกันจะใช้ cookie ตามปกติ
export default function Embed() {
  return needsParentToken ? <WithParentToken /> : <Reader embed />;
}

function WithParentToken() {
  const token = useParentToken();
  if (!token) return <CenteredLoading />;
  return <Reader embed />;
}
