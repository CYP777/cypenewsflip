import { Router } from "express";
import mongoose from "mongoose";
import { AuditLog, Issue, Job, Upload } from "../models/index.js";
import { objectSize, signGet, signPut } from "../r2.js";
import { requireAdmin } from "../middleware/requireMember.js";
import { runWorker } from "../workerTrigger.js";

const router = Router();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;
const SIGNED_URL_TTL = Number(process.env.SIGNED_URL_TTL || 300);
const STATUSES = new Set(["ready", "unpublished"]);

// อัปโหลดจากหน้า Admin: PDF + รูปภาพ รวมไม่เกิน 100MB ต่อฉบับ (จำนวนหน้ารวม worker ตรวจ ไม่เกิน 200)
const MAX_FILES = 50;
const MAX_TOTAL_SIZE = 100 * 1024 * 1024;
const FILE_TYPES = {
  "application/pdf": /\.pdf$/i,
  "image/jpeg": /\.jpe?g$/i,
  "image/png": /\.png$/i,
  "image/webp": /\.webp$/i,
};
const EXT = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const ACTIVE_UPLOAD = ["queued", "processing"];

const isRealDate = (iso) => {
  if (!ISO_DATE.test(iso ?? "")) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
// 05:00 เวลาไทยของวันที่ฉบับ (เหมือน worker)
const defaultPublishAt = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 5 - 7, 0));
};

router.use(requireAdmin);
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// กัน CSRF: คำขอที่แก้ข้อมูลต้องเป็น JSON ซึ่งเบราว์เซอร์ส่งข้ามโดเมนไม่ได้ถ้าไม่ผ่าน CORS preflight
router.use((req, res, next) => {
  if (req.method === "GET" || req.is("application/json")) return next();
  res.status(415).json({ error: "json_required" });
});

const audit = (req, action, issueDate, before, after) =>
  AuditLog.create({
    actor: { type: "user", id: req.member.id },
    action,
    targetType: "issue",
    targetId: issueDate,
    before,
    after,
  });

const toSummary = async (it) => ({
  issueDate: it.issueDate,
  status: it.status,
  publishAt: it.publishAt,
  pageCount: it.pageCount ?? 0,
  version: it.version ?? 0,
  fileName: it.sourceFile?.name ?? null,
  // ไม่มี md5 = รอ worker ประมวลผลใหม่รอบถัดไป
  reprocessPending: Boolean(it.sourceFile) && !it.sourceFile.md5,
  // มาจากการอัปโหลดในหน้า Admin: ประมวลผลใหม่ได้ทันทีจากไฟล์เดิมใน R2
  fromUpload: Boolean(it.sourceFile?.uploadId),
  lastError: it.lastError ?? null,
  updatedAt: it.updatedAt,
  coverThumbUrl: it.cover?.thumb ? await signGet(it.cover.thumb, SIGNED_URL_TTL) : null,
});

const SUMMARY_FIELDS = {
  issueDate: 1,
  status: 1,
  publishAt: 1,
  pageCount: 1,
  version: 1,
  "sourceFile.name": 1,
  "sourceFile.md5": 1,
  lastError: 1,
  updatedAt: 1,
  "cover.thumb": 1,
  "sourceFile.uploadId": 1,
};

const uploadSummary = (u) => ({
  id: u._id,
  issueDate: u.issueDate,
  issueTitle: u.issueTitle ?? null,
  publishAt: u.publishAt,
  status: u.status,
  error: u.error ?? null,
  fileCount: u.files.length,
  totalSize: u.files.reduce((n, f) => n + (f.size || 0), 0),
  version: u.version ?? null,
  pageCount: u.pageCount ?? null,
  createdAt: u.createdAt,
  finishedAt: u.finishedAt ?? null,
});

// GET /api/admin/jobs?limit=10  ผลการรัน worker ล่าสุด
router.get("/jobs", async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 10, 50);
    const jobs = await Job.find({}).sort({ startedAt: -1 }).limit(limit).lean();
    res.json(
      jobs.map((j) => ({
        id: j._id,
        type: j.type,
        status: j.status,
        startedAt: j.startedAt,
        finishedAt: j.finishedAt ?? null,
        attempt: j.attempt ?? 0,
        results: j.results ?? [],
        skipped: j.skipped ?? [],
        failures: j.failures ?? [],
      }))
    );
  } catch (e) {
    next(e);
  }
});

