import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SmartNotesReader from "../SmartNotesReader";

vi.mock("../../../hooks/useSmartNote", () => ({
  useSmartNote: () => ({ note: { content_md: "", title: "" }, loading: false, saving: false, save: vi.fn(), scheduleAutoSave: vi.fn() }),
}));
vi.mock("../../viewer/AutoScrollFab", () => ({ default: () => null }));
vi.mock("../ObsidianMarkdown", () => ({ default: ({ children }: { children: string }) => <p>{children}</p> }));

const bar = () => screen.getByTestId("markdown-reader-bar");
const hidden = (el: Element) => el.classList.contains("invisible") && el.classList.contains("pointer-events-none");
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const tap = (el: Element) => { fireEvent.pointerDown(el); fireEvent.click(el); };

const open = (lessonId?: string) =>
  // Strict mode mounts effects twice, as the preview does.
  render(<SmartNotesReader title="Notes" markdown="Page text" onBack={() => {}} lessonId={lessonId ?? null} />, { reactStrictMode: true });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Markdown reader floating controls", () => {
  it("hides the whole toolbar after three idle seconds", () => {
    open();
    for (const name of ["Back", "Rotate to landscape", "Save Smart Notes", "Enter fullscreen"]) {
      expect(bar().contains(screen.getByLabelText(name))).toBe(true);
    }
    wait(2999);
    expect(hidden(bar())).toBe(false);
    wait(1);
    expect(hidden(bar())).toBe(true);
  });

  it("shows the title once per opening, not when the toolbar returns later", () => {
    const renderReader = () => render(
      <SmartNotesReader title="zoology_Recall" markdown="Page text" onBack={() => {}} />,
      { reactStrictMode: true },
    );
    const first = renderReader();
    expect(screen.getByRole("button", { name: "zoology_Recall" })).toBeInTheDocument();

    wait(3000);
    expect(screen.queryByRole("button", { name: "zoology_Recall" })).toBeNull();
    expect(hidden(bar())).toBe(true);

    tap(screen.getByText("Page text"));
    expect(hidden(bar())).toBe(false);
    expect(screen.queryByRole("button", { name: "zoology_Recall" })).toBeNull();

    first.unmount();
    renderReader();
    expect(screen.getByRole("button", { name: "zoology_Recall" })).toBeInTheDocument();
  });

  it("toggles on a page tap", () => {
    open();
    tap(screen.getByText("Page text"));
    expect(hidden(bar())).toBe(true);
    tap(screen.getByText("Page text"));
    expect(hidden(bar())).toBe(false);
  });

  it.each([
    ["touch", () => fireEvent.pointerDown(screen.getByText("Page text"))],
    ["wheel", () => fireEvent.wheel(screen.getByText("Page text"))],
    ["scroll", () => fireEvent.scroll(screen.getByText("Page text").closest("[data-autoscroll-screen-pages]")!)],
    ["key press", () => fireEvent.keyDown(window, { key: "ArrowDown" })],
    ["button tap", () => fireEvent.pointerDown(screen.getByLabelText("Save Smart Notes"))],
  ])("restarts the three seconds on a %s", (_name, activity) => {
    open();
    wait(2000);
    act(() => { activity(); });
    wait(2999);
    expect(hidden(bar())).toBe(false);
    wait(1);
    expect(hidden(bar())).toBe(true);
  });

  it("keeps the bar up while the note is being edited", () => {
    open("lesson-1");
    fireEvent.click(screen.getByLabelText("Edit note"));
    wait(10_000);
    expect(hidden(bar())).toBe(false);
  });

  it("keeps the incoming-file Save to My Library action available", () => {
    const onSaveToLibrary = vi.fn();
    render(
      <SmartNotesReader
        title="Incoming Markdown"
        markdown="Page text"
        onBack={() => {}}
        onSaveToLibrary={onSaveToLibrary}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save to My Library" }));
    expect(onSaveToLibrary).toHaveBeenCalledOnce();
  });

  it("enters and leaves browser fullscreen without remounting the page", async () => {
    let element: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => element });
    const change = (next: Element | null) => { element = next; document.dispatchEvent(new Event("fullscreenchange")); };
    document.documentElement.requestFullscreen = vi.fn(async () => change(document.documentElement));
    document.exitFullscreen = vi.fn(async () => change(null));
    open();
    const page = screen.getByText("Page text");

    await act(async () => { tap(screen.getByLabelText("Enter fullscreen")); });
    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(hidden(bar())).toBe(true);
    wait(400);
    await act(async () => { tap(screen.getByLabelText("Exit fullscreen")); });
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Enter fullscreen")).toBeTruthy();
    expect(screen.getByText("Page text")).toBe(page);
  });
});
