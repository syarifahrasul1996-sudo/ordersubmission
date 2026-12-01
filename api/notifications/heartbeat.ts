import type { IncomingMessage, ServerResponse } from "http";
import { getDb, getNotificationState, hashId, readBody, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  try {
    const { deviceId, deviceLabel, platform, fcmEnabled, fidSuffix } = readBody(req);
    if (typeof deviceId !== "string" || !deviceId.trim()) return sendJson(res, 400, { success: false, error: "Missing deviceId" });
    const id = deviceId.trim().slice(0, 64);
    await getDb().collection("notificationPresence").doc(hashId(id)).set({
      deviceId: id,
      deviceLabel: String(deviceLabel || "Peranti Web").slice(0, 60),
      platform: String(platform || "web").slice(0, 40),
      fcmEnabled: Boolean(fcmEnabled),
      ...(typeof fidSuffix === "string" ? { fidSuffix: fidSuffix.slice(-6) } : {}),
      lastSeenAt: new Date().toISOString(),
    }, { merge: true });
    const state = await getNotificationState();
    return sendJson(res, 200, { success: true, activeDevicesCount: state.activeDevicesCount, devices: state.devices });
  } catch (error: any) {
    console.error("[Notifications] Heartbeat failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Device presence storage is unavailable." });
  }
}
