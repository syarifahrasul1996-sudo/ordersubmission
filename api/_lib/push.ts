import crypto from "node:crypto";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Firestore } from "firebase-admin/firestore";

import * as webpush from "web-push";

export type ApiRequest = {
  method?: string;
  body?: any;
  headers: Record<string, string | string[] | undefined>;
};
export type ApiResponse = {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
};

const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  "ai-studio-ordersubmission-812e5ca5-4c13-4685-aeb6-9c38e1052adb";

let dbCache: Firestore | null = null;

export function getDb(): Firestore {
  if (dbCache) return dbCache;

  let app = getApps()[0];
  if (!app) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    if (raw) {
      const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
      const account = JSON.parse(json);
      if (typeof account.private_key === "string") {
        account.private_key = account.private_key.replace(/\\n/g, "\n");
      }
      app = initializeApp({
        credential: cert(account),
        projectId: account.project_id || "order-submission-501208",
      });
    } else {
      app = initializeApp({
        credential: applicationDefault(),
        projectId: process.env.GCLOUD_PROJECT || "order-submission-501208",
      });
    }
  }

  dbCache = getFirestore(app, FIRESTORE_DATABASE_ID);
  return dbCache;
}

type FirebaseTokenClaims = Record<string, any> & { uid: string };

let firebasePublicKeysCache: { keys: any[]; expiresAt: number } | null = null;

async function getFirebasePublicKeys(): Promise<any[]> {
  if (firebasePublicKeysCache && firebasePublicKeysCache.expiresAt > Date.now()) {
    return firebasePublicKeysCache.keys;
  }

  const response = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!response.ok) throw new Error("Firebase signing keys unavailable");
  const data = await response.json() as { keys?: any[] };
  if (!Array.isArray(data.keys)) throw new Error("Firebase signing keys unavailable");

  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 3600);
  firebasePublicKeysCache = {
    keys: data.keys,
    expiresAt: Date.now() + Math.max(60, maxAge) * 1000,
  };
  return data.keys;
}

export async function verifyFirebaseBearerToken(req: ApiRequest): Promise<FirebaseTokenClaims | null> {
  const rawHeader = req.headers.authorization || req.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = typeof header === "string" ? header.match(/^Bearer\s+(.+)$/i) : null;
  if (!match) return null;

  try {
    const tokenParts = match[1].split(".");
    if (tokenParts.length !== 3) return null;
    const [encodedHeader, encodedPayload, encodedSignature] = tokenParts;
    const tokenHeader = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
    const claims = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (tokenHeader?.alg !== "RS256" || typeof tokenHeader?.kid !== "string") return null;

    const now = Math.floor(Date.now() / 1000);
    const projectId = process.env.GCLOUD_PROJECT || "order-submission-501208";
    if (
      claims?.aud !== projectId ||
      claims?.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof claims?.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 128 ||
      typeof claims?.exp !== "number" ||
      claims.exp <= now ||
      typeof claims?.iat !== "number" ||
      claims.iat > now + 60
    ) return null;

    const jwk = (await getFirebasePublicKeys()).find((key) => key?.kid === tokenHeader.kid && key?.kty === "RSA");
    if (!jwk) return null;
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    const signedContent = Buffer.from(`${encodedHeader}.${encodedPayload}`);
    const signature = Buffer.from(encodedSignature, "base64url");
    if (!crypto.verify("RSA-SHA256", signedContent, publicKey, signature)) return null;

    return { ...claims, uid: claims.sub };
  } catch {
    return null;
  }
}

