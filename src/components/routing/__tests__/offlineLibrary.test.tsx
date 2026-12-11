import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ online: false }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => state.online }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ isLoading: true, isAuthenticated: false }) }));
vi.mock("@/components/library/personal/MyLibrary", () => ({ default: () => <div data-testid="local-files" /> }));
vi.mock("@/components/brand/BrandMark", () => ({ default: () => null }));
import { cleanup } from "@testing-library/react";
import { DeviceLibraryRoute } from "../guards";
afterEach(cleanup);
describe("device library offline access", () => {
  it("opens device files without waiting for session restoration", async () => {
    state.online = false;
    render(<DeviceLibraryRoute element={<div data-testid="course-catalog" />} />);
    expect(await screen.findByTestId("local-files")).toBeInTheDocument();
    expect(screen.queryByTestId("course-catalog")).not.toBeInTheDocument();
  });
  it("still guards the online course catalog during auth restoration", () => {
    state.online = true;
    render(<DeviceLibraryRoute element={<div data-testid="course-catalog" />} />);
    expect(screen.queryByTestId("course-catalog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("local-files")).not.toBeInTheDocument();
  });
});
