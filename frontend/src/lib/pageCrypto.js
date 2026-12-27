// ภาพหน้าใน R2 เข้ารหัสไว้ (AES-256-GCM: iv 12 ไบต์ + ข้อมูล + tag) เปิด signed URL ตรง ๆ จึงไม่เห็นภาพ
// คู่คีย์ RSA สร้างใหม่ทุกครั้งที่เปิดเว็บและ export ไม่ได้: API ห่อคีย์ของแต่ละภาพด้วย public key นี้
const RSA = { name: "RSA-OAEP", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const IV_BYTES = 12;

let session;
function getSession() {
  session ??= (async () => {
    // ไม่มี crypto.subtle เมื่อไม่ใช่ HTTPS/localhost: ยังอ่านฉบับเก่าที่ไม่ได้เข้ารหัสได้
    if (!crypto.subtle) return null;
    const { publicKey, privateKey } = await crypto.subtle.generateKey(RSA, false, ["wrapKey", "unwrapKey"]);
    const spki = new Uint8Array(await crypto.subtle.exportKey("spki", publicKey));
    const pk = btoa(String.fromCharCode(...spki)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return { privateKey, pk };
  })();
  return session;
}

// public key ของแท็บนี้ (base64url) หรือ null ถ้าเบราว์เซอร์เข้ารหัสไม่ได้
export const sessionPublicKey = async () => (await getSession())?.pk ?? null;

// โหลดโดยไม่ใส่ crossOrigin: canvas ที่วาดภาพข้ามโดเมนนี้จะถูก taint
// ทำให้ toDataURL/getImageData ดึงภาพออกจาก canvas ไม่ได้
export async function loadImage(url) {
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = url;
  await img.decode();
  return img;
}

// { url, key } จาก API -> { page, blob } ภาพพร้อมวาด (ไม่มี key = ไฟล์ไม่ได้เข้ารหัส และไม่มี blob)
export async function loadPage({ url, key }) {
  if (!key) return { page: await loadImage(url), blob: null };

  const { privateKey } = await getSession();
  const [res, aesKey] = await Promise.all([
    fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" }),
    crypto.subtle.unwrapKey(
      "raw",
      Uint8Array.from(atob(key), (c) => c.charCodeAt(0)),
      privateKey,
      { name: "RSA-OAEP" },
      "AES-GCM",
      false,
      ["decrypt"]
    ),
  ]);
  if (!res.ok) throw new Error(`http_${res.status}`);
  const data = new Uint8Array(await res.arrayBuffer());
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: data.subarray(0, IV_BYTES) },
    aesKey,
    data.subarray(IV_BYTES)
  );
  const blob = new Blob([plain], { type: "image/webp" });
  const blobUrl = URL.createObjectURL(blob);
  try {
    return { page: await loadImage(blobUrl), blob };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
