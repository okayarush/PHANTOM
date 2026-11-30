import { createContext, useContext } from "react";
import type { CopilotContextRef } from "@/api/types";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  evidenceIds?: string[];
  interpretation?: boolean;
  confidenceNote?: string;
  followUpQuestions?: string[];
};

export type CopilotState = {
  context: CopilotContextRef;
  setContext: (context: CopilotContextRef) => void;
  messages: ChatMessage[];
  setMessages: (messages: ChatMessage[] | ((current: ChatMessage[]) => ChatMessage[])) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  openWithContext: (context: CopilotContextRef) => void;
  /** Open the companion on a context and ask a specific question straight away. */
  ask: (question: string, context: CopilotContextRef) => void;
  pendingQuestion: string | null;
  clearPending: () => void;
};

export const CopilotCtx = createContext<CopilotState | null>(null);

export function useCopilot() {
  const value = useContext(CopilotCtx);
  if (!value) throw new Error("useCopilot requires CopilotProvider");
  return value;
}
