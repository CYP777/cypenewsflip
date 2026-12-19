// จำกัดจำนวน request ต่อสมาชิกแบบ fixed window ในหน่วยความจำ
// หมายเหตุ: นับแยกต่อ instance ถ้า Cloud Run scale หลาย instance ลิมิตรวมจะสูงขึ้นตามจำนวน instance
export function rateLimitPerMember({ limit, windowMs }) {
  const hits = new Map(); // memberId -> { count, resetAt }

  setInterval(() => {
    const now = Date.now();
    for (const [id, h] of hits) if (h.resetAt <= now) hits.delete(id);
  }, windowMs).unref();

  return (req, res, next) => {
    const id = req.member?.id;
    if (!id) return res.status(401).json({ error: "login_required" });

    const now = Date.now();
    let h = hits.get(id);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + windowMs };
      hits.set(id, h);
    }
    if (++h.count > limit) {
      res.set("Retry-After", String(Math.ceil((h.resetAt - now) / 1000)));
      return res.status(429).json({ error: "too_many_requests" });
    }
    next();
  };
}
