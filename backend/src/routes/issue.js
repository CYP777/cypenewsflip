import { Router } from 'express';
import { getDB } from '../db.js';
import { signGet } from '../r2.js';
import { requireMember } from '../middleware/requireMember.js';

const router = Router();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;
const PAGE_URL_TTL = Number(process.env.SIGNED_URL_TTL || 300);

// ฉบับที่เผยแพร่แล้ว
const visible = () => ({ status: "ready", publishAt: { $lte: new Date() } });
// ฉบับทั้งหมด
const issues = async () => (await getDB()).collection("issues");

// GET /api/issues?month=2026-11&limit=31
router.get("/", async(req, res, next) => {
  try {
    const filter = visible();
    if (req.query.month) {
      if (!ISO_MONTH.test(req.query.month)) return res.status(400).json({ error: "invalid month" });
      filter.issueDate = { $regex: `^${req.query.month}-` };
    }
    const limit = Math.min(Number(req.query.limit) || 31, 100);

    const list = await (await issues())
      .find(filter, { projection: { issueDate: 1, pageCount: 1, cover: 1 } })
      .sort({ issueDate: -1 })
      .limit(limit)
      .toArray();

    res.json(
      await Promise.all(
        list.map(async (li) => ({
          issueDate: li.issueDate,
          pageCount: li.pageCount,
          coverThumbUrl: await signGet(li.cover.thumb, 3600),
        }))
      )
    );
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/latest
router.get("/latest", async(_req, res, next) => {
  try {
    const [latest] = await (await issues())
      .find(visible(), { projection: { issueDate: 1, pageCount: 1, cover: 1 }})
      .sort({ issueDate: -1 })
      .limit(1)
      .toArray();
    if (!latest) return res.status(404).json({ error: "no latest issue" });

    res.json({
      issueDate: latest.issueDate,
      pageCount: latest.pageCount,
      coverThumbUrl: await signGet(latest.cover.thumb, 3600),
    });
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/:date/pages
router.get("/:date/pages", requireMember, async (req, res, next) => {
  try {
    const { date } = req.params;
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: "invalid_date" });

    const issue = await (await issues())
      .findOne(
        { issueDate: date, ...visible() },
        { projection: { issueDate: 1, pageCount: 1, pages: 1 } }
      );
    if (!issue) return res.status(404).json({ error: "not_found" });

    const pages = await Promise.all(
      issue.pages.map(async(page) => ({
        pageNo: page.pageNo,
        width: page.width,
        height: page.height,
        read: await signGet(page.images.read, PAGE_URL_TTL),
        zoom: await signGet(page.images.zoom, PAGE_URL_TTL),
        thumb: await signGet(page.images.thumb, PAGE_URL_TTL),
      }))
    );
    res.set("Cache-Control", "no-store");
    res.json({ issueDate: issue.issueDate, pageCount: issue.pageCount, expiresIn: PAGE_URL_TTL, pages });
  }
  catch (e) {
    next(e);
  }
});

export default router;