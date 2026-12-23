import { DEV_USER, isDevRequest } from "../auth/dev.js";
import { findSession } from "../auth/session.js";
import { bearerToken, verifyEmbedToken } from "../auth/bearer.js";

// ตั้ง req.member = { id, label, role, doc?, wm? } ให้ route ถัดไปใช้ (label ใช้เป็นลายน้ำ)
// ผู้อ่านจากหน้า embed ส่ง token ที่เว็บแม่เซ็น (Bearer) อ่านได้เฉพาะเอกสาร doc
// Admin/ผู้ผลิตเนื้อหา login ผ่าน OAuth องค์กร (cookie session)
export async function requireMember(req, res, next) {
  try {
    // token ของหน้า embed ก่อน dev token: ตอน dev หน้าเว็บส่งทั้งคู่ ต้องทดสอบสิทธิ์ตาม token ได้
    const token = bearerToken(req);
    if (token) {
      const t = verifyEmbedToken(token);
      if (!t) return res.status(401).json({ error: "login_required" });
      req.member = { id: `embed:${t.sub}`, label: t.name ?? t.sub, role: "reader", doc: t.doc, wm: t.wm };
      return next();
    }

    if (isDevRequest(req)) {
      req.member = { id: DEV_USER.id, label: "dev", role: DEV_USER.role };
      return next();
    }

    const user = (await findSession(req))?.userId;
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
