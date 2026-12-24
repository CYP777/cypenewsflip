import { DEFAULT_SECTIONS } from "./defaultSections";
import { TOOL_SECTIONS } from "./toolSections";
import { DEFAULT_TOOLBAR_POSITION } from "@/lib/flipbookTheme";

export const TABS = [
  { id: "default", label: "ตั้งค่าพื้นฐาน", sections: DEFAULT_SECTIONS },
  { id: "tools", label: "ตั้งค่าแถบเครื่องมือ", sections: TOOL_SECTIONS },
];

const leafItems = (items) =>
  items.flatMap((item) => (item.sub_menu ? leafItems(item.sub_menu) : [item]));

// ค่าเริ่มต้นของแผงออกแบบ สร้างจากเมนูของทุกแท็บ + ค่าของแผงธีม (ใช้ใน editorForm.js และ Flipbook.jsx)
export const DEFAULT_DESIGN = {
  ...Object.fromEntries(
    leafItems(TABS.flatMap((t) => t.sections)).map((item) => [
      item.id,
      item.default,
    ]),
  ),
  toolbar_position_mobile: DEFAULT_TOOLBAR_POSITION,
  toolbar_position_desktop: DEFAULT_TOOLBAR_POSITION,
};
