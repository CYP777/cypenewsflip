import sharp from "sharp";
import { decryptPage } from "./pageCrypto.js";
import * as r2 from "./r2.js";

// ปกในหน้าเลือกฉบับของเว็บแม่ เผื่อจอความละเอียด 2 เท่า: ปกใหญ่แสดงกว้างราว 500px ปกในรายการราว 140–200px
const SIZES = { large: { width: 2400, suffix: "" }, small: { width: 640, suffix: "-small" } };
export const isCoverSize = (size) => Object.hasOwn(SIZES, size);
// ชดเชยความนุ่มตอนเบราว์เซอร์ย่อภาพลงมาแสดง เฉพาะขอบตัวหนังสือ (m1: 0 ไม่แตะพื้นเรียบในรูป)
// y2/y3 จำกัดความสว่าง/มืดที่เพิ่มตรงขอบ ไม่ให้ภาพดูคอนทราสต์จัด
const SHARPEN = { sigma: 1.2, m1: 0, m2: 2, y2: 3, y3: 5 };
// เพิ่มเลขนี้เมื่อแก้ค่าด้านบน ไม่อย่างนั้นจะได้ปกเดิมที่เก็บไว้
const REVISION = 2;

// อยู่ข้างภาพซูมที่ใช้ทำ: ฉบับเวอร์ชันใหม่หรือหน้าแรกที่สลับมาใหม่เป็นคนละไฟล์ จึงไม่ได้ปกเก่า
export const webCoverKey = (zoomKey, size) => `${zoomKey.replace(/\.\w+$/, "")}-web-cover${SIZES[size].suffix}-${REVISION}.webp`;

const building = new Map();

// ปกจากภาพซูมของหน้าแรก ทำครั้งแรกที่มีคนขอแล้วเก็บใน R2 ไว้ใช้ซ้ำ
// ไม่ใช้ cover.large เพราะฉบับเก่าชี้ไปที่ภาพอ่าน 1200px
export function webCover(zoomKey, encKey, size, storage = r2) {
  const key = webCoverKey(zoomKey, size);
  // คนแรก ๆ ของฉบับใหม่มักเข้ามาพร้อมกัน ให้รอผลชุดเดียวกัน ไม่ต้องย่อภาพซ้ำ
  if (!building.has(key))
    building.set(key, loadOrBuild(key, zoomKey, encKey, SIZES[size].width, storage).finally(() => building.delete(key)));
  return building.get(key);
}

async function loadOrBuild(key, zoomKey, encKey, width, storage) {
  const read = async (k) => Buffer.from(await (await storage.getObjectStream(k)).body.transformToByteArray());
  try {
    return await read(key);
  } catch (e) {
    if (e.name !== "NoSuchKey") throw e;
  }

  const zoom = await read(zoomKey);
  const cover = await sharp(encKey ? decryptPage(encKey, zoomKey, zoom) : zoom)
    .resize({ width, withoutEnlargement: true })
    .sharpen(SHARPEN)
    .webp({ quality: 90, smartSubsample: true })
    .toBuffer();
  // เก็บไม่สำเร็จก็ยังแสดงปกได้ ครั้งหน้าค่อยทำใหม่
  await storage.putObject(key, cover, "image/webp").catch((e) => console.error("เก็บปกไม่สำเร็จ", key, e));
  return cover;
}
