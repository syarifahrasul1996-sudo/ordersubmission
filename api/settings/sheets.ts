import type { IncomingMessage, ServerResponse } from "http";
import {
  getDb,
  readBody,
  sendJson,
  setCors,
  verifyFirebaseBearerToken,
} from "../_lib/push.js";

type AnnualSheet = {
  year: string;
  spreadsheetId: string;
  scriptUrl: string;
};

function normalizeSpreadsheetId(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim();
  const urlMatch = input.match(/docs\\.google\\.com\\/spreadsheets\\/d\\/([A-Za-z0-9_-]+)/);
  const id = urlMatch ? urlMatch[1] : input;
  return /^[A-Za-z0-9_-]{1,200}$/.test(id) ? id : "";
}

function normalizeScriptUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && url.hostname === "script.google.com" && url.pathname.startsWith("/macros/s/")
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function sanitizeConfigs(body: Record<string, any>): { annualSheets: AnnualSheet[]; globalScriptUrl: string } | null {
  if (!Array.isArray(body.annualSheets) || body.annualSheets.length > 20) return null;
  const annualSheets: AnnualSheet[] = [];
  const seenYears = new Set<string>();

  for (const item of body.annualSheets) {
    if (!item || typeof item !== "object") return null;
    const year = String(item.year || "").trim();
    const spreadsheetId = normalizeSpreadsheetId(item.spreadsheetId);
    const scriptUrl = normalizeScriptUrl(item.scriptUrl);
    if (!/^\\d{4}$/.test(year) || seenYears.has(year)) return null;
    if (item.spreadsheetId && !spreadsheetId) return null;
    if (item.scriptUrl && !scriptUrl) return null;
    seenYears.add(year);
    annualSheets.push({ year, spreadsheetId, scriptUrl });
  }

  const globalScriptUrl = normalizeScriptUrl(body.globalScriptUrl);
  if (body.globalScriptUrl && !globalScriptUrl) return null;
  return { annualSheets, globalScriptUrl };
}

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "GET" && req.method !== "POST") {
    return sendJson(res, 405, { success: false, error: "Method not allowed" });
  }

  const user = await verifyFirebaseBearerToken(req as any);
  if (!user) return sendJson(res, 401, { success: false, error: "Sign-in required." });

  try {
    const ref = getDb().collection("userSettings").doc(user.uid);
    if (req.method === "GET") {
      const snapshot = await ref.get();
      const data = snapshot.data()?.sheetConfigs;
      return sendJson(res, 200, {
        success: true,
        sheetConfigs: data && typeof data === "object" ? data : null,
      });
    }

    const configs = sanitizeConfigs(readBody(req as any));
    if (!configs) return sendJson(res, 400, { success: false, error: "Invalid sheet settings." });

    const sheetConfigs = { ...configs, updatedAt: Date.now() };
    await ref.set({ sheetConfigs, updatedAt: sheetConfigs.updatedAt }, { merge: true });
    return sendJson(res, 200, { success: true, sheetConfigs });
  } catch (error: any) {
    console.error("[Settings] Sheet config sync failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Sheet settings sync is unavailable." });
  }
}
