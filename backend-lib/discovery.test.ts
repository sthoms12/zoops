import { describe, expect, test } from "bun:test";
import { isParameterizedRoute, isSpaceSiteSurface, normalizeSpaceRoute, spaceRouteEndpoint } from "./discovery";

describe("Zo Space route discovery", () => {
  test("normalizes live and legacy route payloads", () => {
    expect(normalizeSpaceRoute({ path: "/about", type: "page", public: true })).toEqual({ path: "/about", type: "page", public: true });
    expect(normalizeSpaceRoute({ path: "/legacy", route_type: "api", public: true })).toEqual({ path: "/legacy", type: "api", public: true });
  });

  test("includes pages and HTML API surfaces but excludes backend routes", () => {
    expect(isSpaceSiteSurface({ path: "/dashboard", type: "page", public: false })).toBe(true);
    expect(isSpaceSiteSurface({ path: "/zoops", type: "api", public: true })).toBe(true);
    expect(isSpaceSiteSurface({ path: "/api/data", type: "api", public: true })).toBe(false);
    expect(isSpaceSiteSurface({ path: "/__probe", type: "api", public: true })).toBe(false);
    expect(isSpaceSiteSurface({ path: "/robots.txt", type: "api", public: true })).toBe(false);
  });

  test("never produces relative health-check endpoints", () => {
    expect(spaceRouteEndpoint("https://example.zo.space/", "/about")).toBe("https://example.zo.space/about");
    expect(spaceRouteEndpoint("", "/about")).toBeNull();
  });

  test("recognizes parameterized routes that need a concrete URL", () => {
    expect(isParameterizedRoute("/case-files/:slug")).toBe(true);
    expect(isParameterizedRoute("/files/*")).toBe(true);
    expect(isParameterizedRoute("/case-files/archive")).toBe(false);
  });
});
