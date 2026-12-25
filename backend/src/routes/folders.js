import { Router } from "express";
import mongoose from "mongoose";
import { Folder, Issue, Upload } from "../models/index.js";

// ใช้ต่อจาก routes/admin.js (ผ่าน requireAdmin + กัน CSRF แล้ว) ทุกคนเห็นและแก้ได้เฉพาะโฟลเดอร์ของตัวเอง
const router = Router();
const NAME_MAX = 100;

const parseName = (v) => {
  const name = typeof v === "string" ? v.trim() : "";
  return name && name.length <= NAME_MAX ? name : null;
};
const toFolder = (f, fileCount) => ({ id: f._id, name: f.name, fileCount });
// filter ของฉบับใน issueIds ที่ยังแสดงได้: ไม่รวมฉบับที่ไฟล์อยู่ในถังขยะ
// หรือถูกแทนที่ด้วยไฟล์ที่ผู้ใช้คนนี้อัปโหลด (ไฟล์นั้นอยู่ในโฟลเดอร์ตาม Upload.folderId แล้ว)
export const placedFilter = async (req, issueIds) => ({
  _id: { $in: issueIds },
  "sourceFile.uploadId": {
    $nin: await Upload.distinct("_id", {
      issueId: { $in: issueIds },
      $or: [{ createdBy: req.member.id }, { deletedAt: { $ne: null } }],
    }),
  },
});
const countFiles = async (req, { _id, issueIds = [] }) => {
  const [own, placed] = await Promise.all([
    Upload.countDocuments({ createdBy: req.member.id, folderId: _id, deletedAt: null }),
    issueIds.length ? Issue.countDocuments(await placedFilter(req, issueIds)) : 0,
  ]);
  return own + placed;
};

router.param("id", (_req, res, next, id) =>
  mongoose.isObjectIdOrHexString(id) ? next() : res.status(400).json({ error: "invalid_id" })
);

// GET /api/admin/folders -> [{ id, name, fileCount }] เรียงตามชื่อ (fileCount ไม่นับไฟล์ในถังขยะ)
router.get("/", async (req, res, next) => {
  try {
    const folders = await Folder.find({ createdBy: req.member.id })
      .collation({ locale: "th", numericOrdering: true })
      .sort({ name: 1 })
      .lean();
    res.json(await Promise.all(folders.map(async (f) => toFolder(f, await countFiles(req, f)))));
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
    res.json(toFolder(folder, await countFiles(req, folder)));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "name_taken" });
    next(e);
  }
});

// PUT /api/admin/folders/issues/:id { folderId: <id> | null }
// จัดฉบับจาก Drive หรือไฟล์ของคนอื่นเข้าโฟลเดอร์ของตัวเอง (null = นำออก) :id = id ของฉบับ
router.put("/issues/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { folderId } = req.body ?? {};
    const mine = { createdBy: req.member.id };
    if (folderId !== null && !mongoose.isObjectIdOrHexString(folderId))
      return res.status(400).json({ error: "invalid_folder" });
    if (!(await Issue.exists({ _id: id }))) return res.status(404).json({ error: "not_found" });
    // ใส่โฟลเดอร์ใหม่ก่อนเอาออกจากโฟลเดอร์เดิม: ถ้าล้มกลางทาง ไฟล์ยังอยู่ในโฟลเดอร์และย้ายซ้ำได้
    if (folderId !== null) {
      const added = await Folder.updateOne({ _id: folderId, ...mine }, { $addToSet: { issueIds: id } });
      if (!added.matchedCount) return res.status(404).json({ error: "folder_not_found" });
    }
    await Folder.updateMany({ ...mine, _id: { $ne: folderId }, issueIds: id }, { $pull: { issueIds: id } });
    res.json({ id, folderId });
  } catch (e) {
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
