import { DEFAULT_DESIGN } from "./design/sections";

// ค่าทั้งหมดที่ตั้งได้ในหน้าสร้างและหน้าแก้ไข
export const DEFAULT_FORM = {
  title: "",
  category: "",
  description: "",
  keywords: "",
  access: "open",
  password: "", // เลือก "เข้ารหัส" แล้วแผงการมองเห็นสุ่มให้ทันที
  searchIndex: "approve_permission",
  ...DEFAULT_DESIGN,
};

const EDITOR_KEYS = ["description", "keywords", "searchIndex"];
const DESIGN_KEYS = Object.keys(DEFAULT_DESIGN).filter((k) => !k.startsWith("toolbar_position"));
// ข้ามค่าที่ชนิดไม่ตรง (ช่องที่เคยเป็นตัวเลือกแบบอื่น) ให้ใช้ค่าเริ่มต้นแทน
const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => typeof obj?.[k] === typeof DEFAULT_FORM[k]).map((k) => [k, obj[k]]));

export const toolbarPositionOf = (form) => ({
  mobile: form.toolbar_position_mobile,
  desktop: form.toolbar_position_desktop,
});

// ค่าที่บันทึกไว้ (getUpload) -> ฟอร์ม
export const toForm = (upload) => ({
  ...DEFAULT_FORM,
  ...pick(upload.editor, EDITOR_KEYS),
  ...pick(upload.design, DESIGN_KEYS),
  title: upload.issueTitle ?? "",
  category: upload.category ?? "",
  access: upload.access,
  password: upload.password ?? "",
  toolbar_position_mobile: upload.toolbarPosition?.mobile ?? DEFAULT_FORM.toolbar_position_mobile,
  toolbar_position_desktop: upload.toolbarPosition?.desktop ?? DEFAULT_FORM.toolbar_position_desktop,
});

// ฟอร์ม -> body ของ API เฉพาะช่องใน keys (ไม่ส่ง = ทุกช่อง)
// backend เก็บ design และ editor ทับทั้งชุด จึงส่งครบทุกค่าในชุด
export const toChanges = (form, keys = Object.keys(form)) => {
  const settings = {
    ...(keys.some((k) => k.startsWith("toolbar_position")) && { toolbarPosition: toolbarPositionOf(form) }),
    ...(keys.some((k) => DESIGN_KEYS.includes(k)) && { design: pick(form, DESIGN_KEYS) }),
  };
  return {
    ...(keys.includes("title") && { issueTitle: form.title }),
    ...(keys.includes("category") && { category: form.category }),
    ...((keys.includes("access") || keys.includes("password")) && { password: form.access === "open" ? null : form.password }),
    ...(Object.keys(settings).length > 0 && { settings }),
    ...(keys.some((k) => EDITOR_KEYS.includes(k)) && { editor: pick(form, EDITOR_KEYS) }),
  };
};
