import { afterEach, describe, expect, it } from "vitest";
import { isReaderTextEditing, shouldReassertReaderChrome } from "../keyboardViewport";
afterEach(() => { document.body.innerHTML = ""; });
describe("reader keyboard resizing", () => {
  it("never reasserts chrome for keyboard height-only resizing", () => {
    expect(shouldReassertReaderChrome(432, 432)).toBe(false);
    expect(shouldReassertReaderChrome(432, 752)).toBe(true);
  });
  it("guards autoscroll numeric text input while typing 1500", () => {
    const input = document.createElement("input");
    input.type = "text"; input.inputMode = "numeric"; input.value = "1500";
    document.body.append(input); input.focus();
    expect(isReaderTextEditing()).toBe(true);
  });
  it("does not mistake a speed slider for the keyboard", () => {
    const input = document.createElement("input"); input.type = "range";
    document.body.append(input); input.focus();
    expect(isReaderTextEditing()).toBe(false);
  });
});
