import { describe, expect, test } from "bun:test";
import { affectsOperationalHealth, deriveCompositeHealth, type CompositeHealthInput } from "./health";

const healthy: CompositeHealthInput = {
  hostFailed: false, hostWarning: false, failedServices: 0, warningServices: 0,
  uncheckedServices: 0, staleServices: 0, automationFreshness: "fresh",
  discoveryStale: false, recentErrors: 0, criticalErrors: 0, staleWorkflows: 0,
};

describe("deriveCompositeHealth", () => {
  test("returns healthy only when every component is clear", () => {
    expect(deriveCompositeHealth(healthy)).toEqual({ status: "healthy", warnings: [] });
  });

  test("failed monitored services make overall health failed", () => {
    const result = deriveCompositeHealth({ ...healthy, failedServices: 1 });
    expect(result.status).toBe("failed");
    expect(result.warnings).toContain("1 monitored service is unreachable");
  });

  test("stale operational data makes overall health warning", () => {
    const result = deriveCompositeHealth({ ...healthy, automationFreshness: "stale", discoveryStale: true });
    expect(result.status).toBe("warning");
    expect(result.warnings).toEqual(["Automation data is stale", "Workspace discovery data is stale"]);
  });

  test("critical application errors make overall health failed", () => {
    expect(deriveCompositeHealth({ ...healthy, recentErrors: 1, criticalErrors: 1 }).status).toBe("failed");
  });
});

describe("affectsOperationalHealth", () => {
  test("ignores the known Vite development port collision", () => {
    expect(affectsOperationalHealth({ type: "unhandled_rejection", message: "Port 50166 is already in use" })).toBe(false);
  });

  test("keeps production port failures and runtime errors operational", () => {
    expect(affectsOperationalHealth({ type: "uncaught_exception", message: "Failed to start server. Is port 56874 in use?" })).toBe(true);
    expect(affectsOperationalHealth({ type: "route_error", message: "GET /api/dashboard: database unavailable" })).toBe(true);
  });
});
