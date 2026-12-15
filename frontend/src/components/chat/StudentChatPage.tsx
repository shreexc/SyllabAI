"use client";

import React, { FormEvent, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import {
  deleteAssistantConversation,
  getAssistantConversation,
  getResource,
  listAssistantConversations,
  listResources,
  sendAssistantMessage,
  uploadResource,
} from "@/lib/learning-api";
import type { AssistantConversationSummary } from "@/lib/learning-api";
import type { LearningResource } from "@/types/learning";
import { getApiErrorDescription } from "@/lib/api";
import { validateLearningFile } from "@/lib/learning-validation";

const suggestions = [
  {
    label: "Write a summary",
    prompt: "Write a summary of my syllabus",
    icon: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </>
    ),
    tone: "summary",
  },
  {
    label: "Explain a concept",
    prompt: "Explain a concept from my syllabus",
    icon: (
      <>
        <path d="M9 18h6M10 21h4" />
        <path d="M8.2 14.5A6 6 0 1 1 15.8 14.5c-.9.7-1.3 1.4-1.5 2.5h-4.6c-.2-1.1-.6-1.8-1.5-2.5Z" />
        <path d="M12 6v4M10 8h4" />
      </>
    ),
    tone: "explain",
  },
  {
    label: "Create Animation",
    prompt: "Create an animation to explain a concept",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
    tone: "animation",
  },
] as const;

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  sources?: Array<{ page_number: number | null; snippet: string }>;
};

