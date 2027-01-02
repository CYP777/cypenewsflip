import { Loader2 } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { isFramed } from "@/lib/embed";
import { cn } from "@/lib/utils";

export function Loading() {
  return <p className="p-6 text-center text-muted-foreground">กำลังโหลด…</p>;
}

// ข้อความโหลดกลางจอ มองทะลุเห็นพื้นหลัง: ใช้หน้าตาเดียวกันทุกช่วงของการโหลดใน /embed ข้อความจึงไม่กระโดด
export function CenteredLoading({ message = "กำลังโหลด…", fontSize, spinner = true, className, style, ...props }) {
  return (
    <div
      role="status"
      className={cn("absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#171717]", className)}
      style={style}
      {...props}
    >
      {spinner && <Loader2 className="size-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      <p className="max-w-full px-4 text-center break-words" style={{ fontSize }}>
        {message}
      </p>
    </div>
  );
}

// ข้อความ error มาตรฐาน; 401 กำลังถูกส่งไปหน้า login อยู่แล้ว
export function ErrorMessage({ error, notFound, onRetry }) {
  if (error.status === 401 && isFramed)
    return <Retryable onRetry={onRetry}>ไม่มีสิทธิ์อ่านเอกสารนี้ หรือสิทธิ์หมดอายุแล้ว</Retryable>;
  if (error.status === 401) return <p className="p-6 text-center text-muted-foreground">กำลังไปหน้าเข้าสู่ระบบ…</p>;
  // ใน iframe ไม่มีหน้าคลังย้อนหลังให้ไป
  if (error.status === 404 && notFound && isFramed)
    return <p role="alert" className="p-6 text-center">{notFound}</p>;
  if (error.status === 404 && notFound)
    return (
      <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center">
        <p>{notFound}</p>
        <Link to="/archive" className="text-sm underline underline-offset-4">ดูคลังย้อนหลัง</Link>
      </div>
    );
  return <Retryable onRetry={onRetry}>โหลดข้อมูลไม่สำเร็จ</Retryable>;
}

function Retryable({ onRetry, children }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center text-muted-foreground">
      <p>{children}</p>
      <Button variant="outline" onClick={onRetry}>ลองใหม่</Button>
    </div>
  );
}
