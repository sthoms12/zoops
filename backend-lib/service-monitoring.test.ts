import { describe, expect, test } from "bun:test";
import { isPublicHttpService } from "./service-monitoring";

const service = (values: Record<string, unknown> = {}) => ({ id: "svc", type: "service", endpoint: null, port: null, notes: null, ...values });

describe("public HTTP monitoring eligibility", () => {
  test("includes public HTTP surfaces", () => {
    expect(isPublicHttpService(service({ endpoint: "https://example.com" }))).toBe(true);
    expect(isPublicHttpService(service({ type: "space-page", endpoint: "https://thomstech.zo.space/zoops", notes: "zo.space HTML API route · public" }))).toBe(true);
  });

  test("excludes private Zo, private Space, local-port, and non-HTTP records", () => {
    expect(isPublicHttpService(service({ endpoint: "https://zoops-thomstech.zo.computer" }))).toBe(false);
    expect(isPublicHttpService(service({ type: "space-page", endpoint: "https://thomstech.zo.space/private", notes: "zo.space page route · private" }))).toBe(false);
    expect(isPublicHttpService(service({ port: 50165 }))).toBe(false);
    expect(isPublicHttpService(service({ endpoint: "tcp://example.com:22" }))).toBe(false);
  });

  test("excludes parameterized Space routes that cannot be checked literally", () => {
    expect(isPublicHttpService(service({ type: "space-page", endpoint: "https://thomstech.zo.space/case-files/:slug", notes: "zo.space page route · public" }))).toBe(false);
    expect(isPublicHttpService(service({ type: "space-page", endpoint: "https://thomstech.zo.space/files/*", notes: "zo.space page route · public" }))).toBe(false);
  });
});
