import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { DEFAULT_DESIGN } from "@/pages/admin/flipbook/design/sections";

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

// สีตัวอักษรที่อ่านออกบนพื้นสี #rrggbb
function readableOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#171717" : "#ffffff";
}

// จอโหลดตอนเปิดเล่ม: หายเมื่อหน้าแรกที่เห็นโหลดเสร็จ และครบเวลาขั้นต่ำ
// load() -> Promise ที่จบเมื่อหน้านั้นโหลดเสร็จหรือล้มเหลว
export function LoadingScreen({ load, design, minSeconds }) {
  const [done, setDone] = useState(false);
  const start = useRef({ load, minSeconds });

  useEffect(() => {
    let cancelled = false;
    const { load, minSeconds } = start.current;
    const wait = new Promise((resolve) => setTimeout(resolve, clamp(minSeconds, 0, 10) * 1000));
    Promise.allSettled([load(), wait]).then(() => !cancelled && setDone(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (done) return null;
  const message = (typeof design.loading_message === "string" && design.loading_message.trim()) || DEFAULT_DESIGN.loading_message;
  return (
    <div
      role="status"
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3"
      style={{ backgroundColor: design.background_color, color: readableOn(design.background_color) }}
    >
      {design.loading_animation && <Loader2 className="size-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      <p className="max-w-full px-4 text-center break-words" style={{ fontSize: clamp(design.message_font_size, 10, 48) }}>
        {message}
      </p>
    </div>
  );
}

// ข้อความสั้นที่หายเอง (เปลี่ยน key เพื่อแสดงใหม่)
export function Notice({ children }) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShow(false), 2000);
    return () => clearTimeout(timer);
  }, []);
  if (!show) return null;
  return (
    <p
      role="status"
      className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-sm whitespace-nowrap text-white"
    >
      {children}
    </p>
  );
}

// เมนูคลิกขวา: items = [{ label, onClick, disabled }], x/y เทียบกับกล่องแม่
export function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const el = ref.current;
    const box = el.offsetParent;
    setPos({
      left: Math.max(0, Math.min(x, box.clientWidth - el.offsetWidth)),
      top: Math.max(0, Math.min(y, box.clientHeight - el.offsetHeight)),
    });
    el.querySelector("button:not(:disabled)")?.focus();
    const onDown = (e) => !el.contains(e.target) && onClose();
    const onKey = (e) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const buttons = [...el.querySelectorAll("button:not(:disabled)")];
      const i = buttons.indexOf(document.activeElement);
      buttons.at((i + (e.key === "ArrowDown" ? 1 : -1)) % buttons.length)?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [x, y, onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      className="absolute z-40 flex min-w-40 flex-col rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
      style={pos}
    >
      {items.map(({ label, onClick, disabled }) => (
        <button
          key={label}
          type="button"
          role="menuitem"
          disabled={disabled}
          onClick={() => {
            onClose();
            onClick();
          }}
          className="rounded-md px-3 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted disabled:opacity-50"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
