import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ReaderZoomControls from "../components/library/reader/ReaderZoomControls";

vi.mock("../lib/native/haptics", () => ({ tapHaptic: vi.fn() }));

describe("ReaderZoomControls", () => {
  it("has no zoom-in button (finger-only zoom in)", () => {
    render(
      <ReaderZoomControls zoom={1} visible onZoomBy={() => {}} onFitWidth={() => {}} />
    );
    expect(screen.queryByLabelText("Zoom in")).toBeNull();
  });

  it("disables zoom out at the 100% floor on a phone and enables it above", () => {
    // The 100% floor is the phone and tablet rule; desktop (1024px and wider) goes down to 50%.
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    const { unmount } = render(
      <ReaderZoomControls zoom={1} visible onZoomBy={() => {}} onFitWidth={() => {}} />
    );
    expect(screen.getByLabelText("Zoom out")).toBeDisabled();
    unmount();
    render(<ReaderZoomControls zoom={2} visible onZoomBy={() => {}} onFitWidth={() => {}} />);
    expect(screen.getByLabelText("Zoom out")).not.toBeDisabled();
  });
});
