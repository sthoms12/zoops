import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { aiSyncPermission, automationFreshness, classifyAutomationSchedule, replaceAutomationRows } from "./automations";

const reference = new Date("2026-07-14T16:00:00.000Z");

describe("classifyAutomationSchedule", () => {
  test("classifies future active runs as upcoming", () => {
    expect(classifyAutomationSchedule({ active: true, next_run: "2026-07-14T17:00:00.000Z" }, reference)).toBe("upcoming");
  });

  test("classifies past active runs as overdue", () => {
    expect(classifyAutomationSchedule({ active: true, next_run: "2026-07-14T15:00:00.000Z" }, reference)).toBe("overdue");
  });

  test("classifies inactive runs before considering their date", () => {
    expect(classifyAutomationSchedule({ active: false, next_run: "2026-07-14T17:00:00.000Z" }, reference)).toBe("inactive");
  });

  test("classifies missing and invalid dates as unknown", () => {
    expect(classifyAutomationSchedule({ active: true, next_run: null }, reference)).toBe("unknown");
    expect(classifyAutomationSchedule({ active: true, next_run: "not-a-date" }, reference)).toBe("unknown");
  });
});

describe("automationFreshness", () => {
  test("uses source age rather than import time", () => {
    expect(automationFreshness("2026-07-14T04:00:00.000Z", reference)).toBe("fresh");
    expect(automationFreshness("2026-07-13T15:59:59.000Z", reference)).toBe("stale");
  });

  test("returns unknown for missing or invalid source timestamps", () => {
    expect(automationFreshness(null, reference)).toBe("unknown");
    expect(automationFreshness("invalid", reference)).toBe("unknown");
  });
});

describe("aiSyncPermission", () => {
  test("requires both the setting and per-run confirmation", () => {
    expect(aiSyncPermission(false, false)).toBe("disabled");
    expect(aiSyncPermission(false, true)).toBe("disabled");
    expect(aiSyncPermission(true, false)).toBe("confirmation_required");
    expect(aiSyncPermission(true, true)).toBe("allowed");
  });
});

describe("replaceAutomationRows", () => {
  test("removes obsolete rows and preserves notes on retained rows", () => {
    const database = new Database(":memory:");
    database.run(`CREATE TABLE zo_automations (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT, delivery_method TEXT,
      schedule_summary TEXT, next_run TEXT, active INTEGER, instruction_summary TEXT,
      user_notes TEXT, created_at TEXT
    )`);
    database.run("INSERT INTO zo_automations (id,title,user_notes) VALUES ('keep','Old title','Keep this note'),('remove','Obsolete',NULL)");

    const removed = replaceAutomationRows(database, [{
      id: "keep", title: "Current title", category: "General", delivery_method: null,
      schedule_summary: "Daily", next_run: "2026-07-15T12:00:00.000Z",
      active: true, instruction_summary: null,
    }]);

    expect(removed).toBe(1);
    expect(database.prepare("SELECT id,title,user_notes FROM zo_automations").all()).toEqual([
      { id: "keep", title: "Current title", user_notes: "Keep this note" },
    ]);
    database.close();
  });
});
