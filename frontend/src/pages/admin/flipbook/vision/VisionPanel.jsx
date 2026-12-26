import { useState } from "react";
import { RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ACCESS_OPTIONS, PASSWORD_MAX, PASSWORD_MIN, randomPassword } from "@/lib/access";
import { CopyButton } from "../share/ShareSections";

const permissionradioChoice = [
  { id: "approve_permission", label: "อนุญาตเครื่องมือค้นหา" },
  { id: "reject_permission", label: "บล็อกเครื่องมือค้นหา" },
]

// value = { access, password, searchIndex }, onChange(field, next)
export default function VisionPanel({ value, onChange, disabled }) {
  // เลือก "เข้ารหัส" แล้วมีรหัสใช้ทันที ไม่มีช่วงที่เอกสารยังเปิดอยู่เพราะลืมตั้งรหัส
  const changeAccess = (next) => {
    if (next === "restrict_password" && !value.password) onChange("password", randomPassword());
    onChange("access", next);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-5">
        <p className="text-base">ป้องกันเนื้อหา</p>
        <RadioGroup
          value={value.access}
          onValueChange={changeAccess}
          disabled={disabled}
          className="w-fit"
        >
          {ACCESS_OPTIONS.map(({ id, label, description, status }) => (
            <Field orientation="horizontal" key={id} data-disabled={status === "pending"}>
              <RadioGroupItem value={id} id={`vision-${id}`} disabled={status === "pending"} />
              <FieldContent>
                <FieldLabel htmlFor={`vision-${id}`}>{label}</FieldLabel>
                <FieldDescription>
                  {description}
                </FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </RadioGroup>
        {value.access === "restrict_password" && (
          <PasswordField password={value.password} onSet={(password) => onChange("password", password)} disabled={disabled} />
        )}
      </div>
      <div className="flex flex-col gap-5">
        <p className="text-base">การขออนุญาตเพิ่มเติม</p>
        <RadioGroup
          value={value.searchIndex}
          onValueChange={(next) => onChange("searchIndex", next)}
          disabled={disabled}
          className="w-fit"
        >
          {permissionradioChoice.map(({ id, label }) => (
            <Field orientation="horizontal" key={id}>
              <RadioGroupItem value={id} id={`permission-${id}`} />
              <FieldContent>
                <FieldLabel htmlFor={`permission-${id}`}>{label}</FieldLabel>
              </FieldContent>
            </Field>
          ))}
        </RadioGroup>
      </div>
    </div>
  );
}

// ช่องเดียวทั้งดู แก้ และคัดลอก ใช้รหัสใหม่เมื่อออกจากช่องหรือกด Enter
// ไม่อย่างนั้นการบันทึกอัตโนมัติจะเก็บรหัสที่ยังพิมพ์ไม่จบ
// password ว่าง = มีรหัสอยู่แต่ระบบแสดงให้ดูไม่ได้
function PasswordField({ password, onSet, disabled }) {
  const [draft, setDraft] = useState(null); // null = ไม่ได้กำลังแก้
  const [tooShort, setTooShort] = useState(false);
  const [spins, setSpins] = useState(0); // จำนวนครั้งที่กดรีเซ็ต ไอคอนหมุนครั้งละรอบ
  const text = draft ?? password;

  const commit = () => {
    const short = text !== password && text.length > 0 && text.length < PASSWORD_MIN;
    setTooShort(short);
    if (short) return;
    if (text !== password) onSet(text || randomPassword());
    setDraft(null);
  };

  const reset = () => {
    setSpins((n) => n + 1);
    setTooShort(false);
    setDraft(null);
    onSet(randomPassword());
  };

  return (
    <Field data-invalid={tooShort}>
      <div className="flex items-center gap-1">
        <FieldLabel htmlFor="vision-password">รหัสผ่านของไฟล์นี้</FieldLabel>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="รีเซ็ตรหัสผ่าน"
          title="รีเซ็ตรหัสผ่าน (สุ่มใหม่)"
          onClick={reset}
          disabled={disabled}
          className="text-brand/50 hover:text-brand"
        >
          <RefreshCcw
            className="transition-transform duration-500 motion-reduce:transition-none"
            style={{ transform: `rotate(${spins * -360}deg)` }}
          />
        </Button>
      </div>
      <InputGroup>
        <InputGroupInput
          id="vision-password"
          autoComplete="off"
          spellCheck={false}
          maxLength={PASSWORD_MAX}
          value={text}
          placeholder={password ? "เว้นว่างให้ระบบสุ่มให้" : "แสดงรหัสเดิมไม่ได้ พิมพ์เพื่อตั้งใหม่"}
          onChange={(e) => {
            setDraft(e.target.value);
            setTooShort(false);
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          disabled={disabled}
          aria-invalid={tooShort}
          aria-describedby="vision-password-hint"
          className="font-mono placeholder:font-sans"
        />
        <InputGroupAddon align="inline-end">
          <CopyButton text={tooShort ? "" : text} label="คัดลอกรหัสผ่าน" />
        </InputGroupAddon>
      </InputGroup>
      {tooShort ? (
        <FieldError id="vision-password-hint">ต้องมีอย่างน้อย {PASSWORD_MIN} ตัวอักษร ตอนนี้ยังใช้รหัสเดิมอยู่</FieldError>
      ) : (
        <FieldDescription id="vision-password-hint">พิมพ์แก้ได้เลย หรือกดรีเซ็ตเพื่อสุ่มใหม่ เปลี่ยนแล้วผู้อ่านต้องใส่รหัสใหม่</FieldDescription>
      )}
    </Field>
  );
}
