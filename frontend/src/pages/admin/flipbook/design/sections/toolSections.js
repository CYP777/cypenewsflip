import { LayoutDashboard, PencilRuler } from "lucide-react";

// เมนูของแท็บ "ตั้งค่าแถบเครื่องมือ" — รูปแบบเดียวกับ defaultSections.js
// เมนูย่อยที่มี sub_menu ของตัวเองจะแสดงเป็นกลุ่มย่อย
export const TOOL_SECTIONS = [
  {
    id: "toolbar",
    label: "ตั้งค่าทั่วไป",
    icon: PencilRuler,
    sub_menu: [
      {
        id: "always_show_toolbar_desktop",
        label: "แสดงแถบเครื่องมือบนพีซีเสมอ",
        type: "toggle",
        default: true,
      },
      {
        id: "always_show_toolbar_mobile",
        label: "แสดงแถบเครื่องมือบนมือถือเสมอ",
        type: "toggle",
        default: true,
      },
      {
        id: "toolbar_color",
        label: "สีของแถบเครื่องมือ",
        type: "color",
        default: "#ffffff",
      },
      {
        id: "button_color",
        label: "สีของปุ่ม",
        type: "color",
        default: "#ffffff",
      },
      {
        id: "font_color",
        label: "สีของฟอนต์",
        type: "color",
        default: "#ffffff",
      },
    ],
  },
  {
    id: "main_button",
    label: "ปุ่มหลัก",
    icon: LayoutDashboard,
    sub_menu: [
      {
        id: "zoom",
        label: "ซูม",
        sub_menu: [
          {
            id: "zoom_button",
            label: "แสดงปุ่มซูม",
            type: "toggle",
            default: true,
          },
          {
            id: "max_zoom",
            label: "ระดับการซูมสูงสุด",
            type: "number",
            default: 1,
            min: 1,
            max: 4,
          },
          {
            id: "mini_map",
            label: "แผนที่ขนาดเล็ก",
            type: "toggle",
            default: true,
          },
          {
            id: "toolbar_zoom",
            label: "แถบเครื่องมือการซูม",
            type: "toggle",
            default: true,
          },
        ],
      },
      {
        id: "search",
        label: "ค้นหา",
        sub_menu: [
          {
            id: "search_button",
            label: "แสดงปุ่ม/แถบค้นหา",
            type: "toggle",
            default: false,
          },
          {
            id: "search_min_chars",
            label: "ตัวอักษรขั้นต่ำ",
            type: "number",
            default: 1,
            min: 1,
            max: 255,
          },
        ],
      },
      {
        id: "thumbnails",
        label: "ภาพขนาดย่อ",
        sub_menu: [
          {
            id: "thumbnails_button",
            label: "แสดงปุ่มภาพขนาดย่อ",
            type: "toggle",
            default: false,
          },
        ],
      },
      {
        id: "share",
        label: "แชร์",
        sub_menu: [
          {
            id: "share_button",
            label: "ปุ่มแชร์",
            type: "toggle",
            default: false,
          },
        ],
      },
      {
        id: "fullscreen",
        label: "เต็มหน้าจอ",
        sub_menu: [
          {
            id: "fullscreen_button",
            label: "ปุ่มเต็มหน้าจอ",
            type: "toggle",
            default: false,
          },
        ],
      },
    ],
  },
];
