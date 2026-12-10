// Local / self-hosted server: serves the built PWA and the AI endpoint.
import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { aiStatus, handleAi } from "./ai.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "200kb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, ...aiStatus(process.env) });
});

app.post("/api/ai", async (req, res) => {
  const result = await handleAi(req.body, process.env, req.header("x-app-token") ?? undefined);
  res.status(result.status).json(result.body);
});

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(dist, "index.html"));
  });
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  const s = aiStatus(process.env);
  console.log(`Waistline server on http://localhost:${port}  (AI: ${s.mode}${s.model ? `, ${s.model}` : ""})`);
  if (!fs.existsSync(dist)) console.log("No dist/ build found: run `npm run dev` for the app on :5173, or `npm start`.");
});
