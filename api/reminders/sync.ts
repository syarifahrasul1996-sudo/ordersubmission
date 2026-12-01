import type { IncomingMessage, ServerResponse } from "http";
import { ApiRequest, getDb, getNotificationState, readBody, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & ApiRequest, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });

  try {
    const orders = readBody(req).orders;
    if (!Array.isArray(orders)) return sendJson(res, 400, { success: false, error: "Expected an orders array" });

    const db = getDb();
    const valid = orders.filter((order: any) => order && typeof order.id === "string" && order.id && Number(order.dueTimestamp) > 0);
    const reminderStates: Record<string, any> = {};

    for (let offset = 0; offset < valid.length; offset += 300) {
      const chunk = valid.slice(offset, offset + 300);
      const refs = chunk.map((order: any) => db.collection("orderReminders").doc(order.id));
      const previous = refs.length ? await db.getAll(...refs) : [];
      const batch = db.batch();

      chunk.forEach((order: any, index: number) => {
        const ref = refs[index];
        const old = previous[index]?.data();
        const dueTimestamp = Number(order.dueTimestamp);
        const reset = Boolean(old && dueTimestamp !== Number(old.dueTimestamp) && dueTimestamp > Date.now());
        const record = {
          id: order.id,
          orderId: String(order.orderId || order.id),
          customerName: String(order.customerName || "Pelanggan"),
          mainType: String(order.mainType || "Pesanan"),
          subType: String(order.subType || ""),
          dueTimestamp,
          isDelivered: Boolean(order.isDelivered),
          isDeleted: Boolean(order.isDeleted),
          hasNotified20Min: reset ? Boolean(order.hasNotified20Min) : Boolean(order.hasNotified20Min || old?.hasNotified20Min),
          hasDueAlerted: reset ? Boolean(order.hasDueAlerted) : Boolean(order.hasDueAlerted || old?.hasDueAlerted),
          hasThreeHourAlerted: reset ? Boolean(order.hasThreeHourAlerted) : Boolean(order.hasThreeHourAlerted || old?.hasThreeHourAlerted),
          googleSheetLink: String(order.googleSheetLink || ""),
          language: order.language === "en" ? "en" : "ms",
          createdAt: old?.createdAt || Date.now(),
          updatedAt: Date.now(),
        };
        reminderStates[order.id] = {
          hasNotified20Min: record.hasNotified20Min,
          hasDueAlerted: record.hasDueAlerted,
          hasThreeHourAlerted: record.hasThreeHourAlerted,
        };
        batch.set(ref, record, { merge: true });
      });

      await batch.commit();
    }

    const state = await getNotificationState();
    return sendJson(res, 200, {
      ...state,
      reminderStates,
      allReminders: state.reminders,
    });
  } catch (error: any) {
    console.error("[Reminder API] Sync failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Reminder storage is unavailable. Check Firebase Admin credentials and Firestore access." });
  }
}
