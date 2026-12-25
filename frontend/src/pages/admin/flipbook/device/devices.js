import { Laptop, Smartphone, Tablet } from "lucide-react";

// ขนาดหน้าจอตัวอย่างในหน้าสร้างและหน้าแก้ไข
export const DEVICES = [
  { id: "mobile", label: "มือถือ", icon: Smartphone, width: "max-w-sm" },
  { id: "tablet", label: "แท็บเล็ต", icon: Tablet, width: "max-w-2xl" },
  { id: "desktop", label: "คอมพิวเตอร์", icon: Laptop, width: "max-w-none" },
];
