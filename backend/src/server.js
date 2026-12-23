import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import authRouter from "./routes/auth.js";
import issuesRouter from "./routes/issue.js";
import adminRouter from "./routes/admin.js";
import membershipRouter, { webhookRoute } from "./routes/membership.js";
import { connectDB } from "./db.js";

const app = express();
app.disable("x-powered-by");
// Cloud Run อยู่หลัง proxy ให้ req.ip เป็น IP จริงของผู้ใช้
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
    credentials: true,
  })
);
// webhook ต้องได้ body ดิบไปตรวจลายเซ็น จึงต้องอยู่ก่อน express.json
app.post("/api/payments/webhook", ...webhookRoute);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", authRouter);
app.use("/api/issues", issuesRouter);
app.use("/api/admin", adminRouter);
app.use("/api", membershipRouter);

app.use((_req, res) => res.status(404).json({ error: "not_found" }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "internal_error" });
});

const port = Number(process.env.PORT) || 8080;
connectDB()
  .then(() => app.listen(port, () => console.log(`API listening on :${port}`)))
  .catch((e) => {
    console.error("MongoDB connection failed", e);
    process.exit(1);
  });