function ChatPage({ role }: { role: "teacher" | "student" }) {
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [resources, setResources] = useState<LearningResource[]>([]);
  const [history, setHistory] = useState<AssistantConversationSummary[]>([]);
  const [selectedResourceId, setSelectedResourceId] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingResources, setLoadingResources] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const promptInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedResource = resources.find((resource) => resource.id === selectedResourceId);
  const pollingResourceId = selectedResource?.id;
  const pollingResourceStatus = selectedResource?.status;

  useEffect(() => {
    let active = true;
    Promise.all([listResources(role), listAssistantConversations(role)])
      .then(([items, conversations]) => {
        if (!active) return;
        const readyItems = items.filter((item) => item.status === "ready");
        setResources((current) => {
          const localResources = current.filter((item) => !readyItems.some((ready) => ready.id === item.id));
          const localIds = new Set(localResources.map((item) => item.id));
          return [...localResources, ...readyItems.filter((item) => !localIds.has(item.id))];
        });
        setHistory(conversations);
        setSelectedResourceId((current) => current || readyItems[0]?.id || "");
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Study materials could not be loaded.");
      })
      .finally(() => {
        if (active) setLoadingResources(false);
      });
    return () => {
      active = false;
    };
  }, [role]);

  useEffect(() => {
    if (!pollingResourceId || !["uploaded", "processing"].includes(pollingResourceStatus ?? "")) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const latest = await getResource(role, pollingResourceId);
        if (!active) return;
        setResources((current) => current.map((item) => item.id === latest.id ? latest : item));
        if (latest.status === "uploaded" || latest.status === "processing") {
          timer = setTimeout(() => void poll(), 1000);
        }
      } catch (loadError: unknown) {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : "The uploaded material status could not be checked.");
        timer = setTimeout(() => void poll(), 3000);
      }
    };
    timer = setTimeout(() => void poll(), 900);
    return () => { active = false; clearTimeout(timer); };
  }, [pollingResourceId, pollingResourceStatus, role]);

  const handleUpload = async (file?: File) => {
    if (!file || uploading) return;
    const validation = validateLearningFile(file);
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    setUploading(true);
    try {
      const resource = await uploadResource(role, file);
      setResources((current) => [resource, ...current.filter((item) => item.id !== resource.id)]);
      setSelectedResourceId(resource.id);
      setConversationId(null);
      setMessages([]);
    } catch (uploadError: unknown) {
      const detail = getApiErrorDescription(uploadError);
      setError(detail || (uploadError instanceof Error ? uploadError.message : "The file could not be uploaded."));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = prompt.trim();
    if (!message || sending) return;
    if (!selectedResource) {
      setError("Upload a PDF or text file, or choose a study material, before sending a question.");
      return;
    }
    if (selectedResource.status !== "ready") {
      setError(selectedResource.status === "failed"
        ? selectedResource.processing_error || "This material could not be read. Upload another file or choose a different material."
        : "Your material is still being processed. You can send your question as soon as it is ready.");
      return;
    }
    setError("");
    setSending(true);
    setMessages((current) => [...current, { role: "user", content: message }]);
    setPrompt("");
    try {
      const response = await sendAssistantMessage(role, {
        resource_id: selectedResourceId,
        conversation_id: conversationId,
        message,
      });
      setConversationId(response.conversation_id);
      setMessages((current) => [...current, {
        role: "assistant",
        content: response.reply,
        sources: response.sources,
      }]);
      listAssistantConversations(role).then(setHistory).catch(() => undefined);
    } catch (sendError: unknown) {
      setMessages((current) => current.filter((item, index) => !(item.role === "user" && index === current.length - 1)));
      setPrompt(message);
      setError(sendError instanceof Error ? sendError.message : "Your message could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const chooseSuggestion = (suggestion: string) => {
    setPrompt(suggestion);
    setError("");
    promptInput.current?.focus();
  };

  const chooseResource = (resourceId: string) => {
    setSelectedResourceId(resourceId);
    setConversationId(null);
    setMessages([]);
    setError("");
  };

  const chooseConversation = async (id: string) => {
    setError("");
    if (!id) {
      setConversationId(null);
      setMessages([]);
      return;
    }
    try {
      const conversation = await getAssistantConversation(role, id);
      setSelectedResourceId(conversation.resource.id);
      setConversationId(conversation.id);
      setMessages(conversation.messages.map((message) => ({
        role: message.role,
        content: message.content,
        sources: message.sources,
      })));
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : "Conversation could not be loaded.");
    }
  };

  const deleteCurrentConversation = async () => {
    if (!conversationId) return;
    try {
      await deleteAssistantConversation(role, conversationId);
      setHistory((current) => current.filter((item) => item.id !== conversationId));
      setConversationId(null);
      setMessages([]);
    } catch (deleteError: unknown) {
      setError(deleteError instanceof Error ? deleteError.message : "Conversation could not be deleted.");
    }
  };

  return (
    <div className="chat-page">
      <PageHeader
        eyebrow="PRACTICE & ASSESSMENT"
        title="Chat with SyllabAI Assistant"
        description="Ask questions about your syllabus and request instant summaries."
      />

      <section className="chat-workspace" aria-label="Chat with SyllabAI Assistant">
        <div className="chat-history-controls">
          <label className="chat-resource-label">
            Recent conversation
            <select
              aria-label="Recent conversation"
              value={conversationId ?? ""}
              onChange={(event) => void chooseConversation(event.target.value)}
              disabled={loadingResources}
            >
              <option value="">New conversation</option>
              {history.map((item) => <option key={item.id} value={item.id}>{item.resource_title}: {item.title}</option>)}
            </select>
          </label>
          {conversationId && (
            <button type="button" className="chat-delete-button" onClick={() => void deleteCurrentConversation()}>
              Delete conversation
            </button>
          )}
        </div>
        <label className="chat-resource-label">
          Study material
          <select
            aria-label="Study material"
            value={selectedResourceId}
            onChange={(event) => chooseResource(event.target.value)}
            disabled={loadingResources || resources.length === 0}
          >
            {loadingResources && <option value="">Loading materials...</option>}
            {!loadingResources && resources.length === 0 && <option value="">No ready materials</option>}
            {resources.map((resource) => <option key={resource.id} value={resource.id}>{resource.title}{resource.status === "ready" ? "" : ` (${resource.status === "failed" ? "could not read" : "processing"})`}</option>)}
          </select>
        </label>
        {selectedResource && selectedResource.status !== "ready" && (
          <p className="chat-resource-status" aria-live="polite">
            {selectedResource.status === "failed"
              ? selectedResource.processing_error || "This material could not be read. Choose another file."
              : `Reading ${selectedResource.title}…`}
          </p>
        )}

        <div className={`chat-conversation${messages.length ? " chat-conversation--active" : ""}`} aria-live="polite">
          {messages.length === 0 ? (
            <p className="chat-empty-state">{resources.length ? "Where should we begin?" : "Upload and process a study material to start a grounded chat."}</p>
          ) : (
            messages.map((message, index) => (
              <article className={`chat-message chat-message--${message.role}`} key={`${message.role}-${index}`}>
                <p>{message.content}</p>
                {message.sources?.length ? (
                  <small>Sources: {message.sources.map((source) => source.page_number ? `Page ${source.page_number}` : "Study material").join(", ")}</small>
                ) : null}
              </article>
            ))
          )}
        </div>

        <form className="chat-composer" onSubmit={handleSubmit}>
          <button
            type="button"
            className="chat-upload-button"
            aria-label="Upload a study material"
            title="Upload a PDF, text, or supported study file"
            onClick={() => fileInput.current?.click()}
            disabled={uploading || sending}
          >
            {uploading ? "…" : "+"}
          </button>
          <input
            ref={fileInput}
            className="visually-hidden-input"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx,application/pdf,image/png,image/jpeg,image/webp,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            aria-label="Choose a study material to upload"
            onChange={(event) => void handleUpload(event.target.files?.[0])}
          />
          <input
            ref={promptInput}
            aria-label="Ask SyllabAI Assistant"
            placeholder="Ask SyllabAI Assistant"
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value);
              setError("");
            }}
            disabled={sending}
          />
          <button
            type="submit"
            className="chat-send"
            aria-label="Send message"
            disabled={!prompt.trim() || sending}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m22 2-7 20-4-9-9-4Z" />
              <path d="M22 2 11 13" />
            </svg>
          </button>
        </form>

        {error && <p className="chat-error" role="alert">{error}</p>}

        <div className="chat-suggestions" aria-label="Suggested prompts">
          {suggestions.map((suggestion) => (
            <button
              className="chat-suggestion"
              key={suggestion.label}
              type="button"
              onClick={() => chooseSuggestion(suggestion.prompt)}
            >
              <span className={`chat-suggestion-icon chat-suggestion-icon--${suggestion.tone}`}>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {suggestion.icon}
                </svg>
              </span>
              {suggestion.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function StudentChatPage() {
  return <ChatPage role="student" />;
}

export function TeacherChatPage() {
  return <ChatPage role="teacher" />;
}
