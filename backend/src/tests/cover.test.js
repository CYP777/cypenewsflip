// ปกสำหรับเว็บแม่: ทำครั้งเดียวแล้วใช้ซ้ำ และเปลี่ยนตามภาพซูมที่ใช้ทำ
import assert from "node:assert/strict";
import sharp from "sharp";
import { encryptPage, newEncKey } from "../../../worker/src/pageCrypto.js";
import { isCoverSize, webCover, webCoverKey } from "../cover.js";

const files = new Map();
let puts = 0;
let failPut = false;
const storage = {
  async getObjectStream(key) {
    if (!files.has(key)) throw Object.assign(new Error(key), { name: "NoSuchKey" });
    return { body: { transformToByteArray: async () => files.get(key) } };
  },
  async putObject(key, body) {
    if (failPut) throw new Error("R2 down");
    puts++;
    files.set(key, body);
  },
};
const image = await sharp({ create: { width: 3000, height: 100, channels: 3, background: "#0a7" } }).webp().toBuffer();
const encKey = newEncKey();
const zoom = "issues/abc/v1/pages/1-zoom.bin";
files.set(zoom, encryptPage(encKey, zoom, image));

// ขอพร้อมกันได้ผลชุดเดียว
const [a, b] = await Promise.all([webCover(zoom, encKey, "large", storage), webCover(zoom, encKey, "large", storage)]);
assert.equal(a, b);
assert.equal(puts, 1);
assert.equal((await sharp(a).metadata()).width, 2400);

// ปกเล็กเก็บแยกจากปกใหญ่
assert.equal((await sharp(await webCover(zoom, encKey, "small", storage)).metadata()).width, 640);
assert.equal(puts, 2);
assert.ok(!isCoverSize("toString"));

// ครั้งต่อไปอ่านจากที่เก็บไว้ ไม่แตะภาพซูม
files.delete(zoom);
assert.deepEqual(await webCover(zoom, encKey, "large", storage), a);
assert.equal(puts, 2);

// ฉบับเก่าไม่เข้ารหัส, คนละเวอร์ชันคนละไฟล์, เก็บไม่สำเร็จก็ยังได้ปก
const old = "issues/abc/v2/pages/1-zoom.webp";
assert.notEqual(webCoverKey(old, "large"), webCoverKey(zoom, "large"));
files.set(old, image);
failPut = true;
const { error } = console;
console.error = () => {};
assert.ok((await webCover(old, null, "large", storage)).length > 0);
console.error = error;
assert.ok(!files.has(webCoverKey(old, "large")));

// ข้อผิดพลาดอื่นของ R2 ต้องไม่ถูกมองว่ายังไม่มีปก
await assert.rejects(webCover(zoom, encKey, "large", { ...storage, getObjectStream: async () => { throw new Error("timeout"); } }), /timeout/);

console.log("cover: all tests passed");
