import crypto from "node:crypto";
import { Session } from "../models/index.js";

export const SESSION_COOKIE = "sid";
export const DEVICE_COOKIE = "did";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEVICE_TTL_MS = 400 * 24 * 60 * 60 * 1000;

const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

export const cookieOptions = (maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge,
});

// สร้าง session ใหม่และตั้ง cookie; deviceId เก็บไว้ใช้จำกัดอุปกรณ์ในเฟส 2
export async function startSession(req, res, userId) {
  const deviceId = req.cookies[DEVICE_COOKIE] || crypto.randomUUID();
  const token = crypto.randomBytes(32).toString("base64url");
  await Session.create({
    userId,
    tokenHash: hash(token),
    deviceId,
    ip: req.ip,
    userAgent: req.get("user-agent"),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  res.cookie(DEVICE_COOKIE, deviceId, cookieOptions(DEVICE_TTL_MS));
  res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS));
}

// คืน session ที่ยังใช้ได้พร้อม user หรือ null
export async function findSession(req) {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = await Session.findOne({
    tokenHash: hash(token),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .populate("userId", "email userName firstName lastName avatarKey role status")
    .lean();
  if (!session?.userId || session.userId.status !== "active") return null;
  return session;
}

export async function endSession(req, res) {
  const token = req.cookies[SESSION_COOKIE];
  if (token) await Session.updateOne({ tokenHash: hash(token) }, { revokedAt: new Date() });
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}
