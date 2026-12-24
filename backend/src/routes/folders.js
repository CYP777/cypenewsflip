import { Router } from "express";
import mongoose from "mongoose";
import { Folder, Upload } from "../models/index.js";

// ใช้ต่อจาก routes/admin.js (ผ่าน requireAdmin + กัน CSRF แล้ว) ทุกคนเห็นและแก้ได้เฉพาะโฟลเดอร์ของตัวเอง
const router = Router();
const NAME_MAX = 100;

const parseName = (v) => {
  const name = typeof v === "string" ? v.trim() : "";
  return name && name.length <= NAME_MAX ? name : null;
};
const toFolder = (f, fileCount) => ({ id: f._id, name: f.name, fileCount });
const countFiles = (req, folderId) =>
  Upload.countDocuments({ createdBy: req.member.id, folderId, deletedAt: null });

router.param("id", (_req, res, next, id) =>
  mongoose.isObjectIdOrHexString(id) ? next() : res.status(400).json({ error: "invalid_id" })
);

// GET /api/admin/folders -> [{ id, name, fileCount }] เรียงตามชื่อ (fileCount ไม่นับไฟล์ในถังขยะ)
router.get("/", async (req, res, next) => {
  try {
    const createdBy = req.member.id;
    const [folders, counts] = await Promise.all([
      Folder.find({ createdBy }).collation({ locale: "th", numericOrdering: true }).sort({ name: 1 }).lean(),
      Upload.aggregate([
        { $match: { createdBy, deletedAt: null, folderId: { $ne: null } } },
        { $group: { _id: "$folderId", n: { $sum: 1 } } },
      ]),
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json(folders.map((f) => toFolder(f, byId.get(String(f._id)) ?? 0)));
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/folders { name }
router.post("/", async (req, res, next) => {
  try {
    const name = parseName(req.body?.name);
    if (!name) return res.status(400).json({ error: "invalid_name" });
    res.status(201).json(toFolder(await Folder.create({ name, createdBy: req.member.id }), 0));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "name_taken" });
    next(e);
  }
});

// PATCH /api/admin/folders/:id { name }
router.patch("/:id", async (req, res, next) => {
  try {
    const name = parseName(req.body?.name);
    if (!name) return res.status(400).json({ error: "invalid_name" });
    const folder = await Folder.findOneAndUpdate(
      { _id: req.params.id, createdBy: req.member.id },
      { $set: { name } },
      { returnDocument: "after" }
    ).lean();
    if (!folder) return res.status(404).json({ error: "not_found" });
    res.json(toFolder(folder, await countFiles(req, folder._id)));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "name_taken" });
    next(e);
  }
});

// DELETE /api/admin/folders/:id ลบเฉพาะโฟลเดอร์ ไฟล์ข้างในกลับไปอยู่นอกโฟลเดอร์
router.delete("/:id", async (req, res, next) => {
  try {
    const mine = { _id: req.params.id, createdBy: req.member.id };
    const folder = await Folder.findOne(mine).lean();
    if (!folder) return res.status(404).json({ error: "not_found" });
    // ย้ายไฟล์ออกก่อนลบ: ถ้าล้มกลางทาง โฟลเดอร์ยังอยู่และลบซ้ำได้ ไฟล์ไม่หายจากรายการ
    await Upload.updateMany({ createdBy: req.member.id, folderId: folder._id }, { $set: { folderId: null } });
    await Folder.deleteOne(mine);
    res.json({ id: folder._id });
  } catch (e) {
    next(e);
  }
});

export default router;
