import { useRef } from "react";

export const DOUBLE_TAP_MS = 300;
const MOVE_PX = 10; // ขยับเกินนี้ = ลาก ไม่ใช่แตะ
const APART_PX = 30; // แตะสองครั้งห่างกันได้ไม่เกินนี้

const near = (a, b, max) => Math.hypot(a.x - b.x, a.y - b.y) <= max;

// ดับเบิลคลิก/แตะสองครั้ง: page-flip ยกเลิก touchstart เบราว์เซอร์จึงไม่ส่ง dblclick บนจอสัมผัส ต้องนับจาก pointer เอง
export function useDoubleTap(onDoubleTap) {
  const down = useRef(null);
  const last = useRef(null);

  return {
    onPointerDown: (e) => {
      down.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    },
    onPointerUp: (e) => {
      const tap = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      const start = down.current;
      const prev = last.current;
      down.current = null;
      last.current = null;
      if (!start || !near(start, tap, MOVE_PX)) return;
      if (prev && tap.time - prev.time <= DOUBLE_TAP_MS && near(prev, tap, APART_PX)) onDoubleTap(e);
      else last.current = tap;
    },
  };
}
