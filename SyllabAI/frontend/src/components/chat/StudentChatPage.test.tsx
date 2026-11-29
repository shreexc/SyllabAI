import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StudentChatPage } from "@/components/chat/StudentChatPage";
import {
  deleteAssistantConversation,
  getAssistantConversation,
  getResource,
  listAssistantConversations,
  listResources,
  sendAssistantMessage,
  uploadResource,
} from "@/lib/learning-api";

vi.mock("@/lib/learning-api", () => ({
  listResources: vi.fn(),
  listAssistantConversations: vi.fn(),
  getAssistantConversation: vi.fn(),
  getResource: vi.fn(),
  deleteAssistantConversation: vi.fn(),
  sendAssistantMessage: vi.fn(),
  uploadResource: vi.fn(),
}));

const resource = {
  id: "resource-1",
  title: "Cell Biology",
  status: "ready",
};

describe("StudentChatPage", () => {
  beforeEach(() => {
    vi.mocked(listResources).mockResolvedValue([resource] as never);
    vi.mocked(listAssistantConversations).mockResolvedValue([]);
    vi.mocked(getResource).mockReset();
    vi.mocked(uploadResource).mockReset();
    vi.mocked(deleteAssistantConversation).mockResolvedValue(undefined);
    vi.mocked(sendAssistantMessage).mockResolvedValue({
      conversation_id: "conversation-1",
      reply: "Cells are the basic unit of life.",
      sources: [{ chunk_id: "chunk-1", page_number: 2, snippet: "Cells are the basic unit of life." }],
    });
  });

  it("renders the empty state, composer, and suggested prompts", async () => {
    render(<StudentChatPage />);

    expect(screen.getByRole("heading", { name: "Chat with SyllabAI Assistant" })).toBeInTheDocument();
    expect(await screen.findByText("Where should we begin?")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Study material" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write a summary" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explain a concept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Animation" })).toBeInTheDocument();
  });

  it("puts the selected suggestion in the prompt field", () => {
    render(<StudentChatPage />);

    fireEvent.click(screen.getByRole("button", { name: "Explain a concept" }));

    expect(screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" })).toHaveValue(
      "Explain a concept from my syllabus",
    );
  });

  it("sends a question with the selected resource and displays the grounded reply", async () => {
    render(<StudentChatPage />);

    const input = screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
      target: { value: "What are cells?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => expect(sendAssistantMessage).toHaveBeenCalledWith("student", {
      resource_id: "resource-1",
      conversation_id: null,
      message: "What are cells?",
    }));
    expect(await screen.findByText("Cells are the basic unit of life.")).toBeInTheDocument();
    expect(screen.getByText("Sources: Page 2")).toBeInTheDocument();
  });

  it("allows drafting without a resource and explains why it cannot send yet", async () => {
    vi.mocked(listResources).mockResolvedValue([]);
    render(<StudentChatPage />);

    const input = screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" });
    fireEvent.change(input, { target: { value: "Explain photosynthesis" } });
    expect(input).toHaveValue("Explain photosynthesis");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Upload a PDF or text file");
    expect(sendAssistantMessage).not.toHaveBeenCalled();
  });

  it("uploads a study file, waits for processing, and uses it for chat", async () => {
    const processingResource = { ...resource, id: "uploaded-1", title: "Uploaded notes", status: "processing" };
    const readyResource = { ...processingResource, status: "ready" };
    vi.mocked(uploadResource).mockResolvedValue(processingResource as never);
    vi.mocked(getResource).mockResolvedValue(readyResource as never);
    render(<StudentChatPage />);

    fireEvent.change(screen.getByLabelText("Choose a study material to upload"), {
      target: { files: [new File(["Cell structure"], "cells.txt", { type: "text/plain" })] },
    });

    await waitFor(() => expect(uploadResource).toHaveBeenCalledWith("student", expect.any(File)));
    await waitFor(() => expect(getResource).toHaveBeenCalledWith("student", "uploaded-1"), { timeout: 3000 });
    const input = screen.getByRole("textbox", { name: "Ask SyllabAI Assistant" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "What are cells?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => expect(sendAssistantMessage).toHaveBeenCalledWith("student", {
      resource_id: "uploaded-1",
      conversation_id: null,
      message: "What are cells?",
    }));
  });

  it("reopens and deletes a saved conversation", async () => {
    vi.mocked(listAssistantConversations).mockResolvedValue([{
      id: "conversation-1",
      resource_id: "resource-1",
      resource_title: "Cell Biology",
      title: "What are cells?",
      created_at: "2026-01-01",
      updated_at: "2026-01-01",
    }]);
    vi.mocked(getAssistantConversation).mockResolvedValue({
      id: "conversation-1",
      resource: { id: "resource-1", title: "Cell Biology" },
      title: "What are cells?",
      messages: [
        { role: "user", content: "What are cells?", sources: [], created_at: "2026-01-01" },
        { role: "assistant", content: "Saved response", sources: [], created_at: "2026-01-01" },
      ],
    });
    render(<StudentChatPage />);

    const history = await screen.findByRole("combobox", { name: "Recent conversation" });
    fireEvent.change(history, { target: { value: "conversation-1" } });
    expect(await screen.findByText("Saved response")).toBeInTheDocument();
    expect(getAssistantConversation).toHaveBeenCalledWith("student", "conversation-1");

    fireEvent.click(screen.getByRole("button", { name: "Delete conversation" }));
    await waitFor(() => expect(deleteAssistantConversation).toHaveBeenCalledWith("student", "conversation-1"));
    await waitFor(() => expect(history).toHaveValue(""));
    expect(screen.queryByText("Saved response")).not.toBeInTheDocument();
  });
});
