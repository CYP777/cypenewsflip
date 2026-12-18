const BASE = import.meta.env.VITE_API_URL ?? "";
// TODO: ลบเมื่อมีระบบ login จริง
const DEV_TOKEN = import.meta.env.VITE_DEV_TOKEN;

async function get(path) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    headers: DEV_TOKEN ? { "x-dev-token": DEV_TOKEN } : {},
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `http_${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const getLatestIssue = () => get("/api/issues/latest");
export const getIssuePages = (date) => get(`/api/issues/${date}/pages`);
export const getPageImageUrl = (date, pageNo, size = "read") =>
  get(`/api/issues/${date}/pages/${pageNo}?size=${size}`).then((r) => r.url);
