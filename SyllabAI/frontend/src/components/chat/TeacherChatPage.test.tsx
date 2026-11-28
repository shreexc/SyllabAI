import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TeacherChatPage } from "@/components/chat/StudentChatPage";
import {
  listAssistantConversations,
  listResources,
  sendAssistantMessage,
} from "@/lib/learning-api";

vi.mock("@/lib/learning-api", () => ({
  listResources: vi.fn(),
  listAssistantConversations: vi.fn(),
  getAssistantConversation: vi.fn(),
  deleteAssistantConversation: vi.fn(),
  sendAssistantMessage: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(listAssistantConversations).mockResolvedValue([]);
  vi.mocked(listResources).mockResolvedValue([{
    id: "resource-1",
    title: "Cell Biology",
    status: "ready",
  }] as never);
  vi.mocked(sendAssistantMessage).mockResolvedValue({
    conversation_id: "conversation-1",
    reply: "Cells are the basic unit of life.",
    sources: [],
  });
});

describe("TeacherChatPage", () => {
  it("renders the chat workspace and suggested prompts", async () => {
    render(<TeacherChatPage />);

    expect(screen.getByRole("heading", { name: "Chat with SyllabAI Assistant" })).toBeInTheDocument();
    expect(await screen.findByText("Where should we begin?")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write a summary" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explain a concept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Animation" })).toBeInTheDocument();
  });

  it("sends teacher messages using the teacher-scoped API", async () => {
    render(<TeacherChatPage />);

    fireEvent.click(screen.getByRole("button", { name: "Explain a concept" }));
    expect(screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" })).toHaveValue(
      "Explain a concept from my syllabus",
    );

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(sendAssistantMessage).toHaveBeenCalledWith("teacher", {
      resource_id: "resource-1",
      conversation_id: null,
      message: "Explain a concept from my syllabus",
    }));
    expect(await screen.findByText("Cells are the basic unit of life.")).toBeInTheDocument();
  });
});
