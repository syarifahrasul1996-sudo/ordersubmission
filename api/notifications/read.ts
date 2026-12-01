import type { IncomingMessage, ServerResponse } from "http";
import { getDb, hashId, readBody, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  try {
    const { ids, action } = readBody(req);
    const cleanIds = Array.isArray(ids) ? ids.filter((id: any) => typeof id === "string" && id).slice(0, 400) : [];
    const db = getDb();
    const collection = db.collection("notificationReads");
    if (action === "clear") {
      const snap = await collection.limit(400).get();
      const batch = db.batch();
      snap.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
    } else if (action === "unread") {
      const batch = db.batch();
      cleanIds.forEach(id => batch.delete(collection.doc(hashId(id))));
      if (cleanIds.length) await batch.commit();
    } else if (action === "read") {
      const batch = db.batch();
      cleanIds.forEach(id => batch.set(collection.doc(hashId(id)), { notificationId: id, readAt: Date.now() }));
      if (cleanIds.length) await batch.commit();
    } else {
      return sendJson(res, 400, { success: false, error: "Invalid action" });
    }
    const snap = await collection.limit(1000).get();
    const readNotificationIds = snap.docs.map(doc => String(doc.data().notificationId || "")).filter(Boolean);
    return sendJson(res, 200, { success: true, readNotificationIds });
  } catch (error: any) {
    console.error("[Notifications] Read state update failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Notification read state is unavailable." });
  }
}
