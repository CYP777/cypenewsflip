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

// คืน { pages, thumb } โดย thumb เป็น object URL (ผู้เรียกต้อง revoke เอง)
export async function inspectPdf(file) {
  const pdfjs = await loadPdfjs();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (e) {
    throw new Error(e?.name === "PasswordException" ? "ไฟล์ PDF ติดรหัสผ่าน" : "อ่านไฟล์ PDF ไม่ได้ (ไฟล์อาจเสีย)");
  }
  try {
    let thumb = null;
    try {
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: THUMB_WIDTH / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      thumb = blob && URL.createObjectURL(blob);
    } catch {
      // ทำภาพย่อไม่ได้ไม่เป็นไร ใช้ไอคอนแทน
    }
    return { pages: doc.numPages, thumb };
  } finally {
    doc.destroy();
  }
}
