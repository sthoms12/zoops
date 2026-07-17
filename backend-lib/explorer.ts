import { realpathSync } from "fs";
import { relative } from "path";

const WORKSPACE_ROOT = realpathSync("/home/workspace");
const DATABASE_EXTENSION = /\.(db|sqlite|sqlite3)$/i;

export function resolveWorkspaceDatabasePath(input: unknown): string | null {
  if (typeof input !== "string" || !DATABASE_EXTENSION.test(input)) return null;
  try {
    const resolved = realpathSync(input);
    const fromWorkspace = relative(WORKSPACE_ROOT, resolved);
    if (!fromWorkspace || fromWorkspace === ".." || fromWorkspace.startsWith("../") || fromWorkspace.startsWith("..\\")) return null;
    return resolved;
  } catch {
    return null;
  }
}

export function collectRows<T>(rows: Iterable<T>, limit = 500): T[] {
  const result: T[] = [];
  const iterator = rows[Symbol.iterator]();
  while (result.length < limit) {
    const next = iterator.next();
    if (next.done) break;
    result.push(next.value);
  }
  return result;
}
