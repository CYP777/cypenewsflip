import { Router } from "express";
import { DEV_USER, isDevRequest } from "../auth/dev.js";
import { client, getOidcConfig } from "../auth/oidc.js";
import { cookieOptions, endSession, findSession, startSession } from "../auth/session.js";
import { upsertOAuthUser } from "../auth/user.js";
import { activeSubscription, latestSubscription } from "../membership.js";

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

// GET /api/auth/me
router.get("/me", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    if (isDevRequest(req)) return res.json(DEV_USER);
    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: "login_required" });
    const { _id, email, firstName, lastName, role } = session.userId;
    // endAt = วันหมดอายุรวมที่ต่ออายุไว้แล้ว
    const [current, latest] = await Promise.all([activeSubscription(_id), latestSubscription(_id)]);
    const subscription = current && { packageName: current.packageId?.name ?? null, endAt: latest.endAt };
    res.json({ id: _id, email, firstName, lastName, role, subscription });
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
