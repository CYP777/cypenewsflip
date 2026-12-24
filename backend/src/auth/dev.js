import { createHash, timingSafeEqual } from "node:crypto";

// ทางลัดสำหรับ dev ก่อนได้ OAuth ขององค์กร: ส่ง header x-dev-token = DEV_ACCESS_TOKEN
// ใช้ไม่ได้บน production และถือว่าเป็น admin เพื่อทดสอบหน้า Admin ได้
export const DEV_USER = Object.freeze({
  id: "dev",
  email: "dev@localhost",
  userName: "dev",
  firstName: "Dev",
  lastName: "",
  role: "admin",
});

const digest = (v) => createHash("sha256").update(v).digest();

export function isDevRequest(req) {
  const devToken = process.env.NODE_ENV !== "production" && process.env.DEV_ACCESS_TOKEN;
  const sent = req.get("x-dev-token");
  if (!devToken || !sent) return false;
  return timingSafeEqual(digest(sent), digest(devToken));
}
