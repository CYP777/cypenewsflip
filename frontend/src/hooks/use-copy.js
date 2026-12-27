import { useEffect, useState } from "react";
import { toast } from "@/components/ui/toast";

// คัดลอกข้อความ -> [copied, copy] copied เป็น true ชั่วครู่หลังคัดลอกสำเร็จ
export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      toast.error("คัดลอกไม่สำเร็จ", { description: "กรุณาเลือกข้อความแล้วคัดลอกเอง" });
    }
  };
  return [copied, copy];
}
