import assert from "node:assert/strict";
import { test } from "node:test";
import { signEmbedToken, verifyCatalogToken, verifyEmbedToken } from "../auth/bearer.js";

process.env.EMBED_TOKEN_SECRET = "test-secret-".repeat(4);
const now = 1_800_000_000;
const exp = now + 60;

test("reader and catalog tokens are not interchangeable", () => {
  const reader = signEmbedToken({ sub: "1", doc: "2026-12-17", exp });
  const catalog = signEmbedToken({ scope: "catalog", exp });
  assert.equal(verifyEmbedToken(reader, now).doc, "2026-12-17");
  assert.equal(verifyCatalogToken(catalog, now), true);
  assert.equal(verifyCatalogToken(reader, now), false);
  assert.equal(verifyEmbedToken(catalog, now), null);
  assert.equal(verifyEmbedToken(signEmbedToken({ scope: "catalog", sub: "1", doc: "2026-12-17", exp }), now), null);
});

test("rejects expired, long-lived and tampered catalog tokens", () => {
  assert.equal(verifyCatalogToken(signEmbedToken({ scope: "catalog", exp: now - 61 }), now), false);
  assert.equal(verifyCatalogToken(signEmbedToken({ scope: "catalog", exp: now + 2 * 86400 }), now), false);
  assert.equal(verifyCatalogToken(signEmbedToken({ scope: "catalog" }), now), false);
  assert.equal(verifyCatalogToken(`${signEmbedToken({ scope: "catalog", exp })}x`.replace(/\.[^.]+$/, ".AAAA"), now), false);
  assert.equal(verifyCatalogToken("junk", now), false);
});
