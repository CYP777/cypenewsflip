import { Minus, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export default function DesignControl({ item, value, onChange, disabled }) {
  const id = `design-${item.id}`;

  if (item.type === "toggle") {
    return (
      <Switch
        id={id}
        checked={value}
        onCheckedChange={onChange}
        disabled={disabled}
      />
    );
  }

  if (item.type === "color") {
    return (
      <input
        id={id}
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-brand/25 bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
      />
    );
  }

  if (item.type === "text") {
    return (
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // ต้องมีข้อความเสมอ: ลบจนว่างจะกลับเป็นค่าเริ่มต้น
        onBlur={() => !value.trim() && onChange(item.default)}
        maxLength={item.maxLength}
        placeholder={item.default}
        disabled={disabled}
        className="border-brand/25 focus-visible:border-brand"
      />
    );
  }

  const clamp = (n) => Math.min(item.max, Math.max(item.min, n));
  return (
    <InputGroup
      className={cn(
        "w-28 shrink-0",
        "border-brand/25 has-[input:focus-visible]:border-brand",
      )}
    >
      <InputGroupAddon>
        <InputGroupButton
          size="icon-xs"
          aria-label={`ลด${item.label}`}
          onClick={() => onChange(clamp(value - 1))}
          disabled={disabled || value <= item.min}
        >
          <Minus />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        id={id}
        type="number"
        inputMode="numeric"
        min={item.min}
        max={item.max}
        value={value}
        onChange={(e) =>
          e.target.value !== "" && onChange(Number(e.target.value))
        }
        onBlur={() => onChange(clamp(value))}
        className="text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={`เพิ่ม${item.label}`}
          onClick={() => onChange(clamp(value + 1))}
          disabled={disabled || value >= item.max}
        >
          <Plus />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
