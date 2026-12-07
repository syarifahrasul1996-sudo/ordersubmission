import { type ApiRequest, type ApiResponse, readBody, sendJson } from "./_lib/push.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });

  const body = readBody(req);
  let target: URL;
  try {
    target = new URL(body.url);
    if (target.origin !== "https://script.google.com" ||
        target.username || target.password ||
        !/^\/macros\/s\/[\w-]+\/exec$/.test(target.pathname)) throw new Error();
  } catch {
    return sendJson(res, 400, { error: "Invalid Apps Script deployment URL" });
  }

  const isWrite = body.payload !== undefined;
  if (isWrite && (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload))) {
    return sendJson(res, 400, { error: "Invalid order request" });
  }

  // Apps Script validates credentials supplied by the caller. Never add a shared server secret.
  const signal = AbortSignal.timeout(45000);
  try {
    let upstream = await fetch(target, {
      method: isWrite ? "POST" : "GET",
      headers: isWrite ? { "Content-Type": "text/plain;charset=utf-8" } : undefined,
      body: isWrite ? JSON.stringify(body.payload) : undefined,
      redirect: "manual",
      signal,
    });
    if ([301, 302, 303].includes(upstream.status)) {
      const redirect = new URL(upstream.headers.get("location") || "", target);
      if (redirect.origin !== "https://script.googleusercontent.com") {
        return sendJson(res, 502, { error: "Apps Script redirected to a sign-in or access page. Check the deployment settings." });
      }
      upstream = await fetch(redirect, { redirect: "error", signal });
    }
    if (!upstream.ok) {
      return sendJson(res, 502, { error: `Apps Script returned HTTP ${upstream.status}` });
    }
    const result = await upstream.json();
    return sendJson(res, 200, result);
  } catch {
    return sendJson(res, signal.aborted ? 504 : 502, {
      error: signal.aborted ? "Apps Script request timed out" : "Apps Script did not return a readable response",
    });
  }
}
