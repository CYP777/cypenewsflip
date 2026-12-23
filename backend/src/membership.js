import crypto from "node:crypto";
import mongoose from "mongoose";
import { Order, Package, Subscription } from "./models/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// ผู้ผลิตเนื้อหาอ่านได้เสมอ (ตรวจงานก่อน/หลังเผยแพร่) ไม่ต้องมีแพ็กเกจ
export const STAFF_ROLES = new Set(["admin", "editor"]);

// สมาชิกภาพที่ใช้ได้ตอนนี้ (ตัวที่หมดช้าที่สุด) หรือ null
export function activeSubscription(userId, now = new Date()) {
  if (!mongoose.isValidObjectId(userId)) return null;
  return Subscription.findOne({ userId, status: "active", startAt: { $lte: now }, endAt: { $gt: now } })
    .sort({ endAt: -1 })
    .populate("packageId", "name")
    .lean();
}

// สมาชิกภาพตัวที่หมดช้าที่สุด รวมที่ต่ออายุไว้ล่วงหน้า (ใช้คำนวณวันเริ่มของการต่ออายุและแสดงวันหมดอายุ)
export function latestSubscription(userId, now = new Date()) {
  if (!mongoose.isValidObjectId(userId)) return null;
  return Subscription.findOne({ userId, status: "active", endAt: { $gt: now } })
    .sort({ endAt: -1 })
    .populate("packageId", "name")
    .lean();
}

// ---- payment gateway ----
// เฟส 1 ใช้ gateway จำลอง (P1.10) แต่รับผลผ่าน webhook ที่เซ็นด้วย HMAC แบบเดียวกับ gateway จริง (P3.1)
// payload: { orderId, gatewayRef, status: "paid" | "failed" }; header x-signature = hex(HMAC-SHA256(secret, rawBody))
const secret = () => {
  const s = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!s) throw new Error("PAYMENT_WEBHOOK_SECRET is not set");
  return s;
};
export const signPayload = (raw) => crypto.createHmac("sha256", secret()).update(raw).digest("hex");

export function verifySignature(raw, signature) {
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  return crypto.timingSafeEqual(Buffer.from(signPayload(raw), "hex"), Buffer.from(signature, "hex"));
}

// gateway ส่งซ้ำได้ ทุกขั้นจึงทำซ้ำได้โดยไม่เกิดผลซ้ำ
export async function applyPaymentEvent({ orderId, gatewayRef, status }) {
  if (!mongoose.isValidObjectId(orderId) || typeof gatewayRef !== "string" || !gatewayRef)
    return { ok: false, error: "invalid_event" };

  if (status === "failed") {
    await Order.updateOne({ _id: orderId, status: "pending" }, { status: "failed", gatewayRef });
    return { ok: true };
  }
  if (status !== "paid") return { ok: false, error: "invalid_event" };

  await Order.updateOne(
    { _id: orderId, status: { $in: ["pending", "failed", "expired"] } },
    { status: "paid", paidAt: new Date(), gatewayRef }
  );
  const order = await Order.findById(orderId).lean();
  if (!order) return { ok: false, error: "order_not_found" };
  if (order.status !== "paid") return { ok: false, error: "order_not_payable" };

  // มีสมาชิกภาพของคำสั่งซื้อนี้แล้ว (webhook ซ้ำ) ไม่ต้องสร้างอีก
  if (await Subscription.exists({ orderId: order._id })) return { ok: true };

  const pkg = await Package.findById(order.packageId).lean();
  if (!pkg) return { ok: false, error: "package_not_found" };
  // ต่ออายุ: เริ่มนับต่อจากวันหมดอายุของสมาชิกภาพล่าสุด (รวมที่ต่อไว้ล่วงหน้า)
  const latest = await latestSubscription(order.userId);
  const startAt = latest ? latest.endAt : new Date();
  try {
    await Subscription.create({
      userId: order.userId,
      packageId: pkg._id,
      orderId: order._id,
      startAt,
      endAt: new Date(startAt.getTime() + pkg.durationDays * DAY_MS),
    });
  } catch (e) {
    // webhook สองตัวมาพร้อมกัน: อีกตัวสร้างไปแล้ว (orderId เป็น unique)
    if (e.code !== 11000) throw e;
  }
  return { ok: true };
}