// GET /api/admin/issues?month=2026-12  ทุกฉบับในเดือน รวมที่ยังไม่เผยแพร่และถอนแล้ว
router.get("/issues", async (req, res, next) => {
  try {
    const { month } = req.query;
    if (!ISO_MONTH.test(month ?? "")) return res.status(400).json({ error: "invalid_month" });
    const list = await Issue.find({ issueDate: { $regex: `^${month}-` } }, SUMMARY_FIELDS)
      .sort({ issueDate: -1 })
      .lean();
    res.json(await Promise.all(list.map(toSummary)));
  } catch (e) {
    next(e);
  }
});

// PATCH /api/admin/issues/:date  { status?: "ready" | "unpublished", publishAt?: ISO datetime }
router.patch("/issues/:date", async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });

    const { status, publishAt } = req.body ?? {};
    const set = {};
    if (status !== undefined) {
      if (!STATUSES.has(status)) return res.status(400).json({ error: "invalid_status" });
      set.status = status;
    }
    if (publishAt !== undefined) {
      const at = new Date(publishAt);
      if (typeof publishAt !== "string" || Number.isNaN(at.getTime()))
        return res.status(400).json({ error: "invalid_publish_at" });
      set.publishAt = at;
    }
    if (!Object.keys(set).length) return res.status(400).json({ error: "nothing_to_update" });

    const before = await Issue.findOneAndUpdate({ issueDate: date }, { $set: set }, { projection: SUMMARY_FIELDS }).lean();
    if (!before) return res.status(404).json({ error: "not_found" });

    const pick = (o) => Object.fromEntries(Object.keys(set).map((k) => [k, o[k]]));
    const action = set.status
      ? set.status === "unpublished" ? "issue.unpublished" : "issue.republished"
      : "issue.rescheduled";
    await audit(req, action, date, pick(before), set);

    res.json(await toSummary({ ...before, ...set, updatedAt: new Date() }));
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/issues/:date/reprocess
// ล้าง md5 ของไฟล์ล่าสุด worker รอบถัดไปจะเห็นว่าไฟล์ "เปลี่ยน" แล้วดึงจาก Drive มาแปลงใหม่เป็นเวอร์ชันใหม่
// ฉบับที่มาจากการอัปโหลดในหน้า Admin ไม่มีไฟล์ใน Drive: ส่งงานอัปโหลดเดิมให้ worker ทำใหม่ทันทีแทน
router.post("/issues/:date/reprocess", async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });

    const current = await Issue.findOne({ issueDate: date }, SUMMARY_FIELDS).lean();
    if (!current) return res.status(404).json({ error: "not_found" });
    if (current.sourceFile?.uploadId) {
      if (await Upload.exists({ issueDate: date, status: { $in: ACTIVE_UPLOAD } }))
        return res.status(409).json({ error: "upload_in_progress" });
      const upload = await Upload.findByIdAndUpdate(
        current.sourceFile.uploadId,
        { $set: { status: "queued", error: null, submittedAt: new Date() } },
        { new: true }
      ).lean();
      if (!upload) return res.status(404).json({ error: "upload_not_found" });
      await audit(req, "issue.reprocess_requested", date, null, { uploadId: String(upload._id) });
      const triggered = await runWorker(["upload", String(upload._id)]);
      return res.json({ ...(await toSummary(current)), upload: uploadSummary(upload), triggered });
    }

    const before = await Issue.findOneAndUpdate(
      { issueDate: date, sourceFile: { $exists: true } },
      { $unset: { "sourceFile.md5": "" } },
      { projection: SUMMARY_FIELDS }
    ).lean();
    if (!before) return res.status(404).json({ error: "not_found" });

    await audit(req, "issue.reprocess_requested", date, { md5: before.sourceFile?.md5 ?? null }, { md5: null });
    res.json(await toSummary({ ...before, sourceFile: { ...before.sourceFile, md5: undefined } }));
  } catch (e) {
    next(e);
  }
});

// ---------- อัปโหลดจากหน้า Admin ----------

