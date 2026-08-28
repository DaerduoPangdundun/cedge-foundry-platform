export type RuntimeAssistRequest = {
  id: string;
  question: string;
};

export const runtimeAssistQuestionEvent = "runtime-assist-question";

export function dispatchRuntimeAssistQuestion(question: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<RuntimeAssistRequest>(runtimeAssistQuestionEvent, {
    detail: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      question
    }
  }));
}
