import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import HTMLFlipBook from "react-pageflip";
import { BookOpen, ChevronLeft, ChevronRight, File, GalleryHorizontal, Maximize, Minimize, Share2, X, ZoomIn, ZoomOut } from "lucide-react";
import { ContextMenu, LoadingScreen, Notice } from "@/components/FlipbookOverlays";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DEFAULT_TOOLBAR_POSITION, isVerticalToolbar } from "@/lib/flipbookTheme";
import { DEFAULT_DESIGN } from "@/pages/admin/flipbook/design/sections";
import { getIssuePage } from "@/api";
import { createFoldPainter } from "@/lib/foldCanvas";
import { DOUBLE_TAP_MS, useDoubleTap } from "@/hooks/use-double-tap";
import { usePinch } from "@/hooks/use-pinch";
import { loadImage, loadPage } from "@/lib/pageCrypto";

// ระดับซูมเทียบกับขนาดพอดีจอ (1 = ไม่ซูม แสดงแบบพลิกหน้า)
const ZOOM_LEVELS = [1, 1.5, 2, 3, 4];
const REDRAW_MS = 150; // ระหว่างถ่างนิ้วยืดภาพเดิมไปก่อน หยุดนานเท่านี้แล้วค่อยวาดใหม่ให้คม
const MAX_CANVAS_PIXELS = 16_000_000; // Safari บน iOS ไม่วาด canvas ที่ใหญ่กว่า 16.7 ล้านพิกเซล
const DOUBLE_TAP_ZOOM = 2; // ดับเบิลคลิกแล้วขยายเท่านี้ (หรือสูงสุดที่ตั้งไว้ถ้าน้อยกว่า)
// โหลดภาพล่วงหน้าเฉพาะหน้าที่อยู่ห่างจากหน้าปัจจุบันไม่เกินนี้ (โหมดหน้าคู่เห็นทีละ 2 หน้า)
const PRELOAD_RANGE = 3;
// หน้าที่เห็นอยู่เปลี่ยนไปใช้ภาพ zoom ถ้าภาพ read กว้างไม่ถึงกี่เท่าของพิกเซลจอ (ย่อจากภาพใหญ่กว่า ตัวหนังสือเล็กคมกว่า)
const SHARP_RATIO = 1.25;

// ลายน้ำ { text, mode } หรือ null (ไม่ใส่)
//   visible: เห็นชัด
//   hidden:  จางมาก (ราว 2%) อ่านได้ตามปกติ แต่ภาพที่แคปไปยังดึงกลับได้ด้วยการเร่ง contrast/levels
//            สลับขาว/ดำทีละแถวให้ติดทั้งบนพื้นสว่างและพื้นมืด
const WATERMARK_STYLE = {
  visible: ["rgba(0, 0, 0, 0.09)"],
  hidden: ["rgba(0, 0, 0, 0.02)", "rgba(255, 255, 255, 0.02)"],
};

function drawWatermark(ctx, w, h, watermark) {
  if (!watermark) return;
  const { text, mode } = watermark;
  const colors = WATERMARK_STYLE[mode] ?? WATERMARK_STYLE.hidden;
  ctx.save();
  ctx.font = `600 ${Math.max(14, w / 28)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  const stepX = ctx.measureText(text).width + w / 6;
  const stepY = w / 7;
  const span = Math.hypot(w, h);
  for (let y = -span / 2, row = 0; y < span / 2; y += stepY, row++) {
    const offset = row % 2 ? stepX / 2 : 0;
    ctx.fillStyle = colors[row % colors.length];
    for (let x = -span / 2 - offset; x < span / 2; x += stepX) ctx.fillText(text, x, y);
  }
  ctx.restore();
}

// วาดภาพ + ลายน้ำลง canvas ตามขนาด CSS ที่กำหนด
// img = { page, blob, shield } จาก fetchImage: shield คือภาพข้ามโดเมน วาดไว้ใต้ภาพหน้า 1 จุดให้ canvas ถูก taint
// ภาพที่ถอดรหัสแล้วเป็นของโดเมนเราเอง ถ้าไม่ทำ สคริปต์หรือส่วนขยายจะเรียก toDataURL ดึงภาพออกไปได้
// cpu: เก็บ canvas ไว้ฝั่ง CPU สำหรับหน้าที่ lib/foldCanvas.js เอาไปวาดต่อทุกเฟรมตอนพลิก
function paint(canvas, { page, shield }, w, h, watermark, cpu = false) {
  const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (w * h)));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d", { willReadFrequently: cpu });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingQuality = "high";
  if (shield) ctx.drawImage(shield, 0, 0, 1, 1);
  ctx.drawImage(page, 0, 0, w, h);
  drawWatermark(ctx, w, h, watermark);
}

// เงาตรงสันกลางของหน้าคู่ (หน้าคี่ชิดสันทางซ้าย) และกรอบของหน้า วาดลงภาพเลยให้ติดไปกับกระดาษตอนพลิก
const SPINE_SHADE = [[0, 0.26], [0.015, 0.12], [0.04, 0.05], [0.09, 0]];
function drawEdges(canvas, w, h, { spine, spineOnLeft, framed }) {
  const ctx = canvas.getContext("2d"); // paint ตั้งสเกลไว้แล้ว
  if (spine) {
    const gradient = spineOnLeft ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(w, 0, 0, 0);
    for (const [at, alpha] of SPINE_SHADE) gradient.addColorStop(at, `rgb(0 0 0 / ${alpha})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  }
  if (framed) {
    ctx.strokeStyle = "rgb(0 0 0 / 0.5)";
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  }
}

// โหลดภาพของหน้าแล้วคืนสถานะ ("idle" เมื่อยังไม่ต้องโหลด)
function usePageImage(fetchImage, pageNo, size, enabled) {
  const key = `${pageNo}:${size}`;
  const [result, setResult] = useState({ key: null, img: null });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchImage(pageNo, size)
      .then((img) => !cancelled && setResult({ key, img }))
      .catch(() => !cancelled && setResult({ key, img: null }));
    return () => {
      cancelled = true;
    };
  }, [fetchImage, pageNo, size, key, enabled]);

  if (result.key !== key) return { status: enabled ? "loading" : "idle", img: null };
  return { status: result.img ? "ready" : "error", img: result.img };
}

