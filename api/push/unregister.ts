import type { IncomingMessage, ServerResponse } from "http";
import { getDb, hashId, readBody, sendJson, setCors } from "../_lib/push.js";
import crypto from "node:crypto";

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  try {
    const { fid, secret } = readBody(req);
    if (typeof fid !== "string" || !fid.trim() || typeof secret !== "string" || !secret.trim()) {
      return sendJson(res, 400, { success: false, error: "Missing installation credentials" });
    }
    const db = getDb();
    const ref = db.collection("pushInstallations").doc(hashId(fid.trim()));
    const snap = await ref.get();
    const data = snap.data();
    if (!data) return sendJson(res, 404, { success: false, error: "Installation not found" });
    const providedHash = crypto.createHash("sha256").update(secret.trim()).digest("hex");
    const stored = Buffer.from(String(data.secretHash || ""));
    const provided = Buffer.from(providedHash);
    if (stored.length !== provided.length || !crypto.timingSafeEqual(stored, provided)) {
      return sendJson(res, 403, { success: false, error: "Invalid installation secret" });
    }
    await ref.update({ enabled: false, updatedAt: new Date().toISOString() });
    return sendJson(res, 200, { success: true, unregistered: true });
  } catch (error: any) {
    console.error("[Push] Unregister failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Unregister failed. Check Firebase Admin credentials." });
  }
}
