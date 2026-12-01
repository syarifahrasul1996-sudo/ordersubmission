import type { IncomingMessage, ServerResponse } from "http";
import { getVapidKeys, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "GET") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  try {
    const keys = await getVapidKeys();
    return sendJson(res, 200, { success: true, publicKey: keys.publicKey });
  } catch (error: any) {
    console.error("[WebPush] VAPID initialization failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Web Push is not configured. Check Firebase Admin credentials." });
  }
}