// GET /api/admin/uploads?limit=10
router.get("/uploads", async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 10, 50);
    // ไม่แสดงงานที่ยังอัปโหลดไม่เสร็จ (ผู้ใช้อาจปิดหน้าไปแล้ว)
    const list = await Upload.find({ status: { $ne: "uploading" } }).sort({ createdAt: -1 }).limit(limit).lean();
    res.json(list.map(uploadSummary));
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/uploads
// { issueDate, publishAt?, issueTitle?, files: [{ name, size, type }] } เรียงตามลำดับหน้าที่ต้องการ
// คืน signed URL ให้เบราว์เซอร์ PUT แต่ละไฟล์ขึ้น R2 แล้วเรียก /uploads/:id/submit
router.post("/uploads", async (req, res, next) => {
  try {
    const { issueDate, publishAt, issueTitle, files } = req.body ?? {};
    if (!isRealDate(issueDate)) return res.status(400).json({ error: "invalid_date" });

    let at = defaultPublishAt(issueDate);
    if (publishAt !== undefined && publishAt !== null && publishAt !== "") {
      at = new Date(publishAt);
      if (typeof publishAt !== "string" || Number.isNaN(at.getTime()))
        return res.status(400).json({ error: "invalid_publish_at" });
    }
    if (issueTitle !== undefined && (typeof issueTitle !== "string" || issueTitle.length > 200))
      return res.status(400).json({ error: "invalid_title" });

    if (!Array.isArray(files) || files.length === 0) return res.status(400).json({ error: "no_files" });
    if (files.length > MAX_FILES) return res.status(400).json({ error: "too_many_files" });
    let total = 0;
    for (const f of files) {
      const ok =
        f &&
        typeof f.name === "string" &&
        f.name.length <= 255 &&
        Number.isInteger(f.size) &&
        f.size > 0 &&
        FILE_TYPES[f.type]?.test(f.name);
      if (!ok) return res.status(400).json({ error: "invalid_file", file: f?.name ?? null });
      total += f.size;
    }
    if (total > MAX_TOTAL_SIZE) return res.status(400).json({ error: "too_large" });

    if (await Upload.exists({ issueDate, status: { $in: ACTIVE_UPLOAD } }))
      return res.status(409).json({ error: "upload_in_progress" });

    // key ใช้ลำดับ + นามสกุลเท่านั้น ไม่เอาชื่อไฟล์ของผู้ใช้ไปเป็น path
    const _id = new mongoose.Types.ObjectId();
    const docs = files.map((f, i) => ({
      key: `uploads/${_id}/${String(i + 1).padStart(2, "0")}.${EXT[f.type]}`,
      name: f.name,
      size: f.size,
      type: f.type,
    }));
    await Upload.create({
      _id,
      issueDate,
      issueTitle: issueTitle?.trim() || undefined,
      publishAt: at,
      files: docs,
      createdBy: req.member.id,
    });

    res.status(201).json({
      id: _id,
      files: await Promise.all(docs.map(async (d) => ({ key: d.key, putUrl: await signPut(d.key, d.type) }))),
    });
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/uploads/:id/submit  ตรวจว่าไฟล์ขึ้น R2 ครบและขนาดตรง แล้วส่งให้ worker
router.post("/uploads/:id/submit", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne({ _id: req.params.id, createdBy: req.member.id }).lean();
    if (!upload) return res.status(404).json({ error: "not_found" });
    if (upload.status !== "uploading") return res.status(409).json({ error: "already_submitted" });

    for (const f of upload.files) {
      const size = await objectSize(f.key);
      if (size !== f.size) return res.status(400).json({ error: "file_missing", file: f.name });
    }
    if (await Upload.exists({ issueDate: upload.issueDate, status: { $in: ACTIVE_UPLOAD } }))
      return res.status(409).json({ error: "upload_in_progress" });

    const updated = await Upload.findOneAndUpdate(
      { _id: upload._id, status: "uploading" },
      { $set: { status: "queued", submittedAt: new Date() } },
      { new: true }
    ).lean();
    if (!updated) return res.status(409).json({ error: "already_submitted" });

    await audit(req, "issue.upload_submitted", upload.issueDate, null, {
      uploadId: String(upload._id),
      files: upload.files.map((f) => f.name),
      publishAt: upload.publishAt,
    });
    const triggered = await runWorker(["upload", String(upload._id)]);
    res.json({ ...uploadSummary(updated), triggered });
  } catch (e) {
    next(e);
  }
});

export default router;
