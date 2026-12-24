import { TOOLBAR_POSITIONS, isVerticalToolbar } from "@/lib/flipbookTheme";
import { cn } from "@/lib/utils";

// แต่ละหน้าจอเก็บตำแหน่งแถบเครื่องมือแยกกันใน design
export function MobileSection({ design, setDesignField }) {
  return (
    <LayoutPicker
      value={design.toolbar_position_mobile}
      onChange={(id) => setDesignField("toolbar_position_mobile", id)}
    />
  );
}

export function DesktopSection({ design, setDesignField }) {
  return (
    <LayoutPicker
      value={design.toolbar_position_desktop}
      onChange={(id) => setDesignField("toolbar_position_desktop", id)}
    />
  );
}

function LayoutPicker({ value, onChange }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">รูปแบบการจัดวาง</p>
      <div role="radiogroup" aria-label="รูปแบบการจัดวาง" className="grid grid-cols-2 gap-3">
        {TOOLBAR_POSITIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            onClick={() => onChange(id)}
            className={cn(
              "flex flex-col items-center gap-2 rounded-xl border border-brand/25 p-2 text-xs transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
              value === id && "border-brand bg-brand-soft text-brand hover:bg-brand-soft"
            )}
          >
            <LayoutSketch position={id} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ภาพย่อของรูปแบบ: กล่องใหญ่ = เล่ม, แถบทึบ = แถบเครื่องมือ
function LayoutSketch({ position }) {
  const vertical = isVerticalToolbar(position);
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex aspect-4/3 w-full gap-1 rounded-md bg-muted p-1.5",
        vertical ? "flex-row" : "flex-col",
        (position === "top" || position === "left") && (vertical ? "flex-row-reverse" : "flex-col-reverse")
      )}
    >
      <div className="flex flex-1 justify-center gap-px rounded-sm bg-background p-1">
        <div className="w-2/5 rounded-xs bg-current/15" />
        <div className="w-2/5 rounded-xs bg-current/15" />
      </div>
      <div className={cn("rounded-sm bg-current/50", vertical ? "w-2" : "h-2")} />
    </div>
  );
}
