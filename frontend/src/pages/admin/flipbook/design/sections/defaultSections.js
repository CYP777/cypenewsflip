import { Loader, MousePointerClick, Settings2 } from "lucide-react";

// เมนูหลัก (หัวข้อ) แต่ละเมนูย่อยมีตัวควบคุมต่อท้ายตาม type: toggle | color | number | text
// เมนูย่อยที่มี sub_menu ของตัวเองจะแสดงเป็นกลุ่มย่อย
export const DEFAULT_SECTIONS = [
  {
    id: "settings",
    label: "ตั้งค่าทั่วไป",
    icon: Settings2,
    sub_menu: [
      {
        id: "back_next_page_desktop",
        label: "ปุ่มย้อนกลับ/หน้าถัดไป",
        type: "toggle",
        default: true,
      },
      {
        id: "back_next_page_mobile",
        label: "ปุ่มย้อนกลับ/หน้าถัดไปบนมือถือ",
        type: "toggle",
        default: true,
      },
      {
        id: "first_last_page_message",
        label: "ข้อความหน้าแรก/หน้าสุดท้าย",
        type: "toggle",
        default: true,
      },
      {
        id: "right_click",
        label: "แสดงเมนูตัวช่วยเมื่อคลิกขวา",
        type: "toggle",
        default: false,
      },
    ],
  },
  {
    id: "loading",
    label: "ตั้งค่าการโหลด",
    icon: Loader,
    sub_menu: [
      {
        id: "loading_message",
        label: "ข้อความตอนโหลด",
        type: "text",
        default: "กำลังโหลด…",
        maxLength: 100,
      },
      {
        id: "message_font_size",
        label: "ขนาดฟอนต์ (px)",
        type: "number",
        default: 16,
        min: 10,
        max: 48,
      },
      {
        id: "loading_animation",
        label: "แสดงอนิเมชันโหลด",
        type: "toggle",
        default: true,
      },
      {
        id: "background_color",
        label: "สีพื้นหลัง",
        type: "color",
        default: "#ffffff",
      },
      {
        id: "loading_duration",
        label: "ตั้งเวลาโหลด (วินาที)",
        type: "number",
        default: 0,
        min: 0,
        max: 10,
      },
    ],
  },
  {
    id: "display",
    label: "ตั้งค่าการแสดงผล",
    icon: MousePointerClick,
    sub_menu: [
      {
        id: "clear_frame",
        label: "ทำให้กรอบชัด",
        type: "toggle",
        default: false,
      },
      {
        id: "keep_last_page",
        label: "จำหน้าที่ดูล่าสุด",
        type: "toggle",
        default: true,
      },
    ],
  },
];
