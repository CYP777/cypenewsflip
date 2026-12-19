import * as client from "openid-client";

// ค้นหา config ของ OAuth องค์กรครั้งแรกที่ใช้ แล้ว cache ไว้ (ล้มเหลวก็ลองใหม่รอบหน้า)
let configPromise;
export function getOidcConfig() {
  const issuer = new URL(process.env.OIDC_ISSUER);
  // http ยอมเฉพาะตอน dev (เช่น IdP จำลองบนเครื่อง) production ต้องเป็น https
  const insecure = issuer.protocol === "http:" && process.env.NODE_ENV !== "production";
  configPromise ??= client
    .discovery(issuer, process.env.OIDC_CLIENT_ID, process.env.OIDC_CLIENT_SECRET, undefined, {
      execute: insecure ? [client.allowInsecureRequests] : [],
    })
    .catch((e) => {
      configPromise = undefined;
      throw e;
    });
  return configPromise;
}

export { client };
