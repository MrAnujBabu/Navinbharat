import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ user: { id: "owner" }, db: vi.fn(), rpc: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({ supabase: { from: state.db, rpc: state.rpc } }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user: state.user, profile: {}, role: "student", isAuthenticated: true, isLoading: false }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), Link: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../lib/sentry", () => ({ reportError: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock("../components/Layout/Header", () => ({ default: () => null }));
vi.mock("../components/Layout/Sidebar", () => ({ default: () => null }));
vi.mock("../components/ui/BackButton", () => ({ BackButton: () => null }));
vi.mock("../components/course/Breadcrumbs", () => ({ default: () => null }));
vi.mock("../components/common/WhatsAppButton", () => ({ default: () => null }));
vi.mock("../components/common/SmartImage", () => ({ SmartImage: () => null }));
vi.mock("../hooks/useEnrollmentArrival", () => ({ useEnrollmentArrival: () => ({ reconciling: false, recoverNow: vi.fn() }) }));
vi.mock("../lib/resolveContentUrl", () => ({ resolveContentUrls: async (u: unknown[]) => u, resolveContentUrl: async (u: unknown) => u }));
vi.mock("../contexts/BatchContext", () => ({ useBatch: () => ({ selectedBatch: null }) }));
vi.mock("../hooks/useOnlineStatus", () => ({ useOnlineStatus: () => true }));
vi.mock("../components/dashboard/BatchSelector", () => ({ default: () => null }));
vi.mock("../components/dashboard/HeroCarousel", () => ({ default: () => null }));
vi.mock("../components/dashboard/UpcomingSchedule", () => ({ default: () => null }));
vi.mock("../components/live/UpcomingLiveSessions", () => ({ default: () => null }));
vi.mock("../components/live/LiveBadge", () => ({ default: () => null }));
vi.mock("react-window", () => ({ List: ({ rowProps }: { rowProps: { students: { fullName: string }[] } }) => <div>{rowProps.students.map(s => <div key={s.fullName}>{s.fullName}</div>)}</div> }));
vi.mock("../hooks/useAdminEnrollment", () => ({ useAdminEnrollment: () => ({ adminEnroll: vi.fn(), isAdmin: false, isEnrolling: false }) }));
vi.mock("../hooks/useEnrollments", () => ({ useEnrollments: () => ({ enrollInCourse: vi.fn() }) }));
vi.mock("../components/courses/CourseCard", () => ({ default: ({ course }: { course: { title: string } }) => <div>{course.title}</div> }));
import Courses from "../pages/Courses";
import Notices from "../pages/Notices";
import MyCourses from "../pages/MyCourses";
import Students from "../pages/Students";
import Dashboard from "../pages/Dashboard";

function client() { return new QueryClient({ defaultOptions: { queries: { retry: false } } }); }
function mount(Component: () => ReactNode, qc: QueryClient) {
  return render(<QueryClientProvider client={qc}><Component /></QueryClientProvider>);
}
function dbResult(data: unknown, error: unknown = null) {
  const q: Record<string, unknown> = { then: (resolve: (v: unknown) => void) => Promise.resolve({ data, error }).then(resolve) };
  for (const method of ["select", "eq", "in", "order", "limit"]) q[method] = () => q;
  return q;
}
afterEach(() => { cleanup(); vi.clearAllMocks(); state.user = { id: "owner" }; });

