export function requireMember(req, res, next) {
  const devToken = process.env.DEV_ACCESS_TOKEN;
  if (devToken && req.get("x-dev-token") === devToken) return next();
  return res.status(401).json({ error: "login_required" });
}