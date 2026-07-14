export type DashboardSeverity = "critical" | "warning";

export interface DashboardAttentionItem {
  id: string;
  severity: DashboardSeverity;
  title: string;
  detail: string;
  to: string;
}

export interface DashboardService {
  id: string;
  name: string;
  type: string;
  status: string;
  endpoint: string | null;
  port: number | null;
  last_health_checked_at: string | null;
  notes: string | null;
}

export interface DashboardSummaryInput {
  services: DashboardService[];
  overdueAutomations: number;
  automationFreshness: "fresh" | "stale" | "unknown";
  healthDetails: Record<string, any> | null;
  hasHealthSnapshot: boolean;
}

export function buildDashboardSummary(input: DashboardSummaryInput) {
  const monitorable = input.services.filter(service => {
    if (!service.endpoint || !/^https?:\/\//i.test(service.endpoint)) return false;
    if (service.type === "space-page" && service.notes?.includes(" · private")) return false;
    try { return !new URL(service.endpoint).hostname.toLowerCase().endsWith(".zo.computer"); } catch { return false; }
  });
  const failed = monitorable.filter(service => service.status === "failed");
  const warnings = monitorable.filter(service => service.status === "warning");
  const unchecked = monitorable.filter(service => !service.last_health_checked_at);
  const attention: DashboardAttentionItem[] = [];

  for (const service of failed.slice(0, 3)) {
    attention.push({ id: `service-${service.id}`, severity: "critical", title: `${service.name} is unreachable`, detail: "Open Services to inspect its latest check and failure history.", to: "/services" });
  }
  if (failed.length > 3) attention.push({ id: "more-failed-services", severity: "critical", title: `${failed.length - 3} more services are unreachable`, detail: "Review all failed service checks.", to: "/services" });
  if (warnings.length > 0) attention.push({ id: "warning-services", severity: "warning", title: `${warnings.length} service${warnings.length === 1 ? " returned" : "s returned"} a warning`, detail: "Review non-success HTTP responses and recent checks.", to: "/services" });
  if (unchecked.length > 0) attention.push({ id: "unchecked-services", severity: "warning", title: `${unchecked.length} public HTTP service${unchecked.length === 1 ? " has" : "s have"} not been checked`, detail: "Automatic checks run every five minutes.", to: "/services" });
  if (input.automationFreshness === "fresh" && input.overdueAutomations > 0) attention.push({ id: "overdue-automations", severity: "warning", title: `${input.overdueAutomations} automation schedule${input.overdueAutomations === 1 ? " is" : "s are"} overdue`, detail: "The current next-run time is in the past.", to: "/automations" });
  if (input.automationFreshness !== "fresh") attention.push({ id: "automation-freshness", severity: "warning", title: `Automation snapshot is ${input.automationFreshness}`, detail: "Cached past run times are informational until a current non-AI source is available.", to: "/automations" });
  if (input.healthDetails?.components?.discovery === "warning") attention.push({ id: "discovery-stale", severity: "warning", title: "Workspace discovery is stale", detail: "Run a scan to refresh the workspace inventory.", to: "/discovery" });
  const recentErrors = Number(input.healthDetails?.recentErrors ?? 0);
  if (recentErrors > 0) attention.push({ id: "application-errors", severity: input.healthDetails?.components?.application === "failed" ? "critical" : "warning", title: `${recentErrors} recent application error${recentErrors === 1 ? "" : "s"}`, detail: "Review captured backend and frontend errors.", to: "/health" });
  if (!input.hasHealthSnapshot) attention.push({ id: "no-health", severity: "warning", title: "No health snapshot is available", detail: "Run a health check to establish current status.", to: "/health" });

  return {
    attention,
    inventory: {
      total: input.services.length,
      healthy: monitorable.filter(service => service.status === "healthy").length,
      failed: failed.length,
      unchecked: unchecked.length,
      development: input.services.filter(service => service.type === "zo-site" && !service.endpoint).length,
      published: input.services.filter(service => typeof service.endpoint === "string" && /^https?:\/\//.test(service.endpoint)).length,
      spaceRoutes: input.services.filter(service => service.type === "space-page").length,
    },
  };
}
