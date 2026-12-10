// Vercel serverless function: POST /api/ai
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAi } from "../server/ai.js";

async function readJson(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined) return req.body;
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "POST only" }));
    return;
  }
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: "Invalid JSON" }));
    return;
  }
  const token = req.headers["x-app-token"];
  const result = await handleAi(body, process.env, typeof token === "string" ? token : undefined);
  res.statusCode = result.status;
  res.end(JSON.stringify(result.body));
}
