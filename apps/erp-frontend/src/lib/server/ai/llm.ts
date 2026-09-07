import { env } from '$lib/server/env';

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

export async function* streamLlm(args: {
  messages: ChatMessage[];
  tools: ToolDefinition[];
}): AsyncGenerator<StreamEvent> {
  const config = resolveLlmConfig();
  if (!config) {
    throw new Error(
      'No se ha configurado ninguna clave de API para el modelo de IA. Agregá OPENAI_API_KEY u OPENROUTER_API_KEY en tu archivo .env'
    );
  }

  yield* streamOpenAiCompatible(config, args.messages, args.tools);
}

async function* streamOpenAiCompatible(
  config: ResolvedLlmConfig,
  messages: ChatMessage[],
  tools: ToolDefinition[]
): AsyncGenerator<StreamEvent> {
  // HTTP-Referer/X-Title los usa OpenRouter para atribuir la app; el resto de
  // los endpoints OpenAI-compatible ignoran headers que no conocen.
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    'HTTP-Referer': 'https://sededebebidas.com.ar',
    'X-Title': 'Sede de Bebidas ERP',
  };

  const payload: Record<string, unknown> = {
    model: config.model,
    messages: messages.map((m) => {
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
  };

  if (tools.length > 0) {
    payload.tools = tools;
    payload.tool_choice = 'auto';
  }

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Error en el proveedor de IA (${res.status}): ${errText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const toolCallsMap: Record<number, { id?: string; name?: string; arguments: string }> = {};

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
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
          const idx = tc.index ?? 0;
          if (!toolCallsMap[idx]) toolCallsMap[idx] = { arguments: '' };
          if (tc.id) toolCallsMap[idx].id = tc.id;
          if (tc.function?.name) toolCallsMap[idx].name = tc.function.name;
          if (tc.function?.arguments) toolCallsMap[idx].arguments += tc.function.arguments;
        }
      }
    }
  }

  const toolCalls: ToolCall[] = Object.keys(toolCallsMap).map((k) => {
    const tc = toolCallsMap[Number(k)];
    return {
      id: tc.id || `call_${Math.random().toString(36).slice(2, 9)}`,
      type: 'function',
      function: {
        name: tc.name || '',
        arguments: tc.arguments || '{}',
      },
    };
  });

  yield {
    type: 'done',
    finalMessage: {
      role: 'assistant',
      content: content || null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
  };
}
