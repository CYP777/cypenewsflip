import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

// โหลดข้อมูลไม่สำเร็จ: แจ้งด้วย Toast และวางปุ่มลองใหม่ไว้แทนที่ข้อมูลที่ขาดไป
// ไม่ส่ง onRetry = ลองใหม่ไปก็ไม่ช่วย (เช่น ไม่มีสิทธิ์)
export function LoadFailed({ title, description = "กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่", onRetry }) {
  useEffect(() => {
    const id = `load:${title}`;
    toast.error(title, { id, description });
    return () => toast.close(id); // ลองใหม่หรือออกจากหน้าแล้ว: ข้อความเดิมไม่จริงอีกต่อไป
  }, [title, description]);

  return (
    <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-muted-foreground">
      <p>{onRetry ? title : description}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw />
          ลองใหม่
        </Button>
      )}
    </div>
  );
}
