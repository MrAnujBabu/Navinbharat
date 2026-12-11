import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("../../../lib/personalLibraryDB", () => ({
  itemDB: { all: vi.fn().mockResolvedValue([]) },
}));

import FolderGrid from "./FolderGrid";
import { itemDB } from "../../../lib/personalLibraryDB";

afterEach(cleanup);

describe("FolderGrid folder-name dialog", () => {
  it("shows one create dialog and saves the entered folder name", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <FolderGrid
        folders={[]}
        onOpen={vi.fn()}
        onCreate={onCreate}
        onRename={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    expect(await screen.findAllByRole("alertdialog")).toHaveLength(1);
    fireEvent.change(screen.getByRole("textbox", { name: "Folder name" }), {
      target: { value: "Study notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith("Study notes", expect.any(String)));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(itemDB.all).toHaveBeenCalledTimes(1);
  });
});