import { useState } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { createCategory, deleteCategory, listFlipbookCategories } from "@/api";
import { LoadFailed } from "@/components/admin/LoadFailed";
import SettingsLayout from "@/components/layouts/SettingsLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useCopy } from "@/hooks/use-copy";
import { useFetch } from "@/hooks/use-fetch";

const ERRORS = {
  invalid_name: "กรุณากรอกชื่อหมวดหมู่ ไม่เกิน 100 ตัวอักษร",
  invalid_code: "รหัสต้องเป็นตัวอักษรภาษาอังกฤษ a-z ยาว 2-20 ตัว",
  name_taken: "มีหมวดหมู่ชื่อนี้อยู่แล้ว",
  code_taken: "มีหมวดหมู่ที่ใช้รหัสนี้อยู่แล้ว",
  not_found: "ไม่พบหมวดหมู่นี้แล้ว",
};
const errorText = (e) => ERRORS[e.message] ?? "ทำรายการไม่สำเร็จ กรุณาลองใหม่";

export default function Categories() {
  const [refreshKey, setRefreshKey] = useState(0);
  const { data: categories, error } = useFetch(`categories:${refreshKey}`, listFlipbookCategories);
  const [deleting, setDeleting] = useState(null); // หมวดหมู่ที่กำลังยืนยันการลบ
  const refresh = () => setRefreshKey((k) => k + 1);

  return (
    <SettingsLayout title="จัดการหมวดหมู่" description="หมวดหมู่ที่เพิ่มจะให้เลือกได้ในหน้าสร้างและแก้ไข Flipbook ของทุกคน">
      <AddForm onAdded={refresh} />

      {error ? (
        <LoadFailed title="โหลดหมวดหมู่ไม่สำเร็จ" onRetry={refresh} />
      ) : (
        <section aria-label="หมวดหมู่ทั้งหมด" aria-busy={!categories} className="glass overflow-x-auto rounded-2xl">
          {!categories ? (
            <div className="flex flex-col gap-4 p-5">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : categories.length === 0 ? (
            <p className="p-12 text-center text-sm text-muted-foreground">ยังไม่มีหมวดหมู่ เพิ่มหมวดแรกได้จากฟอร์มด้านบน</p>
          ) : (
            <table className="w-full min-w-152 text-left text-sm">
              <thead className="border-b text-muted-foreground">
                <tr className="*:px-5 *:py-3 *:font-medium">
                  <th scope="col">หมวดหมู่</th>
                  <th scope="col">รหัส</th>
                  <th scope="col">ลิงก์เอกสาร</th>
                  <th scope="col">เอกสาร</th>
                  <th scope="col"><span className="sr-only">การจัดการ</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {categories.map((c) => (
                  <tr key={c.id} className="*:px-5 *:py-3">
                    <th scope="row" className="font-medium">{c.name}</th>
                    <td><CodeCell category={c} /></td>
                    <td className="font-mono text-xs text-muted-foreground">/issues/{c.code}-0001</td>
                    <td className="whitespace-nowrap text-muted-foreground">{c.documentCount} ฉบับ</td>
                    <td className="text-right">
                      <Button variant="ghost" size="icon" aria-label={`ลบหมวดหมู่ ${c.name}`} onClick={() => setDeleting(c)}>
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {deleting && (
        <DeleteDialog
          category={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            refresh();
          }}
        />
      )}
    </SettingsLayout>
  );
}

function CodeCell({ category }) {
  const [copied, copy] = useCopy();
  return (
    <span className="flex items-center gap-1 font-mono">
      {category.code}
      <Button
        variant="ghost"
        size="icon"
        aria-label={copied ? "คัดลอกแล้ว" : `คัดลอกรหัสของ ${category.name}`}
        title={copied ? "คัดลอกแล้ว" : "คัดลอกรหัส"}
        className={copied ? "text-brand" : "text-muted-foreground"}
        onClick={() => copy(category.code)}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </span>
  );
}

function AddForm({ onAdded }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await createCategory({ name, code });
      toast.success("เพิ่มหมวดหมู่แล้ว", { description: name });
      setName("");
      setCode("");
      onAdded();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass flex flex-col gap-4 rounded-2xl p-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="category-name">ชื่อหมวดหมู่</FieldLabel>
          <Input id="category-name" required maxLength={100} placeholder="เช่น รายงานประจำปี" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="category-code">รหัสภาษาอังกฤษ (ไม่บังคับ)</FieldLabel>
          <Input
            id="category-code"
            minLength={2}
            maxLength={20}
            pattern="[a-z]+"
            title="ตัวอักษรภาษาอังกฤษ a-z เท่านั้น"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="เช่น report"
            aria-describedby="category-code-hint"
            value={code}
            onChange={(e) => setCode(e.target.value.toLowerCase())}
          />
          <FieldDescription id="category-code-hint">
            ใช้ในลิงก์ของเอกสาร เช่น /issues/{code || "report"}-0001 เว้นว่างให้ระบบตั้งรหัสให้ เพิ่มแล้วแก้ไม่ได้
          </FieldDescription>
        </Field>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="self-end">
        <Plus />
        เพิ่มหมวดหมู่
      </Button>
    </form>
  );
}

// มีเอกสารใช้อยู่: เตือนก่อน แล้วค่อยลบแบบ force
function DeleteDialog({ category, onClose, onDeleted }) {
  const [inUse, setInUse] = useState(category.documentCount > 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteCategory(category.id, { force: inUse });
      toast.success("ลบหมวดหมู่แล้ว", { description: category.name });
      onDeleted();
    } catch (err) {
      // มีเอกสารเพิ่มเข้ามาหลังโหลดรายการ: เปลี่ยนเป็นคำเตือนให้ยืนยันอีกครั้ง
      if (err.message === "category_in_use") setInUse(true);
      else setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>ลบหมวดหมู่</DialogTitle>
        <DialogDescription className="wrap-break-word">ลบหมวดหมู่ “{category.name}” ใช่ไหม</DialogDescription>
        {inUse && (
          <Alert variant="warning">
            <AlertTitle>มีเอกสารใช้หมวดหมู่นี้อยู่{category.documentCount > 0 && ` ${category.documentCount} ฉบับ`}</AlertTitle>
            <AlertDescription>
              เอกสารเดิมยังอยู่ในหมวดนี้และเปิดด้วยลิงก์เดิมได้ แต่จะเลือกหมวดนี้ให้เอกสารอื่นไม่ได้อีก
            </AlertDescription>
          </Alert>
        )}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button variant="outline" disabled={busy} />}>ยกเลิก</DialogClose>
          <Button variant="destructive" disabled={busy} onClick={remove}>{inUse ? "ลบต่อไป" : "ลบหมวดหมู่"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
