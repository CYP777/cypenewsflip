import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

const IMAGE_PAGE_WIDTH = 595; // กว้างเท่า A4 (หน่วย pt) สูงตามสัดส่วนภาพ

async function addImagePage(doc, bytes) {
  // หมุนตาม EXIF เหมือน worker และแปลงเป็น JPEG เพราะ PDF เก็บ WebP ไม่ได้
  const jpg = await sharp(bytes).rotate().flatten({ background: "#fff" }).toColourspace("srgb").jpeg({ quality: 95 }).toBuffer();
  const image = await doc.embedJpg(jpg);
  const height = (IMAGE_PAGE_WIDTH * image.height) / image.width;
  doc.addPage([IMAGE_PAGE_WIDTH, height]).drawImage(image, { x: 0, y: 0, width: IMAGE_PAGE_WIDTH, height });
}

// รวมไฟล์ต้นฉบับ (PDF + รูปภาพ) เป็น PDF เดียว หน้า PDF คัดลอกมาตรง ๆ จึงคมชัดและค้นข้อความได้เหมือนเดิม
// files: [{ type, load }] load = อ่านไฟล์เป็น bytes (โหลดทีละไฟล์)
// pageOrder: เลขหน้าตามไฟล์ต้นฉบับในลำดับที่ Admin จัด ไม่มีหรือไม่ครบทุกหน้า = ตามไฟล์ (กติกาเดียวกับ worker)
// throw ถ้ามี PDF ที่เข้ารหัสหรืออ่านไม่ได้
export async function mergeSources(files, pageOrder) {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const bytes = await f.load();
    if (f.type === "application/pdf") {
      const src = await PDFDocument.load(bytes, { updateMetadata: false });
      for (const page of await doc.copyPages(src, src.getPageIndices())) doc.addPage(page);
    } else {
      await addImagePage(doc, bytes);
    }
  }
  const pages = doc.getPages();
  if (pageOrder?.length === pages.length && pages.every((_, i) => pageOrder.includes(i + 1))) {
    for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i);
    for (const no of pageOrder) doc.addPage(pages[no - 1]);
  }
  return doc.save();
}

// PDF จากภาพของแต่ละหน้า loads = ฟังก์ชันอ่านภาพตามลำดับหน้า
export async function mergeImages(loads) {
  const doc = await PDFDocument.create();
  for (const load of loads) await addImagePage(doc, await load());
  return doc.save();
}
