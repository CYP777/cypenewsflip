import { Router } from "express";
import crypto from "node:crypto";
import path from "node:path/posix";
import { pipeline } from "node:stream/promises";
import mongoose from "mongoose";
import sharp from "sharp";
import { AuditLog, Folder, Issue, Job, Upload } from "../models/index.js";
import { mergeImages, mergeSources } from "../mergePdf.js";
import { decryptPage, signPage } from "../pageCrypto.js";
import { accessOf, hashPassword, readPassword, validPassword } from "../issuePassword.js";
import { copyObject, getObjectStream, objectSize, putObject, signGet, signPut } from "../r2.js";
import { requireAdmin } from "../middleware/requireMember.js";
import { runWorker } from "../workerTrigger.js";
import categoriesRouter from "./categories.js";
import foldersRouter, { placedFilter } from "./folders.js";
import { issueSlug, visible } from "./issue.js";
import membersRouter from "./members.js";

const router = Router();
const COVER_THUMB_WIDTH = 300; // เท่ากับค่าเริ่มต้นของ worker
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
// การมองเห็น: สาธารณะ | ต้องใส่รหัสผ่าน (null ตรงกับเอกสารเก่าที่ไม่มีค่านี้ด้วย)
const ACCESS_FILTERS = new Map([
  ["open", { passwordHash: null }],
  ["restrict_password", { passwordHash: { $ne: null } }],
]);
const SEARCH_MAX = 100;
// ชื่อที่ผู้ใช้เห็นในรายการ (ตรงกับ issueLabel ใน frontend/src/lib/issue.js)
const issueDateFormat = new Intl.DateTimeFormat("th-TH", {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const issueLabel = (it) => it.issueTitle || `ฉบับ${issueDateFormat.format(new Date(it.issueDate))}`;
// id ของเอกสารตาม filter ที่ชื่อมีทุกคำใน words (ค้นจากชื่อที่แสดง ไฟล์ที่ไม่มีชื่อจึงค้นด้วยวันที่ได้)
const searchIds = async (Model, filter, words) => {
  const docs = await Model.find(filter, { issueTitle: 1, issueDate: 1 }).lean();
  return docs
    .filter((d) => {
      const label = issueLabel(d).toLowerCase();
      return words.every((w) => label.includes(w));
    })
    .map((d) => d._id);
};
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
// รหัสผ่านสำหรับอ่านจากหน้าสร้าง/แก้ไข -> hash, null = สาธารณะ, undefined = ไม่ได้ส่งมา, false = ไม่ถูกต้อง
const parsePassword = async (password) =>
  password === undefined || password === null ? password : validPassword(password) && hashPassword(password);
// ค่าอื่น (คำอธิบาย คำหลัก เครื่องมือค้นหา) ที่หน้าอ่านยังไม่ใช้ ส่งมาครบทั้งชุดเช่นกัน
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
router.use("/categories", categoriesRouter);

const audit = (req, action, issueId, before, after) =>
  AuditLog.create({
    actor: { type: "user", id: req.member.id },
    action,
    targetType: "issue",
    targetId: String(issueId),
    before,
    after,
  });

// ไม่มี md5 = รอ worker ประมวลผลใหม่รอบถัดไป
const reprocessPending = (it) => Boolean(it.sourceFile) && !it.sourceFile.md5;
// งานอัปโหลดของฉบับนี้ที่รอหรือกำลังประมวลผล รวมไฟล์ที่กำลังจะแทนที่ฉบับจาก Drive ซึ่งฉบับยังไม่อ้างถึง
const activeUpload = (issueId) => ({ issueId, status: { $in: ACTIVE_UPLOAD }, deletedAt: null });

const toSummary = async (it) => ({
  id: it._id,
  issueDate: it.issueDate,
  issueTitle: it.issueTitle ?? null,
  category: it.category ?? null,
  daily: Boolean(it.daily),
  status: it.status,
  access: accessOf(it),
  publishAt: it.publishAt,
  pageCount: it.pageCount ?? 0,
  version: it.version ?? 0,
  fileName: it.sourceFile?.name ?? null,
  reprocessPending: reprocessPending(it),
  // มาจากการอัปโหลดในหน้า Admin: ประมวลผลใหม่ได้ทันทีจากไฟล์เดิมใน R2
  fromUpload: Boolean(it.sourceFile?.uploadId),
  lastError: it.lastError ?? null,
  updatedAt: it.updatedAt,
  coverThumbUrl: it.cover?.thumb ? await signGet(it.cover.thumb, SIGNED_URL_TTL) : null,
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
  "sourceFile.uploadId": 1,
  passwordHash: 1,
};

// slug ของฉบับที่ผู้อ่านเปิดได้แล้ว (ต้องโหลด code มาด้วย) null = ยังเปิดไม่ได้
const publicSlug = (it) => (it?.status === "ready" && it.publishAt <= new Date() ? issueSlug(it) : null);

const uploadSummary = (u) => ({
  id: u._id,
  issueId: u.issueId,
  issueDate: u.issueDate,
  issueTitle: u.issueTitle ?? null,
  category: u.category ?? null,
  publishAt: u.publishAt,
  status: u.status,
  access: accessOf(u),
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
// source=drive = ดึงมาจาก Google Drive, source=upload = ที่ผู้ใช้คนนี้อัปโหลด, ไม่ส่ง = ทั้งหมด (ไม่รวมไฟล์ในถังขยะ)
// -> { items, total, page, limit } แต่ละรายการมี slug (null = ผู้อ่านยังเปิดไม่ได้)
//    upload = งานอัปโหลด (null = มาจาก Drive) upload.own = เป็นของผู้ใช้คนนี้ และ fromDrive = มาจาก Drive
const RECENT_FILTERS = new Map([
  [undefined, async () => ({ "sourceFile.uploadId": { $nin: await Upload.distinct("_id", { deletedAt: { $ne: null } }) } })],
  ["drive", async () => ({ "sourceFile.driveFileId": { $exists: true } })],
  [
    "upload",
    async (req) => ({
      "sourceFile.uploadId": { $in: await Upload.distinct("_id", { createdBy: req.member.id, deletedAt: null }) },
    }),
  ],
]);
router.get("/recent", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const recentFilter = RECENT_FILTERS.get(req.query.source);
    if (!recentFilter) return res.status(400).json({ error: "invalid_source" });
    const filter = await recentFilter(req);
    const [list, total] = await Promise.all([
      Issue.find(filter, { ...SUMMARY_FIELDS, code: 1, "sourceFile.driveFileId": 1 })
        .sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Issue.countDocuments(filter),
    ]);
    const uploads = await Upload.find({
      _id: { $in: list.map((it) => it.sourceFile?.uploadId).filter(Boolean) },
      deletedAt: null,
    }).lean();
    const byId = new Map(uploads.map((u) => [String(u._id), u]));
    const folders = await Folder.find({ createdBy: req.member.id, issueIds: { $in: list.map((it) => it._id) } }).lean();
    const placedIn = new Map(folders.flatMap((f) => f.issueIds.map((id) => [String(id), f._id])));
    const active = new Set((await Upload.distinct("issueId", activeUpload({ $in: list.map((it) => it._id) }))).map(String));
    const items = await Promise.all(
      list.map(async (it) => {
        const upload = byId.get(String(it.sourceFile?.uploadId));
        const own = Boolean(upload) && isOwn(req, upload);
        return {
          ...(await toSummary(it)),
          reprocessPending: reprocessPending(it) || active.has(String(it._id)),
          slug: publicSlug(it),
          upload: upload ? { ...uploadSummary(upload), own } : null,
          folderId: (own ? upload.folderId : placedIn.get(String(it._id))) ?? null, // โฟลเดอร์ของผู้ใช้คนนี้
          fromDrive: Boolean(it.sourceFile?.driveFileId),
        };
      })
    );
    res.json({ items, total, page, limit });
  } catch (e) {
    next(e);
  }
});

// GET /api/admin/issues/:id/cover  ลิงก์ดาวน์โหลดภาพปกขนาดใหญ่ไปขึ้นเว็บไซต์ (ฉบับของทุกคน รวมที่ยังไม่เผยแพร่) -> { url }
router.get("/issues/:id/cover", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const issue = await Issue.findById(req.params.id, { issueTitle: 1, issueDate: 1, "cover.large": 1 }).lean();
    if (!issue?.cover?.large) return res.status(404).json({ error: "not_found" });
    res.set("Cache-Control", "no-store");
    res.json({ url: await signGet(issue.cover.large, SIGNED_URL_TTL, `${issueLabel(issue)}-cover.webp`) });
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

    // worker ใช้เวลาจากงานอัปโหลดเขียนทับฉบับตอนจบ: แก้ที่งานด้วย และรอก่อนถ้ากำลังประมวลผล (เหมือน PATCH /uploads/:id)
    if (set.publishAt) {
      const uploadId = (await Issue.findById(id, { "sourceFile.uploadId": 1 }).lean())?.sourceFile?.uploadId;
      const updated =
        uploadId && (await Upload.updateOne({ _id: uploadId, status: { $ne: "processing" } }, { $set: { publishAt: set.publishAt } }));
      if (updated?.matchedCount === 0 && (await Upload.exists({ _id: uploadId })))
        return res.status(409).json({ error: "upload_in_progress" });
      // ฉบับจาก Drive ที่กำลังถูกแทนที่: งานคัดลอกเวลาไปแล้ว
      if (!uploadId && (await Upload.exists(activeUpload(id)))) return res.status(409).json({ error: "upload_in_progress" });
    }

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
// งานอัปโหลดที่ล้มเหลวตั้งแต่ครั้งแรกยังไม่มีฉบับ แต่จอง id ของฉบับไว้แล้ว จึงสั่งใหม่ด้วย id เดียวกันได้
router.post("/issues/:id/reprocess", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });

    const current = await Issue.findById(id, SUMMARY_FIELDS).lean();
    const uploadId = current
      ? current.sourceFile?.uploadId
      : (await Upload.findOne({ issueId: id, deletedAt: null }, { _id: 1 }).lean())?._id;
    if (!current && !uploadId) return res.status(404).json({ error: "not_found" });
    if (uploadId) {
      if (await Upload.exists({ issueId: id, status: { $in: ACTIVE_UPLOAD } }))
        return res.status(409).json({ error: "upload_in_progress" });
      const upload = await Upload.findByIdAndUpdate(
        uploadId,
        { $set: { status: "queued", error: null, submittedAt: new Date() } },
        { new: true }
      ).lean();
      if (!upload) return res.status(404).json({ error: "upload_not_found" });
      await audit(req, "issue.reprocess_requested", id, null, { uploadId: String(upload._id) });
      const triggered = await runWorker(["upload", String(upload._id)]);
      return res.json({ ...(current && (await toSummary(current))), upload: uploadSummary(upload), triggered });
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

// GET /api/admin/uploads?page=1&limit=10[&trash=1][&folder=<id>|root][&sort=][&publish=][&access=][&createdFrom=][&title=][&q=]  งานอัปโหลดของผู้ใช้คนนี้
// folder=<id> รวมไฟล์จาก Drive และของคนอื่น (own = false) ที่ผู้ใช้คนนี้จัดเข้าโฟลเดอร์ไว้ด้วย
// trash=1 = เฉพาะที่อยู่ในถังขยะ, ไม่ส่ง = เฉพาะที่ยังไม่ถูกลบ (เอกสารเก่าไม่มี deletedAt นับว่ายังไม่ถูกลบ)
// folder=root = เฉพาะที่อยู่นอกโฟลเดอร์, ไม่ส่ง = ทุกโฟลเดอร์
// sort=newest (ค่าเริ่มต้น) | oldest | name | name-desc
// publish=published | scheduled | unpublished | not_ready, ไม่ส่ง = ทุกสถานะ
// access=open | restrict_password, ไม่ส่ง = ทั้งหมด
// title= ชื่อตรงทั้งชื่อ (หน้าแก้ไขใช้หาไฟล์จาก URL)
// q= คำค้นในชื่อที่แสดง (ทุกคำต้องเจอ) ถ้าไม่ส่ง folder จะรวมไฟล์จาก Drive และของคนอื่นในทุกโฟลเดอร์ของผู้ใช้คนนี้ด้วย
// createdFrom=YYYY-MM-DD ตามเวลาไทย = สร้างตั้งแต่วันนั้นเป็นต้นมา
// -> { items, total, page, limit } แต่ละรายการมี slug (null = ผู้อ่านยังเปิดไม่ได้)
router.get("/uploads", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const trash = req.query.trash === "1";
    const { folder, sort = "newest", publish, access, createdFrom, title, q = "" } = req.query;
    if (folder !== undefined && folder !== "root" && !mongoose.isObjectIdOrHexString(folder))
      return res.status(400).json({ error: "invalid_folder" });
    if (!UPLOAD_SORTS.has(sort)) return res.status(400).json({ error: "invalid_sort" });
    if (publish !== undefined && !PUBLISH_FILTERS.has(publish)) return res.status(400).json({ error: "invalid_publish" });
    if (access !== undefined && !ACCESS_FILTERS.has(access)) return res.status(400).json({ error: "invalid_access" });
    if (title !== undefined && typeof title !== "string") return res.status(400).json({ error: "invalid_title" });
    if (typeof q !== "string" || q.length > SEARCH_MAX) return res.status(400).json({ error: "invalid_query" });
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const from = createdFrom === undefined ? undefined : bangkokMidnight(createdFrom);
    if (from === null) return res.status(400).json({ error: "invalid_date" });
    const filter = {
      createdBy: req.member.id,
      deletedAt: trash ? { $ne: null } : null,
      ...(folder && { folderId: folder === "root" ? null : new mongoose.Types.ObjectId(folder) }),
      ...(from && { createdAt: { $gte: from } }),
      ...(title !== undefined && { issueTitle: title }),
      ...ACCESS_FILTERS.get(access),
    };
    if (words.length) filter._id = { $in: await searchIds(Upload, filter, words) };
    // ฉบับจาก Drive/ของคนอื่นที่จัดไว้ในโฟลเดอร์นี้ หรือทุกโฟลเดอร์เมื่อค้นหา (null = ไม่มี)
    let placed = null;
    const placedIn = new Map(); // id ของฉบับ -> id ของโฟลเดอร์
    if ((folder ? folder !== "root" : words.length) && !trash && publish !== "not_ready") {
      const targets = await Folder.find({ ...(folder && { _id: folder }), createdBy: req.member.id }, { issueIds: 1 }).lean();
      for (const f of targets) for (const id of f.issueIds ?? []) placedIn.set(String(id), f._id);
      const issueIds = targets.flatMap((f) => f.issueIds ?? []);
      if (issueIds.length) {
        placed = {
          ...(await placedFilter(req, issueIds)),
          ...(from && { createdAt: { $gte: from } }),
          ...(title !== undefined && { issueTitle: title }),
          ...(publish && PUBLISH_FILTERS.get(publish)()),
          ...ACCESS_FILTERS.get(access),
        };
        if (words.length) placed._id = { $in: await searchIds(Issue, placed, words) };
      }
    }
    if (publish) {
      const issueIds = await Upload.distinct("issueId", filter);
      const matched = await Issue.distinct("_id", { _id: { $in: issueIds }, ...PUBLISH_FILTERS.get(publish)() });
      filter.issueId = publish === "not_ready" ? { $nin: matched } : { $in: matched };
    }
    // เรียงและแบ่งหน้ารวมกันทั้งสองแหล่ง แล้วค่อยโหลดข้อมูลเฉพาะหน้าที่ขอ
    const keys = { createdAt: 1, issueTitle: 1 };
    const query = Upload.aggregate([
      { $match: filter },
      { $project: keys },
      ...(placed
        ? [
            {
              $unionWith: {
                coll: Issue.collection.name,
                pipeline: [{ $match: placed }, { $project: { ...keys, placed: { $literal: true } } }],
              },
            },
          ]
        : []),
      { $sort: UPLOAD_SORTS.get(sort) },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]);
    // เรียงชื่อแบบไทยและนับเลข (ฉบับ 2 ก่อน ฉบับ 10) เหมือนรายการโฟลเดอร์
    if (sort.startsWith("name")) query.collation({ locale: "th", numericOrdering: true });
    const [rows, ownTotal, placedTotal] = await Promise.all([
      query,
      Upload.countDocuments(filter),
      placed ? Issue.countDocuments(placed) : 0,
    ]);
    const total = ownTotal + placedTotal;
    const placedIds = rows.filter((r) => r.placed).map((r) => r._id);
    const uploads = await Upload.find({
      $or: [{ _id: { $in: rows.filter((r) => !r.placed).map((r) => r._id) } }, { issueId: { $in: placedIds }, deletedAt: null }],
    }).lean();
    // ภาพปกและสถานะการเผยแพร่มาจากฉบับที่งานนี้สร้าง (ยังไม่เสร็จ/ล้มเหลว = ยังไม่มีฉบับ -> null)
    const issues = await Issue.find(
      { _id: { $in: [...placedIds, ...uploads.map((u) => u.issueId)] } },
      { ...SUMMARY_FIELDS, code: 1, createdAt: 1 }
    ).lean();
    const issueById = new Map(issues.map((it) => [String(it._id), it]));
    const uploadById = new Map(uploads.map((u) => [String(u._id), u]));
    const active = new Set(uploads.filter((u) => ACTIVE_UPLOAD.includes(u.status)).map((u) => String(u.issueId)));
    const items = await Promise.all(
      rows.map(async (row) => {
        const upload = uploadById.get(String(row.placed ? issueById.get(String(row._id))?.sourceFile?.uploadId : row._id));
        const issue = issueById.get(String(row.placed ? row._id : upload?.issueId));
        const thumb = issue?.cover?.thumb;
        return {
          ...(upload ? { ...uploadSummary(upload), own: !row.placed } : driveSummary(issue)),
          ...(row.placed && { folderId: placedIn.get(String(row._id)) ?? null }),
          slug: publicSlug(issue),
          ...(issue && { publishAt: issue.publishAt, reprocessPending: reprocessPending(issue) || active.has(String(issue._id)) }),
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
// งานอัปโหลดของใครก็ได้: ทุกคนในหน้า Admin แก้ค่าและจัดเรียงหน้าได้ ส่วนลบและดาวน์โหลดเป็นของเจ้าของ
const anyUpload = (req) => ({ _id: req.params.id, deletedAt: null });
const isOwn = (req, upload) => upload.createdBy === req.member.id;
// ฉบับจาก Google Drive ไม่มีงานอัปโหลดและไม่มีเจ้าของ: แก้ได้ทุกคนเช่นกัน โดยใช้ id ของฉบับแทน id งานอัปโหลด
// (ดู แก้ค่า และจัดเรียงหน้า ส่วนลบและดาวน์โหลดมีเฉพาะงานอัปโหลด จัดเข้าโฟลเดอร์ดู PUT /folders/issues/:id)
const driveIssue = (req) => ({ _id: req.params.id, "sourceFile.driveFileId": { $exists: true } });
const driveSummary = (it) => ({
  id: it._id,
  issueId: it._id,
  issueDate: it.issueDate,
  issueTitle: it.issueTitle ?? null,
  category: it.category ?? null,
  publishAt: it.publishAt,
  access: accessOf(it),
  status: "done", // มีฉบับแล้ว = แปลงเสร็จแล้ว
  error: null,
  version: it.version ?? null,
  pageCount: it.pageCount ?? null,
  createdAt: it.createdAt,
  folderId: null,
  fromDrive: true,
});

// GET /api/admin/uploads/:id  ข้อมูลสำหรับหน้าแก้ไข (งานอัปโหลดของทุกคน หรือฉบับจาก Drive) own = เป็นของผู้ใช้คนนี้
// slug = null ถ้าผู้อ่านยังเปิดไม่ได้, pages ว่าง = ยังประมวลผลไม่เสร็จ
// sources: ไฟล์ต้นฉบับตามลำดับ ใช้ทำตัวอย่างเมื่อยังไม่มี pages (url = null คือ PDF ให้ขอจาก /files/:index)
router.get("/uploads/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(anyUpload(req)).lean();
    const issue = await (upload ? Issue.findById(upload.issueId) : Issue.findOne(driveIssue(req))).lean();
    if (!upload && !issue) return res.status(404).json({ error: "not_found" });
    const published = issue && (await Issue.exists({ _id: issue._id, ...visible() }));
    const { settingsOverride, editor, passwordHash } = upload ?? issue;
    res.json({
      ...(upload ? { ...uploadSummary(upload), own: isOwn(req, upload) } : driveSummary(issue)),
      toolbarPosition: settingsOverride?.toolbarPosition ?? null,
      design: settingsOverride?.design ?? null,
      editor: editor ?? null,
      // ทุกคนในหน้า Admin แก้รหัสได้อยู่แล้วจึงดูได้ null = ไม่มีรหัส หรือแสดงไม่ได้
      password: readPassword(passwordHash),
      slug: published ? issueSlug(issue) : null,
      viewer: req.member.label,
      sources: !upload || issue?.pages?.length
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

// PDF รวมทุกหน้าของงานอัปโหลดตามลำดับหน้าปัจจุบัน -> key ใน R2, null = ยังทำไม่ได้
// รวมครั้งแรกครั้งเดียวแล้วเก็บไว้ข้างไฟล์ต้นฉบับ: ไฟล์ที่แทนที่อยู่คนละโฟลเดอร์ และลำดับหน้าใหม่ได้ key ใหม่
async function mergedPdfKey(upload) {
  const { files, pageOrder } = upload;
  const reordered = pageOrder?.some((no, i) => no !== i + 1);
  if (files.length === 1 && files[0].type === "application/pdf" && !reordered) return files[0].key;

  const orderHash = crypto.createHash("md5").update(reordered ? pageOrder.join() : "").digest("hex");
  const key = `${path.dirname(files[0].key)}/merged-${orderHash}.pdf`;
  if ((await objectSize(key)) !== null) return key;

  const loader = (k) => async () => (await getObjectStream(k)).body.transformToByteArray();
  let pdf;
  try {
    pdf = await mergeSources(files.map((f) => ({ type: f.type, load: loader(f.key) })), pageOrder);
  } catch (e) {
    // PDF ที่ล็อกสิทธิ์ไว้หรือโครงสร้างไม่ปกติ: ใช้ภาพที่ worker แปลงไว้แทน
    console.warn(`merge upload ${upload._id}: ${e.message}`);
    if (upload.status !== "done") return null; // ภาพที่มีอาจเป็นของไฟล์ชุดก่อนที่ถูกแทนที่
    const issue = await Issue.findOne({ _id: upload.issueId, "sourceFile.uploadId": upload._id }, { pages: 1, encKey: 1 }).lean();
    if (!issue?.pages?.length) return null;
    pdf = await mergeImages(
      issue.pages.map(({ images: { zoom } }) => async () => {
        const bytes = await loader(zoom)();
        return issue.encKey ? decryptPage(issue.encKey, zoom, bytes) : bytes;
      })
    );
  }
  await putObject(key, pdf, "application/pdf");
  return key;
}

// GET /api/admin/uploads/:id/download  ลิงก์ดาวน์โหลด PDF รวมทุกหน้า (ของตัวเองเท่านั้น) -> { url }
router.get("/uploads/:id/download", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(ownUpload(req)).lean();
    if (!upload) return res.status(404).json({ error: "not_found" });
    const key = await mergedPdfKey(upload);
    if (!key) return res.status(409).json({ error: "pdf_unavailable" });
    res.json({ url: await signGet(key, SIGNED_URL_TTL, `${issueLabel(upload)}.pdf`) });
  } catch (e) {
    next(e);
  }
});

// GET /api/admin/uploads/:id/files/:index  PDF ต้นฉบับ สำหรับตัวอย่างในหน้าแก้ไข
// ส่งผ่าน API เพื่อไม่ให้มี signed URL ของต้นฉบับหลุดออกไป
router.get("/uploads/:id/files/:index", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(anyUpload(req), { files: 1 }).lean();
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

// GET /api/admin/uploads/:id/pages/:pageNo?size=read|zoom&pk=  ภาพตัวอย่างในหน้าแก้ไข
// /api/issues ให้เฉพาะฉบับที่เผยแพร่แล้ว เจ้าของต้องดูฉบับที่ยังไม่เผยแพร่ได้ด้วย
router.get("/uploads/:id/pages/:pageNo", async (req, res, next) => {
  try {
    const { size = "read" } = req.query;
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    if (size !== "read" && size !== "zoom") return res.status(400).json({ error: "invalid_size" });
    const upload = await Upload.findOne(anyUpload(req), { issueId: 1 }).lean();
    const issue = await Issue.findOne(upload ? { _id: upload.issueId } : driveIssue(req), { pages: 1, encKey: 1 }).lean();
    const page = issue?.pages.find((p) => p.pageNo === Number(req.params.pageNo));
    if (!page) return res.status(404).json({ error: "not_found" });
    const image = await signPage(issue, page.images[size], req.query.pk, SIGNED_URL_TTL);
    if (!image) return res.status(400).json({ error: "invalid_public_key" });
    res.set("Cache-Control", "no-store");
    res.json(image);
  } catch (e) {
    next(e);
  }
});

// PATCH /api/admin/uploads/:id  (งานอัปโหลดของทุกคน หรือฉบับจาก Drive; folderId เฉพาะของตัวเอง) ส่งเฉพาะค่าที่ต้องการแก้
// { folderId?: <id> | null, issueTitle?, category?, settings?: { toolbarPosition?: { mobile, desktop }, design? }, editor?, password?: string | null }
// password: ตั้งรหัสผ่านสำหรับอ่าน, null = สาธารณะ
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
    const passwordHash = await parsePassword(req.body?.password);
    if (passwordHash === false) return res.status(400).json({ error: "invalid_password" });
    if (passwordHash !== undefined) content.passwordHash = passwordHash;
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
    // folderId ของงานอัปโหลดเป็นของเจ้าของ คนอื่นจัดเข้าโฟลเดอร์ตัวเองผ่าน PUT /folders/issues/:id
    const target = folderId === undefined ? anyUpload(req) : ownUpload(req);
    const before = await Upload.findOneAndUpdate(
      { ...target, ...(editing && { status: { $ne: "processing" } }) },
      { $set: set },
      { returnDocument: "before" }
    ).lean();
    const auditEdit = (issueId, { issueTitle, category, settingsOverride, passwordHash: oldHash }) => {
      const { toolbarPosition, design } = settingsOverride ?? {};
      const old = { issueTitle, category, toolbarPosition, design, access: accessOf({ passwordHash: oldHash }) };
      return audit(req, "issue.edited", issueId, old, {
        ...old,
        ...(content.issueTitle && { issueTitle: content.issueTitle }),
        ...(content.category && { category: content.category }),
        ...parsed,
        ...(passwordHash !== undefined && { access: accessOf({ passwordHash }), passwordChanged: Boolean(passwordHash) }),
      });
    };
    if (!before) {
      if (editing && (await Upload.exists(target))) return res.status(409).json({ error: "upload_in_progress" });
      // worker ไม่เขียนทับค่าพวกนี้ของฉบับจาก Drive จึงแก้ได้ตลอด ยกเว้นตอนกำลังแทนที่ด้วยไฟล์ที่อัปโหลด
      if (editing && (await Upload.exists(activeUpload(id)))) return res.status(409).json({ error: "upload_in_progress" });
      const issue =
        folderId === undefined
          ? await Issue.findOneAndUpdate(driveIssue(req), { $set: set }, { returnDocument: "before" }).lean()
          : null;
      if (!issue) return res.status(404).json({ error: "not_found" });
      if (editing) await auditEdit(issue._id, issue);
      return res.json(driveSummary({ ...issue, ...set }));
    }
    if (editing) {
      await Issue.updateOne({ _id: before.issueId }, { $set: content });
      await auditEdit(before.issueId, before);
    }
    res.json({ ...uploadSummary({ ...before, ...set }), own: isOwn(req, before) });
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

// ปกจากภาพซูมที่เข้ารหัสของหน้าอื่นที่ไม่ใช่หน้า 1 ของ worker (ปกไม่เข้ารหัส: แสดงด้วย <img> และดาวน์โหลดไปใช้ได้)
async function createCover({ storagePrefix, encKey }, { sourceNo, images }) {
  const { body } = await getObjectStream(images.zoom);
  const large = decryptPage(encKey, images.zoom, await body.transformToByteArray());
  const cover = {
    large: `${storagePrefix}/cover-large-${sourceNo}.webp`,
    thumb: `${storagePrefix}/cover-thumb-${sourceNo}.webp`,
  };
  const thumb = await sharp(large).resize({ width: COVER_THUMB_WIDTH, withoutEnlargement: true }).webp().toBuffer();
  await Promise.all([putObject(cover.large, large, "image/webp"), putObject(cover.thumb, thumb, "image/webp")]);
  return cover;
}

// PUT /api/admin/uploads/:id/page-order  { order: [sourceNo, ...] }  จัดเรียงหน้า (งานอัปโหลดของทุกคน หรือฉบับจาก Drive)
// order ต้องมีทุกหน้าครบ หน้าละครั้ง
router.put("/uploads/:id/page-order", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "invalid_id" });
    const upload = await Upload.findOne(anyUpload(req), { issueId: 1 }).lean();
    // ฉบับอาจถูกแทนที่ด้วยไฟล์อื่นไปแล้ว (Drive หรืองานอัปโหลดอื่น)
    const issue = await Issue.findOne(
      upload ? { _id: upload.issueId, "sourceFile.uploadId": upload._id } : driveIssue(req),
      { pages: 1, cover: 1, storagePrefix: 1, version: 1, encKey: 1 }
    ).lean();
    if (!upload && !issue) return res.status(404).json({ error: "not_found" });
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
    // (ฉบับจาก Drive: worker อ่านลำดับจาก pages ของฉบับเอง)
    if (upload) {
      const saved = await Upload.updateOne(
        { ...anyUpload(req), status: { $nin: ACTIVE_UPLOAD } },
        { $set: { pageOrder: order } }
      );
      if (!saved.matchedCount) return res.status(409).json({ error: "upload_in_progress" });
    }

    const pages = order.map((n, i) => ({ ...bySource.get(n), pageNo: i + 1, sourceNo: n }));
    // ปกต้องเป็นหน้าแรกเสมอ worker ทำไฟล์ปกไว้เฉพาะจากภาพหน้า 1 ของเวอร์ชันนั้น หน้าอื่นใช้ภาพของหน้านั้นแทน
    const prefix = issue.storagePrefix;
    const { images } = pages[0];
    const cover =
      images.thumb === `${prefix}/pages/1-thumb.webp`
        ? { large: `${prefix}/cover-large.webp`, thumb: `${prefix}/cover-thumb.webp` }
        : issue.encKey
          ? await createCover(issue, pages[0])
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

// ตรวจรายการไฟล์ที่จะรวม: เป็นไฟล์พักของผู้ใช้คนนี้ ไม่เกินเพดาน และขึ้น R2 ครบตามขนาดที่บอกไว้
// คืน { error, file? } หรือ null = ใช้ได้
async function stagedFilesError(req, files) {
  if (!Array.isArray(files) || files.length === 0) return { error: "no_files" };
  if (files.length > MAX_FILES) return { error: "too_many_files" };
  const prefix = stagingPrefix(req);
  const keys = new Set();
  let total = 0;
  for (const f of files) {
    const ownKey =
      typeof f?.key === "string" &&
      f.key.startsWith(prefix) &&
      STAGING_KEY.test(f.key.slice(prefix.length)) &&
      f.key.endsWith(`.${EXT[f.type]}`);
    if (!validFile(f) || !ownKey || keys.has(f.key)) return { error: "invalid_file", file: f?.name ?? null };
    keys.add(f.key);
    total += f.size;
  }
  if (total > MAX_TOTAL_SIZE) return { error: "too_large" };
  for (const f of files) if ((await objectSize(f.key)) !== f.size) return { error: "file_missing", file: f.name };
  return null;
}

// ย้ายสำเนาออกจาก staging ไปเป็นต้นฉบับถาวรใต้ dir (staging ลบทิ้งด้วย lifecycle rule ได้
// โดยไม่กระทบ "ประมวลผลใหม่") key เรียงตามลำดับหน้า -> ค่าของ Upload.files
async function keepStagedFiles(files, dir) {
  const kept = [];
  for (const [i, f] of files.entries()) {
    const key = `${dir}/${String(i + 1).padStart(2, "0")}.${EXT[f.type]}`;
    await copyObject(f.key, key);
    kept.push({ key, name: f.name, size: f.size, type: f.type });
  }
  return kept;
}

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
// { issueTitle, category, publishAt?, settings?: { toolbarPosition?: { mobile, desktop }, design? }, editor?, password?, files: [{ key, name, size, type }] }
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
    const passwordHash = await parsePassword(req.body?.password);
    if (passwordHash === false) return res.status(400).json({ error: "invalid_password" });

    let at = defaultPublishAt(issueDate);
    if (publishAt !== undefined && publishAt !== null && publishAt !== "") {
      at = new Date(publishAt);
      if (typeof publishAt !== "string" || Number.isNaN(at.getTime()))
        return res.status(400).json({ error: "invalid_publish_at" });
    }

    const invalid = await stagedFilesError(req, files);
    if (invalid) return res.status(400).json(invalid);

    // ชื่อเรื่อง: ที่ส่งมา หรือชื่อไฟล์แรก (ตัดนามสกุล)
    const sentTitle = typeof req.body?.issueTitle === "string" ? req.body.issueTitle.trim() : "";
    const issueTitle = (sentTitle || files[0].name.replace(/\.[^.]+$/, "").trim() || files[0].name).slice(0, 200);

    const upload = new Upload({
      issueId: new mongoose.Types.ObjectId(),
      issueDate,
      issueTitle,
      category,
      settingsOverride,
      editor,
      passwordHash,
      publishAt: at,
      files: [],
      status: "queued",
      submittedAt: new Date(),
      createdBy: req.member.id,
    });
    upload.files = await keepStagedFiles(files, `uploads/${upload._id}`);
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

// POST /api/admin/issues/:id/replace  { files: [{ key, name, size, type }] } -> { upload, triggered }
// แทนที่ไฟล์ของฉบับโดยคงลิงก์ ชื่อ และการตั้งค่าเดิม (ทุกคนในหน้า Admin ทำได้เหมือนการแก้ไข)
// worker ทำเป็นเวอร์ชันใหม่ ระหว่างนั้นหรือถ้าไม่สำเร็จ ผู้อ่านยังเปิดเวอร์ชันเดิมได้
// ลำดับหน้าที่จัดไว้เป็นของไฟล์เดิม จึงเริ่มจากลำดับตามไฟล์ใหม่
// ฉบับจาก Drive ได้งานอัปโหลดของผู้ใช้คนนี้: หลังจากนั้นไฟล์ใน Drive จะใช้แทนเฉพาะเมื่อแก้ไขหลังการแทนที่นี้
router.post("/issues/:id/replace", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: "invalid_id" });
    const { files } = req.body ?? {};
    const issue = await Issue.findById(id).lean();
    const fromUpload = issue?.sourceFile?.uploadId;
    // ไม่มี uploadId = ฉบับจาก Drive (อาจมีงานแทนที่ครั้งก่อนที่ล้มเหลว ให้ใช้งานเดิม) หรืองานที่ล้มเหลวตั้งแต่ครั้งแรก
    const current = await Upload.findOne({ ...(fromUpload ? { _id: fromUpload } : { issueId: id }), deletedAt: null })
      .sort({ createdAt: -1 })
      .lean();
    if (!current && (!issue || fromUpload)) return res.status(404).json({ error: "not_found" });
    if (await Upload.exists(activeUpload(id))) return res.status(409).json({ error: "upload_in_progress" });

    const invalid = await stagedFilesError(req, files);
    if (invalid) return res.status(400).json(invalid);

    // แต่ละครั้งอยู่คนละโฟลเดอร์ ไฟล์ชุดเดิมไม่ถูกเขียนทับ
    const uploadId = current?._id ?? new mongoose.Types.ObjectId();
    const set = {
      files: await keepStagedFiles(files, `uploads/${uploadId}/${crypto.randomUUID()}`),
      status: "queued",
      error: null,
      submittedAt: new Date(),
      // worker เขียนค่าของงานทับฉบับตอนจบ จึงต้องเริ่มจากค่าล่าสุดของฉบับ
      ...(issue &&
        !fromUpload && {
          issueDate: issue.issueDate,
          issueTitle: issue.issueTitle,
          category: issue.category,
          publishAt: issue.publishAt,
          settingsOverride: issue.settingsOverride,
          editor: issue.editor,
          passwordHash: issue.passwordHash ?? null,
        }),
    };
    let upload;
    if (current) {
      upload = await Upload.findOneAndUpdate(
        { _id: uploadId, deletedAt: null, status: { $nin: ACTIVE_UPLOAD } },
        { $set: set, $unset: { pageOrder: "" } },
        { returnDocument: "after" }
      ).lean();
      if (!upload) return res.status(409).json({ error: "upload_in_progress" });
    } else {
      const folder = await Folder.findOne({ createdBy: req.member.id, issueIds: id }, { _id: 1 }).lean();
      upload = (
        await Upload.create({ _id: uploadId, issueId: id, ...set, createdBy: req.member.id, folderId: folder?._id ?? null })
      ).toObject();
    }

    await audit(
      req,
      "issue.replace_requested",
      id,
      { version: issue?.version ?? null, files: current?.files.map((f) => f.name) ?? [issue.sourceFile?.name ?? null] },
      { uploadId: String(uploadId), files: files.map((f) => f.name) }
    );
    const triggered = await runWorker(["upload", String(uploadId)]);
    res.json({ upload: uploadSummary(upload), triggered });
  } catch (e) {
    next(e);
  }
});

export default router;
