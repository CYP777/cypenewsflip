import { findSession } from "../auth/session.js";

// ตั้ง req.member = { id, label } ให้ route ถัดไปใช้ (label ใช้เป็นลายน้ำ)
export async function requireMember(req, res, next) {
  try {
    // ทางลัดสำหรับ dev ก่อนได้ OAuth ขององค์กร ใช้ไม่ได้บน production
    const devToken = process.env.NODE_ENV !== "production" && process.env.DEV_ACCESS_TOKEN;
    if (devToken && req.get("x-dev-token") === devToken) {
      req.member = { id: "dev", label: "dev" };
      return next();
    }

    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: "login_required" });
    req.member = { id: String(session.userId._id), label: session.userId.email };
    next();
  } catch (e) {
    next(e);
  }
}
