import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ReactMarkdown from "react-markdown";
import ObsidianMarkdown from "../ObsidianMarkdown";

vi.mock("../../Markdown", () => ({ Markdown: (props: React.ComponentProps<typeof ReactMarkdown>) => <ReactMarkdown {...props} /> }));
afterEach(cleanup);
const markdown = `> [!recall-red]- Q1. A diploid individual has how many alleles?
> **Answer:** Only **2 alleles**.
> **Example:** ABO blood group.

> [!recall-blue]- Q2. Which flower colour is dominant?
> **Answer:** Violet.

> [!tip]
> Think before opening the answer.

> [!note]+ Open by default
> This answer starts open.
`;

describe("Markdown recall cards", () => {
  it("shows questions and hides their answers until each question is tapped", () => {
    render(<ObsidianMarkdown>{markdown}</ObsidianMarkdown>);
    const first = screen.getByRole("button", { name: "Q1. A diploid individual has how many alleles?" });
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("2 alleles")).not.toBeVisible();
    expect(screen.getByText("Violet.")).not.toBeVisible();
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("2 alleles")).toBeVisible();
    expect(screen.getByText(/ABO blood group/)).toBeVisible();
    expect(screen.getByText("Violet.")).not.toBeVisible();
    fireEvent.click(first);
    expect(screen.getByText("2 alleles")).not.toBeVisible();
  });

  it("keeps an open answer open through reader rerenders, and retains its text nodes while hidden", () => {
    const { rerender } = render(<ObsidianMarkdown>{markdown}</ObsidianMarkdown>);
    const question = screen.getByRole("button", { name: /Q1\./ });
    const answer = screen.getByText("2 alleles");
    fireEvent.click(question);
    rerender(<ObsidianMarkdown onOpenLink={() => {}}>{markdown}</ObsidianMarkdown>);
    expect(screen.getByText("2 alleles")).toBe(answer);
    expect(answer).toBeVisible();
    fireEvent.click(question);
    expect(answer).not.toBeVisible();
    expect(answer.isConnected).toBe(true);
  });

  it("supports Enter and Space, and the plus marker starts open", () => {
    render(<ObsidianMarkdown>{markdown}</ObsidianMarkdown>);
    const question = screen.getByRole("button", { name: /Q2\./ });
    fireEvent.keyDown(question, { key: "Enter" });
    expect(screen.getByText("Violet.")).toBeVisible();
    fireEvent.keyDown(question, { key: " " });
    expect(screen.getByText("Violet.")).not.toBeVisible();
    expect(screen.getByRole("button", { name: "Open by default" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("This answer starts open.")).toBeVisible();
    expect(screen.getByText("Think before opening the answer.")).toBeVisible();
    expect(screen.queryByText(/\[!recall/)).toBeNull();
  });
});
