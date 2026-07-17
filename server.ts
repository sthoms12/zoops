import { serveStatic } from "hono/bun";
import { Hono } from "hono";
import config from "./zosite.json";
import { db, initDb, generateId, now } from "./backend-lib/db";
import { runDiscovery, persistDiscovery, detectServicesFromLogs, syncZoSitesToServices, syncSpaceRoutesFromSnapshot, syncServicesFromLogs } from "./backend-lib/discovery";
import { getAppEventHealthSummary, runHealthCheck } from "./backend-lib/health";
import { seedIfEmpty } from "./backend-lib/seed";
import { aiSyncPermission, automationFreshness, classifyAutomationSchedule, syncAutomationsFromSnapshot, syncAutomationsFromZo } from "./backend-lib/automations";
import { readdirSync, existsSync } from "fs";
import { getRuntimePort, getSetting } from "./backend-lib/settings";
import { validateAutomationNotes, validateFrontendError, validateRegistryInput, validateServiceInput, validateSettingsInput } from "./backend-lib/validation";
import { buildDashboardSummary } from "./backend-lib/dashboard";
import { checkPublicHttpServices, checkService } from "./backend-lib/service-monitoring";
import { collectRows, resolveWorkspaceDatabasePath } from "./backend-lib/explorer";
import { boundedInteger } from "./backend-lib/request-utils";

type Mode = "development" | "production";
const mode: Mode = process.env.NODE_ENV === "production" ? "production" : "development";

const hasWorkflowsTable = () => {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workflows'").get() as { name?: string } | null;
  return !!row?.name;
};

let automationSyncState: {
  syncing: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  lastCount: number | null;
  lastRemoved: number | null;
  lastPartial: boolean;
  lastExistingCount: number | null;
} = {
  syncing: false,
  lastSyncAt: null,
  lastError: null,
  lastCount: null,
  lastRemoved: null,
  lastPartial: false,
  lastExistingCount: null,
};

function queueAutomationSync() {
  if (automationSyncState.syncing) return false;
  automationSyncState.syncing = true;
  automationSyncState.lastError = null;

  void syncAutomationsFromZo()
    .then((result) => {
      automationSyncState.lastSyncAt = now();
      automationSyncState.lastCount = result.count;
      automationSyncState.lastRemoved = result.removed;
      automationSyncState.lastPartial = result.partial;
      automationSyncState.lastExistingCount = result.existingCount;
      const partialNote = result.partial ? " partial response; kept existing cache rows" : "";
      console.log(`ZoOps: synced ${result.count} automations (${result.removed} removed)${partialNote}`);
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      automationSyncState.lastError = message;
      console.error("Automation sync error:", error);
    })
    .finally(() => {
      automationSyncState.syncing = false;
    });

  return true;
}

function upsertWorkflow(workflowId: string | null | undefined, workflowName: string | null | undefined) {
  if (!workflowId || !workflowName || !hasWorkflowsTable()) return;
  db.prepare(`
    INSERT INTO workflows (id, name, created_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,
      updated_at=excluded.updated_at
  `).run(workflowId, workflowName, now(), now());
}

// ── PROCESS STABILITY ────────────────────────────────────────────
// Log unexpected errors and stay alive rather than crashing the process.
function persistEvent(type: string, source: string, message: string, stack?: string) {
  try {
    db.prepare("INSERT INTO app_events (id,type,source,message,stack,timestamp) VALUES (?,?,?,?,?,datetime('now'))")
      .run(generateId(), type, source, message, stack ?? null);
  } catch { /* DB unavailable — don't throw recursively */ }
}

process.on("uncaughtException", (err) => {
  console.error("[ZoOps] uncaughtException:", err);
  persistEvent("uncaught_exception", "backend", err.message, err.stack);
});

process.on("unhandledRejection", (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  const stack = reason instanceof Error ? reason.stack : undefined;
  console.error("[ZoOps] unhandledRejection:", reason);
  persistEvent("unhandled_rejection", "backend", msg, stack);
});

// Initialize database
initDb();
seedIfEmpty();

