import { Router } from "express";
import { AuditLog, Issue, Job } from "../models/index.js";
import { signGet } from "../r2.js";
import { requireAdmin } from "../middleware/requireMember.js";

const router = Router();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;
const SIGNED_URL_TTL = Number(process.env.SIGNED_URL_TTL || 300);
const STATUSES = new Set(["ready", "unpublished"]);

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
};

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
router.post("/issues/:date/reprocess", async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });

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

export default router;
