import assert from "node:assert/strict";
import { accessOf, createGrant, hashPassword, hasAccess, readPassword, validPassword, verifyPassword } from "../issuePassword.js";

process.env.EMBED_TOKEN_SECRET = "s".repeat(32);
const passwordHash = await hashPassword("ความลับ123");
assert.ok(!passwordHash.includes("ความลับ123"));
assert.ok(await verifyPassword("ความลับ123", passwordHash));
assert.ok(!(await verifyPassword("ความลับ124", passwordHash)));
assert.ok(!validPassword("12345") && !validPassword(123456) && !validPassword("x".repeat(101)) && validPassword("123456"));

assert.equal(readPassword(passwordHash), "ความลับ123");
assert.equal(readPassword(null), null);
assert.equal(readPassword(passwordHash.split(".").slice(0, 2).join(".")), null, "รหัสที่ตั้งก่อนมีสำเนา");
process.env.EMBED_TOKEN_SECRET = "t".repeat(32);
assert.equal(readPassword(passwordHash), null, "เปลี่ยน secret");
assert.ok(await verifyPassword("ความลับ123", passwordHash), "เปลี่ยน secret แล้วยังใช้อ่านได้");

const issue = { _id: "a", passwordHash };
const now = 1_800_000_000;
const grant = createGrant(issue, "embed:1", now);
assert.ok(hasAccess(issue, "embed:1", grant, now));
assert.ok(!hasAccess(issue, "embed:2", grant, now), "ผู้อ่านคนอื่น");
assert.ok(!hasAccess({ ...issue, _id: "b" }, "embed:1", grant, now), "เอกสารอื่น");
assert.ok(!hasAccess(issue, "embed:1", grant, now + 12 * 3600), "หมดอายุ");
assert.ok(!hasAccess({ ...issue, passwordHash: await hashPassword("ความลับ123") }, "embed:1", grant, now), "ตั้งรหัสใหม่");
assert.ok(!hasAccess(issue, "embed:1", `${now + 999999}.${grant.split(".")[1]}`, now), "แก้วันหมดอายุ");
for (const bad of [undefined, "", "x", "1.2"]) assert.ok(!hasAccess(issue, "embed:1", bad, now));

assert.ok(hasAccess({ _id: "a" }, "embed:1", undefined, now));
assert.equal(accessOf({ passwordHash: null }), "open");
assert.equal(accessOf(issue), "restrict_password");
console.log("issuePassword: all tests passed");