// Defer startup scan so the server accepts requests immediately
setTimeout(async () => {
  try {
    const items = runDiscovery();
    persistDiscovery(items);
    console.log(`ZoOps: discovered ${items.length} local items`);
    const siteSync = syncZoSitesToServices();
    if (siteSync.added.length > 0) console.log(`ZoOps: auto-synced new Zo Sites: ${siteSync.added.join(", ")}`);
    if (siteSync.removed > 0) console.log(`ZoOps: removed ${siteSync.removed} stale Zo Site(s)`);
    const spaceSync = await syncSpaceRoutesFromSnapshot();
    if (spaceSync.added.length > 0) console.log(`ZoOps: synced space routes: ${spaceSync.added.join(", ")}`);
    if (spaceSync.removed > 0) console.log(`ZoOps: removed ${spaceSync.removed} stale space route(s)`);
    const logSync = syncServicesFromLogs();
    if (logSync.added.length > 0) console.log(`ZoOps: detected new services: ${logSync.added.join(", ")}`);
    if (logSync.removed > 0) console.log(`ZoOps: removed ${logSync.removed} stale log-based service(s)`);
  } catch (e) {
    console.error("Discovery scan error:", e);
  }
}, 0);

setTimeout(() => {
  try {
    const result = syncAutomationsFromSnapshot();
    automationSyncState.lastSyncAt = now();
    automationSyncState.lastCount = result.count;
    automationSyncState.lastRemoved = 0;
    automationSyncState.lastPartial = false;
    automationSyncState.lastExistingCount = result.count;
    console.log(`ZoOps: loaded ${result.count} automations from local snapshot`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    automationSyncState.lastError = message;
    console.error("Automation snapshot load error:", error);
  }
}, 0);

// Re-scan every 5 minutes so new/removed services and discovered items appear automatically.
setInterval(async () => {
  try {
    const items = runDiscovery();
    persistDiscovery(items);
    syncZoSitesToServices();
    await syncSpaceRoutesFromSnapshot();
    syncServicesFromLogs();
  } catch (e) {
    console.error("Background scan error:", e);
  }
}, 5 * 60 * 1000);

// Check eligible public HTTP surfaces before generating the composite snapshot.
setInterval(async () => {
  try {
    await checkPublicHttpServices();
    runHealthCheck();
  } catch (e) { console.error("Background health error:", e); }
}, 5 * 60 * 1000);

const app = new Hono();

app.onError((err, c) => {
  console.error(`[ZoOps] Unhandled route error ${c.req.method} ${c.req.path}:`, err);
  persistEvent("route_error", "backend", `${c.req.method} ${c.req.path}: ${err.message}`, err.stack);
  return c.json({ error: "Internal server error", path: c.req.path }, 500);
});

// ── DASHBOARD ─────────────────────────────────────────────────────
app.get("/api/dashboard", c => {
  const liveSites = (db.prepare("SELECT COUNT(*) as c FROM services WHERE type IN ('zo-site','zo-space','space-page') OR (type='service' AND endpoint IS NOT NULL)").get() as { c: number })?.c ?? 0;
  const latestHealth = db.prepare("SELECT * FROM health_snapshots ORDER BY timestamp DESC LIMIT 1").get() as any;
  const discoveredCount = (db.prepare("SELECT COUNT(*) as c FROM discovered_items").get() as { c: number })?.c ?? 0;
  const automationsCount = (db.prepare("SELECT COUNT(*) as c FROM zo_automations WHERE active=1").get() as { c: number })?.c ?? 0;
  const recentAutomations = (db.prepare("SELECT id, title, next_run, active, schedule_summary FROM zo_automations WHERE active=1 AND next_run IS NOT NULL ORDER BY next_run ASC").all() as any[])
    .map(a => ({ ...a, schedule_state: classifyAutomationSchedule({ active: Boolean(a.active), next_run: a.next_run }) }))
    .filter(a => a.schedule_state === "upcoming")
    .slice(0, 6);
  const automationSync = db.prepare("SELECT * FROM automation_sync_state WHERE id=1").get() as any;
  const automationFreshnessState = automationFreshness(automationSync?.source_updated_at ?? null);
  const services = db.prepare("SELECT id,name,type,status,endpoint,port,notes,last_health_checked_at FROM services ORDER BY name").all() as any[];
  const overdueAutomations = (db.prepare("SELECT active,next_run FROM zo_automations WHERE active=1").all() as any[])
    .filter(automation => classifyAutomationSchedule({ active: Boolean(automation.active), next_run: automation.next_run }) === "overdue").length;
  const lastScanAt = (db.prepare("SELECT last_seen_at FROM discovered_items ORDER BY last_seen_at DESC LIMIT 1").get() as any)?.last_seen_at ?? null;
  const discoveryStale = !lastScanAt || Date.now() - new Date(lastScanAt).getTime() > 15 * 60 * 1000;
  const { recentErrors, criticalErrors } = getAppEventHealthSummary();
  const storedHealthDetails = latestHealth ? JSON.parse(latestHealth.details || "{}") : {};
  const { automations: _cachedAutomationComponent, ...storedComponents } = storedHealthDetails.components ?? {};
  const currentHealthDetails = {
    ...storedHealthDetails,
    recentErrors,
    components: {
      ...storedComponents,
      discovery: discoveryStale ? "warning" : "healthy",
      application: criticalErrors > 0 ? "failed" : recentErrors > 0 ? "warning" : "healthy",
    },
  };
  const dashboardSummary = buildDashboardSummary({ services, overdueAutomations, automationFreshness: automationFreshnessState, healthDetails: currentHealthDetails, hasHealthSnapshot: Boolean(latestHealth) });
  const currentComponents = {
    host: storedHealthDetails.components?.host ?? latestHealth?.overall_status ?? "unknown",
    services: dashboardSummary.inventory.failed > 0 ? "failed" : dashboardSummary.inventory.unchecked > 0 ? "warning" : "healthy",
    discovery: discoveryStale ? "warning" : "healthy",
    application: criticalErrors > 0 ? "failed" : recentErrors > 0 ? "warning" : "healthy",
  };
  const overallStatus = dashboardSummary.attention.some(item => item.severity === "critical") ? "failed" : dashboardSummary.attention.length > 0 ? "warning" : "healthy";

  return c.json({
    stats: {
      automationsCount,
      liveSites,
      discoveredCount,
    },
    healthWarnings: latestHealth ? (JSON.parse(latestHealth.details || "{}").warnings ?? []) : [],
    attention: dashboardSummary.attention,
    inventory: dashboardSummary.inventory,
    automationStats: { active: automationsCount, overdue: automationFreshnessState === "fresh" ? overdueAutomations : 0, cachedOverdue: overdueAutomations, upcoming: recentAutomations.length },
    components: currentComponents,
    overallStatus,
    recentAutomations: automationFreshnessState === "fresh" ? recentAutomations : [],
    automationSync: automationSync ? {
      ...automationSync,
      freshness: automationFreshnessState,
    } : null,
    latestHealth,
    lastScanAt,
  });
});

// ── DISCOVERY ────────────────────────────────────────────────────
app.get("/api/discovery", c => {
  const items = db.prepare("SELECT * FROM discovered_items ORDER BY type, name").all();
  return c.json(items.map((i: any) => ({ ...i, metadata: JSON.parse(i.metadata || "{}") })));
});

app.post("/api/discovery/scan", async c => {
  try {
    const previous = db.prepare("SELECT type, name, path FROM discovered_items").all() as any[];
    const prevPaths = new Set(previous.map((i: any) => i.path));
    const items = runDiscovery();
    const newPaths = new Set(items.map(i => i.path));
    const added = items.filter(i => !prevPaths.has(i.path)).map(i => ({ type: i.type, name: i.name, path: i.path }));
    const removed = previous.filter((i: any) => !newPaths.has(i.path)).map((i: any) => ({ type: i.type, name: i.name, path: i.path }));
    persistDiscovery(items);
    if (previous.length > 0) {
      db.prepare(`INSERT INTO scan_deltas (id,scan_at,total_count,added_count,removed_count,items_added,items_removed)
        VALUES (?,datetime('now'),?,?,?,?,?)`)
        .run(generateId(), items.length, added.length, removed.length,
          JSON.stringify(added.slice(0, 50)), JSON.stringify(removed.slice(0, 50)));
    }
    let automationsLoaded = 0;
    try {
      automationsLoaded = syncAutomationsFromSnapshot().count;
    } catch (automationError) {
      const message = automationError instanceof Error ? automationError.message : String(automationError);
      automationSyncState.lastError = message;
    }

    return c.json({
      count: items.length,
      added: added.length,
      removed: removed.length,
      items: items.slice(0, 5),
      automationsLoaded,
    });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// ── SITES SYNC ───────────────────────────────────────────────────
app.post("/api/sites/sync", async c => {
  try {
    const result = syncZoSitesToServices();
    const spaceResult = await syncSpaceRoutesFromSnapshot();
    const logResult = syncServicesFromLogs();
    return c.json({
      ok: true,
      added: [...result.added, ...spaceResult.added, ...logResult.added],
      removed: (result.removed ?? 0) + (spaceResult.removed ?? 0) + logResult.removed,
      total: result.total + spaceResult.total,
      space: {
        source: spaceResult.source,
        sourceUpdatedAt: spaceResult.sourceUpdatedAt,
        error: spaceResult.error ?? null,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// ── SERVICES ─────────────────────────────────────────────────────
app.get("/api/services", c => c.json(db.prepare("SELECT * FROM services ORDER BY name").all()));

app.get("/api/services/:id/history", c => {
  const service = db.prepare("SELECT id FROM services WHERE id=?").get(c.req.param("id"));
  if (!service) return c.json({ error: "Not found" }, 404);
  const limit = Math.min(Math.max(parseInt(c.req.query("limit") ?? "20") || 20, 1), 100);
  return c.json(db.prepare("SELECT * FROM service_check_history WHERE service_id=? ORDER BY checked_at DESC LIMIT ?").all(c.req.param("id"), limit));
});

app.post("/api/services", async c => {
  const body = await c.req.json().catch(() => null);
  const validation = validateServiceInput(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  const value = validation.value;
  const svc = { id: generateId(), ...body, created_at: now(), updated_at: now(), last_checked_at: now() };
  db.prepare(`INSERT INTO services (id,name,path,type,status,endpoint,port,last_checked_at,notes,is_auto_detected,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(svc.id, value.name, value.path, value.type,
    value.status, value.endpoint, value.port, svc.last_checked_at, value.notes, 0, svc.created_at, svc.updated_at);
  return c.json({ id: svc.id, ...value, created_at: svc.created_at, updated_at: svc.updated_at }, 201);
});

app.put("/api/services/:id", async c => {
  const id = c.req.param("id");
  const existing = db.prepare("SELECT is_auto_detected FROM services WHERE id=?").get(id) as any;
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.is_auto_detected) return c.json({ error: "auto_detected_read_only" }, 409);
  const body = await c.req.json().catch(() => null);
  const validation = validateServiceInput(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  const value = validation.value;
  db.prepare(`UPDATE services SET name=?,path=?,type=?,status=?,endpoint=?,port=?,notes=?,updated_at=? WHERE id=?`)
    .run(value.name, value.path, value.type, value.status, value.endpoint, value.port, value.notes, now(), id);
  return c.json({ id, ...value });
});

app.delete("/api/services/:id", c => {
  const service = db.prepare("SELECT is_auto_detected FROM services WHERE id=?").get(c.req.param("id")) as any;
  if (!service) return c.json({ error: "Not found" }, 404);
  if (service.is_auto_detected) return c.json({ error: "auto_detected_read_only" }, 409);
  db.prepare("DELETE FROM services WHERE id=?").run(c.req.param("id"));
  return c.json({ ok: true });
});

app.post("/api/services/:id/check", async c => {
  const id = c.req.param("id");
  const svc = db.prepare("SELECT * FROM services WHERE id=?").get(id) as any;
  if (!svc) return c.json({ error: "Not found" }, 404);

  return c.json(await checkService(svc));
});

app.post("/api/services/:id/restart", async c => {
  const id = c.req.param("id");
  const svc = db.prepare("SELECT * FROM services WHERE id=?").get(id) as any;
  if (!svc) return c.json({ error: "Not found" }, 404);
  return c.json({
    error: "service_control_unavailable",
    message: "ZoOps will not terminate processes by port. Manage this service through Zo Hosting.",
  }, 501);
});

// ── AUTOMATIONS (Zo Agents) ─────────────────────────────────────
app.get("/api/automations", c => {
  const automations = db.prepare("SELECT * FROM zo_automations ORDER BY next_run ASC").all() as any[];
  return c.json(automations.map(a => ({
    ...a,
    schedule_state: classifyAutomationSchedule({ active: Boolean(a.active), next_run: a.next_run }),
  })));
});

app.get("/api/automations/meta", c => {
  const state = db.prepare("SELECT * FROM automation_sync_state WHERE id=1").get() as any;
  if (!state) return c.json({ source: null, freshness: "unknown", record_count: 0 });
  return c.json({ ...state, freshness: automationFreshness(state.source_updated_at) });
});

app.get("/api/automations/status", c => {
  const count = (db.prepare("SELECT COUNT(*) as c FROM zo_automations").get() as { c: number } | null)?.c ?? 0;
  return c.json({ ...automationSyncState, count, aiCallsEnabled: getSetting("aiCallsEnabled", "false") === "true" });
});

app.post("/api/automations/refresh", async c => {
  try {
    const result = syncAutomationsFromSnapshot();
    automationSyncState.lastSyncAt = now();
    automationSyncState.lastError = null;
    automationSyncState.lastCount = result.count;
    automationSyncState.lastRemoved = 0;
    automationSyncState.lastPartial = false;
    automationSyncState.lastExistingCount = result.count;
    return c.json({ ok: true, started: false, completed: true, ...result });
  } catch (e: any) {
    automationSyncState.lastError = e.message;
    return c.json({ error: e.message }, 500);
  }
});

app.post("/api/automations/deep-refresh", async c => {
  const body = await c.req.json().catch(() => null) as { confirm_usage?: unknown } | null;
  const permission = aiSyncPermission(getSetting("aiCallsEnabled", "false") === "true", body?.confirm_usage === true);
  if (permission === "disabled") {
    return c.json({ error: "ai_calls_disabled", message: "Enable AI calls in Settings before starting an AI sync." }, 403);
  }
  if (permission === "confirmation_required") {
    return c.json({ error: "confirmation_required", message: "Confirm that this sync may consume AI usage." }, 400);
  }
  return c.json({ ok: true, started: queueAutomationSync() });
});

// Calendar: future scheduled automations
app.get("/api/automations/calendar", c => {
  const automations = db.prepare("SELECT * FROM zo_automations ORDER BY title ASC").all() as any[];
  const source = db.prepare("SELECT source,source_updated_at,record_count FROM automation_sync_state WHERE id=1").get() as any;
  return c.json({
    automations,
    source: source ? { ...source, freshness: automationFreshness(source.source_updated_at) } : null,
  });
});

app.get("/api/automations/:id", c => {
  const a = db.prepare("SELECT * FROM zo_automations WHERE id=?").get(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  return c.json(a);
});

app.get("/api/automations/:id/history", c => {
  const automation = db.prepare("SELECT * FROM zo_automations WHERE id=?").get(c.req.param("id")) as any;
  if (!automation) return c.json({ error: "Not found" }, 404);
  return c.json({ automation });
});

// Update user_notes for an automation
app.patch("/api/automations/:id", async c => {
  const id = c.req.param("id");
  const existing = db.prepare("SELECT id FROM zo_automations WHERE id=?").get(id);
  if (!existing) return c.json({ error: "Not found" }, 404);
  const body = await c.req.json().catch(() => null);
  const validation = validateAutomationNotes(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  db.prepare("UPDATE zo_automations SET user_notes=? WHERE id=?").run(validation.value, id);
  const updated = db.prepare("SELECT * FROM zo_automations WHERE id=?").get(id);
  return c.json(updated);
});

app.post("/api/automations/:id/run", async c => {
  const automation = db.prepare("SELECT title FROM zo_automations WHERE id=?").get(c.req.param("id")) as any;
  if (!automation) return c.json({ error: "Not found" }, 404);
  return c.json({
    error: "no_trigger_api",
    title: automation.title,
    zo_url: `${process.env.ZO_BASE_URL || "https://your-handle.zo.computer"}/?t=automations`,
  }, 501);
});


// ── SKILLS & PERSONAS ────────────────────────────────────────────
app.get("/api/skills-personas", c => c.json(db.prepare("SELECT * FROM skills_personas ORDER BY type, name").all()));

app.post("/api/skills-personas", async c => {
  const body = await c.req.json().catch(() => null);
  const validation = validateRegistryInput(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  const value = validation.value;
  const id = generateId();
  db.prepare(`INSERT INTO skills_personas (id,type,name,path,purpose,notes,related_workflow,last_reviewed_at,is_auto_detected,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,0,?,?)`).run(
    id, value.type, value.name, value.path, value.purpose,
    value.notes, value.related_workflow, value.last_reviewed_at, now(), now());
  return c.json({ id, ...value }, 201);
});

app.put("/api/skills-personas/:id", async c => {
  const id = c.req.param("id");
  const existing = db.prepare("SELECT is_auto_detected FROM skills_personas WHERE id=?").get(id) as any;
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.is_auto_detected) return c.json({ error: "auto_detected_read_only" }, 409);
  const body = await c.req.json().catch(() => null);
  const validation = validateRegistryInput(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  const value = validation.value;
  db.prepare(`UPDATE skills_personas SET type=?,name=?,path=?,purpose=?,notes=?,related_workflow=?,last_reviewed_at=?,updated_at=? WHERE id=?`)
    .run(value.type, value.name, value.path, value.purpose, value.notes,
      value.related_workflow, value.last_reviewed_at, now(), id);
  return c.json({ id, ...value });
});

app.delete("/api/skills-personas/:id", c => {
  const existing = db.prepare("SELECT is_auto_detected FROM skills_personas WHERE id=?").get(c.req.param("id")) as any;
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.is_auto_detected) return c.json({ error: "auto_detected_read_only" }, 409);
  db.prepare("DELETE FROM skills_personas WHERE id=?").run(c.req.param("id"));
  return c.json({ ok: true });
});

// ── AUTOMATIONS ──────────────────────────────────────────────────
// (AI sync removed — automations are read from local SQLite cache only)

// ── HEALTH ───────────────────────────────────────────────────────
app.get("/api/health", c => {
  try {
    const snapshot = runHealthCheck();
    return c.json(snapshot);
  } catch (e: any) {
    return c.json({ error: e.message, overall_status: "failed" }, 500);
  }
});

app.get("/api/health/history", c => {
  const history = db.prepare("SELECT * FROM health_snapshots ORDER BY timestamp DESC LIMIT 30").all() as any[];
  return c.json(history.map(h => ({ ...h, details: JSON.parse(h.details || "{}") })));
});

// ── SETTINGS ─────────────────────────────────────────────────────
app.get("/api/settings", c => {
  const rows = db.prepare("SELECT key,value FROM settings").all() as any[];
  const settings: Record<string, string> = {};
  for (const r of rows) {
    if (r.key !== "externalReportingToken") settings[r.key] = r.value;
  }
  return c.json(settings);
});

app.put("/api/settings", async c => {
  const body = await c.req.json().catch(() => null);
  const validation = validateSettingsInput(body);
  if (!validation.ok) return c.json({ error: "validation_failed", fields: validation.fields }, 400);
  const upsert = db.prepare("INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES (?,?,?)");
  for (const [k, v] of Object.entries(validation.value)) {
    upsert.run(k, String(v), now());
  }
  return c.json({ ok: true });
});

// ── APP EVENTS ───────────────────────────────────────────────────
app.post("/api/errors", async c => {
  try {
    const validation = validateFrontendError(await c.req.json());
    if (validation.ok) {
      persistEvent(validation.value.type, "frontend", validation.value.message, validation.value.stack ?? undefined);
    }
    return c.json({ ok: true });
  } catch {
    return c.json({ ok: true }); // Never 500 the error reporter
  }
});

app.get("/api/events", c => {
  const limit = boundedInteger(c.req.query("limit"), 100, 1, 500);
  const type = c.req.query("type");
  let query = "SELECT * FROM app_events WHERE 1=1";
  const params: any[] = [];
  if (type) { query += " AND type=?"; params.push(type); }
  query += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);
  const events = db.prepare(query).all(...params);
  return c.json(events);
});

// ── CHANGELOG (scan deltas) ──────────────────────────────────────
app.get("/api/changelog", c => {
  const rows = db.prepare("SELECT * FROM scan_deltas ORDER BY scan_at DESC LIMIT 50").all() as any[];
  return c.json(rows.map(r => ({
    ...r,
    items_added: JSON.parse(r.items_added || "[]"),
    items_removed: JSON.parse(r.items_removed || "[]"),
  })));
});

// ── LOGS ──────────────────────────────────────────────────────────
app.get("/api/logs/list", c => {
  try {
    const files = readdirSync("/dev/shm")
      .filter(f => f.endsWith(".log"))
      .sort()
      .map(f => ({ name: f.replace(".log", ""), file: f }));
    return c.json(files);
  } catch {
    return c.json([]);
  }
});

app.get("/api/logs/:name", async c => {
  const raw = c.req.param("name");
  const safeName = raw.replace(/[^a-zA-Z0-9._-]/g, "");
  const lines = boundedInteger(c.req.query("lines"), 300, 1, 1000);
  const path = `/dev/shm/${safeName}.log`;
  if (!existsSync(path)) return c.json({ lines: [], error: "Log file not found" });
  try {
    const content = await Bun.file(path).text();
    const all = content.split("\n").filter(Boolean);
    const tail = all.slice(-lines);
    return c.json({ lines: tail, total: all.length });
  } catch (e: any) {
    return c.json({ lines: [], error: e.message });
  }
});

// ── EXPLORER (SQLite) ─────────────────────────────────────────────
app.get("/api/explorer/databases", c => {
  const dbs = db.prepare(
    "SELECT name, path, description, metadata FROM discovered_items WHERE type='database' ORDER BY name"
  ).all() as any[];
  return c.json(dbs.map(d => ({ ...d, metadata: JSON.parse(d.metadata || "{}") })));
});

app.post("/api/explorer/tables", async c => {
  const body = await c.req.json().catch(() => null) as { dbPath?: unknown } | null;
  const dbPath = resolveWorkspaceDatabasePath(body?.dbPath);
  if (!dbPath) {
    return c.json({ error: "Invalid database path" }, 400);
  }
  try {
    const { Database } = await import("bun:sqlite");
    const target = new Database(dbPath, { readonly: true });
    const tables = (target.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as any[]).map(t => t.name);
    target.close();
    return c.json({ tables });
  } catch (e: any) {
    return c.json({ error: e.message }, 400);
  }
});

app.post("/api/explorer/query", async c => {
  const body = await c.req.json().catch(() => null) as { dbPath?: unknown; query?: unknown } | null;
  const dbPath = resolveWorkspaceDatabasePath(body?.dbPath);
  const sql = typeof body?.query === "string" ? body.query : "";
  if (!dbPath) {
    return c.json({ error: "Invalid database path" }, 400);
  }
  const trimmed = (sql || "").trim().toUpperCase();
  if (!trimmed.startsWith("SELECT") && !trimmed.startsWith("PRAGMA")) {
    return c.json({ error: "Only SELECT and PRAGMA queries are allowed" }, 400);
  }
  try {
    const { Database } = await import("bun:sqlite");
    const target = new Database(dbPath, { readonly: true });
    const rows = collectRows(target.prepare(sql).iterate() as Iterable<any>, 500);
    target.close();
    return c.json({ rows, count: rows.length });
  } catch (e: any) {
    return c.json({ error: e.message }, 400);
  }
});

// ── VITE / STATIC ─────────────────────────────────────────────────
async function startServer() {
  const port = getRuntimePort();

  if (mode === "development") {
    // Start Vite's own dev server on port+1, then proxy all non-API traffic to it
    const vitePort = port + 1;
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { port: vitePort, strictPort: true, hmr: false, ws: false },
      appType: "spa",
    });
    await vite.listen();
    console.log(`ZoOps Vite dev server on http://localhost:${vitePort}`);

    app.use("*", async (c, next) => {
      if (c.req.path.startsWith("/api/")) return next();
      // Proxy everything else to Vite
      const viteUrl = `http://localhost:${vitePort}${c.req.raw.url.replace(/^https?:\/\/[^/]+/, "")}`;
      try {
        const headers = new Headers(c.req.raw.headers);
        headers.delete("host");
        const res = await fetch(viteUrl, {
          method: c.req.method,
          headers,
          body: c.req.method !== "GET" && c.req.method !== "HEAD" ? c.req.raw.body : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        });
        return new Response(res.body, {
          status: res.status,
          headers: res.headers,
        });
      } catch (e: any) {
        console.error("Vite proxy error:", e.message);
        return c.text("Dev server error", 502);
      }
    });
  } else {
    app.use("*", serveStatic({ root: "./dist" }));
    app.get("*", async c => {
      const file = Bun.file("./dist/index.html");
      return new Response(file, { headers: { "content-type": "text/html" } });
    });
  }

  Bun.serve({ fetch: app.fetch, port });
  console.log(`ZoOps running on http://localhost:${port} [${mode}]`);
}

startServer();
