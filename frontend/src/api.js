import { embedToken, isFramed, notifyParent } from "@/lib/embed";
const BASE = import.meta.env.VITE_API_URL ?? "";
// ใช้เฉพาะตอน dev ก่อนได้ OAuth ขององค์กร (backend ปิดทางนี้บน production)
const DEV_TOKEN = import.meta.env.VITE_DEV_TOKEN;

async function request(path, { method = "GET", body } = {}) {
  const headers = DEV_TOKEN ? { "x-dev-token": DEV_TOKEN } : {};
  if (embedToken()) headers.Authorization = `Bearer ${embedToken()}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // ยังไม่ login: ส่งไปหน้า login แล้วกลับมาที่หน้าเดิม (ยกเว้นเพิ่ง login ล้มเหลว กันวนลูป)
  // ใน iframe: หน้า login ของ OAuth เปิดใน frame ไม่ได้ จึงขอ token ใหม่จากเว็บแม่แทน
  if (res.status === 401 && isFramed) notifyParent("flipbook:token_expired");
  else if (res.status === 401 && !new URLSearchParams(location.search).has("login_error")) redirectToLogin();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `http_${res.status}`);
    err.status = res.status;
    // ยังไม่มีแพ็กเกจ: ไปหน้าสมัครสมาชิกแล้วกลับมาหน้าเดิม (ใน iframe ให้เว็บแม่พาไปเอง)
    if (err.message === "subscription_required") {
      if (isFramed) notifyParent("flipbook:subscription_required");
      else location.assign(`/packages?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
    }
    throw err;
  }
  return res.json();
}

const get = (path) => request(path);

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

// สมาชิก (P1.10) -> { packages, methods, mock }
export const listPackages = () => get("/api/packages");
export const createOrder = (packageId, method) => request("/api/orders", { method: "POST", body: { packageId, method } });
// gateway จำลอง result: "paid" | "failed"
export const mockPay = (orderId, result) => request(`/api/orders/${orderId}/mock-pay`, { method: "POST", body: { result } });
export const listIssues = (month, category) =>
  get(`/api/issues?${new URLSearchParams({ month, ...(category ? { category } : {}) })}`);
export const listCategories = () => get("/api/issues/categories");
export const getLatestIssue = () => get("/api/issues/latest");
export const getIssuePages = (id) => get(`/api/issues/${encodeURIComponent(id)}/pages`);
export const getPageImageUrl = (id, pageNo, size = "read") =>
  get(`/api/issues/${encodeURIComponent(id)}/pages/${pageNo}?size=${size}`).then((r) => r.url);

// Admin
export const listJobs = (limit = 10) => get(`/api/admin/jobs?limit=${limit}`);
export const listAdminIssues = (month) => get(`/api/admin/issues?month=${month}`);
export const updateIssue = (id, changes) => request(`/api/admin/issues/${id}`, { method: "PATCH", body: changes });
// สั่ง worker ดึงไฟล์จาก Google Drive ทันที -> { triggered }
export const runIngest = () => request("/api/admin/ingest", { method: "POST", body: {} });
export const reprocessIssue =(id) => request(`/api/admin/issues/${id}/reprocess`, { method: "POST", body: {} });
// งานอัปโหลดของผู้ใช้คนนี้ทีละหน้า -> { items, total, page, limit }
export const listUploads = (page = 1, limit = 10, { trash = false } = {}) =>
  get(`/api/admin/uploads?${new URLSearchParams({ page, limit, ...(trash && { trash: 1 }) })}`);
// ฉบับที่แก้ไขล่าสุดทีละหน้า source: "drive" | "upload" | undefined (ทั้งหมด) -> { items, total, page, limit }
export const listRecentIssues = (page = 1, limit = 10, { source } = {}) =>
  get(`/api/admin/recent?${new URLSearchParams({ page, limit, ...(source && { source }) })}`);
// ขอ signed URL ของไฟล์เดียว -> { key, putUrl }
export const requestUploadUrl = (file) => request("/api/admin/upload-files", { method: "POST", body: file });
// รวมไฟล์ที่อัปขึ้นแล้วตามลำดับ แล้วส่งให้ worker แปลงเป็นฉบับ
export const mergeUpload = (body) => request("/api/admin/uploads", { method: "POST", body });

// PUT ไฟล์ขึ้น R2 ตรง ๆ ด้วย signed URL (ใช้ XHR เพื่อดูความคืบหน้า)
export function putFile(url, file, contentType, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded / file.size);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      const err = new Error("put_failed");
      err.status = xhr.status;
      reject(err);
    };
    xhr.onerror = () => reject(new Error("put_failed"));
    xhr.send(file);
  });
}
