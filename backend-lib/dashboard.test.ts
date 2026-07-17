import { describe, expect, test } from "bun:test";
import { buildDashboardSummary, type DashboardService } from "./dashboard";

const service = (values: Partial<DashboardService>): DashboardService => ({
  id: "service", name: "Service", type: "service", status: "unknown",
  endpoint: null, port: null, notes: null, last_health_checked_at: null, ...values,
});

describe("buildDashboardSummary", () => {
  test("prioritizes failed services before warnings", () => {
    const result = buildDashboardSummary({
      services: [
        service({ id: "failed", name: "Failed API", endpoint: "https://example.com", status: "failed", last_health_checked_at: "2026-07-14T12:00:00Z" }),
        service({ id: "unchecked", endpoint: "https://unchecked.example.com" }),
      ],
      overdueAutomations: 1, automationFreshness: "stale", healthDetails: null, hasHealthSnapshot: true,
    });
    expect(result.attention[0]).toMatchObject({ severity: "critical", title: "Failed API is unreachable" });
    expect(result.attention.map(item => item.id)).toContain("unchecked-services");
    expect(result.inventory).toMatchObject({ total: 2, failed: 1, unchecked: 1 });
  });

  test("separates development, published, and Space inventory", () => {
    const result = buildDashboardSummary({
      services: [
        service({ id: "dev", type: "zo-site", port: 5000 }),
        service({ id: "published", endpoint: "https://public.example.com", status: "healthy", last_health_checked_at: "2026-07-14T12:00:00Z" }),
        service({ id: "space", type: "space-page", endpoint: "https://example.zo.space/about" }),
      ],
      overdueAutomations: 0, automationFreshness: "fresh", healthDetails: {}, hasHealthSnapshot: true,
    });
    expect(result.inventory).toMatchObject({ development: 1, published: 2, spaceRoutes: 1 });
  });

  test("returns no attention items for a fully current healthy state", () => {
    const result = buildDashboardSummary({ services: [], overdueAutomations: 0, automationFreshness: "fresh", healthDetails: {}, hasHealthSnapshot: true });
    expect(result.attention).toEqual([]);
  });

  test("excludes private and non-HTTP inventory from unchecked attention", () => {
    const result = buildDashboardSummary({
      services: [
        service({ id: "private-space", type: "space-page", endpoint: "https://thomstech.zo.space/private", notes: "zo.space page route · private" }),
        service({ id: "parameterized-space", type: "space-page", endpoint: "https://thomstech.zo.space/case-files/:slug", notes: "zo.space HTML API route · public · parameterized" }),
        service({ id: "private-service", endpoint: "https://zoops-thomstech.zo.computer" }),
        service({ id: "local", port: 50165 }),
      ],
      overdueAutomations: 0, automationFreshness: "fresh", healthDetails: {}, hasHealthSnapshot: true,
    });
    expect(result.inventory.unchecked).toBe(0);
    expect(result.attention.map(item => item.id)).not.toContain("unchecked-services");
  });

  test("does not report cached overdue schedules when automation source is stale", () => {
    const result = buildDashboardSummary({ services: [], overdueAutomations: 13, automationFreshness: "stale", healthDetails: {}, hasHealthSnapshot: true });
    expect(result.attention.map(item => item.id)).not.toContain("overdue-automations");
    expect(result.attention.map(item => item.id)).not.toContain("automation-freshness");
    expect(result.attention).toEqual([]);
  });
});
