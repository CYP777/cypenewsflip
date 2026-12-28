export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const ISO_MONTH = /^\d{4}-\d{2}$/;

// "YYYY-MM-DD" เป็นวันที่ตามเวลาท้องถิ่น (new Date("YYYY-MM-DD") จะตีความเป็น UTC)
const parse = (iso) => {
  const [y, m, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const formatIssueDate = (iso) =>
  parse(iso).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const formatShortDate = (iso) =>
  parse(iso).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short" });

export const formatMonth = (isoMonth) => parse(isoMonth).toLocaleDateString("th-TH", { month: "long", year: "numeric" });

const pad = (n) => String(n).padStart(2, "0");
export const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
};

export const addMonths = (isoMonth, delta) => {
  const d = parse(isoMonth);
  d.setMonth(d.getMonth() + delta);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const formatDateTime = (iso) =>
  new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// เวลา ISO -> ค่าของ <input type="datetime-local"> ตามเวลาท้องถิ่น
export const toLocalInput = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
