import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import HTMLFlipBook from "react-pageflip";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPageImageUrl } from "@/api";

const ZOOM_SCALE = 2;
// โหลดภาพล่วงหน้าเฉพาะหน้าที่อยู่ห่างจากหน้าปัจจุบันไม่เกินนี้ (โหมดหน้าคู่เห็นทีละ 2 หน้า)
const PRELOAD_RANGE = 3;

// โหลดภาพจาก signed URL โดยไม่ใส่ crossOrigin: canvas จะถูก taint
// ทำให้ toDataURL/getImageData ดึงภาพออกจาก canvas ไม่ได้
function loadImage(url) {
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = url;
  return img.decode().then(() => img);
}

function drawWatermark(ctx, w, h, text) {
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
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
    for (let x = -span / 2 - offset; x < span / 2; x += stepX) ctx.fillText(text, x, y);
  }
  ctx.restore();
}

// วาดภาพ + ลายน้ำลง canvas ตามขนาด CSS ที่กำหนด
function paint(canvas, img, w, h, watermark) {
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(img, 0, 0, w, h);
  drawWatermark(ctx, w, h, watermark);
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

const BookContext = createContext(null);

// หน้าหนึ่งของ flipbook: react-pageflip ส่ง ref มาและกำหนดขนาด div ให้เอง
function BookPage({ page, index, ref }) {
  const { fetchImage, current, watermark, total } = useContext(BookContext);
  const divRef = useRef(null);
  const canvasRef = useRef(null);
  const { status, img } = usePageImage(fetchImage, page.pageNo, "read", Math.abs(index - current) <= PRELOAD_RANGE);

  const setRefs = useCallback(
    (el) => {
      divRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref]
  );

  useEffect(() => {
    if (!img) return;
    const div = divRef.current;
    const draw = () => {
      if (div.clientWidth && div.clientHeight) paint(canvasRef.current, img, div.clientWidth, div.clientHeight, watermark);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(div);
    return () => ro.disconnect();
  }, [img, watermark]);

  return (
    <div ref={setRefs} className="overflow-hidden bg-white" data-density="soft">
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
function ZoomView({ page }) {
  const { fetchImage, watermark, total } = useContext(BookContext);
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const { status, img } = usePageImage(fetchImage, page.pageNo, "zoom", true);

  useEffect(() => {
    if (!img) return;
    const container = containerRef.current;
    const draw = () => {
      const fit = Math.min(container.clientWidth / page.width, container.clientHeight / page.height);
      const scale = fit * ZOOM_SCALE;
      paint(canvasRef.current, img, Math.round(page.width * scale), Math.round(page.height * scale), watermark);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [img, page, watermark]);

  return (
    <div ref={containerRef} className="absolute inset-0 flex overflow-auto bg-muted">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`หน้า ${page.pageNo} จาก ${total} (ขยาย)`}
        draggable={false}
        className="m-auto shrink-0 shadow-md"
      />
      <StatusText status={status} />
    </div>
  );
}

export default function Flipbook({ issueDate, pages, viewer }) {
  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const bookRef = useRef(null);
  const cache = useRef(new Map());

  const fetchImage = useCallback(
    (pageNo, size) => {
      const key = `${pageNo}:${size}`;
      if (!cache.current.has(key)) {
        const p = getPageImageUrl(issueDate, pageNo, size).then(loadImage);
        p.catch(() => cache.current.delete(key));
        cache.current.set(key, p);
      }
      return cache.current.get(key);
    },
    [issueDate]
  );

  // เวลาที่เปิดอ่าน ใส่ในลายน้ำไว้สืบย้อน
  const [openedAt] = useState(() => new Date().toLocaleString("th-TH"));
  const watermark = `${viewer} · ${issueDate} · ${openedAt}`;
  const ctx = useMemo(
    () => ({ fetchImage, current: index, watermark, total: pages.length }),
    [fetchImage, index, watermark, pages.length]
  );

  // children ต้องคงเดิม ถ้าเปลี่ยน react-pageflip จะสร้างหน้าใหม่ทั้งเล่ม
  // ข้อมูลที่เปลี่ยนบ่อย (หน้าปัจจุบัน) ส่งผ่าน context แทน
  const bookPages = useMemo(
    () => pages.map((p, i) => <BookPage key={p.pageNo} page={p} index={i} />),
    [pages]
  );

  const go = useCallback((delta) => {
    setZoomed(false);
    const flip = bookRef.current?.pageFlip();
    if (!flip) return;
    if (delta > 0) flip.flipNext();
    else flip.flipPrev();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const first = pages[0];

  return (
    <BookContext value={ctx}>
      <div className="flex h-full flex-col gap-3">
        <div
          className="relative min-h-0 flex-1 select-none overflow-hidden bg-muted"
          onContextMenu={(e) => e.preventDefault()}
        >
          <HTMLFlipBook
            ref={bookRef}
            className="h-full w-full"
            width={first.width}
            height={first.height}
            size="stretch"
            minWidth={100}
            maxWidth={4000}
            minHeight={100}
            maxHeight={4000}
            showCover
            usePortrait
            drawShadow
            flippingTime={700}
            mobileScrollSupport={false}
            onFlip={(e) => setIndex(e.data)}
          >
            {bookPages}
          </HTMLFlipBook>
          {zoomed && pages[index] && <ZoomView page={pages[index]} />}
        </div>

        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="icon" aria-label="หน้าก่อนหน้า" disabled={index === 0} onClick={() => go(-1)}>
            <ChevronLeft />
          </Button>
          <span className="min-w-20 text-center text-sm tabular-nums" aria-live="polite">
            {index + 1} / {pages.length}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="หน้าถัดไป"
            disabled={index >= pages.length - 1}
            onClick={() => go(1)}
          >
            <ChevronRight />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={zoomed ? "ย่อ" : "ขยาย"}
            aria-pressed={zoomed}
            onClick={() => setZoomed((z) => !z)}
          >
            {zoomed ? <ZoomOut /> : <ZoomIn />}
          </Button>
        </div>
      </div>
    </BookContext>
  );
}
