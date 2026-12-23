import { ChartPie, CircleDollarSign, Ellipsis, KeyRound, NotebookText, Palette, Share2, UserRound } from "lucide-react";

// เมนูของหน้าสร้าง/แก้ไขหนังสือ: id ตรงกับ section ที่หน้าแม่แสดง
// status: "ready" = ใช้งานได้, "pending" = เร็ว ๆ นี้ (กดไม่ได้)
export const SECTIONS = [
  { id: "info", label: "ข้อมูลหนังสือ", icon: NotebookText, status: "ready" },
  {
    id: "decorate",
    label: "ตกแต่ง",
    icon: Palette,
    children: [
      { id: "design", label: "ออกแบบ", status: "ready" },
      { id: "theme", label: "ธีม", status: "ready" },
    ],
  },
  { id: "share", label: "แชร์", icon: Share2, status: "ready" },
  { id: "revenue", label: "รายได้", icon: CircleDollarSign, status: "ready" },
  { id: "visibility", label: "ตั้งค่าการมองเห็น", icon: KeyRound, status: "ready" },
  { id: "stats", label: "สถิติ", icon: ChartPie, status: "pending" },
  { id: "access", label: "การเข้าถึง", icon: UserRound, status: "pending" },
  { id: "more", label: "เพิ่มเติม", icon: Ellipsis, status: "pending" },
];
