import { DEV_USER, isDevRequest } from "../auth/dev.js";
import { findSession } from "../auth/session.js";

// ตั้ง req.member = { id, label, role } ให้ route ถัดไปใช้ (label ใช้เป็นลายน้ำ)
export async function requireMember(req, res, next) {
  try {
    if (isDevRequest(req)) {
      req.member = { id: DEV_USER.id, label: "dev", role: DEV_USER.role };
      return next();
    }

    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: "login_required" });
    const { _id, email, role } = session.userId;
    req.member = { id: String(_id), label: email, role };
    next();
  } catch (e) {
    next(e);
  }
}

// ต้อง login และมี role ตามที่กำหนด เช่น requireRole("admin", "editor")
export function requireRole(...roles) {
  return (req, res, next) =>
    requireMember(req, res, (err) => {
      if (err) return next(err);
      if (!roles.includes(req.member.role)) return res.status(403).json({ error: "forbidden" });
      next();
    });
}

// หน้า/API ของ Admin: ฝ่ายผลิต (editor) ต้องอัปโหลดไฟล์ได้ด้วย
export const requireAdmin = requireRole("admin", "editor");
