import { describe, expect, it } from "vitest";
import path from "node:path";
import { pwaOutputPaths } from "../../../scripts/pwa-output";
import packageConfig from "../../../package.json";

describe("platform-specific offline worker output", () => {
  it("retains the startup registration side effects in the production module graph", () => {
    expect(packageConfig.sideEffects).toContain("./src/app/boot.ts");
  });
  it("places the worker beside Vercel's actual served assets", () => {
    expect(pwaOutputPaths(".vercel/output/static")).toEqual({
      globDirectory: path.resolve(".vercel/output/static"),
      swDest: path.resolve(".vercel/output/static/sw.js"),
    });
  });
  it("retains Lovable's client output without a client URL prefix", () => {
    expect(pwaOutputPaths("dist/client")).toEqual({
      globDirectory: path.resolve("dist/client"),
      swDest: path.resolve("dist/client/sw.js"),
    });
  });
});