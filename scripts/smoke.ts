export {};

const baseUrl = (process.env.ZOOPS_BASE_URL || "http://127.0.0.1:50165").replace(/\/$/, "");

const apiPaths = [
  "/api/dashboard", "/api/discovery", "/api/services", "/api/automations",
  "/api/automations/status", "/api/automations/meta", "/api/automations/calendar",
  "/api/skills-personas", "/api/health/history", "/api/settings",
  "/api/events?limit=5", "/api/events?limit=invalid", "/api/changelog", "/api/logs/list", "/api/explorer/databases",
];

const pagePaths = [
  "/", "/discovery", "/changelog", "/sites", "/services", "/automations",
  "/calendar", "/skills-personas", "/health", "/logs", "/explorer", "/settings",
  "/release-smoke-missing-route",
];

const failures: string[] = [];

async function check(path: string, expectedType: "json" | "html") {
  try {
    const response = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(10000) });
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok) failures.push(`${path}: HTTP ${response.status}`);
    if (!contentType.includes(expectedType === "json" ? "application/json" : "text/html")) {
      failures.push(`${path}: expected ${expectedType}, received ${contentType || "no content type"}`);
    }
    if (path === "/api/settings" && response.ok) {
      const settings = await response.json() as Record<string, unknown>;
      if (Object.hasOwn(settings, "externalReportingToken")) failures.push(`${path}: exposed externalReportingToken`);
    }
    if (path === "/api/services" && response.ok) {
      const services = await response.clone().json() as Array<{ type?: string; endpoint?: string | null }>;
      const relativeSpaceEndpoint = services.find(service => service.type === "space-page" && service.endpoint && !/^https?:\/\//.test(service.endpoint));
      if (relativeSpaceEndpoint) failures.push(`${path}: returned a relative Space endpoint`);
    }
    if (path === "/api/automations/calendar" && response.ok) {
      const calendar = await response.clone().json() as { automations?: Array<{ schedule_summary?: string | null }>; source?: { source_updated_at?: string | null } | null };
      if (!Array.isArray(calendar.automations)) failures.push(`${path}: missing automations array`);
      if (!calendar.source?.source_updated_at) failures.push(`${path}: missing source synchronization date`);
      if (calendar.automations?.length && !calendar.automations.some(automation => automation.schedule_summary)) failures.push(`${path}: no schedule descriptions available`);
    }
  } catch (error) {
    failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await Promise.all([
  ...apiPaths.map(path => check(path, "json")),
  ...pagePaths.map(path => check(path, "html")),
]);

const total = apiPaths.length + pagePaths.length;
if (failures.length > 0) {
  console.error(`ZoOps smoke failed: ${failures.length} issue(s) across ${total} checks`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`ZoOps smoke passed: ${total} API and route checks against ${baseUrl}`);
