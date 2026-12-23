// รูปแบบการจัดวางแถบเครื่องมือเทียบกับเล่ม Flipbook
// ใช้ร่วมกันระหว่างแผงธีมในหน้าสร้าง (เลือก) และ Flipbook (แสดงผล)
export const TOOLBAR_POSITIONS = [
  { id: "bottom", label: "แถบเครื่องมือด้านล่าง" },
  { id: "top", label: "แถบเครื่องมือด้านบน" },
  { id: "left", label: "แถบเครื่องมือด้านซ้าย" },
  { id: "right", label: "แถบเครื่องมือด้านขวา" },
];

export const DEFAULT_TOOLBAR_POSITION = "bottom";

export const isVerticalToolbar = (position) => position === "left" || position === "right";
