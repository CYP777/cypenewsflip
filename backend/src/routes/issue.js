import { Router } from 'express';
import mongoose from 'mongoose';
import { Issue } from '../models/index.js';
import { signGet } from '../r2.js';
import { signPage } from '../pageCrypto.js';
import { isCoverSize, webCover } from '../cover.js';
import { createGrant, hasAccess, PASSWORD_MAX, verifyPassword } from '../issuePassword.js';
import { bearerToken, verifyCatalogToken } from '../auth/bearer.js';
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
// กันเดารหัสผ่านของเอกสาร
const unlockLimiter = rateLimitPerMember({ limit: 10, windowMs: 5 * 60_000 });

// ฉบับที่เผยแพร่แล้ว
export const visible = () => ({ status: "ready", publishAt: { $lte: new Date() } });
const ISSUE_CODE = /^[a-z]+-\d+$/;
// :id ใน /issues/:id
//   YYYY-MM-DD = หนังสือพิมพ์รายวันของวันนั้น, <หมวด>-<เลขรัน> = เอกสารอื่น (code)
//   id ของเอกสารยังรับไว้ให้ลิงก์เก่าใช้ได้ (หน้าเว็บเปลี่ยน URL เป็น slug ให้)
export const issueKey = (id) =>
  ISO_DATE.test(id)
    ? { issueDate: id, daily: true }
    : ISSUE_CODE.test(id)
      ? { code: id }
      : mongoose.isObjectIdOrHexString(id)
        ? { _id: id }
        : null;
// ส่วนท้ายของ URL หลักของเอกสาร (เอกสารเก่าที่ยังไม่มี code ใช้ id)
export const issueSlug = (it) => (it.daily ? it.issueDate : (it.code ?? String(it._id)));
const SLUG_FIELDS = { issueDate: 1, daily: 1, code: 1 };
// token ของหน้า embed อ่านได้เฉพาะเอกสารที่เว็บแม่ระบุ (doc = slug หรือ id)
const allowedFor = (member, issue) =>
  !member.doc || member.doc === issueSlug(issue) || member.doc === String(issue._id);
// รายการ/ค้นหาเอกสารเป็นของหน้าอ่านบนเว็บเรา ไม่เปิดให้ token ของหน้า embed
const noEmbed = (req, res, next) => (req.member.doc ? res.status(403).json({ error: "forbidden" }) : next());
const findIssue = (key) =>
  Issue.findOne({ ...key, ...visible() }, { ...SLUG_FIELDS, issueTitle: 1, category: 1, pageCount: 1, pages: 1, encKey: 1, settingsOverride: 1, passwordHash: 1 }).lean();
// ใบผ่านของเอกสารที่มีรหัสผ่าน ได้จาก POST /:id/unlock
const unlocked = (req, issue) => hasAccess(issue, req.member.id, req.get("x-issue-grant"));

const LIST_FIELDS = { ...SLUG_FIELDS, issueTitle: 1, category: 1, pageCount: 1, cover: 1 };
const NEWEST = { issueDate: -1, publishAt: -1 };
const toListItem = async (it) => ({
  id: it._id,
  slug: issueSlug(it),
  issueDate: it.issueDate,
  issueTitle: it.issueTitle ?? null,
  category: it.category ?? null,
  pageCount: it.pageCount,
  coverThumbUrl: await signGet(it.cover.thumb, SIGNED_URL_TTL),
});

const listIssues = async (req, res, next) => {
  try {
    const filter = visible();
    const { month, category } = req.query;
    if (month) {
      if (!ISO_MONTH.test(month)) return res.status(400).json({ error: "invalid month" });
      filter.issueDate = { $regex: `^${month}-` };
    }
    if (category) {
      if (typeof category !== "string") return res.status(400).json({ error: "invalid_category" });
      filter.category = category;
    }
    const limit = Math.min(Number(req.query.limit) || 100, 200);

    const list = await Issue.find(filter, LIST_FIELDS).sort(NEWEST).limit(limit).lean();
    res.json(await Promise.all(list.map(toListItem)));
  }
  catch (e) {
    next(e);
  }
};
const requireCatalogToken = (req, res, next) => {
  const token = bearerToken(req);
  if (!token || !verifyCatalogToken(token)) return res.status(401).json({ error: "invalid_token" });
  next();
};

// GET /api/issues?month=2026-11&category=...&limit=100
router.get("/", requireMember, noEmbed, listIssues);
// GET /api/issues/catalog  รายการเดียวกัน สำหรับเซิร์ฟเวอร์ของเว็บแม่ (docs/embed.md)
router.get("/catalog", requireCatalogToken, listIssues);

