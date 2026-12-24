import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronDown, House, ListIndentDecrease, ListIndentIncrease } from "lucide-react";
import { SECTIONS } from "./sections";
import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark.jsx";

const itemClass = (active, collapsed) =>
  cn(
    "relative flex w-full items-center gap-3 rounded-xl border border-transparent px-4 py-2.5 text-left text-sm transition-colors hover:bg-brand-soft",
    active && "font-medium hover:bg-transparent", // กรอบมาจาก ActiveIndicator
    collapsed && "justify-center px-0",
  );

function ComingSoon() {
  return (
    <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      เร็ว ๆ นี้
    </span>
  );
}

// ตำแหน่งกรอบของเมนูที่เลือก { top, height, animate } กรอบเลื่อนไปหาเมนูใหม่เมื่อเปลี่ยนแท็บ
// หาตำแหน่งจากปุ่มที่มี data-active ใน nav (ไม่มี = เมนูย่อยถูกพับอยู่ ไม่ต้องแสดง)
function useActiveBox(navRef, active, layoutKey) {
  const [box, setBox] = useState(null);
  const lastActive = useRef(active);

  useLayoutEffect(() => {
    const nav = navRef.current;
    // เลื่อนเฉพาะตอนเปลี่ยนแท็บ ถ้าเมนูขยับเพราะพับ/ขยาย กรอบต้องตามไปทันที
    const animate = lastActive.current !== active;
    lastActive.current = active;
    const update = (animate) => {
      const el = nav.querySelector("[data-active]");
      if (!el) return setBox(null);
      const { offsetTop: top, offsetHeight: height } = el;
      setBox((prev) => (prev?.top === top && prev.height === height ? prev : { top, height, animate }));
    };
    update(animate);
    const ro = new ResizeObserver(() => update(false));
    ro.observe(nav);
    return () => ro.disconnect();
  }, [navRef, active, layoutKey]);

  return box;
}

function ActiveIndicator({ box }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0",
        box.animate && "transition-[transform,height] duration-300 ease-out motion-reduce:transition-none",
      )}
      style={{ transform: `translateY(${box.top}px)`, height: box.height }}
    >
      <span className="gradient-border block h-full" />
    </span>
  );
}

export default function EditorSidebar({ active, onSelect }) {
  const [collapsed, setCollapsed] = useState(false);
  const [openGroup, setOpenGroup] = useState("decorate");
  const navRef = useRef(null);
  const activeBox = useActiveBox(navRef, active, `${collapsed}:${openGroup}`);

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col rounded-2xl border bg-background p-4 shadow-sm transition-[width]",
        collapsed ? "w-20" : "w-72",
      )}
    >
      <div className={cn("mb-8 flex items-center gap-2 px-2 pt-2", collapsed && "flex-col")}>
        <span className="flex items-center gap-2 text-2xl font-semibold text-brand">
          {!collapsed && <BrandMark />}
          {!collapsed && "CypFlip"}
        </span>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "ขยายเมนู" : "ย่อเมนู"}
          className={cn("rounded-md p-1 text-brand hover:bg-brand-soft", !collapsed && "ml-auto")}
        >
          {collapsed ? <ListIndentIncrease className="size-6" /> : <ListIndentDecrease className="size-6" />}
        </button>
      </div>

      <nav ref={navRef} aria-label="เมนูแก้ไขหนังสือ" className="relative flex flex-col gap-1">
        {activeBox && <ActiveIndicator box={activeBox} />}
        {SECTIONS.map(({ id, label, icon: Icon, children, status }) => {
          if (!children) {
            const pending = status === "pending";
            return (
              <button
                key={id}
                type="button"
                disabled={pending}
                title={collapsed ? (pending ? `${label} (เร็ว ๆ นี้)` : label) : undefined}
                aria-current={active === id ? "page" : undefined}
                data-active={active === id || undefined}
                onClick={() => onSelect(id)}
                className={cn(
                  itemClass(active === id, collapsed),
                  pending && "cursor-not-allowed text-muted-foreground opacity-60 hover:bg-transparent",
                )}
              >
                <Icon className="size-5 shrink-0" />
                {!collapsed && label}
                {!collapsed && pending && <ComingSoon />}
              </button>
            );
          }
          const open = openGroup === id && !collapsed;
          const childActive = children.some((c) => c.id === active);
          return (
            <div key={id}>
              <button
                type="button"
                title={collapsed ? label : undefined}
                aria-expanded={open}
                data-active={(collapsed && childActive) || undefined}
                onClick={() => (collapsed ? onSelect(children[0].id) : setOpenGroup(open ? null : id))}
                className={itemClass(collapsed && childActive, collapsed)}
              >
                <Icon className="size-5 shrink-0" />
                {!collapsed && (
                  <>
                    {label}
                    <ChevronDown className={cn("ml-auto size-4 transition-transform", open && "rotate-180")} />
                  </>
                )}
              </button>
              {open && (
                <div className="flex flex-col gap-1 py-1">
                  {children.map((c) => {
                    const pending = c.status === "pending";
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={pending}
                        aria-current={active === c.id ? "page" : undefined}
                        data-active={active === c.id || undefined}
                        onClick={() => onSelect(c.id)}
                        className={cn(
                          itemClass(active === c.id, false),
                          "pl-12",
                          pending && "cursor-not-allowed text-muted-foreground opacity-60 hover:bg-transparent",
                        )}
                      >
                        {c.label}
                        {pending && <ComingSoon />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <Link to="/admin" title={collapsed ? "กลับไปหน้าหลัก" : undefined} className={cn(itemClass(false, collapsed), "mt-auto")}>
        <House className="size-5 shrink-0" />
        {!collapsed && "กลับไปหน้าหลัก"}
      </Link>
    </aside>
  );
}