export function setCors(res: ApiResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

export function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function readBody(req: ApiRequest): Record<string, any> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

export function hashId(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  orderId?: string;
  tag?: string;
  alertId?: string;
  senderDeviceId?: string;
  senderDeviceLabel?: string;
};

export async function getVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (publicKey && privateKey) {
    webpush.setVapidDetails("mailto:notifications@ordersub.app", publicKey, privateKey);
    return { publicKey, privateKey };
  }

  const db = getDb();
  const ref = db.collection("notificationConfig").doc("webPushVapid");
  let keys: { publicKey: string; privateKey: string } | undefined;
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const stored = snap.data();
    if (stored?.publicKey && stored?.privateKey) {
      keys = { publicKey: stored.publicKey, privateKey: stored.privateKey };
      return;
    }
    const generated = webpush.generateVAPIDKeys();
    keys = generated;
    tx.set(ref, { ...generated, createdAt: Date.now() });
  });

  if (!keys) throw new Error("Unable to initialize Web Push keys");
  webpush.setVapidDetails("mailto:notifications@ordersub.app", keys.publicKey, keys.privateKey);
  return keys;
}

export async function sendWebPushToAll(
  payload: PushPayload,
  excludeDeviceId?: string
): Promise<{ sentCount: number; failedCount: number; totalCount: number }> {
  await getVapidKeys();
  const db = getDb();
  const snap = await db.collection("webPushSubscriptions").where("enabled", "==", true).get();
  const subs = snap.docs.filter(doc => !excludeDeviceId || doc.data().deviceId !== excludeDeviceId);
  let sentCount = 0;
  let failedCount = 0;

  const message = JSON.stringify({
    webPush: true,
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    orderId: payload.orderId,
    tag: payload.tag || payload.alertId,
    alertId: payload.alertId,
    icon: "https://i.imgur.com/49kNDoe.png",
    badge: "https://i.imgur.com/49kNDoe.png",
    senderDeviceId: payload.senderDeviceId,
    senderDeviceLabel: payload.senderDeviceLabel,
    timestamp: Date.now(),
  });

  await Promise.all(subs.map(async doc => {
    try {
      await webpush.sendNotification(doc.data().subscription, message, { TTL: 86400, urgency: "high" });
      sentCount++;
      await doc.ref.update({ lastSeenAt: Date.now() });
    } catch (error: any) {
      failedCount++;
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await doc.ref.update({ enabled: false, updatedAt: Date.now() }).catch(() => {});
      } else {
        console.error("[WebPush] Delivery failed:", error?.statusCode || error?.message || error);
      }
    }
  }));

  return { sentCount, failedCount, totalCount: subs.length };
}

export async function saveAlert(alert: {
  id: string;
  type: "test_alert" | "order_alert";
  title: string;
  body: string;
  orderId?: string;
  senderDeviceId?: string;
  senderDeviceLabel?: string;
  createdAt: number;
}): Promise<void> {
  await getDb().collection("notificationAlerts").doc(hashId(alert.id)).set(alert);
}

export async function getActiveNotificationDevices() {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const snapshot = await getDb().collection("notificationPresence").where("lastSeenAt", ">=", cutoff).get();
  return snapshot.docs.map(doc => doc.data());
}

export async function getNotificationState() {
  const db = getDb();
  const earliestDue = Date.now() - 48 * 60 * 60 * 1000;
  const [devices, remindersSnap, alertsSnap, readsSnap] = await Promise.all([
    getActiveNotificationDevices(),
    db.collection("orderReminders").where("dueTimestamp", ">=", earliestDue).get(),
    db.collection("notificationAlerts").orderBy("createdAt", "desc").limit(50).get(),
    db.collection("notificationReads").limit(1000).get(),
  ]);

  const reminders = remindersSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter((item: any) => !item.isDeleted);
  const recentAlerts = alertsSnap.docs.map(doc => doc.data());
  const readNotificationIds = readsSnap.docs.map(doc => String(doc.data().notificationId || "")).filter(Boolean);

  return {
    success: true,
    activeDevicesCount: devices.length,
    devices,
    reminders,
    recentAlerts,
    readNotificationIds,
    fcmMessagingAvailable: false,
    serverTime: new Date().toISOString(),
  };
}
