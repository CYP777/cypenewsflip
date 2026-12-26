import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { unlockIssue } from "@/api";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PASSWORD_MAX } from "@/lib/access";

const ERRORS = {
  wrong_password: "รหัสผ่านไม่ถูกต้อง",
  too_many_requests: "ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
};

// เอกสารที่มีรหัสผ่าน: ใส่ถูกแล้วเรียก onUnlocked ให้โหลดเอกสารใหม่
export default function PasswordForm({ id, onUnlocked }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await unlockIssue(id, password);
      onUnlocked();
    } catch (err) {
      setError(ERRORS[err.message] ?? "เปิดเอกสารไม่สำเร็จ กรุณาลองใหม่");
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-80 flex-1 place-items-center p-6">
      <form onSubmit={submit} className="flex w-full max-w-xs flex-col gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <LockKeyhole className="size-8 text-brand" aria-hidden="true" />
          <h1 className="text-lg font-medium">เอกสารนี้ต้องใส่รหัสผ่าน</h1>
        </div>
        <Field data-invalid={Boolean(error)}>
          <FieldLabel htmlFor="issue-password">รหัสผ่าน</FieldLabel>
          <Input
            id="issue-password"
            type="password"
            autoComplete="off"
            required
            maxLength={PASSWORD_MAX}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "issue-password-error" : undefined}
          />
          <FieldError id="issue-password-error">{error}</FieldError>
        </Field>
        <Button type="submit" disabled={busy}>{busy ? "กำลังเปิด…" : "เปิดอ่าน"}</Button>
      </form>
    </main>
  );
}
