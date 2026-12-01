import type { IncomingMessage, ServerResponse } from "http";
import { getDb, getVapidKeys, hashId, readBody, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });

  try {
    await getVapidKeys();
    const { subscription, deviceId, deviceLabel, platform } = readBody(req);
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || !p256dh || !auth) {
      return sendJson(res, 400, { success: false, error: "Invalid Web Push subscription payload" });
    }

    const db = getDb();
    const id = hashId(endpoint).slice(0, 24);
    const cleanDeviceId = typeof deviceId === "string" ? deviceId.trim().slice(0, 64) : "";
    const now = Date.now();

    if (cleanDeviceId) {
      const existing = await db.collection("webPushSubscriptions").where("deviceId", "==", cleanDeviceId).get();
      const batch = db.batch();
      existing.docs.forEach(doc => {
        if (doc.id !== id && doc.data().enabled) batch.update(doc.ref, { enabled: false, updatedAt: now });
      });
      batch.set(db.collection("webPushSubscriptions").doc(id), {
        id,
        deviceId: cleanDeviceId,
        deviceLabel: String(deviceLabel || "Peranti Web Push").slice(0, 60),
        platform: String(platform || "web").slice(0, 40),
        subscription: {
          endpoint,
          keys: { p256dh, auth },
          expirationTime: subscription.expirationTime ?? null,
        },
        enabled: true,
        createdAt: now,
        updatedAt: now,
        lastSeenAt: now,
      }, { merge: true });
      await batch.commit();
    } else {
      await db.collection("webPushSubscriptions").doc(id).set({
        id, subscription: { endpoint, keys: { p256dh, auth }, expirationTime: subscription.expirationTime ?? null },
        enabled: true, createdAt: now, updatedAt: now, lastSeenAt: now,
      }, { merge: true });
    }

    return sendJson(res, 200, { success: true, id });
  } catch (error: any) {
    console.error("[WebPush] Subscribe failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Unable to save the Web Push subscription. Check Firebase Admin credentials." });
  }
}
