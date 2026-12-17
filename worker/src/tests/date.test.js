import assert from "node:assert/strict";
import { parseThaiFileName, publishAtFor, todayInBangkok } from "../dates.js";

assert.equal(parseThaiFileName("251169.pdf"), "2026-11-25");
assert.equal(parseThaiFileName("010170.PDF"), "2027-01-01");
assert.equal(parseThaiFileName(" 171269.pdf "), "2026-12-17");
assert.equal(parseThaiFileName("310269.pdf"), null); // 31 ก.พ. ไม่มีจริง
assert.equal(parseThaiFileName("2026-11-25.pdf"), null);
assert.equal(parseThaiFileName("251169 (1).pdf"), null);

// 05:00 เวลาไทย = 22:00 UTC ของวันก่อนหน้า
assert.equal(publishAtFor("2026-11-25", "05:00").toISOString(), "2026-11-24T22:00:00.000Z");
assert.equal(publishAtFor("2027-01-01", "05:00").toISOString(), "2026-12-31T22:00:00.000Z");

assert.equal(todayInBangkok(new Date("2026-12-16T18:30:00Z")), "2026-12-17");
assert.equal(todayInBangkok(new Date("2026-12-16T16:59:00Z")), "2026-12-16");

console.log("dates: all tests passed");