// GET /api/issues/:id/cover?size=large|small  ปกคมชัดสำหรับเซิร์ฟเวอร์ของเว็บแม่ (docs/embed.md)
router.get("/:id/cover", requireCatalogToken, async (req, res, next) => {
  try {
    const size = req.query.size ?? "large";
    if (!isCoverSize(size)) return res.status(400).json({ error: "invalid_size" });
    const key = issueKey(req.params.id);
    const issue = key && (await Issue.findOne({ ...key, ...visible() }, { pages: { $slice: 1 }, encKey: 1, passwordHash: 1 }).lean());
    // ขนาดนี้อ่านเนื้อหาหน้าแรกได้ เอกสารที่มีรหัสผ่านจึงมีแค่ coverThumbUrl
    const zoom = issue?.pages?.[0]?.images.zoom;
    if (!zoom || issue.passwordHash) return res.status(404).json({ error: "not_found" });

    const cover = await webCover(zoom, issue.encKey, size);
    res.set("Cache-Control", "private, no-store").type("webp").send(cover);
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/categories  หมวดหมู่ที่มีเอกสารเผยแพร่อยู่
router.get("/categories", requireMember, noEmbed, async (_req, res, next) => {
  try {
    const list = await Issue.distinct("category", visible());
    res.json(list.filter(Boolean).sort((a, b) => a.localeCompare(b, "th")));
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/latest
router.get("/latest", requireMember, noEmbed, async (_req, res, next) => {
  try {
    const latest = await Issue.findOne(visible(), LIST_FIELDS).sort(NEWEST).lean();
    if (!latest) return res.status(404).json({ error: "no_issue" });
    res.json(await toListItem(latest));
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/:id/pages
// คืนเฉพาะข้อมูลหน้าและ thumb ส่วนภาพ read/zoom ต้องขอทีละหน้า (ดู route ถัดไป)
router.get("/:id/pages", requireMember, async (req, res, next) => {
  try {
    const key = issueKey(req.params.id);
    if (!key) return res.status(404).json({ error: "not_found" });

    const issue = await findIssue(key);
    if (!issue || !allowedFor(req.member, issue)) return res.status(404).json({ error: "not_found" });
    if (!unlocked(req, issue)) return res.status(403).json({ error: "password_required" });

    const pages = await Promise.all(
      issue.pages.map(async (page) => ({
        pageNo: page.pageNo,
        width: page.width,
        height: page.height,
        thumb: await signGet(page.images.thumb, SIGNED_URL_TTL),
      }))
    );
    res.set("Cache-Control", "no-store");
    res.json({
      id: issue._id,
      slug: issueSlug(issue),
      issueDate: issue.issueDate,
      issueTitle: issue.issueTitle ?? null,
      category: issue.category ?? null,
      pageCount: issue.pageCount,
      viewer: req.member.label,
      // โหมดลายน้ำ: เว็บแม่เลือกผ่าน token ของหน้า embed ไม่อย่างนั้นแบบมองไม่เห็น
      watermark: req.member.wm ?? "hidden",
      // ตำแหน่งแถบเครื่องมือ { mobile, desktop } จากแผงธีม (null = ค่าเริ่มต้น)
      toolbarPosition: issue.settingsOverride?.toolbarPosition ?? null,
      // ค่าจากแผงออกแบบ (null = ค่าเริ่มต้น)
      design: issue.settingsOverride?.design ?? null,
      pages,
    });
  }
  catch (e) {
    next(e);
  }
});

// POST /api/issues/:id/unlock { password } -> { id, slug, grant }
// ส่ง grant กลับมาใน header X-Issue-Grant ตอนขอหน้าของเอกสารนี้
router.post("/:id/unlock", requireMember, unlockLimiter, async (req, res, next) => {
  try {
    const key = issueKey(req.params.id);
    const issue = key && (await findIssue(key));
    if (!issue || !allowedFor(req.member, issue)) return res.status(404).json({ error: "not_found" });

    const password = req.body?.password;
    const valid = typeof password === "string" && password.length <= PASSWORD_MAX;
    if (issue.passwordHash && !(valid && (await verifyPassword(password, issue.passwordHash))))
      return res.status(403).json({ error: "wrong_password" });

    res.set("Cache-Control", "no-store");
    res.json({
      id: issue._id,
      slug: issueSlug(issue),
      grant: issue.passwordHash ? createGrant(issue, req.member.id) : null,
    });
  }
  catch (e) {
    next(e);
  }
});

// GET /api/issues/:id/pages/:pageNo?size=read|zoom&pk=<public key ของแท็บ>  -> { url, key } (ดู pageCrypto.js)
// เซ็น URL ให้ทีละหน้า อายุสั้น และจำกัดจำนวนครั้งต่อสมาชิก
router.get("/:id/pages/:pageNo", requireMember, pageLimiter, async (req, res, next) => {
  try {
    const key = issueKey(req.params.id);
    const pageNo = Number(req.params.pageNo);
    const size = req.query.size ?? "read";
    if (!key) return res.status(404).json({ error: "not_found" });
    if (!Number.isInteger(pageNo) || pageNo < 1) return res.status(400).json({ error: "invalid_page" });
    if (!PAGE_SIZES.has(size)) return res.status(400).json({ error: "invalid_size" });

    const issue = await findIssue(key);
    const page = issue && allowedFor(req.member, issue) ? issue.pages.find((p) => p.pageNo === pageNo) : null;
    if (!page) return res.status(404).json({ error: "not_found" });
    if (!unlocked(req, issue)) return res.status(403).json({ error: "password_required" });

    const image = await signPage(issue, page.images[size], req.query.pk, SIGNED_URL_TTL);
    if (!image) return res.status(400).json({ error: "invalid_public_key" });
    res.set("Cache-Control", "no-store");
    res.json({ pageNo, size, expiresIn: SIGNED_URL_TTL, ...image });
  }
  catch (e) {
    next(e);
  }
});

export default router;