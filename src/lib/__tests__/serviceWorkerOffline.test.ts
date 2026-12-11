import { describe, expect, it } from "vitest";
import { isOfflineWorkerRefused, offlineDocumentPaths } from "../offlinePolicy";
describe("offline worker registration safety", () => {
  it("seeds home and both local-library entry documents for cold offline visits", () => {
    expect(offlineDocumentPaths("/")).toEqual(["/", "/downloads", "/library"]);
    expect(offlineDocumentPaths("/api/public/functions/v1/pdf-proxy")).toEqual([]);
    expect(offlineDocumentPaths("/~oauth/callback")).toEqual([]);
  });
  it("keeps app-shell workers out of editor previews, even production previews", () => {
    for (const host of ["id-preview--project.lovable.app", "id-preview-2--project.gpt-eng.com", "preview--project.gptengineer.run", "project--project-dev.lovable.app", "lovableproject.com", "preview.lovableproject-dev.com", "beta.lovable.dev"]) {
      expect(isOfflineWorkerRefused(host, false, true, false, false)).toBe(true);
    }
  });
  it("supports a kill switch and refuses iframe, development and native contexts", () => {
    expect(isOfflineWorkerRefused("navinbharat.vercel.app", false, true, true, false)).toBe(true);
    expect(isOfflineWorkerRefused("navinbharat.vercel.app", true, true, false, false)).toBe(true);
    expect(isOfflineWorkerRefused("navinbharat.vercel.app", false, false, false, false)).toBe(true);
    expect(isOfflineWorkerRefused("localhost", false, true, false, true)).toBe(true);
  });
  it("allows production Vercel and custom domains", () => {
    expect(isOfflineWorkerRefused("navinbharat.vercel.app", false, true, false, false)).toBe(false);
    expect(isOfflineWorkerRefused("preview-v2--shop.example.com", false, true, false, false)).toBe(false);
  });
});
