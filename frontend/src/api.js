const BASE = import.meta.env.VITE_API_URL ?? "";
// ใช้เฉพาะตอน dev ก่อนได้ OAuth ขององค์กร (backend ปิดทางนี้บน production)
const DEV_TOKEN = import.meta.env.VITE_DEV_TOKEN;

async function request(path, { method = "GET", body } = {}) {
  const headers = DEV_TOKEN ? { "x-dev-token": DEV_TOKEN } : {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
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
export const listIssues = (month) => get(`/api/issues?month=${month}`);
export const getLatestIssue = () => get("/api/issues/latest");
export const getIssuePages = (date) => get(`/api/issues/${date}/pages`);
export const getPageImageUrl = (date, pageNo, size = "read") =>
  get(`/api/issues/${date}/pages/${pageNo}?size=${size}`).then((r) => r.url);

// Admin
export const listJobs = (limit = 10) => get(`/api/admin/jobs?limit=${limit}`);
export const listAdminIssues = (month) => get(`/api/admin/issues?month=${month}`);
export const updateIssue = (date, changes) => request(`/api/admin/issues/${date}`, { method: "PATCH", body: changes });
export const reprocessIssue = (date) => request(`/api/admin/issues/${date}/reprocess`, { method: "POST", body: {} });
export const listUploads = (limit = 10) => get(`/api/admin/uploads?limit=${limit}`);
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
