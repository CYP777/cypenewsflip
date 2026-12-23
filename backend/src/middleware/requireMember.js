import { DEV_USER, isDevRequest } from "../auth/dev.js";
import { findSession } from "../auth/session.js";
import { bearerToken, userIdFromBearer } from "../auth/bearer.js";
import { User } from "../models/index.js";

// สมาชิกจาก Bearer token (หน้า embed) หรือ cookie session; null ถ้าไม่มีหรือถูกระงับ
async function findMember(req) {
  const token = bearerToken(req);
  if (!token) return (await findSession(req))?.userId ?? null;
  const id = await userIdFromBearer(token);
  if (!id) return null;
  const user = await User.findById(id).select("email role status").lean();
  return user?.status === "active" ? user : null;
}

// ตั้ง req.member = { id, label, role } ให้ route ถัดไปใช้ (label ใช้เป็นลายน้ำ)
export async function requireMember(req, res, next) {
  try {
    if (isDevRequest(req)) {
      req.member = { id: DEV_USER.id, label: "dev", role: DEV_USER.role };
      return next();
    }

    const user = await findMember(req);
    if (!user) return res.status(401).json({ error: "login_required" });
    const { _id, email, role } = user;
    req.member = { id: String(_id), label: email, role };
    next();
  } catch (e) {
    next(e);
  }
}

// ต้อง login และมี role ตามที่กำหนด เช่น requireRole("admin", "editor")
// token จากหน้า embed ใช้ได้แค่อ่าน ไม่รับในหน้า/API ที่ต้องมี role
export function requireRole(...roles) {
  return (req, res, next) =>
    bearerToken(req)
      ? res.status(403).json({ error: "forbidden" })
      : requireMember(req, res, (err) => {
      if (err) return next(err);
      if (!roles.includes(req.member.role)) return res.status(403).json({ error: "forbidden" });
      next();
    });
}

// หน้า/API ของ Admin: ฝ่ายผลิต (editor) ต้องอัปโหลดไฟล์ได้ด้วย
export const requireAdmin = requireRole("admin", "editor");
