// ตรวจว่า worker (เข้ารหัส) -> API (ห่อคีย์) -> เบราว์เซอร์ (WebCrypto ถอดรหัส) ใช้รูปแบบเดียวกัน
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { encryptPage, newEncKey } from "../../../worker/src/pageCrypto.js";
import { decryptPage, wrapPageKey } from "../pageCrypto.js";

const encKey = newEncKey();
const name = "issues/abc/v1/pages/1-read.bin";
const image = Buffer.from("RIFF....WEBP");
const file = encryptPage(encKey, name, image);

assert.ok(!file.includes(image));
assert.deepEqual(decryptPage(encKey, name, file), image);
// คีย์ของไฟล์อื่น หรือไฟล์ที่ถูกแก้ ต้องถอดไม่ได้
assert.throws(() => decryptPage(encKey, "issues/abc/v1/pages/2-read.bin", file));
const tampered = Buffer.from(file);
tampered[14] ^= 1;
assert.throws(() => decryptPage(encKey, name, tampered));

// ขั้นตอนเดียวกับ frontend/src/lib/pageCrypto.js
const { subtle } = globalThis.crypto;
const { publicKey, privateKey } = await subtle.generateKey(
  { name: "RSA-OAEP", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  false,
  ["wrapKey", "unwrapKey"]
);
const pk = Buffer.from(await subtle.exportKey("spki", publicKey)).toString("base64url");
const wrapped = Buffer.from(wrapPageKey(encKey, name, pk), "base64");
const aes = await subtle.unwrapKey("raw", wrapped, privateKey, { name: "RSA-OAEP" }, "AES-GCM", false, ["decrypt"]);
const plain = await subtle.decrypt({ name: "AES-GCM", iv: file.subarray(0, 12) }, aes, file.subarray(12));
assert.deepEqual(Buffer.from(plain), image);

const spki = (type, opts) => generateKeyPairSync(type, opts).publicKey.export({ format: "der", type: "spki" }).toString("base64url");
for (const bad of [undefined, "", "xxx", ["a"], "a".repeat(501), spki("rsa", { modulusLength: 1024 }), spki("ec", { namedCurve: "P-256" })])
  assert.equal(wrapPageKey(encKey, name, bad), null);

console.log("pageCrypto: all tests passed");
