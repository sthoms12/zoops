import { describe, expect, test } from "bun:test";
import { collectRows, resolveWorkspaceDatabasePath } from "./explorer";

describe("SQLite Explorer safeguards", () => {
  test("accepts an existing workspace database", () => {
    expect(resolveWorkspaceDatabasePath("/home/workspace/zoops/data/zoops.db")).toBe("/home/workspace/zoops/data/zoops.db");
  });

  test("rejects traversal, missing files, and unsupported extensions", () => {
    expect(resolveWorkspaceDatabasePath("/home/workspace/../../tmp/example.db")).toBeNull();
    expect(resolveWorkspaceDatabasePath("/home/workspace/zoops/data/missing.db")).toBeNull();
    expect(resolveWorkspaceDatabasePath("/home/workspace/zoops/README.md")).toBeNull();
  });

  test("stops consuming rows at the result limit", () => {
    let consumed = 0;
    function* rows() {
      for (let i = 0; i < 1_000; i += 1) {
        consumed += 1;
        yield { i };
      }
    }
    expect(collectRows(rows(), 500)).toHaveLength(500);
    expect(consumed).toBe(500);
  });
});
