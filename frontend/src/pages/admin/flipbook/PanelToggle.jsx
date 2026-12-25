import { ChevronLeft, ChevronRight } from "lucide-react";

// ปุ่มซ่อน/แสดงแผงตั้งค่า วางในกล่อง relative ที่อยู่ถัดจากแผง
export default function PanelToggle({ open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={open ? "ซ่อนแผงข้อมูล" : "แสดงแผงข้อมูล"}
      className="absolute top-1/2 -left-5 z-40 flex h-10 w-9 -translate-y-1/2 items-center justify-center rounded-md border border-brand/40 bg-brand-soft text-brand hover:bg-brand/10"
    >
      {open ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
    </button>
  );
}
