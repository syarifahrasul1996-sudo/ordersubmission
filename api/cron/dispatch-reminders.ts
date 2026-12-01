import type { IncomingMessage, ServerResponse } from "http";
import { timingSafeEqual } from "node:crypto";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { getDb, hashId, saveAlert, sendJson, sendWebPushToAll, setCors } from "../_lib/push.js";

export const config = { maxDuration: 60 };

type Reminder = {
  id: string;
  orderId?: string;
  customerName?: string;
  mainType?: string;
  subType?: string;
  dueTimestamp: number;
  isDelivered?: boolean;
  isDeleted?: boolean;
  hasNotified20Min?: boolean;
  hasDueAlerted?: boolean;
  hasThreeHourAlerted?: boolean;
  googleSheetLink?: string;
  language?: "ms" | "en";
};

function timingSafeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function claim(db: Firestore, id: string, kind: string, dueTimestamp: number): Promise<boolean> {
  const ref = db.collection("notificationDispatchLocks").doc(hashId(id + ":" + kind + ":" + dueTimestamp));
  const now = Date.now();
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.data();
    if (data?.sentAt || Number(data?.leaseUntil || 0) > now) return false;
    tx.set(ref, { reminderId: id, kind, leaseUntil: now + 90_000, updatedAt: now });
    return true;
  });
}

async function dispatchOne(db: Firestore, ref: DocumentReference, order: Reminder, kind: "due_soon" | "due_now" | "three_hour_check", title: string, body: string, flag: string) {
  if (!(await claim(db, order.id, kind, order.dueTimestamp))) return false;
  const alertId = "order_" + kind + "_" + order.id;
  try {
    const result = await sendWebPushToAll({
      title,
      body,
      url: "/",
      orderId: order.orderId || order.id,
      tag: alertId,
      alertId,
    });
    if (result.sentCount < 1) {
      await db.collection("notificationDispatchLocks").doc(hashId(order.id + ":" + kind + ":" + order.dueTimestamp)).delete().catch(() => {});
      return false;
    }
    const now = Date.now();
    await ref.update({ [flag]: true, updatedAt: now });
    await db.collection("notificationDispatchLocks").doc(hashId(order.id + ":" + kind)).set({ reminderId: order.id, kind, sentAt: now, updatedAt: now });
    await saveAlert({
      id: alertId,
      type: "order_alert",
      title,
      body,
      orderId: order.orderId || order.id,
      createdAt: now,
    });
    return true;
  } catch (error) {
    await db.collection("notificationDispatchLocks").doc(hashId(order.id + ":" + kind)).delete().catch(() => {});
    throw error;
  }
}

export default async function handler(req: IncomingMessage & { headers: any }, res: ServerResponse & any) {
  setCors(res);
  if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });
  const secret = process.env.CRON_SECRET;
  const auth = String(req.headers.authorization || "");
  if (!secret) return sendJson(res, 503, { success: false, error: "CRON_SECRET is not configured" });
  if (!auth.startsWith("Bearer ") || !timingSafeEquals(auth.slice(7), secret)) {
    return sendJson(res, 401, { success: false, error: "Unauthorized" });
  }

  try {
    const db = getDb();
    const now = Date.now();
    const snapshot = await db.collection("orderReminders").where("isDeleted", "==", false).get();
    const orders = snapshot.docs.map(doc => ({ ref: doc.ref, order: { id: doc.id, ...doc.data() } as Reminder }));
    let sent = 0;

    for (const { ref, order } of orders) {
      if (order.isDelivered || !Number(order.dueTimestamp)) continue;
      const delta = Number(order.dueTimestamp) - now;
      const lang = order.language === "en" ? "en" : "ms";
      const name = order.customerName || "Pelanggan";
      const type = order.mainType || "Pesanan";
      const subtype = order.subType || "";

      if (!order.hasNotified20Min && delta > 0 && delta <= 20 * 60 * 1000) {
        const title = lang === "en" ? "Order Due Soon!" : "Pesanan Bakal Selesai!";
        const body = lang === "en"
          ? "Order for " + name + " (" + type + " " + subtype + ") is due in less than 20 minutes!"
          : "Pesanan untuk " + name + " (" + type + " " + subtype + ") berbaki kurang dari 20 minit!";
        if (await dispatchOne(db, ref, order, "due_soon", title, body, "hasNotified20Min")) sent++;
      }

      if (!order.hasDueAlerted && delta <= 0 && delta >= -3 * 60 * 60 * 1000) {
        const title = lang === "en" ? "Order Deadline Reached!" : "Tempahan Sudah Sampai Tempoh!";
        const body = lang === "en"
          ? "Order for " + name + " (" + type + " " + subtype + ") is due now!"
          : "Tempahan untuk " + name + " (" + type + " " + subtype + ") sudah sampai tempoh sekarang!";
        if (await dispatchOne(db, ref, order, "due_now", title, body, "hasDueAlerted")) sent++;
      }

      if (!order.hasThreeHourAlerted && delta > 0 && delta <= 3 * 60 * 60 * 1000 && !String(order.googleSheetLink || "").trim()) {
        const title = lang === "en" ? "Order Status" : "Status Tempahan";
        const body = name + " (" + type + ") - Dah siap ke belum? Link masih belum dimasukkan.";
        if (await dispatchOne(db, ref, order, "three_hour_check", title, body, "hasThreeHourAlerted")) sent++;
      }
    }

    return sendJson(res, 200, { success: true, sent, checked: orders.length, serverTime: new Date().toISOString() });
  } catch (error: any) {
    console.error("[Reminder Cron] Dispatch failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Reminder dispatch failed. Check Firebase and Web Push configuration." });
  }
}
