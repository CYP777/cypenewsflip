import { Link } from "react-router";
import { isFramed } from "@/lib/embed";

export function Loading() {
  return <p className="p-6 text-center text-muted-foreground">กำลังโหลด…</p>;
}

// ข้อความ error มาตรฐาน; 401 กำลังถูกส่งไปหน้า login อยู่แล้ว
export function ErrorMessage({ error, notFound }) {
  if (error.message === "subscription_required")
    return (
      <p className="p-6 text-center text-muted-foreground">
        {isFramed ? "เอกสารนี้อ่านได้เฉพาะสมาชิก" : "กำลังไปหน้าสมัครสมาชิก…"}
      </p>
    );
  if (error.status === 401 && isFramed)
    return <p className="p-6 text-center text-muted-foreground">กรุณาเข้าสู่ระบบเพื่ออ่านเอกสารนี้</p>;
  if (error.status === 401) return <p className="p-6 text-center text-muted-foreground">กำลังไปหน้าเข้าสู่ระบบ…</p>;
  if (error.status === 404 && notFound)
    return (
      <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center">
        <p>{notFound}</p>
        <Link to="/archive" className="text-sm underline underline-offset-4">ดูคลังย้อนหลัง</Link>
      </div>
    );
  return (
    <p role="alert" className="p-6 text-center text-destructive">
      โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่
    </p>
  );
}
