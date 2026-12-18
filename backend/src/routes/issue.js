import { Router } from 'express';
import { Issue } from '../models/index.js';
import { signGet } from '../r2.js';
import { requireMember } from '../middleware/requireMember.js';
import { rateLimitPerMember } from '../middleware/rateLimit.js';

const router = Router();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;
// Signed URL อายุ 5 นาที (PLAN ข้อ 9)
const SIGNED_URL_TTL = Number(process.env.SIGNED_URL_TTL || 300);
const PAGE_SIZES = new Set(["read", "zoom"]);
// ราว 2 หน้าต่อวินาทีต่อเนื่อง 1 นาที ซึ่งพอสำหรับการพลิกอ่านปกติ
const pageLimiter = rateLimitPerMember({
  limit: Number(process.env.PAGE_RATE_LIMIT || 120),
  windowMs: 60_000,
});

// ฉบับที่เผยแพร่แล้ว
const visible = () => ({ status: "ready", publishAt: { $lte: new Date() } });
const findIssue = (date) =>
  Issue.findOne({ issueDate: date, ...visible() }, { issueDate: 1, pageCount: 1, pages: 1 }).lean();

// GET /api/issues?month=2026-11&limit=31
router.get("/", requireMember, async (req, res, next) => {
  try {
    const filter = visible();
    if (req.query.month) {
      if (!ISO_MONTH.test(req.query.month)) return res.status(400).json({ error: "invalid month" });
      filter.issueDate = { $regex: `^${req.query.month}-` };
    }
    const limit = Math.min(Number(req.query.limit) || 31, 100);

    const list = await Issue.find(filter, { issueDate: 1, pageCount: 1, cover: 1 })
      .sort({ issueDate: -1 })
      .limit(limit)
      .lean();

    res.json(
      await Promise.all(
        list.map(async (li) => ({
          issueDate: li.issueDate,
          pageCount: li.pageCount,
          coverThumbUrl: await signGet(li.cover.thumb, SIGNED_URL_TTL),
        }))
      )
    );
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/latest
router.get("/latest", requireMember, async (_req, res, next) => {
  try {
    const latest = await Issue.findOne(visible(), { issueDate: 1, pageCount: 1, cover: 1 })
      .sort({ issueDate: -1 })
      .lean();
    if (!latest) return res.status(404).json({ error: "no_issue" });

    res.json({
      issueDate: latest.issueDate,
      pageCount: latest.pageCount,
      coverThumbUrl: await signGet(latest.cover.thumb, SIGNED_URL_TTL),
    });
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/:date/pages
// คืนเฉพาะข้อมูลหน้าและ thumb ส่วนภาพ read/zoom ต้องขอทีละหน้า (ดู route ถัดไป)
router.get("/:date/pages", requireMember, async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });

    const issue = await findIssue(date);
    if (!issue) return res.status(404).json({ error: "not_found" });

    const pages = await Promise.all(
      issue.pages.map(async (page) => ({
        pageNo: page.pageNo,
        width: page.width,
        height: page.height,
        thumb: await signGet(page.images.thumb, SIGNED_URL_TTL),
      }))
    );
    res.set("Cache-Control", "no-store");
    res.json({ issueDate: issue.issueDate, pageCount: issue.pageCount, viewer: req.member.label, pages });
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/:date/pages/:pageNo?size=read|zoom
// เซ็น URL ให้ทีละหน้า อายุสั้น และจำกัดจำนวนครั้งต่อสมาชิก
router.get("/:date/pages/:pageNo", requireMember, pageLimiter, async (req, res, next) => {
  try {
    const { date } = req.params;
    const pageNo = Number(req.params.pageNo);
    const size = req.query.size ?? "read";
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });
    if (!Number.isInteger(pageNo) || pageNo < 1) return res.status(400).json({ error: "invalid_page" });
    if (!PAGE_SIZES.has(size)) return res.status(400).json({ error: "invalid_size" });

    const issue = await findIssue(date);
    const page = issue?.pages.find((p) => p.pageNo === pageNo);
    if (!page) return res.status(404).json({ error: "not_found" });

    res.set("Cache-Control", "no-store");
    res.json({
      pageNo,
      size,
      expiresIn: SIGNED_URL_TTL,
      url: await signGet(page.images[size], SIGNED_URL_TTL),
    });
  }
  catch (e) {
    next(e);
  }
});

export default router;