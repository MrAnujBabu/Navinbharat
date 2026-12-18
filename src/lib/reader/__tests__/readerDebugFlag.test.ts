import { afterEach, describe, expect, it } from "vitest";
import { readerDebugEnabled } from "../readerDebugFlag";

describe("reader diagnostics panel", () => {
  afterEach(() => localStorage.removeItem("nb_reader_debug"));

  it("stays hidden unless the session opted in, even in a dev build", () => {
    expect(readerDebugEnabled()).toBe(false);
  });

  it("shows after opting in", () => {
    localStorage.setItem("nb_reader_debug", "1");
    expect(readerDebugEnabled()).toBe(true);
  });
});
