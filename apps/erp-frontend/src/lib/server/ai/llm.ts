import { env } from '$lib/server/env';
import { reportEvent } from '$lib/server/observability';

const LLM_TIMEOUT_MS = 45_000;
export const AI_PROVIDER_ERROR = 'El asistente de IA no está disponible en este momento. Probá de nuevo en unos minutos.';

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; finalMessage: ChatMessage };

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ResolvedLlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/**
 * Un solo camino: endpoint OpenAI-compatible (OpenAI, OpenRouter, Ollama,
 * Groq, vLLM…). LLM_BASE_URL manda; si no, decide la clave que esté cargada.
 */
export function resolveLlmConfig(): ResolvedLlmConfig | null {
  const apiKey = env.LLM_API_KEY || env.OPENAI_API_KEY || env.OPENROUTER_API_KEY || '';
  const baseUrl = env.LLM_BASE_URL
    ? env.LLM_BASE_URL.replace(/\/$/, '')
    : env.OPENROUTER_API_KEY && !env.OPENAI_API_KEY
      ? 'https://openrouter.ai/api/v1'
      : 'https://api.openai.com/v1';

  if (!apiKey && !env.LLM_BASE_URL) return null;

  return { apiKey: apiKey || 'dummy-key', baseUrl, model: env.LLM_MODEL };
}

/** POST a `/chat/completions` del endpoint configurado. Tira si no hay config o si el proveedor responde error. */
export async function chatCompletions(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const config = resolveLlmConfig();
  if (!config) {
    throw new Error(
      'No se ha configurado ninguna clave de API para el modelo de IA. Agregá OPENAI_API_KEY u OPENROUTER_API_KEY en tu archivo .env'
    );
  }

  // HTTP-Referer/X-Title los usa OpenRouter para atribuir la app; el resto de
  // los endpoints OpenAI-compatible ignoran headers que no conocen.
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
      'HTTP-Referer': 'https://sededebebidas.com.ar',
      'X-Title': 'Sede de Bebidas ERP',
    },
    body: JSON.stringify({ model: config.model, ...body }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(LLM_TIMEOUT_MS)])
      : AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!res.ok || !res.body) {
    // The provider body can echo prompts, keys or account details: never forwarded.
    await res.body?.cancel().catch(() => {});
    reportEvent({ level: 'error', source: 'server', event: 'ai_provider_error', status: res.status });
    throw new Error(AI_PROVIDER_ERROR);
  }
  return res;
}

export async function* streamLlm(args: {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  signal?: AbortSignal;
}): AsyncGenerator<StreamEvent> {
  const res = await chatCompletions({
    messages: args.messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool',
          tool_call_id: m.tool_call_id,
          content: m.content,
        };
      }
      if (m.role === 'assistant') {
        return {
          role: 'assistant',
          content: m.content,
          tool_calls: m.tool_calls,
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    }),
    stream: true,
    ...(args.tools.length > 0 ? { tools: args.tools, tool_choice: 'auto' } : {}),
  }, args.signal);

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const partialCalls: Array<{ id?: string; name?: string; arguments: string }> = [];
  let streamDone = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === '[DONE]') continue;

        let json: {
          choices?: Array<{
            delta?: {
              content?: string;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };

        try {
          json = JSON.parse(dataStr);
        } catch {
          continue;
        }

        const delta = json.choices?.[0]?.delta;
        if (!delta) continue;

        if (delta.content) {
          content += delta.content;
          yield { type: 'text', text: delta.content };
        }

        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const call = (partialCalls[tc.index ?? 0] ??= { arguments: '' });
            if (tc.id) call.id = tc.id;
            if (tc.function?.name) call.name = tc.function.name;
            if (tc.function?.arguments) call.arguments += tc.function.arguments;
          }
        }
      }
    }
  } finally {
    if (!streamDone) await reader.cancel().catch(() => {});
  }

  // filter(Boolean): un index salteado deja un hueco en el array.
  const toolCalls: ToolCall[] = partialCalls.filter(Boolean).map((tc) => ({
    id: tc.id || `call_${crypto.randomUUID()}`,
    type: 'function',
    function: {
      name: tc.name || '',
      // Raw: an empty argument string is rejected by parseToolArgs, never read as `{}`.
      arguments: tc.arguments,
    },
  }));

  yield {
    type: 'done',
    finalMessage: {
      role: 'assistant',
      content: content || null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
  };
}
