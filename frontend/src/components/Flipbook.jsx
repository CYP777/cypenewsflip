import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import HTMLFlipBook from "react-pageflip";
import { BookOpen, ChevronLeft, ChevronRight, File, GalleryHorizontal, Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DEFAULT_TOOLBAR_POSITION, isVerticalToolbar } from "@/lib/flipbookTheme";
import { getPageImageUrl } from "@/api";

// ระดับซูมเทียบกับขนาดพอดีจอ (1 = ไม่ซูม แสดงแบบพลิกหน้า)
const ZOOM_LEVELS = [1, 1.5, 2, 3, 4];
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

// เลื่อนเล่มเมื่อกระโดดไปหน้าอื่น (ตอนพลิก เล่มเลื่อนตามกระดาษแทน ดู followFlip)
const SHIFT_TRANSITION = "transform 300ms ease";

// หน้าว่างคู่กับปก/หน้าท้ายในโหมดหน้าคู่ ให้ทุกคู่เป็นหน้าคู่ธรรมดา
// (showCover ของ page-flip รองรับเฉพาะปกแข็ง: ปกอ่อนพลิกกลับแล้วหน้าเดิมค้างอยู่ใต้ปก)
// ต้องทึบสีเดียวกับพื้นหลัง: ระหว่างพลิก ไลบรารีวาดหน้านี้ทับหน้าเดิมที่กำลังถูกเปิดออก ถ้าโปร่งใสจะเห็นหน้าเดิมทะลุ
function BlankPage({ ref }) {
  return <div ref={ref} className="bg-muted" aria-hidden="true" />;
}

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
function ZoomView({ page, scale: zoom }) {
  const { fetchImage, watermark, total } = useContext(BookContext);
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const { status, img } = usePageImage(fetchImage, page.pageNo, "zoom", true);

  useEffect(() => {
    if (!img) return;
    const container = containerRef.current;
    const draw = () => {
      const fit = Math.min(container.clientWidth / page.width, container.clientHeight / page.height);
      const scale = fit * zoom;
      paint(canvasRef.current, img, Math.round(page.width * scale), Math.round(page.height * scale), watermark);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [img, page, watermark, zoom]);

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
function PageJump({ current, total, onJump }) {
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
        className="h-8 w-12 text-center sm:w-16"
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

// toolbarPosition: { mobile, desktop } ตำแหน่งแถบเครื่องมือเทียบกับเล่ม (bottom | top | left | right)
// แยกตามหน้าจอ เลือกจากแผงธีมในหน้าสร้าง
// getPageUrl(issueId, pageNo, size): แหล่งภาพของหน้า ต้องเป็นฟังก์ชันเดิมทุก render (หน้าแก้ไขใช้ API ของ Admin)
// device ("mobile" | "tablet" | "desktop"): จำลองหน้าจอในหน้าแก้ไข ไม่ส่ง = ตามหน้าจอจริง (เปลี่ยนค่าต้องเปลี่ยน key ด้วย)
export default function Flipbook({
  issueId,
  issueDate,
  pages,
  viewer,
  watermarkMode = "hidden",
  toolbarPosition: positions,
  getPageUrl = getPageImageUrl,
  device,
}) {
  const wide = useMediaQuery(DESKTOP_QUERY);
  const desktop = device ? device === "desktop" : wide;
  const toolbarPosition = (positions ?? DEFAULT_TOOLBAR)[desktop ? "desktop" : "mobile"];
  const [index, setIndex] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(0);
  const [layout, setLayout] = useState(() => (device ? (desktop ? "double" : "single") : defaultLayout()));
  const [showThumbs, setShowThumbs] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const rootRef = useRef(null);
  const bookRef = useRef(null);
  const stageRef = useRef(null);
  const bookBoxRef = useRef(null);
  const zoomed = zoomLevel > 0;

  // ขนาดเล่มคำนวณเองจากพื้นที่จริงของกล่อง: ใหญ่ที่สุดที่ยังเห็นครบทั้งหน้า (หน้าคู่กว้าง 2 หน้า)
  // มุมกระดาษที่ม้วนตอนพลิกล้นออกนอกกล่องได้ (กล่องไม่ตัดขอบ) จึงไม่ต้องเผื่อที่ว่าง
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

  const fetchImage = useCallback(
    (pageNo, size) => {
      const key = `${pageNo}:${size}`;
      if (!cache.current.has(key)) {
        const p = getPageUrl(issueId, pageNo, size).then(loadImage);
        p.catch(() => cache.current.delete(key));
        cache.current.set(key, p);
      }
      return cache.current.get(key);
    },
    [issueId, getPageUrl]
  );

  // เวลาที่เปิดอ่าน ใส่ในลายน้ำไว้สืบย้อน
  const [openedAt] = useState(() => new Date().toLocaleString("th-TH"));
  const watermark = useMemo(
    () => (watermarkMode === "none" ? null : { text: `${viewer} · ${issueDate} · ${openedAt}`, mode: watermarkMode }),
    [viewer, issueDate, openedAt, watermarkMode]
  );
  const ctx = useMemo(
    () => ({ fetchImage, current: index, watermark, total: pages.length }),
    [fetchImage, index, watermark, pages.length]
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

  const go = useCallback((delta) => {
    setZoomLevel(0);
    const flip = bookRef.current?.pageFlip();
    if (!flip) return;
    if (delta > 0) flip.flipNext();
    else flip.flipPrev();
  }, []);

  const jumpTo = useCallback(
    (i) => {
      setZoomLevel(0);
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
      setZoomLevel(0);
      setLayout(e.matches ? "single" : "double");
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [device]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") setZoomLevel(0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const first = pages[0];
  const vertical = isVerticalToolbar(toolbarPosition);
  const toolbarFirst = toolbarPosition === "top" || toolbarPosition === "left";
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
      className={cn(
        "relative z-20 flex items-center justify-center gap-1 bg-background sm:gap-2",
        vertical ? "flex-col overflow-y-auto px-1 sm:px-0" : "flex-wrap pb-1 sm:pb-0"
      )}
    >
      <Button variant="outline" size="icon" aria-label="หน้าก่อนหน้า" disabled={index === 0} onClick={() => go(-1)}>
        <ChevronLeft />
      </Button>
      <PageJump current={index} total={pages.length} onJump={jumpTo} />
      <Button
        variant="outline"
        size="icon"
        aria-label="หน้าถัดไป"
        disabled={index >= pages.length - 1}
        onClick={() => go(1)}
      >
        <ChevronRight />
      </Button>

      {separator}

      <Button
        variant="outline"
        size="icon"
        aria-label="ย่อ"
        disabled={!zoomed}
        onClick={() => setZoomLevel((z) => z - 1)}
      >
        <ZoomOut />
      </Button>
      <span className="text-center text-sm tabular-nums max-sm:sr-only sm:min-w-12" aria-live="polite">
        {Math.round(ZOOM_LEVELS[zoomLevel] * 100)}%
      </span>
      <Button
        variant="outline"
        size="icon"
        aria-label="ขยาย"
        disabled={zoomLevel === ZOOM_LEVELS.length - 1}
        onClick={() => setZoomLevel((z) => z + 1)}
      >
        <ZoomIn />
      </Button>

      {separator}

      <Button
        variant="outline"
        size="icon"
        aria-label={layout === "single" ? "แสดงหน้าคู่" : "แสดงหน้าเดี่ยว"}
        onClick={() => {
          setZoomLevel(0);
          setLayout((l) => (l === "single" ? "double" : "single"));
        }}
      >
        {layout === "single" ? <BookOpen /> : <File />}
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label="ภาพย่อทุกหน้า"
        aria-pressed={showThumbs}
        onClick={() => setShowThumbs((v) => !v)}
      >
        <GalleryHorizontal />
      </Button>
      {document.fullscreenEnabled && (
        <Button
          variant="outline"
          size="icon"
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
        className={cn("flex h-full gap-1 bg-background sm:gap-2 sm:p-1", vertical ? "flex-row" : "flex-col")}
      >
        {toolbarFirst && toolbar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 sm:gap-2">
          <div
            ref={stageRef}
            className={cn(
              "flipbook relative z-10 flex min-h-0 flex-1 select-none items-center justify-center bg-muted",
              zoomed && "overflow-hidden"
            )}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div ref={bookBoxRef} className="flex-none" style={bookStyle}>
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
                  flippingTime={700}
                  mobileScrollSupport={false}
                  onChangeState={(e) => e.data !== "read" && followFlip()}
                  onFlip={(e) => setIndex(toPageIndex(e.data))}
                >
                  {bookPages}
                </HTMLFlipBook>
              )}
            </div>
            {zoomed && pages[index] && <ZoomView page={pages[index]} scale={ZOOM_LEVELS[zoomLevel]} />}
          </div>

          <ThumbnailStrip pages={pages} current={index} hidden={!showThumbs} onSelect={jumpTo} />
        </div>
        {!toolbarFirst && toolbar}
      </div>
    </BookContext>
  );
}
