import { describe, expect, it } from "vitest";
import { getPdfHttpStatus, isRetryablePdfHttpStatus } from "../pdfErrors";

describe("PDF transient response handling", () => {
  it("retries the observed proxy response 546", () => {
    expect(isRetryablePdfHttpStatus(546)).toBe(true);
  });

  it("keeps common transient gateway and rate-limit statuses retryable", () => {
    expect([429, 502, 503, 504].every(isRetryablePdfHttpStatus)).toBe(true);
  });

  it("does not retry permanent missing-file responses", () => {
    expect(isRetryablePdfHttpStatus(404)).toBe(false);
    expect(isRetryablePdfHttpStatus(415)).toBe(false);
  });

  it("reads status from pdf.js response errors and fetch errors", () => {
    expect(getPdfHttpStatus(new Error("Unexpected server response (546) while retrieving PDF"))).toBe(546);
    expect(getPdfHttpStatus(Object.assign(new Error("failed"), { status: 503 }))).toBe(503);
  });
});