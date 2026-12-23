import crypto from "node:crypto";
import express, { Router } from "express";
import mongoose from "mongoose";
import { Order, Package } from "../models/index.js";
import { requireMember } from "../middleware/requireMember.js";
import { applyPaymentEvent, signPayload, verifySignature } from "../membership.js";

const router = Router();
const METHODS = Order.schema.path("method").enumValues;
// gateway จำลองให้ "จ่าย" ได้โดยไม่เสียเงิน: เปิดเฉพาะเมื่อตั้ง PAYMENT_MOCK=1 (ปิดเมื่อมี gateway จริงใน P3.1)
const mockEnabled = () => process.env.PAYMENT_MOCK === "1";

const toPackage = (p) => ({ id: p._id, name: p.name, price: p.price, durationDays: p.durationDays });

// รับผลจาก gateway: ตรวจลายเซ็นกับ body ดิบก่อน parse
export async function handlePaymentWebhook(raw, signature) {
  if (!verifySignature(raw, signature)) return { status: 401, body: { error: "invalid_signature" } };
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "invalid_event" } };
  }
  const result = await applyPaymentEvent(event ?? {});
  return result.ok ? { status: 200, body: { ok: true } } : { status: 400, body: { error: result.error } };
}

// POST /api/payments/webhook (ต้องติดตั้งก่อน express.json เพราะต้องใช้ body ดิบ)
export const webhookRoute = [
  express.raw({ type: "application/json", limit: "64kb" }),
  async (req, res, next) => {
    try {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      const { status, body } = await handlePaymentWebhook(raw, req.get("x-signature"));
      res.status(status).json(body);
    } catch (e) {
      next(e);
    }
  },
];

// GET /api/packages
router.get("/packages", requireMember, async (_req, res, next) => {
  try {
    const list = await Package.find({ isActive: true }).sort({ price: 1 });
    res.json({ packages: list.map(toPackage), methods: METHODS, mock: mockEnabled() });
  } catch (e) {
    next(e);
  }
});

// POST /api/orders { packageId, method }
router.post("/orders", requireMember, async (req, res, next) => {
  try {
    const { packageId, method } = req.body ?? {};
    if (!mongoose.isValidObjectId(packageId)) return res.status(400).json({ error: "invalid_package" });
    if (!METHODS.includes(method)) return res.status(400).json({ error: "invalid_method" });
    const pkg = await Package.findOne({ _id: packageId, isActive: true });
    if (!pkg) return res.status(404).json({ error: "package_not_found" });

    const order = await Order.create({ userId: req.member.id, packageId: pkg._id, amount: pkg.price, method });
    res.status(201).json({ id: order._id, status: order.status });
  } catch (e) {
    next(e);
  }
});

// POST /api/orders/:id/mock-pay { result: "paid" | "failed" }
// ทำหน้าที่แทน gateway: ส่ง webhook ที่เซ็นแล้วเข้าทางเดียวกับ gateway จริง
router.post("/orders/:id/mock-pay", requireMember, async (req, res, next) => {
  try {
    if (!mockEnabled()) return res.status(404).json({ error: "not_found" });
    const { result } = req.body ?? {};
    if (result !== "paid" && result !== "failed") return res.status(400).json({ error: "invalid_result" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "order_not_found" });
    const order = await Order.findOne({ _id: req.params.id, userId: req.member.id }).lean();
    if (!order) return res.status(404).json({ error: "order_not_found" });
    if (order.status !== "pending") return res.status(409).json({ error: "order_not_pending" });

    const raw = JSON.stringify({ orderId: String(order._id), gatewayRef: `mock_${crypto.randomUUID()}`, status: result });
    const { status, body } = await handlePaymentWebhook(raw, signPayload(raw));
    res.status(status).json(body);
  } catch (e) {
    next(e);
  }
});

export default router;
