import type { IncomingMessage, ServerResponse } from "http";
import { getNotificationState, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "GET") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  try {
    return sendJson(res, 200, await getNotificationState());
  } catch (error: any) {
    console.error("[Notifications] State read failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Notification state is unavailable." });
  }
}
