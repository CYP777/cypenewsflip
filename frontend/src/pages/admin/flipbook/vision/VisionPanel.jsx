import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const visibilityradioChoice = [
  { id: "open", label: "การเข้าถึงแบบเปิด", description: "ทุกคนสามารถเข้าถึงได้" },
  { id: "restrict_password", label: "การเข้าถึงแบบเข้ารหัส", description: "ทุกคนต้องกรอกรหัสผ่านเพื่อเข้าถึงเนื้อหา" },
  { id: "verify_email", label: "การยืนยันอีเมล", description: "ทุกคนต้องยืนยันอีเมลก่อนเพื่อเข้าถึงเนื้อหา" }
]

const permissionradioChoice = [
  { id: "approve_permission", label: "อนุญาตเครื่องมือค้นหา" },
  { id: "reject_permission", label: "บล็อกเครื่องมือค้นหา" },
]

export default function VisionPanel({ value, onChange, disabled }) {
  // value = { access, searchIndex }, onChange(field, next)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-5">
        <p className="text-base">ป้องกันเนื้อหา</p>
        <RadioGroup
          value={value.access}
          onValueChange={(next) => onChange("access", next)}
          disabled={disabled}
          className="w-fit"
        >
          {visibilityradioChoice.map(({ id, label, description }) => (
            <Field orientation="horizontal" key={id}>
              <RadioGroupItem value={id} id={`vision-${id}`} />
              <FieldContent>
                <FieldLabel htmlFor={`vision-${id}`}>{label}</FieldLabel>
                <FieldDescription>
                  {description}
                </FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </RadioGroup>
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
