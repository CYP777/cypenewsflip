const BASE = import.meta.env.VITE_API_URL ?? "";
// ใช้เฉพาะตอน dev ก่อนได้ OAuth ขององค์กร (backend ปิดทางนี้บน production)
const DEV_TOKEN = import.meta.env.VITE_DEV_TOKEN;

async function get(path) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    headers: DEV_TOKEN ? { "x-dev-token": DEV_TOKEN } : {},
  });
  // ยังไม่ login: ส่งไปหน้า login แล้วกลับมาที่หน้าเดิม (ยกเว้นเพิ่ง login ล้มเหลว กันวนลูป)
  if (res.status === 401 && !new URLSearchParams(location.search).has("login_error")) redirectToLogin();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `http_${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ส่งไป login ของ OAuth องค์กร แล้วกลับมาที่หน้าเดิม
export function redirectToLogin() {
  const returnTo = location.pathname + location.search.replace(/[?&]login_error=[^&]*/, "");
  location.assign(`${BASE}/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
}

export async function logout() {
  await fetch(`${BASE}/api/auth/logout`, { method: "POST", credentials: "include" });
  redirectToLogin();
}

export const getMe = () => get("/api/auth/me");
export const listIssues = (month) => get(`/api/issues?month=${month}`);
export const getLatestIssue = () => get("/api/issues/latest");
export const getIssuePages = (date) => get(`/api/issues/${date}/pages`);
export const getPageImageUrl = (date, pageNo, size = "read") =>
  get(`/api/issues/${date}/pages/${pageNo}?size=${size}`).then((r) => r.url);