describe("lists do not blank on route revisit", () => {
  it("keeps My Courses cards while refresh is pending, but not for another account", async () => {
    const qc = client();
    qc.setQueryData(["my-courses", "owner"], [{ id: 34, enrollmentId: 1, title: "Amar Batch", purchased_at: "2026-12-19", price: 0, progressPercent: 0 }]);
    state.db.mockReturnValue(new Promise(() => {}));
    // Use a chain that never resolves, simulating a slow refresh.
    const q: Record<string, unknown> = { then: () => new Promise(() => {}) };
    for (const method of ["select", "eq"]) q[method] = () => q;
    state.db.mockReturnValue(q);
    const view = mount(MyCourses, qc);
    expect(screen.getByText("Amar Batch", { exact: true })).toBeVisible();
    expect(screen.queryByRole("status", { name: "Loading your courses" })).not.toBeInTheDocument();
    view.unmount();
    state.user = { id: "different" };
    mount(MyCourses, qc);
    expect(screen.queryByText("Amar Batch", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading your courses" })).toBeVisible();
    qc.clear();
  });
  it("Students displays a loading state on first load and retains its list on return", async () => {
    const qc = client();
    state.db.mockImplementation((table: string) => dbResult(table === "courses" ? [{ id: 34, title: "Amar Batch" }] : table === "enrollments" ? [{ user_id: "student", courses: { title: "Amar Batch" } }] : [{ id: "student", full_name: "Test Student", email: null, mobile: null }]));
    const view = mount(Students, qc);
    expect(screen.getByRole("status", { name: "Loading students" })).toBeVisible();
    await waitFor(() => expect(screen.getByText("1 enrolled students found")).toBeVisible());
    view.unmount();
    const q: Record<string, unknown> = { then: () => new Promise(() => {}) };
    q.select = () => q;
    state.db.mockReturnValue(q);
    mount(Students, qc);
    expect(screen.getByText("1 enrolled students found")).toBeVisible();
    expect(screen.queryByRole("status", { name: "Loading students" })).not.toBeInTheDocument();
    qc.clear();
  });
  it("Students shows an error rather than falsely showing an empty list", async () => {
    state.db.mockReturnValue(dbResult(null, new Error("network failed")));
    const qc = client(); mount(Students, qc);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not load students"));
    expect(screen.queryByText("No students found.")).not.toBeInTheDocument();
    qc.clear();
  });
  it("Courses retains cached cards and isolates them by account", () => {
    const qc = client();
    qc.setQueryData(["courses-catalog", "owner"], [{ id: 34, title: "Amar Batch", grade: 12, price: 0 }]);
    qc.setQueryData(["course-lesson-stats", "owner"], {});
    const q: Record<string, unknown> = { then: () => new Promise(() => {}) };
    for (const method of ["select", "eq", "order"]) q[method] = () => q;
    state.db.mockReturnValue(q);
    state.rpc.mockReturnValue(new Promise(() => {}));
    const view = mount(Courses, qc);
    expect(screen.getByText("Amar Batch", { exact: true })).toBeVisible();
    expect(screen.queryByRole("status", { name: "Loading courses" })).not.toBeInTheDocument();
    view.unmount(); state.user = { id: "different" };
    mount(Courses, qc);
    expect(screen.queryByText("Amar Batch", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading courses" })).toBeVisible();
    qc.clear();
  });
  it("Notices retains cached announcements but not another account's announcements", () => {
    const qc = client();
    qc.setQueryData(["notices", "list", "owner", undefined, undefined], [{ id: "n", title: "Physics notice", content: "Read the Test PDF", createdAt: "2026-12-19", isPinned: false }]);
    const q: Record<string, unknown> = { then: () => new Promise(() => {}) };
    for (const method of ["select", "order", "limit"]) q[method] = () => q;
    state.db.mockReturnValue(q);
    const view = mount(Notices, qc);
    expect(screen.getByText("Physics notice", { exact: true })).toBeVisible();
    expect(screen.queryByRole("status", { name: "Loading notices" })).not.toBeInTheDocument();
    view.unmount(); state.user = { id: "different" };
    mount(Notices, qc);
    expect(screen.queryByText("Physics notice", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading notices" })).toBeVisible();
    qc.clear();
  });
  it("Dashboard retains its last successful view on revisit during a slow refresh", async () => {
    state.user = { id: "dashboard-owner" };
    state.rpc.mockReturnValue({ abortSignal: () => Promise.resolve({ data: {}, error: null }) });
    const qc = client(); const view = mount(Dashboard, qc);
    await waitFor(() => expect(screen.queryByText(/Please wait & take a deep breath/)).not.toBeInTheDocument());
    view.unmount();
    state.rpc.mockReturnValue({ abortSignal: () => new Promise(() => {}) });
    mount(Dashboard, qc);
    expect(screen.queryByText(/Please wait & take a deep breath/)).not.toBeInTheDocument();
    qc.clear();
  });
});