function StatusText({ status }) {
  if (status === "loading")
    return <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">กำลังโหลด…</p>;
  if (status === "error")
    return (
      <p role="alert" className="absolute inset-0 grid place-items-center text-sm text-destructive">
        โหลดหน้านี้ไม่สำเร็จ
      </p>
    );
  return null;
}

// ตำแหน่ง clientX/Y เป็นสัดส่วนของ element
function pointIn(el, clientX, clientY) {
  const box = el.getBoundingClientRect();
  return { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height };
}

const DRAG_PX = 8; // ลากแนวนอนเกินนี้จึงเริ่มพลิก
const BACK_CANCEL = 0.1; // ลากเปิดกลับไม่ถึงส่วนนี้ของหน้าแล้วปล่อย = ไม่เปิด

// หน้าเดี่ยว: ลากขวา = เปิดกลับ ลากซ้าย = หน้าถัดไป ไม่ว่าเริ่มจับตรงไหน
// (page-flip ดูแค่จุดที่จับ ต้องเริ่มจาก 40% ซ้ายของหน้าจึงจะเปิดกลับได้)
function flipByDragDirection(flip) {
  const proto = Object.getPrototypeOf(flip);
  const control = flip.getFlipController();
  const { getDirectionByPoint } = Object.getPrototypeOf(control);
  let dragged = 0; // ระยะลากแนวนอนของการลากนี้ (0 = ไม่ได้ลาก)
  control.getDirectionByPoint = (point) => (dragged ? Number(dragged > 0) : getDirectionByPoint.call(control, point));

  flip.userMove = (pos, isTouch) => {
    if (!flip.isUserTouch || flip.getOrientation() !== "portrait") return proto.userMove.call(flip, pos, isTouch);
    const dx = pos.x - flip.mousePosition.x;
    const folding = control.getCalculation() !== null && dragged !== 0;
    if (!folding && Math.abs(dx) < DRAG_PX) {
      if (Math.abs(pos.y - flip.mousePosition.y) > DRAG_PX) flip.isUserMove = true; // ลากแนวตั้ง ไม่ใช่การแตะ
      return;
    }
    dragged = folding ? Math.sign(dragged) * Math.max(1, Math.abs(dx) * (dx * dragged > 0)) : dx;
    flip.isUserMove = true;
    // เปิดกลับ: ขอบกระดาษออกจากซ้ายตามระยะที่ลาก ไม่กระโดดไปที่นิ้ว
    control.fold(dragged > 0 ? { x: dragged, y: pos.y } : pos);
  };

  return () => {
    const back = dragged > 0 ? dragged : null;
    dragged = 0;
    const calc = control.getCalculation();
    const { pageWidth, height } = control.getBoundsRect();
    if (back === null || calc === null || back >= pageWidth * BACK_CANCEL) return;
    const y = calc.getCorner() === "bottom" ? height : 0;
    control.foldStop();
    control.animateFlippingTo(calc.getPosition(), { x: pageWidth, y }, false);
    flip.isUserTouch = false;
  };
}

const BookContext = createContext(null);

// เลื่อนเล่มเมื่อกระโดดไปหน้าอื่น (ตอนพลิก เล่มเลื่อนตามกระดาษแทน ดู followFlip)
const SHIFT_TRANSITION = "transform 300ms ease";

// หน้าว่างคู่กับปก/หน้าท้ายในโหมดหน้าคู่ ให้ทุกคู่เป็นหน้าคู่ธรรมดา
// (showCover ของ page-flip รองรับเฉพาะปกแข็ง: ปกอ่อนพลิกกลับแล้วหน้าเดิมค้างอยู่ใต้ปก)
// โปร่งใสเสมอ: ไม่มี canvas ข้างใน ตอนพลิก lib/foldCanvas.js จึงตัดหน้าเดิมตามรอยพับแทนการบังด้วยหน้านี้
function BlankPage({ ref }) {
  return <div ref={ref} data-density="soft" aria-hidden="true" />;
}

// หน้าหนึ่งของ flipbook: react-pageflip ส่ง ref มาและกำหนดขนาด div ให้เอง
function BookPage({ page, index, ref }) {
  const { fetchImage, current, watermark, total, framed, layout, pageW, pageH } = useContext(BookContext);
  const canvasRef = useRef(null);
  const distance = Math.abs(index - current);
  const { status, img: readImg } = usePageImage(fetchImage, page.pageNo, "read", distance <= PRELOAD_RANGE);
  // แสดงภาพ read ก่อน แล้วค่อยเปลี่ยนเป็นภาพ zoom เมื่อโหลดเสร็จ (โหลดไม่สำเร็จก็ยังอ่านภาพ read ได้)
  const sharpWidth = Math.min(page.width, pageW * (window.devicePixelRatio || 1) * SHARP_RATIO);
  const needsSharp = distance <= 1 && readImg !== null && readImg.page.naturalWidth < sharpWidth;
  const { img: sharpImg } = usePageImage(fetchImage, page.pageNo, "zoom", needsSharp);
  const img = sharpImg ?? readImg;

  // วาดทันทีที่ได้ภาพ แม้หน้ายังซ่อนอยู่ (page-flip สั่ง display: none จึงวัดขนาดจาก div ไม่ได้)
  // ถ้ารอวาดตอนหน้าเริ่มโผล่ การวาดจะตรงกับเฟรมแรกของการพลิกแล้วกระตุก
  useEffect(() => {
    if (!img || pageW <= 0) return;
    // ถอดรหัสและย่อภาพนอกเธรดหลักก่อนวาด ถ้าวาดจาก <img> ตรง ๆ จะไปถอดรหัสตอนหน้าเริ่มโผล่ การพลิกจึงสะดุด
    let cancelled = false;
    const dpr = window.devicePixelRatio || 1;
    createImageBitmap(img.blob ?? img.page, {
      resizeWidth: Math.round(pageW * dpr),
      resizeHeight: Math.round(pageH * dpr),
      resizeQuality: "high",
    })
      .catch(() => null)
      .then((bitmap) => {
        if (!cancelled) {
          paint(canvasRef.current, bitmap ? { ...img, page: bitmap } : img, pageW, pageH, watermark, true);
          drawEdges(canvasRef.current, pageW, pageH, { spineOnLeft: index % 2 === 0, spine: layout === "double", framed });
        }
        bitmap?.close();
      });
    return () => {
      cancelled = true;
    };
  }, [img, watermark, pageW, pageH, index, layout, framed]);

  return (
    <div ref={ref} className="overflow-hidden bg-white" data-density="soft" data-page-index={index}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`หน้า ${page.pageNo} จาก ${total}`}
        draggable={false}
        className="block"
      />
      <StatusText status={status} />
    </div>
  );
}

