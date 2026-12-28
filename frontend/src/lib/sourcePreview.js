import { getUploadFile } from "@/api";
import { loadImage } from "@/lib/pageCrypto";
import { openPdf, renderPdfPage } from "@/lib/pdfInfo";

// ความกว้างภาพเท่ากับที่ worker ทำ (READ_WIDTH / ZOOM_WIDTH)
const WIDTHS = { read: 1200, zoom: 2400 };

// ภาพย่อของหน้า PDF: กระดาษเปล่าตามสัดส่วน (วาดจริงทุกหน้าหนักเกินไปสำหรับตัวอย่างชั่วคราว)
const blankThumb = (width, height) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`)}`;

async function loadImagePage(url) {
  const img = await loadImage(url);
  return { width: img.naturalWidth, height: img.naturalHeight, thumb: url, getUrl: async () => url };
}

// ตัวอย่างจากไฟล์ต้นฉบับ ใช้ก่อน worker แปลงเสร็จ
// คืน { pages, getPage, destroy } รูปแบบเดียวกับที่ Flipbook ใช้
export async function loadSourcePreview(uploadId, sources) {
  const docs = [];
  const urls = [];
  let destroyed = false;
  const destroy = () => {
    destroyed = true;
    docs.forEach((d) => d.loadingTask.destroy());
    urls.forEach((u) => URL.revokeObjectURL(u));
  };

  const loadPdfPages = async (index) => {
    const doc = await openPdf(await getUploadFile(uploadId, index));
    docs.push(doc);
    return Promise.all(
      Array.from({ length: doc.numPages }, async (_, i) => {
        const page = await doc.getPage(i + 1);
        const { width, height } = page.getViewport({ scale: 1 });
        const getUrl = async (size) => {
          const url = await renderPdfPage(page, WIDTHS[size], "image/webp");
          if (destroyed) URL.revokeObjectURL(url);
          else urls.push(url);
          return url;
        };
        return { width, height, thumb: blankThumb(width, height), getUrl };
      })
    );
  };

  // รอให้จบทุกไฟล์แม้มีไฟล์ที่พัง จะได้ปิด PDF ที่เปิดไว้ครบ
  const results = await Promise.allSettled(
    sources.map((s, i) => (s.url ? loadImagePage(s.url).then((p) => [p]) : loadPdfPages(i)))
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) {
    destroy();
    throw failed.reason;
  }
  const loaded = results.flatMap((r) => r.value);
  return {
    pages: loaded.map(({ width, height, thumb }, i) => ({ pageNo: i + 1, width, height, thumb })),
    getPage: async (_id, pageNo, size) => ({ url: await loaded[pageNo - 1].getUrl(size) }),
    destroy,
  };
}
