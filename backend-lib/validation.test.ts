import { describe, expect, test } from "bun:test";
import { validateAutomationNotes, validateFrontendError, validateRegistryInput, validateServiceInput, validateSettingsInput } from "./validation";

describe("service validation", () => {
  test("accepts a valid monitored service", () => {
    const result = validateServiceInput({ name: "API", type: "service", status: "unknown", endpoint: "https://example.com", port: 443 });
    expect(result.ok).toBe(true);
  });

  test("rejects invalid ports, protocols, and paths", () => {
    const result = validateServiceInput({ name: "API", type: "service", endpoint: "file:///etc/passwd", port: 70000, path: "/etc" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.fields).sort()).toEqual(["endpoint", "path", "port"]);
  });
});

describe("registry validation", () => {
  test("rejects unsupported types and out-of-scope paths", () => {
    const result = validateRegistryInput({ type: "agent", name: "Test", path: "/tmp/test" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fields).toMatchObject({ type: expect.any(String), path: expect.any(String) });
  });
});

describe("settings validation", () => {
  test("rejects unknown keys and invalid thresholds", () => {
    const result = validateSettingsInput({ unknown: "x", diskWarningPercent: "100" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fields).toEqual({ unknown: "Unknown setting", diskWarningPercent: "Must be between 1 and 99" });
  });

  test("restricts discovery roots", () => {
    const result = validateSettingsInput({ scanPaths: "/home/workspace,/etc" });
    expect(result.ok).toBe(false);
  });
});

describe("automation note validation", () => {
  test("normalizes blank notes and rejects oversized notes", () => {
    expect(validateAutomationNotes({ user_notes: "  " })).toEqual({ ok: true, value: null });
    expect(validateAutomationNotes({ user_notes: "x".repeat(4001) }).ok).toBe(false);
  });
});

describe("frontend error validation", () => {
  test("accepts a bounded error payload", () => {
    expect(validateFrontendError({ type: "render_error", message: "Failed", stack: "trace" }).ok).toBe(true);
  });

  test("rejects oversized event fields", () => {
    const result = validateFrontendError({ type: "x".repeat(101), message: "x".repeat(4001), stack: "x".repeat(20001) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.fields)).toEqual(["type", "message", "stack"]);
  });
});
