import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, House, ListIndentDecrease, ListIndentIncrease } from "lucide-react";
import { SECTIONS } from "./sections";
import { cn } from "@/lib/utils";


const itemClass = (active, collapsed) =>
  cn(
    "flex w-full items-center gap-3 rounded-xl border border-transparent px-4 py-2.5 text-left text-sm transition-colors hover:bg-brand-soft",
    active && "border-brand/40 bg-brand-soft font-medium shadow-xs",
    collapsed && "justify-center px-0",
  );

export default function EditorSidebar({ active, onSelect }) {
  const [collapsed, setCollapsed] = useState(false);
  const [openGroup, setOpenGroup] = useState("decorate");

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col rounded-2xl border bg-background p-4 shadow-sm transition-[width]",
        collapsed ? "w-20" : "w-72",
      )}
    >
      <div className={cn("mb-8 flex items-center gap-2 px-2 pt-2", collapsed && "flex-col")}>
        <span className="flex items-center gap-2 text-2xl font-semibold text-brand">
          <BrandMark />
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

      <nav aria-label="เมนูแก้ไขหนังสือ" className="flex flex-col gap-1">
        {SECTIONS.map(({ id, label, icon: Icon, children }) => {
          if (!children) {
            return (
              <button
                key={id}
                type="button"
                title={collapsed ? label : undefined}
                aria-current={active === id ? "page" : undefined}
                onClick={() => onSelect(id)}
                className={itemClass(active === id, collapsed)}
              >
                <Icon className="size-5 shrink-0" />
                {!collapsed && label}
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
                  {children.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-current={active === c.id ? "page" : undefined}
                      onClick={() => onSelect(c.id)}
                      className={cn(itemClass(active === c.id, false), "pl-12")}
                    >
                      {c.label}
                    </button>
                  ))}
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

// โลโก้ CypFlip: หน้าหนังสือสองฝั่งพับตรงกลาง
function BrandMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      <path d="M12 3v3M12 10.5v3M12 18v3" />
    </svg>
  );
}
