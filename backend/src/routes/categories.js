import { randomInt } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { AuditLog, Category, Issue, Upload } from "../models/index.js";

// ใช้ต่อจาก routes/admin.js (ผ่าน requireAdmin + กัน CSRF แล้ว) หมวดหมู่ใช้ร่วมกันทุกคน
const router = Router();
const NAME_MAX = 100;
const CODE = /^[a-z]{2,20}$/; // ตัวอักษรอย่างเดียว ให้ตรงกับรูปแบบ URL ใน routes/issue.js (ISSUE_CODE)
// หมวดหมู่ของระบบ ลบไม่ได้ (ตรงกับ CATEGORY_CODES ใน worker/src/index.js)
const BUILT_IN = [
  { name: "หนังสือพิมพ์รายวัน", code: "newspaper" },
  { name: "นิตยสาร", code: "magazine" },
  { name: "ฉบับพิเศษ", code: "special" },
];
const RESERVED_CODES = new Set([...BUILT_IN.map((c) => c.code), "doc"]); // doc = เอกสารที่ไม่มีหมวดหมู่
// รหัสที่ระบบตั้งให้เมื่อไม่ได้กรอก: พยัญชนะล้วน จึงไม่บังเอิญเป็นคำ
const CODE_LETTERS = "bcdfghjkmnpqrstvwxz";
const randomCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
// ชนกับรหัสที่มีอยู่แล้ว (โอกาสน้อยมาก) สุ่มใหม่
const createWithRandomCode = async (doc, attempts = 5) => {
  try {
    return await Category.create({ ...doc, code: randomCode() });
  } catch (e) {
    if (e.code === 11000 && e.keyPattern?.code && attempts > 1) return createWithRandomCode(doc, attempts - 1);
    throw e;
  }
};

const audit = (req, action, id, before, after) =>
  AuditLog.create({ actor: { type: "user", id: req.member.id }, action, targetType: "category", targetId: String(id), before, after });

// GET /api/admin/categories -> [{ id, name, code, builtIn, inUse }] หมวดหมู่ของระบบก่อน แล้วเรียงตามเวลาที่เพิ่ม
router.get("/", async (_req, res, next) => {
  try {
    const [added, ...used] = await Promise.all([
      Category.find().sort({ createdAt: 1, _id: 1 }).lean(),
      Issue.distinct("category"),
      Upload.distinct("category"),
    ]);
    const names = new Set(used.flat());
    res.json([
      ...BUILT_IN.map((c) => ({ id: c.code, ...c, builtIn: true, inUse: names.has(c.name) })),
      ...added.map((c) => ({ id: c._id, name: c.name, code: c.code, builtIn: false, inUse: names.has(c.name) })),
    ]);
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/categories { name, code? }  ไม่ส่ง code หรือเว้นว่าง = ระบบตั้งให้
router.post("/", async (req, res, next) => {
  try {
    const { name: rawName, code: sentCode = "" } = req.body ?? {};
    const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > NAME_MAX) return res.status(400).json({ error: "invalid_name" });
    if (sentCode !== "" && (typeof sentCode !== "string" || !CODE.test(sentCode))) return res.status(400).json({ error: "invalid_code" });
    if (BUILT_IN.some((c) => c.name === name)) return res.status(409).json({ error: "name_taken" });
    if (RESERVED_CODES.has(sentCode)) return res.status(409).json({ error: "code_taken" });

    const doc = { name, createdBy: req.member.id };
    const category = await (sentCode ? Category.create({ ...doc, code: sentCode }) : createWithRandomCode(doc));
    const { code } = category;
    await audit(req, "category.created", category._id, null, { name, code });
    res.status(201).json({ id: category._id, name, code, builtIn: false, inUse: false });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: e.keyPattern?.code ? "code_taken" : "name_taken" });
    next(e);
  }
});

// DELETE /api/admin/categories/:id  ลบได้เฉพาะหมวดหมู่ที่ไม่มีเอกสารใช้ (รวมไฟล์ในถังขยะ เพราะกู้คืนได้)
router.delete("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const category = await Category.findById(req.params.id).lean();
    if (!category) return res.status(404).json({ error: "not_found" });
    const { name, code } = category;
    if ((await Issue.exists({ category: name })) || (await Upload.exists({ category: name })))
      return res.status(409).json({ error: "category_in_use" });
    await Category.deleteOne({ _id: category._id });
    await audit(req, "category.deleted", category._id, { name, code }, null);
    res.json({ id: category._id });
  } catch (e) {
    next(e);
  }
});

export default router;
