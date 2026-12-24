import { Router } from "express";
import mongoose from "mongoose";
import { AuditLog, User } from "../models/index.js";
import { signGet } from "../r2.js";

// ใช้ต่อจาก routes/admin.js (ผ่าน requireAdmin + กัน CSRF แล้ว)
const router = Router();
const ROLES = new Set(User.schema.path("role").enumValues);
const STATUSES = ["active", "suspended"]; // บัญชี deleted ไม่แสดงและแก้จากหน้านี้ไม่ได้
const FIELDS = "email userName firstName lastName avatarKey role status createdAt";
const SEARCH_MAX = 100;

// requireAdmin รับ editor ด้วย แต่การจัดการสมาชิกเป็นของ admin เท่านั้น ไม่งั้น editor เลื่อนตัวเองเป็น admin ได้
router.use((req, res, next) => {
  if (req.member.role !== "admin") return res.status(403).json({ error: "forbidden" });
  next();
});

const toMember = async (u, req) => ({
  id: u._id,
  email: u.email,
  userName: u.userName ?? null,
  firstName: u.firstName ?? null,
  lastName: u.lastName ?? null,
  role: u.role ?? null, // null = รอกำหนดบทบาท
  status: u.status,
  createdAt: u.createdAt,
  avatarUrl: u.avatarKey ? await signGet(u.avatarKey, 3600) : null,
  isSelf: String(u._id) === req.member.id,
});

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ทุกคำที่พิมพ์ต้องเจอในชื่อ นามสกุล ชื่อผู้ใช้ หรืออีเมล ("ชื่อ นามสกุล" จึงค้นได้)
const searchFilter = (q) => {
  const words = q.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return {};
  return {
    $and: words.map((w) => {
      const match = { $regex: escapeRegex(w), $options: "i" };
      return { $or: ["firstName", "lastName", "userName", "email"].map((f) => ({ [f]: match })) };
    }),
  };
};

// GET /api/admin/members?page=1&limit=10&status=active&role=editor&q=คำค้น  (role=none = รอกำหนดบทบาท)
// -> { items, total, counts: { active, suspended }, page, limit } counts ใช้ตัวกรอง role/q เดียวกัน แต่ไม่สน status
router.get("/", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const { status, role, q = "" } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: "invalid_status" });
    if (role !== undefined && role !== "none" && !ROLES.has(role)) return res.status(400).json({ error: "invalid_role" });
    if (typeof q !== "string" || q.length > SEARCH_MAX) return res.status(400).json({ error: "invalid_query" });

    const base = { ...(role && { role: role === "none" ? null : role }), ...searchFilter(q) };
    const [list, active, suspended] = await Promise.all([
      User.find({ ...base, status: status ?? { $in: STATUSES } }, FIELDS)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ...STATUSES.map((s) => User.countDocuments({ ...base, status: s })),
    ]);
    const counts = { active, suspended };
    res.json({
      items: await Promise.all(list.map((u) => toMember(u, req))),
      total: status ? counts[status] : active + suspended,
      counts,
      page,
      limit,
    });
  } catch (e) {
    next(e);
  }
});

// PATCH /api/admin/members/:id  { role?, status?: "active" | "suspended" }
// มีผลทันที: ทุกคำขออ่าน role/status ล่าสุดจากฐานข้อมูล (auth/session.js)
router.patch("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });
    // กันผู้ดูแลล็อกตัวเองออกจากระบบ
    if (id.toLowerCase() === req.member.id) return res.status(403).json({ error: "cannot_edit_self" });

    const { role, status } = req.body ?? {};
    const set = {};
    if (role !== undefined) {
      if (!ROLES.has(role)) return res.status(400).json({ error: "invalid_role" });
      set.role = role;
    }
    if (status !== undefined) {
      if (!STATUSES.includes(status)) return res.status(400).json({ error: "invalid_status" });
      set.status = status;
    }
    if (!Object.keys(set).length) return res.status(400).json({ error: "nothing_to_update" });

    const before = await User.findOneAndUpdate(
      { _id: id, status: { $in: STATUSES } },
      { $set: set },
      { returnDocument: "before", projection: FIELDS }
    ).lean();
    if (!before) return res.status(404).json({ error: "not_found" });

    await AuditLog.create({
      actor: { type: "user", id: req.member.id },
      action: "member.updated",
      targetType: "user",
      targetId: id,
      before: Object.fromEntries(Object.keys(set).map((k) => [k, before[k] ?? null])),
      after: set,
    });
    res.json(await toMember({ ...before, ...set }, req));
  } catch (e) {
    next(e);
  }
});

export default router;
