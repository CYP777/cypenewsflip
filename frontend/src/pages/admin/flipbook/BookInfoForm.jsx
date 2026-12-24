import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

// TODO: ดึงหมวดหมู่จาก backend เมื่อมี API
const CATEGORIES = ["หนังสือพิมพ์รายวัน", "นิตยสาร", "ฉบับพิเศษ"];

const fieldClass =
  "border-brand/25 focus-visible:border-brand focus-visible:ring-brand/20";

export default function BookInfoForm({ form, set, setField, disabled, showDetails = true, titleRequired = false }) {
  const categories = form.category && !CATEGORIES.includes(form.category) ? [form.category, ...CATEGORIES] : CATEGORIES;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={disabled} className="contents">
        <Field
          label="ชื่อหนังสือ"
          htmlFor="title"
          required={titleRequired}
          hint={titleRequired ? undefined : "เว้นว่างได้ ระบบจะใช้ชื่อไฟล์แรก และแก้ทีหลังได้"}
        >
          <Input
            id="title"
            maxLength={200}
            value={form.title}
            onChange={set("title")}
            placeholder="เช่น หนังสือพิมพ์ฉบับวันที่ 1 ม.ค. 2570"
            className={fieldClass}
          />
        </Field>
        {showDetails && (
          <>
            <Field label="คำอธิบาย" htmlFor="description">
              <textarea
                id="description"
                rows={4}
                value={form.description}
                onChange={set("description")}
                placeholder="ใส่คำอธิบาย"
                className={cn(
                  "w-full resize-none rounded-lg border bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2",
                  fieldClass,
                )}
              />
            </Field>
            <Field label="คำหลัก" htmlFor="keywords">
              <Input
                id="keywords"
                value={form.keywords}
                onChange={set("keywords")}
                placeholder="คั่นด้วย ,"
                className={fieldClass}
              />
            </Field>
          </>
        )}
        <Field label="หมวดหมู่" htmlFor="category">
          <Select
            // value null = ยังไม่เลือก (แสดงเป็นข้อความ placeholder)
            items={[{ label: "เลือกหมวดหมู่", value: null }, ...categories.map((c) => ({ label: c, value: c }))]}
            value={form.category || null}
            onValueChange={(v) => setField("category", v ?? "")}
            disabled={disabled}
          >
            <SelectTrigger id="category" className={cn("w-full", fieldClass)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </fieldset>
    </form>
  );
}

function Field({ label, htmlFor, hint, required, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {required && <span className="text-destructive"> *</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
