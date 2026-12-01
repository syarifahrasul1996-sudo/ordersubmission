import type { IncomingMessage, ServerResponse } from "http";
import { getDb, readBody, saveAlert, sendJson, sendWebPushToAll, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });

  try {
    const body = readBody(req);
    const id = "test_alert_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
    const title = String(body.title || "Test Notification Sent!");
    const message = String(body.body || "Push notification test.");
    const senderDeviceId = typeof body.senderDeviceId === "string" ? body.senderDeviceId : "";
    if (!senderDeviceId) return sendJson(res, 401, { success: false, error: "Register notifications on this device before sending a test." });
    const ownSubscription = await getDb().collection("webPushSubscriptions")
      .where("deviceId", "==", senderDeviceId)
      .where("enabled", "==", true)
      .limit(1)
      .get();
    if (ownSubscription.empty) return sendJson(res, 401, { success: false, error: "This device has no active push subscription." });

    const result = await sendWebPushToAll({
      title,
      body: message,
      url: "/",
      tag: id,
      alertId: id,
      senderDeviceId,
      senderDeviceLabel: body.senderDeviceLabel,
    }, body.broadcastAll ? senderDeviceId : undefined);

    if (result.sentCount > 0) {
      await saveAlert({
        id, type: "test_alert", title, body: message,
        senderDeviceId, senderDeviceLabel: body.senderDeviceLabel,
        createdAt: Date.now(),
      });
    }

    return sendJson(res, 200, {
      success: result.sentCount > 0,
      messageId: result.sentCount > 0 ? id : undefined,
      alertId: result.sentCount > 0 ? id : undefined,
      sentCount: result.sentCount,
      totalDevices: result.totalCount,
      webPushSentCount: result.sentCount,
      sseDelivered: false,
      fcmAvailable: false,
      ...(result.sentCount === 0 ? { error: "No other subscribed devices received the test push." } : {}),
    });
  } catch (error: any) {
    console.error("[WebPush] Test notification failed:", error?.message || error);
    return sendJson(res, 503, { success: false, sentCount: 0, totalDevices: 0, fcmAvailable: false, error: "Push test failed. Check Firebase Admin credentials and Web Push setup." });
  }
}
