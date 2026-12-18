// ตั้ง req.member = { id, label } ให้ route ถัดไปใช้ (label ใช้เป็นลายน้ำ)
// TODO: เปลี่ยนเป็นตรวจ session จริงเมื่อมีระบบ login
export function requireMember(req, res, next) {
  const devToken = process.env.DEV_ACCESS_TOKEN;
  if (devToken && req.get("x-dev-token") === devToken) {
    req.member = { id: "dev", label: "dev" };
    return next();
  }
  return res.status(401).json({ error: "login_required" });
}
