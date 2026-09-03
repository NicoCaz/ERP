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
  provider: 'openai' | 'openrouter' | 'anthropic' | 'ollama' | 'custom';
  apiKey: string;
  baseUrl: string;
  model: string;
}

export function resolveLlmConfig(): ResolvedLlmConfig | null {
  const providerEnv = (env.LLM_PROVIDER || '').toLowerCase();
  const apiKeyEnv = env.LLM_API_KEY || env.OPENAI_API_KEY || env.OPENROUTER_API_KEY || env.ANTHROPIC_API_KEY || '';
  const customBaseUrl = env.LLM_BASE_URL;
  const model = env.LLM_MODEL || 'gpt-4o-mini';

  if (customBaseUrl) {
    return {
      provider: 'custom',
      apiKey: apiKeyEnv || 'dummy-key',
      baseUrl: customBaseUrl.replace(/\/$/, ''),
      model,
    };
  }

  if (env.OPENROUTER_API_KEY || providerEnv === 'openrouter') {
    return {
      provider: 'openrouter',
      apiKey: env.OPENROUTER_API_KEY || apiKeyEnv,
      baseUrl: 'https://openrouter.ai/api/v1',
      model: env.LLM_MODEL || 'openai/gpt-4o-mini',
    };
  }

  if (env.OPENAI_API_KEY || providerEnv === 'openai') {
    return {
      provider: 'openai',
      apiKey: env.OPENAI_API_KEY || apiKeyEnv,
      baseUrl: 'https://api.openai.com/v1',
      model: env.LLM_MODEL || 'gpt-4o-mini',
    };
  }

  if (env.ANTHROPIC_API_KEY || providerEnv === 'anthropic') {
    return {
      provider: 'anthropic',
      apiKey: env.ANTHROPIC_API_KEY || apiKeyEnv,
      baseUrl: 'https://api.anthropic.com/v1',
      model: env.LLM_MODEL || 'claude-3-5-sonnet-latest',
    };
  }

  if (apiKeyEnv) {
    return {
      provider: 'openai',
      apiKey: apiKeyEnv,
      baseUrl: 'https://api.openai.com/v1',
      model,
    };
  }

  return null;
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

  // Handle Anthropic directly if provider is anthropic and native endpoint is used
  if (config.provider === 'anthropic' && config.baseUrl.includes('anthropic.com')) {
    yield* streamAnthropic(config, args.messages, args.tools);
    return;
  }

  // Standard OpenAI-compatible format (OpenAI, OpenRouter, Ollama, Groq, xAI, LocalAI, vLLM)
  yield* streamOpenAiCompatible(config, args.messages, args.tools);
}

async function* streamOpenAiCompatible(
  config: ResolvedLlmConfig,
  messages: ChatMessage[],
  tools: ToolDefinition[]
): AsyncGenerator<StreamEvent> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };

  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://sededebebidas.com.ar';
    headers['X-Title'] = 'Sede de Bebidas ERP';
  }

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

async function* streamAnthropic(
  config: ResolvedLlmConfig,
  messages: ChatMessage[],
  tools: ToolDefinition[]
): AsyncGenerator<StreamEvent> {
  const systemMsg = messages.find((m) => m.role === 'system');
  const nonSystemMessages = messages.filter((m) => m.role !== 'system');

  const anthropicMessages = nonSystemMessages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.tool_call_id,
            content: m.content,
          },
        ],
      };
    }
    if (m.role === 'assistant') {
      const contentParts: any[] = [];
      if (m.content) contentParts.push({ type: 'text', text: m.content });
      if (m.tool_calls) {
        for (const tc of m.tool_calls) {
          let input = {};
          try {
            input = JSON.parse(tc.function.arguments);
          } catch {}
          contentParts.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input,
          });
        }
      }
      return {
        role: 'assistant',
        content: contentParts.length > 0 ? contentParts : (m.content || ''),
      };
    }
    return {
      role: 'user',
      content: m.content,
    };
  });

  const anthropicTools = tools.map((t) => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }));

  const res = await fetch(`${config.baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 3000,
      system: systemMsg?.content,
      messages: anthropicMessages,
      tools: anthropicTools.length > 0 ? anthropicTools : undefined,
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Anthropic error (${res.status}): ${errText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const toolCalls: ToolCall[] = [];
  let currentToolCall: { id: string; name: string; argumentsJson: string } | null = null;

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
      let event: any;
      try {
        event = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (event.type === 'content_block_start') {
        if (event.content_block?.type === 'tool_use') {
          currentToolCall = {
            id: event.content_block.id,
            name: event.content_block.name,
            argumentsJson: '',
          };
        }
      } else if (event.type === 'content_block_delta') {
        if (event.delta?.type === 'text_delta') {
          content += event.delta.text;
          yield { type: 'text', text: event.delta.text };
        } else if (event.delta?.type === 'input_json_delta' && currentToolCall) {
          currentToolCall.argumentsJson += event.delta.partial_json;
        }
      } else if (event.type === 'content_block_stop') {
        if (currentToolCall) {
          toolCalls.push({
            id: currentToolCall.id,
            type: 'function',
            function: {
              name: currentToolCall.name,
              arguments: currentToolCall.argumentsJson || '{}',
            },
          });
          currentToolCall = null;
        }
      }
    }
  }

  yield {
    type: 'done',
    finalMessage: {
      role: 'assistant',
      content: content || null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
  };
}
