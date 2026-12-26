// ใบผ่านของเอกสารที่มีรหัสผ่าน (จาก POST /api/issues/:id/unlock) จำไว้จนปิดแท็บ
// ใน iframe บางเบราว์เซอร์ไม่ให้ใช้ sessionStorage จึงเก็บในหน่วยความจำด้วย (โหลดหน้าใหม่ต้องใส่รหัสอีกครั้ง)
const grants = new Map();
const storageKey = (id) => `issue-grant:${id}`;

export function issueGrant(id) {
  if (grants.has(id)) return grants.get(id);
  try {
    return sessionStorage.getItem(storageKey(id));
  } catch {
    return null;
  }
}

export function saveIssueGrant(id, grant) {
  grants.set(id, grant);
  try {
    sessionStorage.setItem(storageKey(id), grant);
  } catch {
    // ใช้จากหน่วยความจำแทน
  }
}
