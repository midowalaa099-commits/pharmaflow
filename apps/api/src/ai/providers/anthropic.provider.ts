import Anthropic from '@anthropic-ai/sdk';
import { config } from '../../config';
import { LlmProvider, LlmTool, LlmTurn } from './llm-provider';

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private client?: Anthropic;

  isConfigured() {
    return !!config().ANTHROPIC_API_KEY;
  }

  private get api() {
    // The key stays on the server; it is never sent to the browser.
    this.client ??= new Anthropic({ apiKey: config().ANTHROPIC_API_KEY, timeout: 120_000 });
    return this.client;
  }

  async turn(system: string, history: unknown[], tools: LlmTool[]): Promise<LlmTurn> {
    const res = await this.api.beta.messages.create({
      model: config().AI_MODEL,
      max_tokens: 16000,
      system,
      // Server-side fallback re-runs a refused request on a fallback model within the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema })),
      messages: history as Anthropic.Beta.BetaMessageParam[],
    });
    if (res.stop_reason === 'refusal') {
      return { text: 'عذرًا، لا يمكنني المساعدة في هذا الطلب.', toolCalls: [], done: true, assistantMessage: { role: 'assistant', content: res.content } };
    }
    const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('\n');
    const toolCalls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }));
    // Append the full content (thinking blocks included) unchanged, as the API requires.
    return { text, toolCalls, done: res.stop_reason !== 'tool_use', assistantMessage: { role: 'assistant', content: res.content } };
  }

  userMessage(text: string) {
    return { role: 'user', content: text };
  }

  toolResults(results: { id: string; content: string; isError?: boolean }[]) {
    // All results go back in one user message so parallel tool calls keep working.
    return { role: 'user', content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError })) };
  }
}
