import { cn } from "@/lib/utils";
import { TABS } from "./sections";

export default function TabsToggle({ value, onChange }) {
  const index = TABS.findIndex((t) => t.id === value);

  return (
    <div
      role="tablist"
      aria-label="หมวดการออกแบบ"
      className="relative flex rounded-2xl border border-white/60 bg-white/30 p-1 shadow-[inset_0_1px_0_rgb(255_255_255/70%),0_6px_20px_-8px_rgb(0_0_0/18%)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/10 dark:bg-white/5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-1 left-1 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none"
        style={{
          width: `calc((100% - 0.5rem) / ${TABS.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      >
        <div className="gradient-border size-full" />
      </div>
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          id={`design-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={value === id}
          aria-controls={`design-panel-${id}`}
          onClick={() => onChange(id)}
          className={cn(
            "relative flex-1 rounded-xl px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground",
            value === id && "font-medium text-brand hover:text-brand",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
