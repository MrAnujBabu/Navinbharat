import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../lib/native/haptics", () => ({ selectionHaptic: vi.fn(), tapHaptic: vi.fn() }));
import ReaderSearchBar from "../ReaderSearchBar";

afterEach(cleanup);

describe("PDF reader search controls", () => {
  it("jumps to the first match and cycles through matching pages", async () => {
    const onSearch = vi.fn(async () => [2, 5]);
    const onJump = vi.fn();
    render(<ReaderSearchBar onSearch={onSearch} onJump={onJump} onClose={vi.fn()} topOffset={0} />);

    const input = screen.getByRole("searchbox", { name: "Search in document" });
    fireEvent.change(input, { target: { value: "genetics" } });
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); await Promise.resolve(); });

    expect(onSearch).toHaveBeenCalledWith("genetics");
    expect(onJump).toHaveBeenLastCalledWith(2);
    expect(screen.getByText("1/2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(onJump).toHaveBeenLastCalledWith(5);
    expect(screen.getByText("2/2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(onJump).toHaveBeenLastCalledWith(2);
    expect(screen.getByText("1/2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    expect(onJump).toHaveBeenLastCalledWith(5);
  });

  it("reports zero matches without attempting to jump", async () => {
    const onJump = vi.fn();
    render(<ReaderSearchBar onSearch={async () => []} onJump={onJump} onClose={vi.fn()} topOffset={0} />);
    const input = screen.getByRole("searchbox", { name: "Search in document" });
    fireEvent.change(input, { target: { value: "not present" } });
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); await Promise.resolve(); });

    expect(screen.getByText("No matches in this document.")).toBeInTheDocument();
    expect(screen.getByText("0/0")).toBeInTheDocument();
    expect(onJump).not.toHaveBeenCalled();
  });
});