import { isOwnUpload } from "@/lib/issue";
import { sessionPublicKey } from "@/lib/pageCrypto";
import { issueGrant, saveIssueGrant } from "@/lib/issueGrant";
import { embedToken, isFramed, refreshToken } from "@/lib/embed";
const BASE = import.meta.env.VITE_API_URL ?? "";
const DEV_TOKEN = import.meta.env.VITE_DEV_TOKEN;

async function request(path, { method = "GET", body, grant } = {}, retried = false) {
  const headers = DEV_TOKEN ? { "x-dev-token": DEV_TOKEN } : {};
  if (embedToken()) headers.Authorization = `Bearer ${embedToken()}`;
  if (grant) headers["X-Issue-Grant"] = grant;
  const isFile = body instanceof Blob;
  if (body !== undefined) headers["Content-Type"] = isFile ? body.type : "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body === undefined || isFile ? body : JSON.stringify(body),
  });
  if (res.status === 401 && isFramed) {
    if (!retried && (await refreshToken())) return request(path, { method, body, grant }, true);
  } else if (res.status === 401 && !new URLSearchParams(location.search).has("login_error")) redirectToLogin();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `http_${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.headers.get("Content-Type")?.startsWith("application/pdf") ? res.blob() : res.json();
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
export const updateMe = (profile) => request("/api/auth/me", { method: "PATCH", body: profile });
export const updateMyAvatar = (blob) => request("/api/auth/me/avatar", { method: "PUT", body: blob });
export const deleteMyAvatar = () => request("/api/auth/me/avatar", { method: "DELETE" });
export const listIssues = (month, category) =>
  get(`/api/issues?${new URLSearchParams({ month, ...(category ? { category } : {}) })}`);
export const listCategories = () => get("/api/issues/categories");
export const getLatestIssue = () => get("/api/issues/latest");
// error "password_required" = ต้องใส่รหัสผ่านก่อน (unlockIssue)
export const getIssuePages = (id) => request(`/api/issues/${encodeURIComponent(id)}/pages`, { grant: issueGrant(id) });
// ใส่รหัสผ่านของเอกสาร: จำใบผ่านไว้ทั้ง id และ slug เพราะหน้าอ่านเรียก API ด้วยทั้งสองแบบ
export async function unlockIssue(idOrSlug, password) {
  const { id, slug, grant } = await request(`/api/issues/${encodeURIComponent(idOrSlug)}/unlock`, { method: "POST", body: { password } });
  if (grant) for (const key of new Set([idOrSlug, id, slug])) saveIssueGrant(key, grant);
}
// ที่อยู่ของภาพหน้า -> { url, key } เปิดด้วย loadPage ใน lib/pageCrypto.js
async function getPage(base, pageNo, size, grant) {
  const pk = await sessionPublicKey();
  return request(`${base}/pages/${pageNo}?${new URLSearchParams({ size, ...(pk && { pk }) })}`, { grant });
}
export const getIssuePage = (id, pageNo, size = "read") => getPage(`/api/issues/${encodeURIComponent(id)}`, pageNo, size, issueGrant(id));

// Admin
export const listJobs = (limit = 10) => get(`/api/admin/jobs?limit=${limit}`);
export const listAdminIssues = (month) => get(`/api/admin/issues?month=${month}`);
export const updateIssue = (id, changes) => request(`/api/admin/issues/${id}`, { method: "PATCH", body: changes });
// สั่ง worker ดึงไฟล์จาก Google Drive ทันที -> { triggered }
export const runIngest = () => request("/api/admin/ingest", { method: "POST", body: {} });
// ฉบับจากการอัปโหลดเริ่มทำทันที -> { upload, triggered } ฉบับจาก Drive รอรอบดึงไฟล์ถัดไป (ไม่มี upload)
export const reprocessIssue = (id) => request(`/api/admin/issues/${id}/reprocess`, { method: "POST", body: {} });
// แทนที่ไฟล์ของเอกสารเดิม (files เหมือน mergeUpload) -> { upload, triggered }
export const replaceIssueFiles = (id, files) =>
  request(`/api/admin/issues/${encodeURIComponent(id)}/replace`, { method: "POST", body: { files } });
// งานอัปโหลดของผู้ใช้คนนี้ทีละหน้า -> { items, total, page, limit }
// folder: id ของโฟลเดอร์ | "root" (นอกโฟลเดอร์) | undefined (ทั้งหมด)
// sort: "newest" | "oldest" | "name" | "name-desc"
// title: ชื่อตรงทั้งชื่อ, q: คำค้นในชื่อ
// publish: "published" | "scheduled" | "unpublished" | "not_ready", access: "open" | "restrict_password", createdFrom: "YYYY-MM-DD" (ว่าง = ไม่กรอง)
export const listUploads = (page = 1, limit = 10, { trash = false, folder, sort, publish, access, createdFrom, title, q } = {}) =>
  get(
    `/api/admin/uploads?${new URLSearchParams({
      page,
      limit,
      ...(trash && { trash: 1 }),
      ...(folder && { folder }),
      ...(sort && { sort }),
      ...(publish && { publish }),
      ...(access && { access }),
      ...(createdFrom && { createdFrom }),
      ...(title && { title }),
      ...(q && { q }),
    })}`
  );
// id = งานอัปโหลด หรือฉบับจาก Drive (ดู แก้ค่า และจัดเรียงหน้าได้เหมือนกัน)
// ข้อมูลสำหรับหน้าแก้ไข -> { ...งานอัปโหลด, toolbarPosition, design, editor, slug, viewer, pages, sources }
export const getUpload = (id) => get(`/api/admin/uploads/${encodeURIComponent(id)}`);
export const getUploadPage = (id, pageNo, size = "read") =>
  getPage(`/api/admin/uploads/${encodeURIComponent(id)}`, pageNo, size);
// PDF ต้นฉบับ -> Blob
export const getUploadFile = (id, index) => get(`/api/admin/uploads/${encodeURIComponent(id)}/files/${index}`);
// ลิงก์ดาวน์โหลด PDF รวมทุกหน้า -> { url }
export const getUploadDownload = (id) => get(`/api/admin/uploads/${encodeURIComponent(id)}/download`);
// ลิงก์ดาวน์โหลดภาพปกขนาดใหญ่ (WebP) -> { url }
export const getIssueCover = (issueId) => get(`/api/admin/issues/${encodeURIComponent(issueId)}/cover`);
// changes: { folderId?, issueTitle?, category?, settings?, editor?, password? } password: null = สาธารณะ
export const updateUpload = (id, changes) =>
  request(`/api/admin/uploads/${encodeURIComponent(id)}`, { method: "PATCH", body: changes });
// order: sourceNo ของทุกหน้าตามลำดับใหม่ (จาก getUpload().pages)
export const reorderUploadPages = (id, order) =>
  request(`/api/admin/uploads/${encodeURIComponent(id)}/page-order`, { method: "PUT", body: { order } });
// ย้ายไปถังขยะและถอนการเผยแพร่
export const deleteUpload = (id) =>
  request(`/api/admin/uploads/${encodeURIComponent(id)}`, { method: "DELETE", body: {} });
// นำออกจากถังขยะ (ยังไม่เผยแพร่จนกว่าจะเปิดการเข้าถึง)
export const restoreUpload = (id) =>
  request(`/api/admin/uploads/${encodeURIComponent(id)}/restore`, { method: "POST", body: {} });
// ย้ายเข้าโฟลเดอร์ของตัวเอง (null = นำออก) ไฟล์จาก Drive และของคนอื่นอ้างด้วย id ของฉบับ
export const moveFile = (file, folderId) =>
  isOwnUpload(file)
    ? updateUpload(file.id, { folderId })
    : request(`/api/admin/folders/issues/${encodeURIComponent(file.issueId)}`, { method: "PUT", body: { folderId } });
// โฟลเดอร์ของผู้ใช้คนนี้ -> [{ id, name, fileCount }]
export const listFolders = () => get("/api/admin/folders");
export const createFolder = (name) => request("/api/admin/folders", { method: "POST", body: { name } });
export const renameFolder = (id, name) => request(`/api/admin/folders/${id}`, { method: "PATCH", body: { name } });
export const deleteFolder = (id) => request(`/api/admin/folders/${id}`, { method: "DELETE", body: {} });
// ฉบับที่แก้ไขล่าสุดทีละหน้า source: "drive" | "upload" (ของผู้ใช้คนนี้) | undefined (ทั้งหมด) -> { items, total, page, limit }
// item.slug = null ถ้าผู้อ่านยังเปิดไม่ได้, item.upload = null ถ้ามาจาก Drive, item.upload.own = เป็นไฟล์ของผู้ใช้คนนี้
export const listRecentIssues = (page = 1, limit = 10, { source } = {}) =>
  get(`/api/admin/recent?${new URLSearchParams({ page, limit, ...(source && { source }) })}`);
// หมวดหมู่ที่เลือกได้ใน Flipbook (ทุกคนใช้ร่วมกัน) -> [{ id, name, code, documentCount }]
export const listFlipbookCategories = () => get("/api/admin/categories");
export const createCategory = (category) => request("/api/admin/categories", { method: "POST", body: category });
// force: ลบแม้มีเอกสารใช้อยู่ (ไม่ส่ง = error "category_in_use")
export const deleteCategory = (id, { force = false } = {}) =>
  request(`/api/admin/categories/${id}`, { method: "DELETE", body: { force } });
// สมาชิกทีละหน้า (เฉพาะ admin) filters: { status, role, q } -> { items, total, counts, page, limit }
export const listMembers = (page = 1, limit = 10, filters = {}) =>
  get(`/api/admin/members?${new URLSearchParams({ page, limit, ...filters })}`);
export const updateMember = (id, changes) => request(`/api/admin/members/${id}`, { method: "PATCH", body: changes });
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
