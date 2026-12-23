import { activeSubscription, STAFF_ROLES } from "../membership.js";
import { requireMember } from "./requireMember.js";

// ฝั่งอ่าน: ต้อง login และมีแพ็กเกจที่ยังไม่หมดอายุ (admin/editor อ่านได้เสมอ)
export function requireSubscriber(req, res, next) {
  requireMember(req, res, async (err) => {
    if (err) return next(err);
    try {
      if (STAFF_ROLES.has(req.member.role)) return next();
      if (!(await activeSubscription(req.member.id)))
        return res.status(403).json({ error: "subscription_required" });
      next();
    } catch (e) {
      next(e);
    }
  });
}
