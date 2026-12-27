// วาดกระดาษที่กำลังพลิกลง canvas แผ่นเดียว (page-flip ที่ patch ไว้เรียก drawFold ทุกเฟรม)
// willReadFrequently ทั้งที่นี่และ canvas ของหน้า = เก็บภาพไว้ฝั่ง CPU ไม่ต้องส่งไปมากับการ์ดจอทุกเฟรม
// ถ้าให้เบราว์เซอร์หมุนและตัด div เอง เครื่องที่ไม่มีการ์ดจอวาดไม่ทัน วิธีนี้ใช้ CPU ล้วนก็ลื่น

// เงาไล่จากรอยพับออกไป [ตำแหน่ง, ความเข้ม]
const BACK_SHADE = [[0, 0.3], [0.06, 0.12], [0.2, 0.65], [0.28, 0.6], [0.52, 0.25], [0.76, 0.07], [1, 0]]; // ด้านหลังกระดาษที่ม้วน
const UNDER_SHADE = [[0, 0.75], [0.18, 0.4], [0.45, 0.15], [0.72, 0.04], [1, 0]]; // หน้าที่อยู่ข้างใต้
const BACK_SHADE_WIDTH = 0.75;
// ความละเอียดสูงสุดระหว่างพลิก (หน้าที่นิ่งแล้วยังคมเต็มที่) สูงกว่านี้ CPU วาดไม่ทัน 60 เฟรม/วินาทีบนจอ Retina
const MAX_SCALE = 1.5;

function tracePolygon(ctx, points) {
  ctx.beginPath();
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.closePath();
}

const centre = (points) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

// จุดและทิศของรอยพับ โดย nx, ny ชี้ไปทางด้านที่ target อยู่
function foldTowards([a, b], target) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (a.y - b.y) / length;
  const ny = (b.x - a.x) / length;
  const sign = (target.x - a.x) * nx + (target.y - a.y) * ny < 0 ? -1 : 1;
  return { a, nx: nx * sign, ny: ny * sign };
}

function fillShade(ctx, points, { a, nx, ny }, width, opacity, stops) {
  if (!(width > 0)) return;
  const gradient = ctx.createLinearGradient(a.x, a.y, a.x + nx * width, a.y + ny * width);
  for (const [at, alpha] of stops) gradient.addColorStop(at, `rgb(0 0 0 / ${alpha * opacity})`);
  ctx.fillStyle = gradient;
  tracePolygon(ctx, points);
  ctx.fill();
}

// หน้าว่างไม่มี canvas: ไม่ต้องวาด ให้เห็นพื้นหลัง
const pageCanvas = (page) => page.getElement().querySelector("canvas");

function drawPage(ctx, page, origin, angle, clip, w, h) {
  ctx.save();
  tracePolygon(ctx, clip);
  ctx.clip();
  ctx.translate(origin.x, origin.y);
  ctx.rotate(angle);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(pageCanvas(page), 0, 0, w, h);
  ctx.restore();
}

// ขยาย canvas เลยขอบบน/ล่างของเล่มให้มุมกระดาษที่ม้วนล้นออกไปได้ แต่ไม่เกินขอบจอ
function fitCanvas(canvas, pageW) {
  const box = canvas.parentElement.getBoundingClientRect();
  const top = Math.ceil(Math.min(pageW / 2, Math.max(0, box.top)));
  const bottom = Math.ceil(Math.min(pageW / 2, Math.max(0, window.innerHeight - box.bottom)));
  const scale = Math.min(MAX_SCALE, window.devicePixelRatio || 1);
  const width = Math.round(box.width * scale);
  const height = Math.round((top + box.height + bottom) * scale);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.style.cssText = `display:block;top:${-top}px;width:${width / scale}px;height:${height / scale}px`;
  return { top, scale };
}

// คืนฟังก์ชันสำหรับ setting drawFold ของ page-flip ซึ่งส่ง render มาหลังวาดหน้าที่อยู่นิ่งแล้ว
export function createFoldPainter(getCanvas) {
  let fit = null;

  return (render) => {
    const canvas = getCanvas();
    if (!canvas) return;
    const { flippingPage: sheet, bottomPage: under, foldLine, shadow } = render;
    if (!sheet || !under || !foldLine || foldLine.includes(null)) {
      if (fit) canvas.style.display = "none";
      fit = null;
      return;
    }

    const { pageWidth: w, height: h } = render.getRect();
    const back = render.getDirection() === 1;
    const portrait = render.getOrientation() === "portrait";
    fit ??= fitCanvas(canvas, w);
    const toGlobal = (p) => render.convertToGlobal(p);
    const outline = (page) => page.state.area.filter(Boolean).map(toGlobal);
    const line = foldLine.map(toGlobal);

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(fit.scale, 0, 0, fit.scale, 0, fit.top * fit.scale);

    sheet.getElement().style.display = "none";
    // หน้าเดี่ยวพลิกย้อน: หน้าเดิมยังอยู่ข้างใต้ ไม่มีหน้าใหม่ให้เปิดเผย
    if (!(portrait && back)) {
      under.getElement().style.display = "none";
      const area = outline(under);
      const fold = foldTowards(line, centre(area));
      const origin = toGlobal(under.state.position);
      if (pageCanvas(under)) {
        drawPage(ctx, under, origin, 0, area, w, h);
        if (shadow) fillShade(ctx, area, fold, shadow.width, shadow.opacity, UNDER_SHADE);
      } else {
        // ใต้กระดาษเป็นหน้าว่างโปร่งใส: ตัดหน้าเดิมที่กำลังถูกเปิดออกตามรอยพับ
        const covered = back ? render.leftPage : render.rightPage;
        covered.getElement().style.display = "none";
        const { a, nx, ny } = fold;
        const far = 2 * (w + h);
        const at = (along, away) => ({ x: a.x - ny * along - nx * away, y: a.y + nx * along - ny * away });
        drawPage(ctx, covered, origin, 0, [at(-far, 0), at(far, 0), at(far, far), at(-far, far)], w, h);
      }
    }

    const area = outline(sheet);
    drawPage(ctx, sheet, toGlobal(sheet.state.position), sheet.state.angle, area, w, h);
    if (shadow) fillShade(ctx, area, foldTowards(line, centre(area)), shadow.width * BACK_SHADE_WIDTH, shadow.opacity, BACK_SHADE);
  };
}
