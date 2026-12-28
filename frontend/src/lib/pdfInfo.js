// อ่านจำนวนหน้า + ทำภาพย่อหน้าแรกของ PDF ในเบราว์เซอร์ (ใช้เฉพาะหน้า Admin จึงโหลด pdf.js แบบ lazy)
let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    }
  );
  return pdfjsPromise;
}

const THUMB_WIDTH = 96;

// เปิด PDF จาก Blob/File ผู้เรียกต้อง doc.loadingTask.destroy() เอง
export async function openPdf(file) {
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

// วาดหน้า PDF ตามความกว้าง (px) -> object URL (ผู้เรียกต้อง revoke เอง)
export async function renderPdfPage(page, width, type = "image/png") {
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type));
  if (!blob) throw new Error("วาดหน้า PDF ไม่ได้");
  return URL.createObjectURL(blob);
}

// คืน { pages, thumb } โดย thumb เป็น object URL (ผู้เรียกต้อง revoke เอง)
export async function inspectPdf(file) {
  let doc;
  try {
    doc = await openPdf(file);
  } catch (e) {
    throw new Error(e?.name === "PasswordException" ? "ไฟล์ PDF ติดรหัสผ่าน" : "อ่านไฟล์ PDF ไม่ได้ (ไฟล์อาจเสีย)");
  }
  try {
    let thumb = null;
    try {
      thumb = await renderPdfPage(await doc.getPage(1), THUMB_WIDTH);
    } catch {
      // ทำภาพย่อไม่ได้ไม่เป็นไร ใช้ไอคอนแทน
    }
    return { pages: doc.numPages, thumb };
  } finally {
    doc.loadingTask.destroy();
  }
}
