/** Provider-neutral contract the AI service depends on. Add new providers by implementing this. */
export interface LlmTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface LlmToolCall { id: string; name: string; input: unknown }

export interface LlmTurn {
  text: string;
  toolCalls: LlmToolCall[];
  done: boolean;
  /** Opaque provider state to append to the history before sending tool results. */
  assistantMessage: unknown;
}

export interface LlmProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** One model turn. `history` is provider-specific and owned by the provider. */
  turn(system: string, history: unknown[], tools: LlmTool[]): Promise<LlmTurn>;
  userMessage(text: string): unknown;
  toolResults(results: { id: string; content: string; isError?: boolean }[]): unknown;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
