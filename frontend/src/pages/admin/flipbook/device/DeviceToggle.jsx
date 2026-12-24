import { cn } from "@/lib/utils";
import { DEVICES } from "./devices";

export default function DeviceToggle({ value, onChange }) {
  return (
    <div
      role="radiogroup"
      aria-label="ขนาดหน้าจอตัวอย่าง"
      className="mx-auto flex gap-1 rounded-xl border border-brand-soft bg-background p-1 shadow-sm"
    >
      {DEVICES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-label={label}
          title={label}
          onClick={() => onChange(id)}
          className={cn(
            "rounded-sm p-2 transition-colors hover:bg-muted",
            value === id && "bg-brand-soft text-brand hover:bg-brand-soft",
          )}
        >
          <Icon className="size-5" />
        </button>
      ))}
    </div>
  );
}
