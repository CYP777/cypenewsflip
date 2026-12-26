import { listFlipbookCategories } from "@/api";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFetch } from "@/hooks/use-fetch";
import { cn } from "@/lib/utils";

const fieldClass =
  "border-brand/25 focus-visible:border-brand focus-visible:ring-brand/20";

export default function BookInfoForm({ form, set, setField, disabled, titleRequired = false }) {
  const { data, error } = useFetch("flipbook-categories", listFlipbookCategories);
  const names = (data ?? []).map((c) => c.name);
  // ค่าที่บันทึกไว้ต้องแสดงได้เสมอ แม้ยังโหลดไม่เสร็จหรือไม่มีในรายการแล้ว
  const categories = form.category && !names.includes(form.category) ? [form.category, ...names] : names;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={disabled} className="contents">
        <Field
          label="ชื่อหนังสือ"
          htmlFor="title"
          required={titleRequired}
          hint={titleRequired ? undefined : ""}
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
        <Field label="คำอธิบาย" htmlFor="description">
          <textarea
            id="description"
            maxLength={2000}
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
            maxLength={500}
            value={form.keywords}
            onChange={set("keywords")}
            placeholder="คั่นด้วย ,"
            className={fieldClass}
          />
        </Field>
        <Field label="หมวดหมู่" htmlFor="category" hint={error ? "โหลดหมวดหมู่ไม่สำเร็จ เปิดเมนูนี้ใหม่เพื่อลองอีกครั้ง" : data?.length === 0 ? "ยังไม่มีหมวดหมู่ เพิ่มได้ที่เมนูผู้ใช้ > จัดการหมวดหมู่" : undefined}>
          <Select
            // value null = ยังไม่เลือก (แสดงเป็นข้อความ placeholder)
            items={[{ label: "เลือกหมวดหมู่", value: null }, ...categories.map((c) => ({ label: c, value: c }))]}
            value={form.category || null}
            onValueChange={(v) => setField("category", v ?? "")}
            disabled={disabled || categories.length === 0}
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