// มุมมองซูม: แสดงหน้าเดียวด้วยภาพความละเอียดสูง เลื่อนดูได้
// focus: จุดของหน้า { x, y } (สัดส่วน) ที่ให้อยู่ตรง at (clientX/Y, ไม่มี = กลางจอ) ตอนเปิด (null = มุมบนซ้าย)
// pan: { from, to } จุดกลางนิ้วตอนถ่าง ส่วนของหน้าที่อยู่ใต้นิ้วจะตามนิ้วไป (null = ขยายจากกลางจอ)
function ZoomView({ page, scale: zoom, focus, pan, onExit }) {
  const { fetchImage, watermark, total, miniMap, seeThrough } = useContext(BookContext);
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  // ภาพ read มีอยู่แล้วจากหน้าหนังสือ แสดงไปก่อนจนกว่าภาพ zoom จะมา
  const { img: readImg } = usePageImage(fetchImage, page.pageNo, "read", true);
  const { status, img: zoomImg } = usePageImage(fetchImage, page.pageNo, "zoom", true);
  const img = zoomImg ?? readImg;
  const placed = useRef(false);
  const drawnImg = useRef(null);
  const exitTap = useDoubleTap(onExit);

  const sizeAt = useCallback(
    (zoom) => {
      const { clientWidth, clientHeight } = containerRef.current;
      const scale = Math.min(clientWidth / page.width, clientHeight / page.height) * zoom;
      return [Math.round(page.width * scale), Math.round(page.height * scale)];
    },
    [page]
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const box = container.getBoundingClientRect();
    const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const before = canvas.getBoundingClientRect();
    const [w, h] = sizeAt(zoom);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const from = pan?.from ?? center;
    const point = placed.current
      ? { x: (from.x - before.left) / before.width, y: (from.y - before.top) / before.height, at: pan?.to }
      : focus;
    placed.current = true;
    if (!point) return;
    const at = point.at ?? center;
    const after = canvas.getBoundingClientRect();
    container.scrollLeft += after.left + point.x * after.width - at.x;
    container.scrollTop += after.top + point.y * after.height - at.y;
  }, [zoom, pan, focus, sizeAt]);

  // layout effect: ต้องเลิกดูขนาดทันทีที่ปิดซูม ไม่อย่างนั้น ResizeObserver เรียก draw หลัง canvas ถูกเอาออก
  useLayoutEffect(() => {
    if (!img) return;
    const draw = () => {
      drawnImg.current = img;
      paint(canvasRef.current, img, ...sizeAt(zoom), watermark);
    };
    let timer = 0;
    if (drawnImg.current === img) timer = setTimeout(draw, REDRAW_MS);
    else draw();
    let observed = false; // ResizeObserver เรียกครั้งแรกทันทีที่เริ่มดู
    const ro = new ResizeObserver(() => {
      if (observed) draw();
      observed = true;
    });
    ro.observe(containerRef.current);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [img, watermark, zoom, sizeAt]);

  return (
    <>
      <div ref={containerRef} className={cn("absolute inset-0 flex overflow-auto", !seeThrough && "bg-muted")}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`หน้า ${page.pageNo} จาก ${total} (ขยาย)`}
          draggable={false}
          className="m-auto shrink-0 touch-pan-x touch-pan-y shadow-md"
          {...exitTap}
        />
        <StatusText status={img ? "ready" : status} />
      </div>
      {miniMap && img && <MiniMap img={img} page={page} zoom={zoom} containerRef={containerRef} atBottom={seeThrough} />}
    </>
  );
}

const MINI_MAP_SIZE = 120; // ด้านยาว (px)

