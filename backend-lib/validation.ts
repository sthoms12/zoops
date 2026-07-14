export type ValidationResult<T> = { ok: true; value: T } | { ok: false; fields: Record<string, string> };

const SERVICE_TYPES = new Set(["zo-site", "zo-space", "space-page", "service", "database", "script", "tunnel", "mcp-server", "platform", "unknown"]);
const SERVICE_STATUSES = new Set(["healthy", "warning", "failed", "detected", "unknown"]);
const SETTINGS = new Set([
  "appName", "defaultPersona", "defaultModel", "staleThresholdDays", "aiCallsEnabled",
  "diskWarningPercent", "memWarningPercent", "scanPaths", "spaceBaseUrl",
  "externalReportingEnabled", "externalReportingEndpoint", "externalReportingToken",
]);

function objectValue(input: unknown): Record<string, unknown> | null {
  return input !== null && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
}

function stringValue(input: unknown, max: number, required = false): string | null {
  if (input === null || input === undefined || input === "") return required ? null : "";
  if (typeof input !== "string") return null;
  const value = input.trim();
  if ((required && !value) || value.length > max) return null;
  return value;
}

function httpUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch { return false; }
}

function workspacePath(input: string): boolean {
  return input === "/home/workspace" || input.startsWith("/home/workspace/") || input === "/dev/shm" || input.startsWith("/dev/shm/");
}

export interface ServiceInput {
  name: string;
  path: string | null;
  type: string;
  status: string;
  endpoint: string | null;
  port: number | null;
  notes: string | null;
}

export function validateServiceInput(input: unknown): ValidationResult<ServiceInput> {
  const body = objectValue(input);
  if (!body) return { ok: false, fields: { body: "Expected a JSON object" } };
  const fields: Record<string, string> = {};
  const name = stringValue(body.name, 120, true);
  const path = stringValue(body.path, 1000);
  const type = stringValue(body.type ?? "unknown", 40, true);
  const status = stringValue(body.status ?? "unknown", 40, true);
  const endpoint = stringValue(body.endpoint, 2000);
  const notes = stringValue(body.notes, 4000);
  const port = body.port === null || body.port === undefined || body.port === "" ? null : Number(body.port);
  if (!name) fields.name = "Name is required and must be 120 characters or fewer";
  if (path === null || (path && !workspacePath(path))) fields.path = "Path must be under /home/workspace or /dev/shm";
  if (!type || !SERVICE_TYPES.has(type)) fields.type = "Unsupported service type";
  if (!status || !SERVICE_STATUSES.has(status)) fields.status = "Unsupported service status";
  if (endpoint === null || (endpoint && !httpUrl(endpoint))) fields.endpoint = "Endpoint must be an HTTP or HTTPS URL";
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) fields.port = "Port must be an integer from 1 to 65535";
  if (notes === null) fields.notes = "Notes must be 4,000 characters or fewer";
  return Object.keys(fields).length > 0 ? { ok: false, fields } : {
    ok: true,
    value: { name: name!, path: path || null, type: type!, status: status!, endpoint: endpoint || null, port, notes: notes || null },
  };
}

export interface RegistryInput {
  type: "skill" | "persona";
  name: string;
  path: string | null;
  purpose: string | null;
  notes: string | null;
  related_workflow: string | null;
  last_reviewed_at: string | null;
}

export function validateRegistryInput(input: unknown): ValidationResult<RegistryInput> {
  const body = objectValue(input);
  if (!body) return { ok: false, fields: { body: "Expected a JSON object" } };
  const fields: Record<string, string> = {};
  const type = stringValue(body.type, 20, true);
  const name = stringValue(body.name, 120, true);
  const path = stringValue(body.path, 1000);
  const purpose = stringValue(body.purpose, 4000);
  const notes = stringValue(body.notes, 4000);
  const related = stringValue(body.related_workflow, 200);
  const reviewed = stringValue(body.last_reviewed_at, 100);
  if (type !== "skill" && type !== "persona") fields.type = "Type must be skill or persona";
  if (!name) fields.name = "Name is required and must be 120 characters or fewer";
  if (path === null || (path && !workspacePath(path))) fields.path = "Path must be under /home/workspace or /dev/shm";
  if (purpose === null) fields.purpose = "Purpose must be 4,000 characters or fewer";
  if (notes === null) fields.notes = "Notes must be 4,000 characters or fewer";
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: {
    type: type as "skill" | "persona", name: name!, path: path || null, purpose: purpose || null,
    notes: notes || null, related_workflow: related || null, last_reviewed_at: reviewed || null,
  } };
}

export function validateSettingsInput(input: unknown): ValidationResult<Record<string, string>> {
  const body = objectValue(input);
  if (!body) return { ok: false, fields: { body: "Expected a JSON object" } };
  const fields: Record<string, string> = {};
  const output: Record<string, string> = {};
  for (const [key, raw] of Object.entries(body)) {
    if (!SETTINGS.has(key)) { fields[key] = "Unknown setting"; continue; }
    if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") { fields[key] = "Expected a scalar value"; continue; }
    const value = String(raw).trim();
    if (value.length > 4096) { fields[key] = "Value is too long"; continue; }
    if (["diskWarningPercent", "memWarningPercent"].includes(key) && (!Number.isFinite(Number(value)) || Number(value) < 1 || Number(value) > 99)) fields[key] = "Must be between 1 and 99";
    if (key === "staleThresholdDays" && (!Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 365)) fields[key] = "Must be an integer from 1 to 365";
    if (["aiCallsEnabled", "externalReportingEnabled"].includes(key) && value !== "true" && value !== "false") fields[key] = "Must be true or false";
    if (key === "scanPaths" && (!value || value.split(",").some(part => !workspacePath(part.trim())))) fields[key] = "Every scan path must be under /home/workspace or /dev/shm";
    if (["spaceBaseUrl", "externalReportingEndpoint"].includes(key) && value && !httpUrl(value)) fields[key] = "Must be an HTTP or HTTPS URL";
    output[key] = value;
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: output };
}

export function validateAutomationNotes(input: unknown): ValidationResult<string | null> {
  const body = objectValue(input);
  if (!body) return { ok: false, fields: { body: "Expected a JSON object" } };
  if (body.user_notes !== null && body.user_notes !== undefined && typeof body.user_notes !== "string") return { ok: false, fields: { user_notes: "Expected text" } };
  const notes = typeof body.user_notes === "string" ? body.user_notes.trim() : "";
  if (notes.length > 4000) return { ok: false, fields: { user_notes: "Notes must be 4,000 characters or fewer" } };
  return { ok: true, value: notes || null };
}

export interface FrontendErrorInput {
  type: string;
  message: string;
  stack: string | null;
}

export function validateFrontendError(input: unknown): ValidationResult<FrontendErrorInput> {
  const body = objectValue(input);
  if (!body) return { ok: false, fields: { body: "Expected a JSON object" } };
  const fields: Record<string, string> = {};
  const type = stringValue(body.type ?? "frontend_error", 100, true);
  const message = stringValue(body.message ?? "unknown", 4000, true);
  const stack = stringValue(body.stack, 20000);
  if (!type) fields.type = "Type is required and must be 100 characters or fewer";
  if (!message) fields.message = "Message is required and must be 4,000 characters or fewer";
  if (stack === null) fields.stack = "Stack must be 20,000 characters or fewer";
  return Object.keys(fields).length > 0 ? { ok: false, fields } : {
    ok: true,
    value: { type: type!, message: message!, stack: stack || null },
  };
}
