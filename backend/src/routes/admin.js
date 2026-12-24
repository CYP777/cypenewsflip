import { Router } from "express";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import mongoose from "mongoose";
import { AuditLog, Folder, Issue, Job, Upload } from "../models/index.js";
import { copyObject, getObjectStream, objectSize, signGet, signPut } from "../r2.js";
import { requireAdmin } from "../middleware/requireMember.js";
import { runWorker } from "../workerTrigger.js";
import foldersRouter from "./folders.js";
import { issueSlug, visible } from "./issue.js";
import membersRouter from "./members.js";

const router = Router();
const ISO_MONTH = /^\d{4}-\d{2}$/;
const SIGNED_URL_TTL = Number(process.env.SIGNED_URL_TTL || 300);
// ภาพต้นฉบับในตัวอย่างระหว่างรอประมวลผล: หน้าแก้ไขเปิดค้างไว้นานและโหลดภาพเมื่อพลิกถึง
const SOURCE_URL_TTL = 3600;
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
// ตัวเลือกของ GET /uploads (Map กันค่าอย่าง "constructor" จาก query)
const UPLOAD_SORTS = new Map([
  ["newest", { createdAt: -1, _id: -1 }],
  ["oldest", { createdAt: 1, _id: 1 }],
  ["name", { issueTitle: 1, _id: 1 }],
  ["name-desc", { issueTitle: -1, _id: -1 }],
]);
// สถานะการเผยแพร่ดูจากฉบับที่งานนี้สร้าง
// not_ready = ยังไม่มีฉบับ (กำลังประมวลผลหรือไม่สำเร็จ)
const PUBLISH_FILTERS = new Map([
  ["published", visible],
  ["scheduled", () => ({ status: "ready", publishAt: { $gt: new Date() } })],
  ["unpublished", () => ({ status: "unpublished" })],
  ["not_ready", () => ({})],
]);
// "YYYY-MM-DD" -> เที่ยงคืนเวลาไทยของวันนั้น, null = ไม่ถูกต้อง
const bangkokMidnight = (v) => {
  const at = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00+07:00`) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};
// ตำแหน่งแถบเครื่องมือจากแผงธีม (ตรงกับ TOOLBAR_POSITIONS ใน frontend/src/lib/flipbookTheme.js)
const TOOLBAR_POSITIONS = new Set(["bottom", "top", "left", "right"]);
// object ชั้นเดียวของค่าธรรมดา (boolean | number | string ที่ผ่าน validString) คืน null = ไม่ถูกต้อง
const parseFlat = (obj, validString) => {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return null;
  const entries = Object.entries(obj);
  const valid = ([key, v]) =>
    /^[a-z][a-z_]{0,39}$/i.test(key) &&
    (typeof v === "boolean" || Number.isFinite(v) || (typeof v === "string" && validString(v, key)));
  return entries.length <= 60 && entries.every(valid) ? Object.fromEntries(entries) : null;
};
// settings จากหน้าสร้าง/แก้ไข -> ค่า Flipbook เฉพาะฉบับ (settingsOverride) ที่หน้าอ่านใช้
// { toolbarPosition?, design? } design = ค่าจากแผงออกแบบ ส่งมาครบทั้งชุด (*_color ต้องเป็น #rrggbb)
// คืน undefined = ไม่ได้ส่งมา, null = ค่าไม่ถูกต้อง
const parseSettings = (settings) => {
  if (settings === undefined || settings === null) return undefined;
  const { toolbarPosition: tp, design } = settings;
  const parsed = {};
  if (tp !== undefined) {
    if (!TOOLBAR_POSITIONS.has(tp?.mobile) || !TOOLBAR_POSITIONS.has(tp?.desktop)) return null;
    parsed.toolbarPosition = { mobile: tp.mobile, desktop: tp.desktop };
  }
  if (design !== undefined) {
    parsed.design = parseFlat(design, (v, key) => (key.endsWith("_color") ? /^#[0-9a-f]{6}$/i.test(v) : v.length <= 100));
    if (!parsed.design) return null;
  }
  return Object.keys(parsed).length ? parsed : null;
};
// ค่าอื่น (คำอธิบาย คำหลัก การมองเห็น) ที่หน้าอ่านยังไม่ใช้ ส่งมาครบทั้งชุดเช่นกัน
const parseEditor = (editor) => (editor === undefined ? undefined : parseFlat(editor, (v) => v.length <= 2000));

// วันที่วันนี้ตามเวลาไทย (YYYY-MM-DD)
const todayInBangkok = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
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

router.use("/members", membersRouter);
router.use("/folders", foldersRouter);

const audit = (req, action, issueId, before, after) =>
  AuditLog.create({
    actor: { type: "user", id: req.member.id },
    action,
    targetType: "issue",
    targetId: String(issueId),
    before,
    after,
  });

const toSummary = async (it) => ({
  id: it._id,
  issueDate: it.issueDate,
  issueTitle: it.issueTitle ?? null,
  category: it.category ?? null,
  daily: Boolean(it.daily),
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
  coverLargeUrl: it.cover?.large ? await signGet(it.cover.large, SIGNED_URL_TTL) : null,
});

const SUMMARY_FIELDS = {
  issueDate: 1,
  issueTitle: 1,
  category: 1,
  daily: 1,
  status: 1,
  publishAt: 1,
  pageCount: 1,
  version: 1,
  "sourceFile.name": 1,
  "sourceFile.md5": 1,
  lastError: 1,
  updatedAt: 1,
  "cover.thumb": 1,
  "cover.large": 1,
  "sourceFile.uploadId": 1,
};

const uploadSummary = (u) => ({
  id: u._id,
  issueId: u.issueId,
  issueDate: u.issueDate,
  issueTitle: u.issueTitle ?? null,
  category: u.category ?? null,
  publishAt: u.publishAt,
  status: u.status,
  error: u.error ?? null,
  fileCount: u.files.length,
  totalSize: u.files.reduce((n, f) => n + (f.size || 0), 0),
  version: u.version ?? null,
  pageCount: u.pageCount ?? null,
  createdAt: u.createdAt,
  finishedAt: u.finishedAt ?? null,
  folderId: u.folderId ?? null,
  deletedAt: u.deletedAt ?? null,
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

// POST /api/admin/ingest  สั่ง worker ดึงไฟล์จาก Google Drive ทันที (ไม่ต้องรอ cron ตี 1)
// มีรอบ ingest ที่ยังรันอยู่ (เริ่มไม่เกิน 1 ชม.) = 409 กันสั่งซ้อน
// triggered: false = สั่ง worker ไม่สำเร็จ (หรือ production ไม่ได้ตั้ง WORKER_JOB)
router.post("/ingest", async (req, res, next) => {
  try {
    const running = await Job.exists({
      type: "ingest",
      status: "running",
      startedAt: { $gt: new Date(Date.now() - 60 * 60 * 1000) },
    });
    if (running) return res.status(409).json({ error: "ingest_in_progress" });

    await AuditLog.create({
      actor: { type: "user", id: req.member.id },
      action: "ingest.requested",
      targetType: "job",
      targetId: "ingest",
    });
    res.json({ triggered: await runWorker(["ingest"]) });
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
      .sort({ issueDate: -1, publishAt: -1 })
      .lean();
    res.json(await Promise.all(list.map(toSummary)));
  } catch (e) {
    next(e);
  }
});

// GET /api/admin/recent?page=1&limit=10[&source=drive|upload]  ฉบับที่แก้ไขล่าสุดก่อน
// source=drive = ดึงมาจาก Google Drive, source=upload = อัปโหลดจากหน้า Admin, ไม่ส่ง = ทั้งหมด
// -> { items, total, page, limit }
const SOURCE_FILTERS = {
  drive: { "sourceFile.driveFileId": { $exists: true } },
  upload: { "sourceFile.uploadId": { $exists: true } },
};
router.get("/recent", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const { source } = req.query;
    if (source !== undefined && !SOURCE_FILTERS[source]) return res.status(400).json({ error: "invalid_source" });
    const filter = SOURCE_FILTERS[source] ?? {};
    const [list, total] = await Promise.all([
      Issue.find(filter, SUMMARY_FIELDS)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Issue.countDocuments(filter),
    ]);
    res.json({ items: await Promise.all(list.map(toSummary)), total, page, limit });
  } catch (e) {
    next(e);
  }
});

// PATCH /api/admin/issues/:id  { status?: "ready" | "unpublished", publishAt?: ISO datetime }
router.patch("/issues/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });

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

    const before = await Issue.findByIdAndUpdate(id, { $set: set }, { projection: SUMMARY_FIELDS }).lean();
    if (!before) return res.status(404).json({ error: "not_found" });

    const pick = (o) => Object.fromEntries(Object.keys(set).map((k) => [k, o[k]]));
    const action = set.status
      ? set.status === "unpublished" ? "issue.unpublished" : "issue.republished"
      : "issue.rescheduled";
    await audit(req, action, id, pick(before), set);

    res.json(await toSummary({ ...before, ...set, updatedAt: new Date() }));
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/issues/:id/reprocess
// ล้าง md5 ของไฟล์ล่าสุด worker รอบถัดไปจะเห็นว่าไฟล์ "เปลี่ยน" แล้วดึงจาก Drive มาแปลงใหม่เป็นเวอร์ชันใหม่
// ฉบับที่มาจากการอัปโหลดในหน้า Admin ไม่มีไฟล์ใน Drive: ส่งงานอัปโหลดเดิมให้ worker ทำใหม่ทันทีแทน
router.post("/issues/:id/reprocess", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });

    const current = await Issue.findById(id, SUMMARY_FIELDS).lean();
    if (!current) return res.status(404).json({ error: "not_found" });
    if (current.sourceFile?.uploadId) {
      if (await Upload.exists({ issueId: id, status: { $in: ACTIVE_UPLOAD } }))
        return res.status(409).json({ error: "upload_in_progress" });
      const upload = await Upload.findByIdAndUpdate(
        current.sourceFile.uploadId,
        { $set: { status: "queued", error: null, submittedAt: new Date() } },
        { new: true }
      ).lean();
      if (!upload) return res.status(404).json({ error: "upload_not_found" });
      await audit(req, "issue.reprocess_requested", id, null, { uploadId: String(upload._id) });
      const triggered = await runWorker(["upload", String(upload._id)]);
      return res.json({ ...(await toSummary(current)), upload: uploadSummary(upload), triggered });
    }

    const before = await Issue.findOneAndUpdate(
      { _id: id, sourceFile: { $exists: true } },
      { $unset: { "sourceFile.md5": "" } },
      { projection: SUMMARY_FIELDS }
    ).lean();
    if (!before) return res.status(404).json({ error: "not_found" });

    await audit(req, "issue.reprocess_requested", id, { md5: before.sourceFile?.md5 ?? null }, { md5: null });
    res.json(await toSummary({ ...before, sourceFile: { ...before.sourceFile, md5: undefined } }));
  } catch (e) {
    next(e);
  }
});

// ---------- อัปโหลดจากหน้า Admin ----------

// GET /api/admin/uploads?page=1&limit=10[&trash=1][&folder=<id>|root][&sort=][&publish=][&createdFrom=][&title=]  งานอัปโหลดของผู้ใช้คนนี้
// trash=1 = เฉพาะที่อยู่ในถังขยะ, ไม่ส่ง = เฉพาะที่ยังไม่ถูกลบ (เอกสารเก่าไม่มี deletedAt นับว่ายังไม่ถูกลบ)
// folder=root = เฉพาะที่อยู่นอกโฟลเดอร์, ไม่ส่ง = ทุกโฟลเดอร์
// sort=newest (ค่าเริ่มต้น) | oldest | name | name-desc
// publish=published | scheduled | unpublished | not_ready, ไม่ส่ง = ทุกสถานะ
// title= ชื่อตรงทั้งชื่อ (หน้าแก้ไขใช้หาไฟล์จาก URL)
// createdFrom=YYYY-MM-DD ตามเวลาไทย = สร้างตั้งแต่วันนั้นเป็นต้นมา
// -> { items, total, page, limit }
router.get("/uploads", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const trash = req.query.trash === "1";
    const { folder, sort = "newest", publish, createdFrom, title } = req.query;
    if (folder !== undefined && folder !== "root" && !mongoose.isObjectIdOrHexString(folder))
      return res.status(400).json({ error: "invalid_folder" });
    if (!UPLOAD_SORTS.has(sort)) return res.status(400).json({ error: "invalid_sort" });
    if (publish !== undefined && !PUBLISH_FILTERS.has(publish)) return res.status(400).json({ error: "invalid_publish" });
    if (title !== undefined && typeof title !== "string") return res.status(400).json({ error: "invalid_title" });
    const from = createdFrom === undefined ? undefined : bangkokMidnight(createdFrom);
    if (from === null) return res.status(400).json({ error: "invalid_date" });
    const filter = {
      createdBy: req.member.id,
      deletedAt: trash ? { $ne: null } : null,
      ...(folder && { folderId: folder === "root" ? null : folder }),
      ...(from && { createdAt: { $gte: from } }),
      ...(title !== undefined && { issueTitle: title }),
    };
    if (publish) {
      const issueIds = await Upload.distinct("issueId", filter);
      const matched = await Issue.distinct("_id", { _id: { $in: issueIds }, ...PUBLISH_FILTERS.get(publish)() });
      filter.issueId = publish === "not_ready" ? { $nin: matched } : { $in: matched };
    }
    const query = Upload.find(filter).sort(UPLOAD_SORTS.get(sort));
    // เรียงชื่อแบบไทยและนับเลข (ฉบับ 2 ก่อน ฉบับ 10) เหมือนรายการโฟลเดอร์
    if (sort.startsWith("name")) query.collation({ locale: "th", numericOrdering: true });
    const [list, total] = await Promise.all([
      query
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Upload.countDocuments(filter),
    ]);
    // ภาพปกและสถานะการเผยแพร่มาจากฉบับที่งานนี้สร้าง (ยังไม่เสร็จ/ล้มเหลว = ยังไม่มีฉบับ -> null)
    const issues = await Issue.find(
      { _id: { $in: list.map((u) => u.issueId) } },
      { "cover.thumb": 1, status: 1 }
    ).lean();
    const byId = new Map(issues.map((it) => [String(it._id), it]));
    const items = await Promise.all(
      list.map(async (u) => {
        const issue = byId.get(String(u.issueId));
        const thumb = issue?.cover?.thumb;
        return {
          ...uploadSummary(u),
          issueStatus: issue?.status ?? null,
          coverThumbUrl: thumb ? await signGet(thumb, SIGNED_URL_TTL) : null,
        };
      })
    );
    res.json({ items, total, page, limit });
  } catch (e) {
    next(e);
  }
});

const sourceNoOf = (page) => page.sourceNo ?? page.pageNo;

// งานอัปโหลดของตัวเองที่ไม่อยู่ในถังขยะ
const ownUpload = (req) => ({ _id: req.params.id, createdBy: req.member.id, deletedAt: null });

// GET /api/admin/uploads/:id  ข้อมูลสำหรับหน้าแก้ไข (ของตัวเองเท่านั้น)
// slug = null ถ้าผู้อ่านยังเปิดไม่ได้, pages ว่าง = ยังประมวลผลไม่เสร็จ
// sources: ไฟล์ต้นฉบับตามลำดับ ใช้ทำตัวอย่างเมื่อยังไม่มี pages (url = null คือ PDF ให้ขอจาก /files/:index)
router.get("/uploads/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(ownUpload(req)).lean();
    if (!upload) return res.status(404).json({ error: "not_found" });
    const [issue, published] = await Promise.all([
      Issue.findById(upload.issueId, { issueDate: 1, daily: 1, code: 1, pages: 1 }).lean(),
      Issue.exists({ _id: upload.issueId, ...visible() }),
    ]);
    res.json({
      ...uploadSummary(upload),
      toolbarPosition: upload.settingsOverride?.toolbarPosition ?? null,
      design: upload.settingsOverride?.design ?? null,
      editor: upload.editor ?? null,
      slug: published ? issueSlug(issue) : null,
      viewer: req.member.label,
      sources: issue?.pages?.length
        ? []
        : await Promise.all(
            upload.files.map(async (f) => ({
              type: f.type,
              url: f.type === "application/pdf" ? null : await signGet(f.key, SOURCE_URL_TTL),
            }))
          ),
      pages: await Promise.all(
        (issue?.pages ?? []).map(async (p) => ({
          pageNo: p.pageNo,
          sourceNo: sourceNoOf(p),
          width: p.width,
          height: p.height,
          thumb: await signGet(p.images.thumb, SIGNED_URL_TTL),
        }))
      ),
    });
  } catch (e) {
    next(e);
  }
});

// GET /api/admin/uploads/:id/files/:index  PDF ต้นฉบับ (ของตัวเองเท่านั้น)
// ส่งผ่าน API เพราะ pdf.js ต้องอ่านเนื้อไฟล์ แต่ CORS ของ bucket เปิดให้เบราว์เซอร์แค่ PUT
router.get("/uploads/:id/files/:index", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(ownUpload(req), { files: 1 }).lean();
    const file = /^\d+$/.test(req.params.index) ? upload?.files[Number(req.params.index)] : null;
    if (file?.type !== "application/pdf") return res.status(404).json({ error: "not_found" });
    const { body, size } = await getObjectStream(file.key);
    res.set({ "Content-Type": "application/pdf", "Content-Length": String(size) });
    await pipeline(body, res);
  } catch (e) {
    if (res.headersSent) return res.destroy(); // ผู้ใช้ปิดหน้า หรือ R2 หลุดกลางทาง
    next(e);
  }
});

// GET /api/admin/uploads/:id/pages/:pageNo?size=read|zoom  ภาพตัวอย่างในหน้าแก้ไข
// /api/issues ให้เฉพาะฉบับที่เผยแพร่แล้ว เจ้าของต้องดูฉบับที่ยังไม่เผยแพร่ได้ด้วย
router.get("/uploads/:id/pages/:pageNo", async (req, res, next) => {
  try {
    const { size = "read" } = req.query;
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    if (size !== "read" && size !== "zoom") return res.status(400).json({ error: "invalid_size" });
    const upload = await Upload.findOne(ownUpload(req), { issueId: 1 }).lean();
    const issue = upload && (await Issue.findById(upload.issueId, { pages: 1 }).lean());
    const page = issue?.pages.find((p) => p.pageNo === Number(req.params.pageNo));
    if (!page) return res.status(404).json({ error: "not_found" });
    res.json({ url: await signGet(page.images[size], SIGNED_URL_TTL) });
  } catch (e) {
    next(e);
  }
});

// PATCH /api/admin/uploads/:id  (ของตัวเองเท่านั้น) ส่งเฉพาะค่าที่ต้องการแก้
// { folderId?: <id> | null, issueTitle?, category?, settings?: { toolbarPosition?: { mobile, desktop }, design? }, editor? }
router.patch("/uploads/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { folderId, issueTitle, category, settings } = req.body ?? {};
    const editor = parseEditor(req.body?.editor);
    if (editor === null) return res.status(400).json({ error: "invalid_editor" });
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });

    // ค่าที่ต้องแก้ที่ฉบับด้วย (งานอัปโหลดเก็บไว้ให้ "ประมวลผลใหม่" ใช้ค่าล่าสุด)
    const content = {};
    for (const [key, value, max] of [["issueTitle", issueTitle, 200], ["category", category, 100]]) {
      if (value === undefined) continue;
      const text = typeof value === "string" ? value.trim() : "";
      if (!text || text.length > max)
        return res.status(400).json({ error: key === "issueTitle" ? "invalid_title" : "invalid_category" });
      content[key] = text;
    }
    const parsed = parseSettings(settings);
    if (parsed === null) return res.status(400).json({ error: "invalid_settings" });
    for (const [key, value] of Object.entries(parsed ?? {})) content[`settingsOverride.${key}`] = value;
    const editing = Object.keys(content).length > 0;

    if (folderId === undefined && !editor && !editing) return res.status(400).json({ error: "nothing_to_update" });
    if (folderId !== undefined && folderId !== null) {
      if (!mongoose.isObjectIdOrHexString(folderId)) return res.status(400).json({ error: "invalid_folder" });
      if (!(await Folder.exists({ _id: folderId, createdBy: req.member.id })))
        return res.status(404).json({ error: "folder_not_found" });
    }

    const set = { ...content, ...(folderId !== undefined && { folderId }), ...(editor && { editor }) };
    // worker อ่านค่าไปตั้งแต่เริ่มงาน (queued -> processing) และเขียนทับฉบับตอนจบ: แก้ระหว่างนั้นค่าจะหาย จึงให้รอก่อน
    // ยังรอคิวอยู่แก้ได้ worker จะได้ค่าล่าสุดไปใช้
    const before = await Upload.findOneAndUpdate(
      { ...ownUpload(req), ...(editing && { status: { $ne: "processing" } }) },
      { $set: set },
      { returnDocument: "before" }
    ).lean();
    if (!before) {
      const busy = editing && (await Upload.exists(ownUpload(req)));
      return busy ? res.status(409).json({ error: "upload_in_progress" }) : res.status(404).json({ error: "not_found" });
    }
    if (editing) {
      await Issue.updateOne({ _id: before.issueId }, { $set: content });
      const { toolbarPosition, design } = before.settingsOverride ?? {};
      const old = { issueTitle: before.issueTitle, category: before.category, toolbarPosition, design };
      await audit(req, "issue.edited", before.issueId, old, {
        ...old,
        ...(content.issueTitle && { issueTitle: content.issueTitle }),
        ...(content.category && { category: content.category }),
        ...parsed,
      });
    }
    res.json(uploadSummary({ ...before, ...set }));
  } catch (e) {
    next(e);
  }
});

// DELETE /api/admin/uploads/:id  ย้ายไปถังขยะ (ของตัวเองเท่านั้น) และถอนการเผยแพร่ฉบับ ผู้อ่านจึงเปิดไม่ได้อีก
router.delete("/uploads/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(ownUpload(req), { issueId: 1, status: 1 }).lean();
    if (!upload) return res.status(404).json({ error: "not_found" });
    // worker กำลังสร้างฉบับอยู่ ถ้าลบตอนนี้ฉบับจะถูกเผยแพร่ทีหลังทั้งที่ไฟล์อยู่ในถังขยะ
    // ยังรอคิวอยู่ลบได้ worker ไม่หยิบไฟล์ในถังขยะ
    if (upload.status === "processing") return res.status(409).json({ error: "upload_in_progress" });

    // ถอนการเผยแพร่ก่อน: ถ้าล้มกลางทาง ไฟล์ยังอยู่ในรายการและลบซ้ำได้
    // ฉบับที่ถูกแทนที่ด้วยไฟล์อื่นไปแล้วไม่ต้องถอน
    const issue = await Issue.findOneAndUpdate(
      { _id: upload.issueId, "sourceFile.uploadId": upload._id, status: "ready" },
      { $set: { status: "unpublished" } },
      { projection: { status: 1 } }
    ).lean();
    if (issue) await audit(req, "issue.unpublished", issue._id, { status: issue.status }, { status: "unpublished" });

    const deletedAt = new Date();
    const deleted = await Upload.updateOne(
      { ...ownUpload(req), status: { $ne: "processing" } },
      { $set: { deletedAt } }
    );
    if (!deleted.matchedCount) return res.status(409).json({ error: "upload_in_progress" });
    await audit(req, "upload.trashed", upload.issueId, { deletedAt: null }, { uploadId: String(upload._id), deletedAt });
    res.json({ id: upload._id });
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/uploads/:id/restore  นำออกจากถังขยะ (ของตัวเองเท่านั้น) กลับไปโฟลเดอร์เดิม
// ฉบับยังถอนการเผยแพร่อยู่ เจ้าของต้องเปิดการเข้าถึงเอง เอกสารจึงไม่กลับไปเผยแพร่โดยไม่ตั้งใจ
// ไฟล์ที่ลบตอนรอคิวยังไม่มีฉบับ: กลับไปรอคิวและเผยแพร่ตามเวลาที่ตั้งไว้เดิม
router.post("/uploads/:id/restore", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const before = await Upload.findOneAndUpdate(
      { ...ownUpload(req), deletedAt: { $ne: null } },
      { $set: { deletedAt: null } },
      { returnDocument: "before" }
    ).lean();
    if (!before) return res.status(404).json({ error: "not_found" });
    await audit(
      req,
      "upload.restored",
      before.issueId,
      { uploadId: String(before._id), deletedAt: before.deletedAt },
      { deletedAt: null }
    );
    res.json(uploadSummary({ ...before, deletedAt: null }));
  } catch (e) {
    next(e);
  }
});

// PUT /api/admin/uploads/:id/page-order  { order: [sourceNo, ...] }  จัดเรียงหน้า (ของตัวเองเท่านั้น)
// order ต้องมีทุกหน้าครบ หน้าละครั้ง
router.put("/uploads/:id/page-order", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(ownUpload(req), { issueId: 1 }).lean();
    if (!upload) return res.status(404).json({ error: "not_found" });
    // ฉบับอาจถูกแทนที่ด้วยไฟล์อื่นไปแล้ว (Drive หรืองานอัปโหลดอื่น)
    const issue = await Issue.findOne(
      { _id: upload.issueId, "sourceFile.uploadId": upload._id },
      { pages: 1, cover: 1, storagePrefix: 1, version: 1 }
    ).lean();
    if (!issue?.pages?.length) return res.status(409).json({ error: "pages_not_ready" });

    const { order } = req.body ?? {};
    const bySource = new Map(issue.pages.map((p) => [sourceNoOf(p), p]));
    if (
      !Array.isArray(order) ||
      order.length !== bySource.size ||
      new Set(order).size !== order.length ||
      !order.every((n) => bySource.has(n))
    )
      return res.status(400).json({ error: "invalid_order" });

    // เก็บที่งานอัปโหลดก่อน: ถ้า worker เริ่มทำใหม่หลังจากนี้จะได้ลำดับล่าสุดไปใช้
    const saved = await Upload.updateOne(
      { ...ownUpload(req), status: { $nin: ACTIVE_UPLOAD } },
      { $set: { pageOrder: order } }
    );
    if (!saved.matchedCount) return res.status(409).json({ error: "upload_in_progress" });

    const pages = order.map((n, i) => ({ ...bySource.get(n), pageNo: i + 1, sourceNo: n }));
    // ปกต้องเป็นหน้าแรกเสมอ worker ทำไฟล์ปกไว้เฉพาะจากภาพหน้า 1 ของเวอร์ชันนั้น หน้าอื่นใช้ภาพของหน้านั้นแทน
    const prefix = issue.storagePrefix;
    const { images } = pages[0];
    const cover =
      images.zoom === `${prefix}/pages/1-zoom.webp`
        ? { large: `${prefix}/cover-large.webp`, thumb: `${prefix}/cover-thumb.webp` }
        : { large: images.zoom, thumb: images.read };
    // version เปลี่ยน = worker ทำเวอร์ชันใหม่เสร็จพอดี ห้ามเขียนหน้าเวอร์ชันเก่าทับ
    const updated = await Issue.updateOne({ _id: issue._id, version: issue.version }, { $set: { pages, cover } });
    if (!updated.matchedCount) return res.status(409).json({ error: "upload_in_progress" });

    await audit(req, "issue.pages_reordered", issue._id, { order: issue.pages.map(sourceNoOf) }, { order });
    res.json({ order });
  } catch (e) {
    next(e);
  }
});

// ขั้นตอนอัปโหลด (เหมือนหน้าเครื่องมือเดิมของลูกค้า):
//   1) เพิ่มไฟล์ -> POST /upload-files ขอ signed URL แล้วเบราว์เซอร์ PUT ขึ้น R2 ทันทีทีละไฟล์
//   2) จัดลำดับ/ลบได้ระหว่างนั้น
//   3) กด "รวมไฟล์" -> POST /uploads ส่งรายการ key ตามลำดับ แล้วสั่ง worker แปลงเป็นฉบับ

// ไฟล์พักของแต่ละคนอยู่ใต้ uploads/staging/<member id>/ จึงตรวจได้ว่า key ที่ส่งมาตอนรวมเป็นของผู้ใช้คนนั้นจริง
const stagingPrefix = (req) => `uploads/staging/${req.member.id}/`;
const STAGING_KEY = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

const validFile = (f) =>
  f &&
  typeof f.name === "string" &&
  f.name.length > 0 &&
  f.name.length <= 255 &&
  Number.isInteger(f.size) &&
  f.size > 0 &&
  f.size <= MAX_TOTAL_SIZE &&
  Boolean(FILE_TYPES[f.type]?.test(f.name));

// POST /api/admin/upload-files  { name, size, type } -> { key, putUrl }
router.post("/upload-files", async (req, res, next) => {
  try {
    const f = req.body ?? {};
    if (!validFile(f)) return res.status(400).json({ error: "invalid_file" });
    // key ใช้ uuid + นามสกุลเท่านั้น ไม่เอาชื่อไฟล์ของผู้ใช้ไปเป็น path
    const key = `${stagingPrefix(req)}${crypto.randomUUID()}.${EXT[f.type]}`;
    res.status(201).json({ key, putUrl: await signPut(key, f.type) });
  } catch (e) {
    next(e);
  }
});

// POST /api/admin/uploads  รวมไฟล์ที่อัปขึ้นแล้วตามลำดับ แล้วส่งให้ worker สร้างเป็นเอกสารใหม่
// { issueTitle, category, publishAt?, settings?: { toolbarPosition?: { mobile, desktop }, design? }, editor?, files: [{ key, name, size, type }] }
// วันที่ของเอกสาร = วันที่อัปโหลด (เวลาไทย)
router.post("/uploads", async (req, res, next) => {
  try {
    const { publishAt, files } = req.body ?? {};
    // หมวดหมู่ยังไม่บังคับ (ไม่ส่งมา = worker ใช้รหัส "doc")
    const category = typeof req.body?.category === "string" ? req.body.category.trim().slice(0, 100) || undefined : undefined;
    const issueDate = todayInBangkok();
    const settingsOverride = parseSettings(req.body?.settings);
    if (settingsOverride === null) return res.status(400).json({ error: "invalid_settings" });
    const editor = parseEditor(req.body?.editor);
    if (editor === null) return res.status(400).json({ error: "invalid_editor" });

    let at = defaultPublishAt(issueDate);
    if (publishAt !== undefined && publishAt !== null && publishAt !== "") {
      at = new Date(publishAt);
      if (typeof publishAt !== "string" || Number.isNaN(at.getTime()))
        return res.status(400).json({ error: "invalid_publish_at" });
    }

    if (!Array.isArray(files) || files.length === 0) return res.status(400).json({ error: "no_files" });
    if (files.length > MAX_FILES) return res.status(400).json({ error: "too_many_files" });
    const prefix = stagingPrefix(req);
    const keys = new Set();
    let total = 0;
    for (const f of files) {
      const ownKey =
        typeof f?.key === "string" &&
        f.key.startsWith(prefix) &&
        STAGING_KEY.test(f.key.slice(prefix.length)) &&
        f.key.endsWith(`.${EXT[f.type]}`);
      if (!validFile(f) || !ownKey || keys.has(f.key))
        return res.status(400).json({ error: "invalid_file", file: f?.name ?? null });
      keys.add(f.key);
      total += f.size;
    }
    if (total > MAX_TOTAL_SIZE) return res.status(400).json({ error: "too_large" });

    // ชื่อเรื่อง: ที่ส่งมา หรือชื่อไฟล์แรก (ตัดนามสกุล)
    const sentTitle = typeof req.body?.issueTitle === "string" ? req.body.issueTitle.trim() : "";
    const issueTitle = (sentTitle || files[0].name.replace(/\.[^.]+$/, "").trim() || files[0].name).slice(0, 200);

    // ไฟล์ต้องขึ้น R2 ครบและขนาดตรงกับที่บอกไว้
    for (const f of files) {
      if ((await objectSize(f.key)) !== f.size) return res.status(400).json({ error: "file_missing", file: f.name });
    }

    // ย้ายสำเนาออกจาก staging ไปเป็นต้นฉบับถาวรของงานนี้ (staging ลบทิ้งด้วย lifecycle rule ได้
    // โดยไม่กระทบ "ประมวลผลใหม่") key เรียงตามลำดับหน้า
    const upload = new Upload({
      issueId: new mongoose.Types.ObjectId(),
      issueDate,
      issueTitle,
      category,
      settingsOverride,
      editor,
      publishAt: at,
      files: [],
      status: "queued",
      submittedAt: new Date(),
      createdBy: req.member.id,
    });
    for (const [i, f] of files.entries()) {
      const key = `uploads/${upload._id}/${String(i + 1).padStart(2, "0")}.${EXT[f.type]}`;
      await copyObject(f.key, key);
      upload.files.push({ key, name: f.name, size: f.size, type: f.type });
    }
    await upload.save();

    await audit(req, "issue.upload_submitted", upload.issueId, null, {
      uploadId: String(upload._id),
      files: files.map((f) => f.name),
      publishAt: at,
    });
    const triggered = await runWorker(["upload", String(upload._id)]);
    res.status(201).json({ ...uploadSummary(upload.toObject()), triggered });
  } catch (e) {
    next(e);
  }
});

export default router;