// แผนที่ย่อตอนซูม: กรอบบอกส่วนที่เห็นอยู่ กดหรือลากเพื่อเลื่อน
// atBottom: เว็บแม่ที่ใช้พื้นหลังของตัวเองมักวางปุ่มไว้มุมบน
function MiniMap({ img, page, zoom, containerRef, atBottom }) {
  const canvasRef = useRef(null);
  const [view, setView] = useState(null);
  const scale = MINI_MAP_SIZE / Math.max(page.width, page.height);
  const width = Math.round(page.width * scale);
  const height = Math.round(page.height * scale);

  useEffect(() => paint(canvasRef.current, img, width, height, null), [img, width, height]);

  useEffect(() => {
    const el = containerRef.current;
    const update = () =>
      setView({
        left: el.scrollLeft / el.scrollWidth,
        top: el.scrollTop / el.scrollHeight,
        width: el.clientWidth / el.scrollWidth,
        height: el.clientHeight / el.scrollHeight,
      });
    update();
    el.addEventListener("scroll", update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    ro.observe(el.querySelector("canvas"));
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [containerRef, zoom]);

  const pan = (e) => {
    if (e.buttons !== 1) return;
    const box = canvasRef.current.getBoundingClientRect();
    const el = containerRef.current;
    el.scrollTo({
      left: ((e.clientX - box.left) / box.width) * el.scrollWidth - el.clientWidth / 2,
      top: ((e.clientY - box.top) / box.height) * el.scrollHeight - el.clientHeight / 2,
    });
  };

  return (
    <div
      aria-hidden="true"
      className={cn("absolute right-5 z-10 touch-none cursor-pointer overflow-hidden border bg-white shadow-md", atBottom ? "bottom-5" : "top-3")}
      onPointerDown={pan}
      onPointerMove={pan}
    >
      <canvas ref={canvasRef} className="block" />
      {view && (
        <span
          className="absolute border-2 border-brand bg-brand/10"
          style={Object.fromEntries(Object.entries(view).map(([k, v]) => [k, `${v * 100}%`]))}
        />
      )}
    </div>
  );
}

// แถบภาพย่อ: ใช้ thumb ที่ API เซ็นมาพร้อมรายการหน้า โหลดทันที (ไม่ lazy) เพราะ URL หมดอายุใน 5 นาที
function ThumbnailStrip({ pages, current, hidden, onSelect }) {
  const activeRef = useRef(null);
  useEffect(() => {
    if (!hidden) activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current, hidden]);

  return (
    <nav aria-label="ภาพย่อทุกหน้า" className={cn("shrink-0 overflow-x-auto", hidden && "hidden")}>
      <ol className="flex gap-2 px-1 py-1">
        {pages.map((p, i) => (
          <li key={p.pageNo} className="shrink-0">
            <button
              ref={i === current ? activeRef : undefined}
              type="button"
              aria-label={`ไปหน้า ${p.pageNo}`}
              aria-current={i === current ? "page" : undefined}
              onClick={() => onSelect(i)}
              className={cn(
                "block rounded-sm outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-ring",
                i === current ? "ring-2 ring-primary" : "opacity-80 hover:opacity-100"
              )}
            >
              <img src={p.thumb} alt="" draggable={false} referrerPolicy="no-referrer" className="h-20 w-auto bg-white" />
              <span className="block text-center text-xs tabular-nums text-muted-foreground">{p.pageNo}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// กระโดดไปหน้าที่พิมพ์ (เลขหน้าเริ่มที่ 1)
function PageJump({ current, total, onJump, style }) {
  const [value, setValue] = useState("");
  const submit = (e) => {
    e.preventDefault();
    const n = Number(value);
    if (Number.isInteger(n) && n >= 1 && n <= total) onJump(n - 1);
    setValue("");
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-1 text-sm tabular-nums">
      <label htmlFor="page-jump" className="sr-only">ไปที่หน้า</label>
      <Input
        id="page-jump"
        type="number"
        inputMode="numeric"
        min={1}
        max={total}
        placeholder={String(current + 1)}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-8 w-12 text-center placeholder:text-current placeholder:opacity-60 sm:w-16"
        style={style}
      />
      <span aria-hidden="true">/ {total}</span>
      <span className="sr-only" aria-live="polite">หน้า {current + 1} จาก {total}</span>
    </form>
  );
}

// วัดตามขนาดจอ: จอแนวตั้ง (โทรศัพท์, iPad แนวตั้ง) หรือแคบกว่า 1024px เปิดหน้าเดี่ยว
// จอแนวนอนตั้งแต่ 1024px (iPad แนวนอน, โน้ตบุ๊ก) เปิดหน้าคู่
// เช็กแนวตั้งด้วยเพราะ iPad Pro 13" แนวตั้งกว้าง 1032px
// หมุนจอแล้วเปลี่ยนตาม (ทับค่าที่ผู้อ่านกดสลับเองไว้)
const SINGLE_QUERY = "(orientation: portrait), (max-width: 1023px)";
const useMediaQuery = (query) =>
  useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
  );
const defaultLayout = () => (window.matchMedia(SINGLE_QUERY).matches ? "single" : "double");

// พีซี = กว้างตั้งแต่ 1024px (จุดเดียวกับที่เปลี่ยนเป็นหน้าคู่) ต่ำกว่านั้นนับเป็นมือถือ/แท็บเล็ต
const DESKTOP_QUERY = "(min-width: 1024px)";
const DEFAULT_TOOLBAR = { mobile: DEFAULT_TOOLBAR_POSITION, desktop: DEFAULT_TOOLBAR_POSITION };

const TOOLBAR_IDLE_MS = 3000;

// ซ่อนแถบเครื่องมือเมื่อไม่ได้ขยับ/แตะครู่หนึ่ง (enabled = false: แสดงตลอด)
function useIdle(ref, enabled) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    let timer;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), TOOLBAR_IDLE_MS);
    };
    const events = ["pointermove", "pointerdown", "keydown", "focusin"];
    timer = setTimeout(() => setIdle(true), TOOLBAR_IDLE_MS);
    events.forEach((e) => el.addEventListener(e, wake));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => el.removeEventListener(e, wake));
    };
  }, [ref, enabled]);
  return enabled && idle;
}

// หน้าที่ดูล่าสุดของแต่ละเล่ม (localStorage ใช้ไม่ได้ในบางเบราว์เซอร์เมื่อฝังข้ามโดเมน: ข้ามไป)
const lastPageKey = (issueId) => `flipbook:last-page:${issueId}`;
function readLastPage(issueId, total) {
  try {
    const i = Number(localStorage.getItem(lastPageKey(issueId)));
    return Number.isInteger(i) && i > 0 && i < total ? i : 0;
  } catch {
    return 0;
  }
}

// ช่องกรอกและตัวเลือกใช้ปุ่มลูกศรเอง
const OWN_ARROWS = "input, textarea, select, [contenteditable], [role=radio], [role=combobox], [role=listbox], [role=menu], [role=tab]";

