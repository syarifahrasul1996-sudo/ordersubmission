const readableActions = new Set(["sync_recent", "get_link", "search_database", "get_dashboard_orders"]);
const writableActions = new Set(["update_order", "update_delivered", "test_diagnostic_connection"]);

export function getBuiltInSheetSecret(target: URL, payload?: Record<string, unknown>): string {
  const secret = process.env.APPS_SCRIPT_SECRET?.trim();
  const configuredUrl = process.env.APPS_SCRIPT_URL?.trim();
  if (!secret || !configuredUrl || configuredUrl !== target.origin + target.pathname) return "";

  const action = payload
    ? String(payload.action || "update_order")
    : target.searchParams.get("action") || "";
  const allowed = payload ? writableActions : readableActions;
  return allowed.has(action) ? secret : "";
}
