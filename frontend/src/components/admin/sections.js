import { ChartPie, CircleDollarSign, Ellipsis, KeyRound, NotebookText, Palette, Share2, UserRound } from "lucide-react";

// เมนูของหน้าสร้าง/แก้ไขหนังสือ: id ตรงกับ section ที่หน้าแม่แสดง
export const SECTIONS = [
  { id: "info", label: "ข้อมูลหนังสือ", icon: NotebookText },
  {
    id: "decorate",
    label: "ตกแต่ง",
    icon: Palette,
    children: [
      { id: "design", label: "ออกแบบ" },
      { id: "theme", label: "ธีม" },
    ],
  },
  { id: "share", label: "แชร์", icon: Share2 },
  { id: "revenue", label: "รายได้", icon: CircleDollarSign },
  { id: "visibility", label: "ตั้งค่าการมองเห็น", icon: KeyRound },
  { id: "stats", label: "สถิติ", icon: ChartPie },
  { id: "access", label: "การเข้าถึง", icon: UserRound },
  { id: "more", label: "เพิ่มเติม", icon: Ellipsis },
];