// design: ค่าจากแผงออกแบบ (ไม่มี = ค่าเริ่มต้น) shareUrl: ลิงก์ของปุ่มแชร์ (ไม่มี = ยังไม่เผยแพร่ ปุ่มกดไม่ได้)
// toolbarPosition: { mobile, desktop } ตำแหน่งแถบเครื่องมือเทียบกับเล่ม (bottom | top | left | right)
// แยกตามหน้าจอ เลือกจากแผงธีมในหน้าสร้าง
// getPage(issueId, pageNo, size) -> { url, key? }: แหล่งภาพของหน้า ต้องเป็นฟังก์ชันเดิมทุก render (หน้าแก้ไขใช้ API ของ Admin)
// device ("mobile" | "tablet" | "desktop"): จำลองหน้าจอในหน้าแก้ไข ไม่ส่ง = ตามหน้าจอจริง (เปลี่ยนค่าต้องเปลี่ยน key ด้วย)
export default function Flipbook({
  issueId,
  issueDate,
  pages,
  viewer,
  watermarkMode = "hidden",
  toolbarPosition: positions,
  design: savedDesign,
  shareUrl,
  transparent = false, // ไม่มีพื้นหลังของตัวเอง ให้เห็นพื้นหลังของเว็บแม่
  onLoaded, // เรียกเมื่อจอโหลดหาย
  getPage = getIssuePage,
  device,
}) {
  const wide = useMediaQuery(DESKTOP_QUERY);
  const desktop = device ? device === "desktop" : wide;
  const toolbarPosition = (positions ?? DEFAULT_TOOLBAR)[desktop ? "desktop" : "mobile"];
  const design = { ...DEFAULT_DESIGN, ...savedDesign };
  const screen = desktop ? "desktop" : "mobile";
  const remember = design.keep_last_page && !device; // ตัวอย่างในหน้าแก้ไขเริ่มที่หน้าแรกเสมอ
  const [index, setIndex] = useState(() => (remember ? readLastPage(issueId, pages.length) : 0));
  // null = ไม่ซูม, { scale, index, focus, pan } = หน้าที่ซูมอยู่ (ดู ZoomView)
  const [zoom, setZoom] = useState(null);
  const [layout, setLayout] = useState(() => (device ? (desktop ? "double" : "single") : defaultLayout()));
  const [showThumbs, setShowThumbs] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const seeThrough = transparent; // เต็มจอเห็นพื้นหลังที่เว็บแม่ใส่ให้ iframe:fullscreen (docs/embed.md)
  const rootRef = useRef(null);
  const bookRef = useRef(null);
  const stageRef = useRef(null);
  const bookBoxRef = useRef(null);
  const foldRef = useRef(null);
  const [drawFold] = useState(() => createFoldPainter(() => foldRef.current));
  // ลดระดับซูมสูงสุดหรือปิดปุ่มซูมระหว่างที่ซูมอยู่ได้ (หน้าแก้ไข)
  const zoomLevels = design.zoom_button ? ZOOM_LEVELS.filter((z) => z === 1 || z <= design.max_zoom) : [1];
  const maxZoom = zoomLevels.at(-1);
  const canZoom = maxZoom > 1;
  const zoomed = zoom !== null && canZoom;
  const scale = zoomed ? Math.min(zoom.scale, maxZoom) : 1;
  const exitZoom = () => setZoom(null);
  // ปุ่มย่อ/ขยายไประดับถัดไปจากขนาดปัจจุบัน ซึ่งอยู่ระหว่างสองระดับได้ถ้าถ่างนิ้วมา
  const zoomIn = () => {
    const next = zoomLevels.find((z) => z > scale + 0.01);
    if (next) setZoom({ index, focus: null, ...(zoomed && zoom), scale: next, pan: null });
  };
  const zoomOut = () => {
    const next = zoomLevels.findLast((z) => z < scale - 0.01) ?? 1;
    setZoom(next > 1 ? { ...zoom, scale: next, pan: null } : null);
  };
  const pageTap = useDoubleTap((e) => {
    const el = e.target.closest("[data-page-index]");
    if (zoomed || !el || !canZoom) return;
    setZoom({
      scale: zoomLevels.findLast((z) => z <= DOUBLE_TAP_ZOOM),
      index: Number(el.dataset.pageIndex),
      focus: pointIn(el, e.clientX, e.clientY),
      pan: null,
    });
  });
  const zoomPage = pages[zoom?.index ?? index];
  const toolbarHidden = useIdle(rootRef, !design[`always_show_toolbar_${screen}`]);
  const [menu, setMenu] = useState(null); // ตำแหน่งเมนูคลิกขวา
  const closeMenu = useCallback(() => setMenu(null), []);
  const [notice, setNotice] = useState(null);

  // ถึงหน้าแรก/หน้าสุดท้ายจากการพลิก (ไม่ใช่ตอนเปิดเล่ม)
  const [shownIndex, setShownIndex] = useState(index);
  if (index !== shownIndex) {
    setShownIndex(index);
    const text = index === 0 ? "หน้าแรก" : index === pages.length - 1 ? "หน้าสุดท้าย" : null;
    setNotice(text && design.first_last_page_message ? { id: `page-${index}`, text } : null);
  }

  useEffect(() => {
    if (!remember) return;
    try {
      localStorage.setItem(lastPageKey(issueId), String(index));
    } catch {
      // เก็บไม่ได้: เปิดครั้งหน้าเริ่มที่หน้าแรก
    }
  }, [remember, issueId, index]);

  // หน้าแก้ไข: เปลี่ยนค่าการโหลดแล้วแสดงจอโหลดซ้ำให้เห็นผล
  const loadingKey = ["loading_message", "message_font_size", "loading_animation", "background_color", "loading_duration"]
    .map((k) => design[k])
    .join();
  const [firstLoadingKey] = useState(loadingKey);
  const replaying = Boolean(device) && loadingKey !== firstLoadingKey;

  // ขนาดเล่มคำนวณเองจากพื้นที่จริงของกล่อง: ใหญ่ที่สุดที่ยังเห็นครบทั้งหน้า (หน้าคู่กว้าง 2 หน้า)
  // มุมกระดาษที่ม้วนตอนพลิกล้นออกบน/ล่างของกล่องได้ (กล่องตัดขอบเฉพาะซ้าย/ขวา) จึงไม่ต้องเผื่อที่ว่าง
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const ratio = pages[0].width / pages[0].height;
  const spread = layout === "double" ? 2 : 1;
  const pageW = Math.floor(Math.min(stage.w / spread, stage.h * ratio));
  const pageH = Math.floor(pageW / ratio);
  // หน้าคู่: หน้าปก (และหน้าท้ายถ้าเหลือหน้าเดียว) อยู่คู่กับหน้าว่าง เลื่อนเล่มไปครึ่งหน้าให้หน้านั้นอยู่กลางจอ
  // คืนค่าเป็น % ของความกว้างเล่ม (ครึ่งหน้า = 25%)
  const shiftAt = useCallback(
    (i) => (layout !== "double" ? 0 : i === 0 ? -25 : i === pages.length - 1 && pages.length % 2 === 0 ? 25 : 0),
    [layout, pages.length]
  );
  const bookStyle = {
    width: pageW * spread,
    height: pageH,
    transform: `translateX(${shiftAt(index)}%)`,
    transition: SHIFT_TRANSITION,
  };
  const cache = useRef(new Map());
  const shieldRef = useRef(null);
  const shieldUrl = pages[0].thumb;

  const fetchImage = useCallback(
    (pageNo, size) => {
      const key = `${pageNo}:${size}`;
      if (!cache.current.has(key)) {
        shieldRef.current ??= loadImage(shieldUrl).catch(() => null);
        const p = Promise.all([getPage(issueId, pageNo, size).then(loadPage), shieldRef.current]).then(
          ([page, shield]) => ({ ...page, shield })
        );
        p.catch(() => cache.current.delete(key));
        cache.current.set(key, p);
      }
      return cache.current.get(key);
    },
    [issueId, getPage, shieldUrl]
  );

  // เวลาที่เปิดอ่าน ใส่ในลายน้ำไว้สืบย้อน
  const [openedAt] = useState(() => new Date().toLocaleString("th-TH"));
  const watermark = useMemo(
    () => (watermarkMode === "none" ? null : { text: `${viewer} · ${issueDate} · ${openedAt}`, mode: watermarkMode }),
    [viewer, issueDate, openedAt, watermarkMode]
  );
  const ctx = useMemo(
    () => ({
      fetchImage,
      current: index,
      watermark,
      total: pages.length,
      framed: design.clear_frame,
      layout,
      miniMap: design.mini_map,
      seeThrough,
      pageW,
      pageH,
    }),
    [fetchImage, index, watermark, pages.length, design.clear_frame, design.mini_map, seeThrough, layout, pageW, pageH]
  );

  // children ต้องคงเดิม ถ้าเปลี่ยน react-pageflip จะสร้างหน้าใหม่ทั้งเล่ม
  // ข้อมูลที่เปลี่ยนบ่อย (หน้าปัจจุบัน) ส่งผ่าน context แทน
  // หน้าคู่มีหน้าว่างนำหน้าปก (และปิดท้ายถ้าจำนวนหน้าคู่): ลำดับหน้าใน page-flip = ลำดับจริง + offset
  const offset = layout === "double" ? 1 : 0;
  const bookPages = useMemo(() => {
    const list = pages.map((p, i) => <BookPage key={p.pageNo} page={p} index={i} />);
    if (layout !== "double") return list;
    return [<BlankPage key="blank-start" />, ...list, ...(pages.length % 2 === 0 ? [<BlankPage key="blank-end" />] : [])];
  }, [pages, layout]);
  const toPageIndex = useCallback(
    (bookIndex) => Math.min(pages.length - 1, Math.max(0, bookIndex - offset)),
    [pages.length, offset]
  );

  // เปิดปก/ปิดเล่ม: เลื่อนเล่มไปพร้อมกับกระดาษที่กำลังพลิก (ทั้งกดปุ่มและลากเอง) ไม่ใช่รอพลิกจบแล้วค่อยเลื่อน
  // เขียน style ตรงทุกเฟรมจนพลิกจบ จึงไม่ต้อง render ใหม่ระหว่างพลิก
  const followFrame = useRef(0);
  const followFlip = useCallback(() => {
    if (followFrame.current) return;
    const tick = () => {
      followFrame.current = 0;
      const flip = bookRef.current?.pageFlip();
      const box = bookBoxRef.current;
      if (!flip || !box) return;
      const bookIndex = flip.getCurrentPageIndex();
      const from = shiftAt(toPageIndex(bookIndex));
      const calc = flip.getFlipController().getCalculation();
      if (!calc) {
        box.style.transform = `translateX(${from}%)`;
        box.style.transition = SHIFT_TRANSITION;
        return;
      }
      const to = shiftAt(toPageIndex(bookIndex + (calc.getDirection() === 0 ? 2 : -2)));
      const progress = Math.min(1, Math.max(0, calc.getFlippingProgress() / 100));
      box.style.transition = "none";
      box.style.transform = `translateX(${from + (to - from) * progress}%)`;
      followFrame.current = requestAnimationFrame(tick);
    };
    followFrame.current = requestAnimationFrame(tick);
  }, [shiftAt, toPageIndex]);
  useEffect(
    () => () => {
      cancelAnimationFrame(followFrame.current);
      followFrame.current = 0;
    },
    [followFlip]
  );

  // คลิกหน้ากระดาษ = พลิก: รอให้แน่ใจก่อนว่าไม่ใช่คลิกแรกของดับเบิลคลิก (ลากและปัดพลิกได้ทันทีเหมือนเดิม)
  const clickTimer = useRef(0);
  const canZoomRef = useRef(false);
  useEffect(() => {
    canZoomRef.current = canZoom;
  });
  useEffect(
    () => () => {
      clearTimeout(clickTimer.current);
      clickTimer.current = 0;
    },
    [layout]
  );
  const setupGestures = (flip) => {
    const { userStop } = Object.getPrototypeOf(flip);
    const endDrag = flipByDragDirection(flip);
    flip.userStop = (pos, swiped = false) => {
      endDrag();
      const clicked = flip.isUserTouch && !flip.isUserMove && !swiped;
      if (!clicked || !canZoomRef.current) return userStop.call(flip, pos, swiped);
      userStop.call(flip, pos, true); // จบการกดโดยไม่พลิก
      const second = clickTimer.current !== 0;
      clearTimeout(clickTimer.current);
      clickTimer.current = 0;
      if (second) return;
      clickTimer.current = setTimeout(() => {
        clickTimer.current = 0;
        flip.getFlipController().flip(pos);
      }, DOUBLE_TAP_MS + 20);
    };
  };

  usePinch(stageRef, canZoom, {
    // นิ้วแรกอาจเริ่มพลิกหน้าไปแล้ว: ยกเลิก และไม่ให้ page-flip เริ่มจับจาก timer ของ touchstart
    onStart: () => {
      clearTimeout(clickTimer.current);
      clickTimer.current = 0;
      const flip = bookRef.current?.pageFlip();
      if (!flip) return;
      flip.getUI().touchPoint = null;
      if (flip.isUserTouch && flip.isUserMove) flip.getFlipController().stopMove();
      flip.isUserTouch = false;
    },
    onPinch: ({ factor, from, to }) => {
      if (zoomed) return setZoom({ ...zoom, scale: Math.max(1, Math.min(maxZoom, scale * factor)), pan: { from, to } });
      if (factor <= 1) return;
      const el = document.elementFromPoint(from.x, from.y)?.closest("[data-page-index]");
      setZoom({
        scale: Math.min(maxZoom, factor),
        index: el ? Number(el.dataset.pageIndex) : index,
        focus: { ...(el ? pointIn(el, from.x, from.y) : { x: 0.5, y: 0.5 }), at: to },
        pan: null,
      });
    },
    // ออกตอนยกนิ้วเท่านั้น: ถ้าเอา canvas ที่นิ้วแตะอยู่ออกกลางคัน touch event จะไม่มาถึงกล่องอีก
    onEnd: () => zoomed && scale <= 1.02 && exitZoom(),
  });

  const go = useCallback((delta) => {
    setZoom(null);
    const flip = bookRef.current?.pageFlip();
    if (!flip) return;
    if (delta > 0) flip.flipNext("bottom");
    else flip.flipPrev("bottom");
  }, []);

  const jumpTo = useCallback(
    (i) => {
      setZoom(null);
      const flip = bookRef.current?.pageFlip();
      if (!flip) return;
      flip.turnToPage(i + offset);
      setIndex(toPageIndex(flip.getCurrentPageIndex()));
    },
    [offset, toPageIndex]
  );

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else rootRef.current?.requestFullscreen().catch(() => {});
  };
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // วัดพื้นที่ของกล่องทุกครั้งที่เปลี่ยนขนาด (หมุนจอ, เต็มจอ, ย่อ/ขยายหน้าต่าง, เปิดภาพย่อ)
  useEffect(() => {
    const el = stageRef.current;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // page-flip คำนวณขนาดเล่มใหม่เฉพาะตอน window resize: เมื่อกล่องเล่มเปลี่ยนขนาดจึงสั่งคำนวณใหม่เอง
  useEffect(() => {
    const ro = new ResizeObserver(() => bookRef.current?.pageFlip()?.getRender().update());
    ro.observe(bookBoxRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (device) return;
    const mql = window.matchMedia(SINGLE_QUERY);
    const onChange = (e) => {
      setZoom(null);
      setLayout(e.matches ? "single" : "double");
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [device]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof Element && e.target.closest(OWN_ARROWS)) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") setZoom(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const share = async () => {
    try {
      if (!desktop && navigator.share) return await navigator.share({ url: shareUrl });
      await navigator.clipboard.writeText(shareUrl);
      setNotice({ id: `share-${Date.now()}`, text: "คัดลอกลิงก์แล้ว" });
    } catch (e) {
      if (e?.name !== "AbortError") setNotice({ id: `share-${Date.now()}`, text: "แชร์ลิงก์ไม่สำเร็จ" });
    }
  };
  const openMenu = (e) => {
    e.preventDefault();
    if (!design.right_click) return;
    const box = rootRef.current.getBoundingClientRect();
    setMenu({ x: e.clientX - box.left, y: e.clientY - box.top });
  };
  const buttonStyle = { backgroundColor: design.button_color, color: design.font_color };
  const buttonProps = { variant: "outline", size: "icon", style: buttonStyle, className: "hover:opacity-80" };
  const zoomControls = (
    <>
      <Button {...buttonProps} aria-label="ย่อ" disabled={!zoomed} onClick={zoomOut}>
        <ZoomOut />
      </Button>
      <span className="text-center text-sm tabular-nums max-sm:sr-only sm:min-w-12" aria-live="polite">
        {scale.toFixed(1)}x
      </span>
      <Button
        {...buttonProps}
        aria-label="ขยาย"
        disabled={scale >= maxZoom}
        onClick={zoomIn}
      >
        <ZoomIn />
      </Button>
    </>
  );

  const first = pages[0];
  const vertical = isVerticalToolbar(toolbarPosition);
  const toolbarFirst = toolbarPosition === "top" || toolbarPosition === "left";
  const showPageButtons = design[`back_next_page_${screen}`];
  const separator = (
    <span
      className={cn("hidden bg-border sm:block", vertical ? "my-1 h-px w-6" : "mx-1 h-6 w-px")}
      aria-hidden="true"
    />
  );
  const toolbar = (
    <div
      role="toolbar"
      aria-label="เครื่องมืออ่าน"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      style={{ backgroundColor: design.toolbar_color, color: design.font_color }}
      className={cn(
        "relative z-20 flex items-center justify-center gap-1 transition-opacity sm:gap-2",
        vertical ? "flex-col overflow-y-auto px-1 sm:px-0" : "flex-wrap pb-1 sm:pb-0",
        seeThrough && "self-center rounded-xl p-1 shadow-md sm:p-1.5",
        // ใช้แป้นพิมพ์เลื่อนมาที่ปุ่มแล้วต้องเห็น
        toolbarHidden && "pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100"
      )}
    >
      {showPageButtons && (
        <Button {...buttonProps} aria-label="หน้าก่อนหน้า" disabled={index === 0} onClick={() => go(-1)}>
          <ChevronLeft />
        </Button>
      )}
      <PageJump current={index} total={pages.length} onJump={jumpTo} style={buttonStyle} />
      {showPageButtons && (
        <Button {...buttonProps} aria-label="หน้าถัดไป" disabled={index >= pages.length - 1} onClick={() => go(1)}>
          <ChevronRight />
        </Button>
      )}

      {separator}

      {zoomLevels.length > 1 && (
        <>
          {zoomControls}
          {separator}
        </>
      )}

      <Button
        {...buttonProps}
        aria-label={layout === "single" ? "แสดงหน้าคู่" : "แสดงหน้าเดี่ยว"}
        onClick={() => {
          setZoom(null);
          setLayout((l) => (l === "single" ? "double" : "single"));
        }}
      >
        {layout === "single" ? <BookOpen /> : <File />}
      </Button>
      {design.thumbnails_button && (
        <Button
          {...buttonProps}
          aria-label="ภาพย่อทุกหน้า"
          aria-pressed={showThumbs}
          onClick={() => setShowThumbs((v) => !v)}
        >
          <GalleryHorizontal />
        </Button>
      )}
      {design.share_button && (
        <Button {...buttonProps} aria-label="แชร์" disabled={!shareUrl} onClick={share}>
          <Share2 />
        </Button>
      )}
      {design.fullscreen_button && document.fullscreenEnabled && (
        <Button
          {...buttonProps}
          aria-label={fullscreen ? "ออกจากเต็มจอ" : "เต็มจอ"}
          aria-pressed={fullscreen}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <Minimize /> : <Maximize />}
        </Button>
      )}
    </div>
  );

  return (
    <BookContext value={ctx}>
      <div
        ref={rootRef}
        className={cn("relative flex h-full gap-1 sm:gap-2 sm:p-1", seeThrough ? "backdrop:bg-transparent [&:has(>[data-loading])>:not([data-loading])]:invisible" : "bg-background", vertical ? "flex-row" : "flex-col")}
      >
        {toolbarFirst && toolbar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 sm:gap-2">
          <div
            ref={stageRef}
            // ตัดขอบซ้าย/ขวา: ตอนอยู่หน้าปก/หน้าท้าย เล่มเลื่อนไปครึ่งหน้า หน้าว่างที่คู่กันจึงยื่นเลยกล่อง
            className={cn(
              "flipbook relative z-10 flex min-h-0 flex-1 select-none items-center justify-center overflow-x-clip",
              !seeThrough && "bg-muted",
              zoomed && "overflow-hidden",
              canZoom && "touch-pan-x touch-pan-y"
            )}
            // page-flip พลิกหน้าด้วยเมาส์ทุกปุ่ม: ส่งต่อให้เฉพาะปุ่มซ้าย
            onMouseDownCapture={(e) => e.button !== 0 && e.stopPropagation()}
            onContextMenu={openMenu}
          >
            <div ref={bookBoxRef} className={cn("relative flex-none", zoomed && seeThrough && "invisible")} style={bookStyle} {...pageTap}>
              {pageW > 0 && (
                <HTMLFlipBook
                  key={layout}
                  ref={bookRef}
                  startPage={index + offset}
                  className="h-full w-full"
                  width={first.width}
                  height={first.height}
                  size="stretch"
                  minWidth={layout === "single" ? 100_000 : 100}
                  maxWidth={4000}
                  minHeight={100}
                  maxHeight={4000}
                  usePortrait={layout === "single"}
                  drawShadow
                  maxShadowOpacity={0.4}
                  showPageCorners={false}
                  verticalFold
                  drawFold={drawFold}
                  flippingTime={1100}
                  mobileScrollSupport={false}
                  onInit={(e) => setupGestures(e.object)}
                  onChangeState={(e) => e.data !== "read" && followFlip()}
                  onFlip={(e) => setIndex(toPageIndex(e.data))}
                >
                  {bookPages}
                </HTMLFlipBook>
              )}
              <canvas ref={foldRef} className="pointer-events-none absolute left-0 z-10 hidden max-w-none" aria-hidden="true" />
            </div>
            {zoomed && zoomPage && (
              <ZoomView page={zoomPage} scale={scale} focus={zoom.focus} pan={zoom.pan} onExit={exitZoom} />
            )}
            {zoomed && design.toolbar_zoom && (
              <div
                role="toolbar"
                aria-label="เครื่องมือซูม"
                className="absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-xl border p-1.5 shadow-md"
                style={{ backgroundColor: design.toolbar_color, color: design.font_color }}
              >
                {zoomControls}
                <Button {...buttonProps} aria-label="ออกจากการซูม" onClick={exitZoom}>
                  <X />
                </Button>
              </div>
            )}
            {notice && <Notice key={notice.id}>{notice.text}</Notice>}
          </div>

          <ThumbnailStrip pages={pages} current={index} hidden={!showThumbs || !design.thumbnails_button} onSelect={jumpTo} />
        </div>
        {!toolbarFirst && toolbar}
        {menu && (
          <ContextMenu
            {...menu}
            onClose={closeMenu}
            items={[
              { label: "หน้าถัดไป", onClick: () => go(1), disabled: index >= pages.length - 1 },
              { label: "หน้าก่อนหน้า", onClick: () => go(-1), disabled: index === 0 },
              { label: "ไปหน้าแรก", onClick: () => jumpTo(0), disabled: index === 0 },
              ...(zoomLevels.length > 1
                ? [zoomed ? { label: "ออกจากการซูม", onClick: exitZoom } : { label: "ขยาย", onClick: zoomIn }]
                : []),
              ...(design.fullscreen_button && document.fullscreenEnabled
                ? [{ label: fullscreen ? "ออกจากเต็มจอ" : "เต็มจอ", onClick: toggleFullscreen }]
                : []),
            ]}
          />
        )}
        <LoadingScreen
          key={loadingKey}
          design={design}
          transparent={seeThrough}
          onLoaded={onLoaded}
          load={() => fetchImage(pages[index].pageNo, "read")}
          minSeconds={replaying ? Math.max(1.5, design.loading_duration) : design.loading_duration}
        />
      </div>
    </BookContext>
  );
}
