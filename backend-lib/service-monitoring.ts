import { db, generateId, now } from "./db";

export interface MonitorableService {
  id: string;
  type: string;
  endpoint: string | null;
  port: number | null;
  notes: string | null;
}

export function isPublicHttpService(service: MonitorableService): boolean {
  if (!service.endpoint || !/^https?:\/\//i.test(service.endpoint)) return false;
  if (service.type === "space-page" && service.notes?.includes(" · private")) return false;
  try {
    const url = new URL(service.endpoint);
    const hostname = url.hostname.toLowerCase();
    if (hostname.endsWith(".zo.computer")) return false;
    if (service.type === "space-page" && url.pathname.split("/").some(segment => segment.startsWith(":") || segment === "*")) return false;
  } catch {
    return false;
  }
  return true;
}

export async function checkService(service: any) {
  let status = "unknown";
  let note = "";
  let httpStatus: number | null = null;
  let error: string | null = null;
  const startedAt = performance.now();

  if (service.type === "space-page" && service.notes?.includes(" · private")) {
    note = "Private Space routes are not anonymously health-checkable";
  } else if (service.endpoint) {
    try {
      const res = await fetch(service.endpoint, { signal: AbortSignal.timeout(5000) });
      httpStatus = res.status;
      status = res.ok ? "healthy" : "warning";
      note = `HTTP ${res.status}`;
    } catch (cause: any) {
      status = "failed";
      note = cause.message;
      error = cause.message;
    }
  } else if (service.port) {
    try {
      const res = await fetch(`http://localhost:${service.port}`, { signal: AbortSignal.timeout(3000) });
      httpStatus = res.status;
      status = res.ok ? "healthy" : "warning";
      note = `localhost:${service.port} → HTTP ${res.status}`;
    } catch {
      status = "failed";
      note = `localhost:${service.port} unreachable`;
      error = note;
    }
  } else {
    note = "No endpoint or port configured";
  }

  const checkedAt = now();
  const responseMs = Math.max(0, Math.round(performance.now() - startedAt));
  const failures = status === "failed" ? Number(service.consecutive_failures || 0) + 1 : 0;
  db.transaction(() => {
    db.prepare(`UPDATE services SET status=?,last_checked_at=?,last_health_checked_at=?,response_ms=?,http_status=?,
      consecutive_failures=?,last_success_at=?,last_error=?,updated_at=? WHERE id=?`)
      .run(status, checkedAt, checkedAt, responseMs, httpStatus, failures,
        status === "healthy" ? checkedAt : service.last_success_at, error, checkedAt, service.id);
    db.prepare(`INSERT INTO service_check_history (id,service_id,status,response_ms,http_status,error,checked_at)
      VALUES (?,?,?,?,?,?,?)`).run(generateId(), service.id, status, responseMs, httpStatus, error, checkedAt);
    db.run("DELETE FROM service_check_history WHERE id NOT IN (SELECT id FROM service_check_history ORDER BY checked_at DESC LIMIT 2000)");
  })();
  return { id: service.id, status, note, response_ms: responseMs, http_status: httpStatus, consecutive_failures: failures, checked_at: checkedAt };
}

export async function checkPublicHttpServices() {
  const services = (db.prepare("SELECT * FROM services ORDER BY id").all() as any[]).filter(isPublicHttpService);
  const results = [];
  for (const service of services) results.push(await checkService(service));
  return results;
}
