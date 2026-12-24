import express, { Router } from "express";
import { DEV_USER, isDevRequest } from "../auth/dev.js";
import { client, getOidcConfig } from "../auth/oidc.js";
import { cookieOptions, endSession, findSession, startSession } from "../auth/session.js";
import { upsertOAuthUser } from "../auth/user.js";
import { User } from "../models/index.js";
import { deleteObject, putObject, signGet } from "../r2.js";

const router = Router();
const TX_COOKIE = "oauth_tx";
const TX_TTL_MS = 10 * 60 * 1000;

// รับเฉพาะ path ภายในเว็บเรา กัน open redirect
const safeReturnTo = (v) => (typeof v === "string" && /^\/(?![/\\])/.test(v) ? v : "/");
const frontendUrl = (path) => new URL(path, process.env.FRONTEND_URL).toString();

// GET /api/auth/login?returnTo=/issues/2026-12-18
router.get("/login", async (req, res, next) => {
  try {
    const config = await getOidcConfig();
    const verifier = client.randomPKCECodeVerifier();
    const tx = {
      state: client.randomState(),
      nonce: client.randomNonce(),
      verifier,
      returnTo: safeReturnTo(req.query.returnTo),
    };
    res.cookie(TX_COOKIE, JSON.stringify(tx), { ...cookieOptions(TX_TTL_MS), path: "/api/auth" });
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: process.env.OIDC_REDIRECT_URI,
      scope: "openid email profile",
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state: tx.state,
      nonce: tx.nonce,
    });
    res.redirect(url.href);
  } catch (e) {
    next(e);
  }
});

// GET /api/auth/callback (OIDC_REDIRECT_URI ต้องชี้มาที่นี่)
router.get("/callback", async (req, res, next) => {
  let tx;
  try {
    tx = JSON.parse(req.cookies[TX_COOKIE] ?? "null");
  } catch {}
  res.clearCookie(TX_COOKIE, { ...cookieOptions(), path: "/api/auth" });
  if (!tx) return res.redirect(frontendUrl("/?login_error=expired"));

  try {
    const config = await getOidcConfig();
    const tokens = await client.authorizationCodeGrant(
      config,
      new URL(req.originalUrl, process.env.OIDC_REDIRECT_URI),
      { pkceCodeVerifier: tx.verifier, expectedState: tx.state, expectedNonce: tx.nonce }
    );
    const claims = tokens.claims();
    if (!claims?.sub || !claims.email) return res.redirect(frontendUrl("/?login_error=missing_claims"));

    const user = await upsertOAuthUser(claims);
    if (user.status !== "active") return res.redirect(frontendUrl("/?login_error=account_inactive"));

    await startSession(req, res, user._id);
    res.redirect(frontendUrl(safeReturnTo(tx.returnTo)));
  } catch (e) {
    // state/code ไม่ถูกต้องหรือหมดอายุ ให้ผู้ใช้เริ่ม login ใหม่
    if (e instanceof client.AuthorizationResponseError || e instanceof client.ResponseBodyError || e instanceof client.ClientError) {
      console.warn("OAuth callback rejected", e.code ?? e.error, e.message);
      return res.redirect(frontendUrl("/?login_error=rejected"));
    }
    next(e);
  }
});

const publicProfile = async ({ _id, email, userName, firstName, lastName, role, avatarKey }) => ({
  id: _id,
  email,
  userName,
  firstName,
  lastName,
  role,
  avatarUrl: avatarKey ? await signGet(avatarKey, 3600) : null,
});

// ผู้ใช้ dev ไม่มีในฐานข้อมูล: เก็บที่แก้ไว้ในหน่วยความจำ หายเมื่อ restart
let devProfile = { ...DEV_USER, _id: DEV_USER.id };

const NAME_MAX = 100;
const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;

// คืนค่าที่ผ่านการตรวจแล้ว หรือ { error }
function parseProfile(body) {
  const text = (v) => (typeof v === "string" ? v.trim() : null);
  const firstName = text(body?.firstName);
  const lastName = text(body?.lastName);
  const userName = text(body?.userName)?.toLowerCase();
  if (!firstName || firstName.length > NAME_MAX) return { error: "invalid_first_name" };
  if (lastName === null || lastName.length > NAME_MAX) return { error: "invalid_last_name" };
  if (!userName || !USERNAME_RE.test(userName)) return { error: "invalid_username" };
  return { changes: { firstName, lastName, userName } };
}

// GET /api/auth/me
router.get("/me", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    if (isDevRequest(req)) return res.json(await publicProfile(devProfile));
    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: "login_required" });
    res.json(await publicProfile(session.userId));
  } catch (e) {
    next(e);
  }
});

// ต้อง login: ตั้ง req.userId ของเจ้าของ session (null = ผู้ใช้ dev)
async function requireSelf(req, res, next) {
  try {
    if (isDevRequest(req)) {
      req.userId = null;
      return next();
    }
    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: "login_required" });
    req.userId = session.userId._id;
    next();
  } catch (e) {
    next(e);
  }
}

// บันทึกโปรไฟล์ของตัวเองแล้วตอบโปรไฟล์ล่าสุด
async function saveSelf(req, res, changes) {
  if (!req.userId) {
    devProfile = { ...devProfile, ...changes };
    return res.json(await publicProfile(devProfile));
  }
  const user = await User.findByIdAndUpdate(
    req.userId,
    { $set: changes },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!user) return res.status(401).json({ error: "login_required" });
  res.json(await publicProfile(user));
}

// key คงที่ต่อผู้ใช้ รูปใหม่จึงทับรูปเก่า ไม่มีไฟล์ค้าง
const avatarKeyOf = (req) => `avatars/${req.userId ?? DEV_USER.id}.jpg`;

// PATCH /api/auth/me { firstName, lastName, userName } แก้ได้เฉพาะโปรไฟล์ของตัวเอง
router.patch("/me", requireSelf, async (req, res, next) => {
  try {
    const { error, changes } = parseProfile(req.body);
    if (error) return res.status(400).json({ error });
    await saveSelf(req, res, changes);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "username_taken" });
    next(e);
  }
});

// PUT /api/auth/me/avatar (body = ไฟล์ JPEG ที่หน้าเว็บย่อมาแล้ว) บันทึกรูปโปรไฟล์ของตัวเอง
router.put("/me/avatar", requireSelf, express.raw({ type: "image/jpeg", limit: "1mb" }), async (req, res, next) => {
  try {
    // ตรวจจากเนื้อไฟล์ ไม่เชื่อ Content-Type อย่างเดียว (JPEG ขึ้นต้นด้วย FF D8 FF)
    if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 3).toString("hex") !== "ffd8ff")
      return res.status(400).json({ error: "invalid_avatar" });
    const avatarKey = avatarKeyOf(req);
    await putObject(avatarKey, req.body, "image/jpeg");
    await saveSelf(req, res, { avatarKey });
  } catch (e) {
    next(e);
  }
});

// DELETE /api/auth/me/avatar ลบรูปโปรไฟล์ของตัวเอง กลับไปใช้อักษรย่อ
router.delete("/me/avatar", requireSelf, async (req, res, next) => {
  try {
    await deleteObject(avatarKeyOf(req)); // ลบซ้ำได้ ไม่มีไฟล์ก็ไม่ error
    await saveSelf(req, res, { avatarKey: null });
  } catch (e) {
    next(e);
  }
});

// POST /api/auth/logout
router.post("/logout", async (req, res, next) => {
  try {
    await endSession(req, res);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

export default router;
