import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// แถบแท็บพร้อมเส้นใต้ที่เลื่อนตามแท็บที่เลือก แต่ละแถบมี ref/ตำแหน่งเส้นของตัวเอง
// เนื้อหาของแท็บให้ใส่ id={`panel-${id}`} เพื่อผูกกับ aria-controls ของปุ่ม
export function TabBar({ tabs, activeId, onChange, className }) {
  const listRef = useRef(null);
  const tabRefs = useRef(new Map());
  const [center, setCenter] = useState(0);

  useLayoutEffect(() => {
    const update = () => {
      const el = tabRefs.current.get(activeId);
      if (el) setCenter(el.offsetLeft + el.offsetWidth / 2);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(listRef.current);
    return () => ro.disconnect();
  }, [activeId]);

  return (
    <div ref={listRef} role="tablist" className="relative flex gap-2">
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            ref={(el) => {
              if (el) tabRefs.current.set(tab.id, el);
              else tabRefs.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`panel-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={cn(
              "px-3 py-2 text-base font-medium transition-colors cursor-pointer",
              isActive ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800",
              className,
            )}
          >
            {tab.label}
          </button>
        );
      })}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-1 w-7 rounded-full bg-[#1A5632] transition-transform duration-300 ease-out"
        style={{ transform: `translateX(calc(${center}px - 50%))` }}
      />
    </div>
  );
}

