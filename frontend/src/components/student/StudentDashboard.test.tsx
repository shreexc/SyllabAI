import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StudentDashboard } from "@/components/student/StudentDashboard";
import { getDashboard } from "@/lib/learning-api";
import type { DashboardData, PreparationRequest } from "@/types/learning";

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { first_name: "Sam" } }),
}));

vi.mock("@/lib/learning-api", () => ({
  getDashboard: vi.fn(),
}));

const recentSession: PreparationRequest = {
  id: "animation-1",
  resource: {
    id: "resource-1",
    owner_id: "student-1",
    title: "Cell biology",
    description: "",
    resource_type: "pdf",
    source_type: "upload",
    source_url: "",
    source_provider: "",
    license_name: "",
    mime_type: "application/pdf",
    file_size: 1024,
    status: "ready",
    processing_error: "",
    resource_version: 1,
    page_count: 4,
    chunk_count: 2,
    preview: "",
    file_url: null,
    relevant_pages: [],
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
  },
  preparation_type: "animation",
  status: "completed",
  options: {},
  result: { title: "Cell Transport" },
  error_message: "",
  generator_version: "v1",
  prompt_version: "p1",
  model_name: "extractive",
  created_at: "2026-01-01",
  completed_at: "2026-01-01",
  progress: { step: 4, total: 4, label: "completed" },
};

const dashboardData: DashboardData = {
  role: "student",
  user: {
    id: "student-1",
    email: "student@example.com",
    first_name: "Sam",
    last_name: "Student",
    role: "student",
  },
  summary: {
    animations_count: 7,
    quizzes_count: 4,
    flashcards_count: 3,
    recent_activity: [recentSession],
  },
};

describe("StudentDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDashboard).mockResolvedValue(dashboardData);
  });

  it("loads and displays the animation, quiz, and flashcard totals", async () => {
    render(<StudentDashboard />);

    expect(await screen.findByText("Generated animations")).toBeDefined();
    expect(getDashboard).toHaveBeenCalledWith("student");
    const stats = screen.getByRole("region", { name: "Study statistics" });
    expect(stats.textContent).toContain("7");
    expect(stats.textContent).toContain("4");
    expect(stats.textContent).toContain("3");
    const resumeLink = screen.getByRole("link", { name: /Cell Transport/ });
    expect(resumeLink.getAttribute("href")).toBe("/student/animations/animation-1");
  });

  it("shows the empty state when there are no recent study sessions", async () => {
    vi.mocked(getDashboard).mockResolvedValueOnce({
      ...dashboardData,
      summary: { ...dashboardData.summary, recent_activity: [] },
    });

    render(<StudentDashboard />);

    expect(await screen.findByText("No studies started yet")).toBeDefined();
  });
});
