import { useEffect, useRef } from "react";

const WHEEL_END_MS = 200; // แทร็กแพดไม่บอกว่ายกนิ้วแล้ว: เงียบนานเท่านี้ = จบ
const WHEEL_MAX = 30; // ล้อเมาส์ + Ctrl หนึ่งคลิกแรงกว่าแทร็กแพดมาก

const measure = ([a, b]) => ({
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
  distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
});

// ถ่างนิ้วซูมในกล่อง ref แทนการซูมทั้งหน้าของเบราว์เซอร์: สองนิ้วบนจอสัมผัส, แทร็กแพด, Ctrl + ล้อเมาส์
// onPinch({ factor, from, to }) ไม่เกินเฟรมละครั้ง: ขยายกี่เท่าจากครั้งก่อน และจุดกลางนิ้วเลื่อนจากไหนไปไหน (clientX/Y)
// ระหว่างถ่าง touch event จะไม่ถึงตัวอื่น (page-flip ไม่พลิกหน้าตามนิ้ว) กล่องต้องมี touch-action: pan-x pan-y
export function usePinch(ref, enabled, { onStart, onPinch, onEnd }) {
  const handlers = useRef({});
  useEffect(() => {
    handlers.current = { onStart, onPinch, onEnd };
  });

  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    let pending = null;
    let frame = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      const pinch = pending;
      pending = null;
      if (pinch) handlers.current.onPinch(pinch);
    };
    const move = (factor, from, to) => {
      pending = { factor: factor * (pending?.factor ?? 1), from: pending?.from ?? from, to };
      frame ||= requestAnimationFrame(flush);
    };
    const end = () => {
      flush();
      handlers.current.onEnd();
    };

    let last = null; // ตำแหน่งสองนิ้วล่าสุด
    let pinching = false; // จนกว่าจะยกทุกนิ้ว
    const onTouchStart = (e) => {
      if (e.touches.length < 2) {
        pinching = false;
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (!last) handlers.current.onStart();
      pinching = true;
      last = measure(e.touches);
    };
    const onTouchMove = (e) => {
      if (!pinching) return;
      e.stopPropagation();
      if (!last) return;
      if (e.cancelable) e.preventDefault();
      const next = measure(e.touches);
      move(next.distance / last.distance, last, next);
      last = next;
    };
    const onTouchEnd = (e) => {
      if (!pinching) return;
      e.stopPropagation();
      if (e.touches.length >= 2) {
        last = measure(e.touches);
        return;
      }
      if (last) {
        last = null;
        end();
      }
      if (e.touches.length === 0) pinching = false;
    };

    let wheelTimer = 0;
    const onWheel = (e) => {
      if (!e.ctrlKey) return; // เบราว์เซอร์ส่งการถ่างนิ้วบนแทร็กแพดเป็น Ctrl + ล้อ
      e.preventDefault();
      if (!wheelTimer) handlers.current.onStart();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = 0;
        end();
      }, WHEEL_END_MS);
      const delta = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
      const point = { x: e.clientX, y: e.clientY };
      move(Math.exp(-delta / 100), point, point);
    };

    // Safari บนเครื่อง Mac ส่ง gesture event แทน (บน iOS มาคู่กับ touch ซึ่งจัดการไปแล้ว)
    const trackpad = navigator.maxTouchPoints === 0;
    let gestureScale = 1;
    const onGesture = (e) => {
      e.preventDefault();
      if (!trackpad) return;
      if (e.type === "gestureend") return end();
      if (e.type === "gesturestart") {
        gestureScale = 1;
        return handlers.current.onStart();
      }
      const point = { x: e.clientX, y: e.clientY };
      move(e.scale / gestureScale, point, point);
      gestureScale = e.scale;
    };

    const controller = new AbortController();
    const options = { capture: true, passive: false, signal: controller.signal };
    el.addEventListener("touchstart", onTouchStart, options);
    el.addEventListener("touchmove", onTouchMove, options);
    el.addEventListener("touchend", onTouchEnd, options);
    el.addEventListener("touchcancel", onTouchEnd, options);
    el.addEventListener("wheel", onWheel, options);
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) el.addEventListener(type, onGesture, options);
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      clearTimeout(wheelTimer);
    };
  }, [ref, enabled]);
}
