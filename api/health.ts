// Vercel serverless function: GET /api/health
import type { IncomingMessage, ServerResponse } from "node:http";
import { aiStatus } from "../server/ai.js";

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ ok: true, ...aiStatus(process.env) }));
}
