import type { IncomingMessage, ServerResponse } from "http";
import { ApiRequest, getDb, readBody, sendJson, setCors } from "../_lib/push.js";

export default async function handler(req: IncomingMessage & ApiRequest, res: ServerResponse & any) {
  setCors(res);
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  if (req.method !== "POST") return sendJson(res, 405, { success: false, error: "Method not allowed" });

  try {
    const orders = readBody(req).orders;
    if (!Array.isArray(orders)) return sendJson(res, 400, { success: false, error: "Expected an orders array" });

    const isTempOrderId = (id?: unknown): boolean => {
      const s = String(id ?? "").trim().toLowerCase();
      if (!s) return true;
      return (
        s.startsWith("sync-") ||
        s.startsWith("temp-") ||
        s.startsWith("draft_") ||
        s.startsWith("order-") ||
        /^\d{10,}$/.test(s)
      );
    };

    const db = getDb();
    const earliestDue = Date.now() - 48 * 60 * 60 * 1000;
    const valid = orders.filter((order: any) => order && typeof order.id === "string" && order.id &&
      (order.isDeleted === true || Number(order.dueTimestamp) >= earliestDue));
    const reminderStates: Record<string, any> = {};

    for (let offset = 0; offset < valid.length; offset += 250) {
      const chunk = valid.slice(offset, offset + 250);
      const canonicalIds = chunk.map((order: any) => {
        const oid = String(order.orderId || "").trim();
        return !isTempOrderId(oid) ? oid : String(order.id).trim();
      });
      const refs = canonicalIds.map((cid) => db.collection("orderReminders").doc(cid));
      const previous = refs.length ? await db.getAll(...refs) : [];
      const batch = db.batch();

      chunk.forEach((order: any, index: number) => {
        const ref = refs[index];
        const canonicalId = canonicalIds[index];
        const safeId = String(order.id).trim();
        const safeOrderId = String(order.orderId || safeId).trim();
        const prevIdsInput = Array.isArray(order.previousIds)
          ? order.previousIds.map((p: any) => String(p || "").trim()).filter(Boolean)
          : [];
        const old = previous[index]?.data();
        const incomingUpdatedAtMs = Number(order.updatedAtMs) || 0;
        const oldUpdatedAtMs = Number(old?.updatedAtMs) || Number(old?.updatedAt) || 0;
        const acceptIncoming = !old || incomingUpdatedAtMs > oldUpdatedAtMs;

        const incomingDue = Number(order.dueTimestamp) || 0;
        const dueTimestamp = acceptIncoming
          ? (incomingDue || Number(old?.dueTimestamp) || 0)
          : (Number(old?.dueTimestamp) || incomingDue || 0);
        const reset = Boolean(acceptIncoming && old && dueTimestamp !== Number(old.dueTimestamp) && dueTimestamp > Date.now());
        const mergedPrevIds = Array.from(
          new Set([
            ...(Array.isArray(old?.previousIds) ? old.previousIds : []),
            ...prevIdsInput,
            safeId,
          ].map((v) => String(v || "").trim()).filter((v) => v && v !== canonicalId))
        ).slice(-20);

        const record = {
          id: canonicalId,
          orderId: acceptIncoming ? String(safeOrderId || old?.orderId || canonicalId) : String(old?.orderId || safeOrderId || canonicalId),
          ...(mergedPrevIds.length > 0 ? { previousIds: mergedPrevIds } : {}),
          customerName: acceptIncoming ? String(order.customerName || old?.customerName || "Pelanggan") : String(old?.customerName || order.customerName || "Pelanggan"),
          customerPhone: acceptIncoming ? String(order.customerPhone ?? old?.customerPhone ?? "") : String(old?.customerPhone || order.customerPhone || ""),
          customerDue: acceptIncoming ? String(order.customerDue ?? old?.customerDue ?? "") : String(old?.customerDue || order.customerDue || ""),
          customerOrder: acceptIncoming ? String(order.customerOrder ?? old?.customerOrder ?? "") : String(old?.customerOrder || order.customerOrder || ""),
          customerTemplate: acceptIncoming ? String(order.customerTemplate ?? old?.customerTemplate ?? "") : String(old?.customerTemplate || order.customerTemplate || ""),
          customerBahasa: acceptIncoming ? String(order.customerBahasa ?? old?.customerBahasa ?? "") : String(old?.customerBahasa || order.customerBahasa || ""),
          customerAddOn: acceptIncoming ? String(order.customerAddOn ?? old?.customerAddOn ?? "") : String(old?.customerAddOn || order.customerAddOn || ""),
          customerJenis: acceptIncoming ? String(order.customerJenis ?? old?.customerJenis ?? "") : String(old?.customerJenis || order.customerJenis || ""),
          price: acceptIncoming
            ? (typeof order.price === "number" && Number.isFinite(order.price) ? order.price : (old?.price ?? 0))
            : (old?.price ?? (typeof order.price === "number" ? order.price : 0)),
          mainType: acceptIncoming ? String(order.mainType || old?.mainType || "Pesanan") : String(old?.mainType || order.mainType || "Pesanan"),
          subType: acceptIncoming ? String(order.subType ?? old?.subType ?? "") : String(old?.subType || order.subType || ""),
          dueTimestamp,
          isDelivered: acceptIncoming ? Boolean(order.isDelivered) : Boolean(old?.isDelivered),
          isDeleted: acceptIncoming ? Boolean(order.isDeleted) : Boolean(old?.isDeleted),
          hasNotified20Min: reset ? Boolean(order.hasNotified20Min) : Boolean(order.hasNotified20Min || old?.hasNotified20Min),
          hasDueAlerted: reset ? Boolean(order.hasDueAlerted) : Boolean(order.hasDueAlerted || old?.hasDueAlerted),
          hasThreeHourAlerted: reset ? Boolean(order.hasThreeHourAlerted) : Boolean(order.hasThreeHourAlerted || old?.hasThreeHourAlerted),
          googleSheetLink: acceptIncoming ? String(order.googleSheetLink || old?.googleSheetLink || "") : String(old?.googleSheetLink || order.googleSheetLink || ""),
          language: order.language === "en" ? "en" : (old?.language || "ms"),
          updatedAtMs: acceptIncoming ? (incomingUpdatedAtMs || Date.now()) : oldUpdatedAtMs,
          createdAt: old?.createdAt || Date.now(),
          updatedAt: acceptIncoming ? Date.now() : (old?.updatedAt || Date.now()),
        };
        const stateSummary = {
          hasNotified20Min: record.hasNotified20Min,
          hasDueAlerted: record.hasDueAlerted,
          hasThreeHourAlerted: record.hasThreeHourAlerted,
        };
        reminderStates[safeId] = stateSummary;
        reminderStates[canonicalId] = stateSummary;
        if (!old || acceptIncoming) {
          batch.set(ref, record, { merge: true });
        }
        if (safeId !== canonicalId) {
          batch.set(db.collection("orderReminders").doc(safeId), { isDeleted: true, updatedAt: Date.now() }, { merge: true });
        }
      });

      await batch.commit();
    }

    return sendJson(res, 200, { success: true, reminderStates });
  } catch (error: any) {
    console.error("[Reminder API] Sync failed:", error?.message || error);
    return sendJson(res, 503, { success: false, error: "Reminder storage is unavailable. Check Firebase Admin credentials and Firestore access." });
  }
}
