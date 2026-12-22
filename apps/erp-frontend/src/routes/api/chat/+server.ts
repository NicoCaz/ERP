import { reportHandledError } from '$lib/server/report-error';
import { json, type RequestHandler } from '@sveltejs/kit';
import { streamLlm, resolveLlmConfig, AI_PROVIDER_ERROR, type ChatMessage } from '$lib/server/ai/llm';
import { TOOL_DEFINITIONS, executeTool } from '$lib/server/ai/tools';
import { buildSystemPrompt } from '$lib/server/ai/prompt';
import { requireAdmin } from '$lib/server/auth';
import { CHAT_MAX_BODY_BYTES, createRateLimiter, parseToolArgs, readCappedText, validateChatMessages } from '$lib/ai-guards';

const MAX_TURNS = 5;
const limiter = createRateLimiter(20);

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  if (!limiter.check(locals.user!.id)) {
    return json({ error: 'Demasiadas consultas. Esperá un minuto.' }, { status: 429 });
  }
  const read = await readCappedText(request, CHAT_MAX_BODY_BYTES);
  if (!read.ok) return json({ error: 'La conversación es demasiado larga.' }, { status: 413 });

  let body: { messages?: unknown } | null = null;
  try {
    body = JSON.parse(read.text);
  } catch {}
  const validated = validateChatMessages(body?.messages);
  if (!validated.ok) {
    return json({ error: 'Formato inválido de mensajes' }, { status: 400 });
  }

  const incomingMessages: ChatMessage[] = validated.messages;

  // Verificamos si hay proveedor configurado
  const config = resolveLlmConfig();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: Record<string, any>) => {
        controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };

      try {
        if (!config) {
          sendEvent({
            type: 'delta',
            text: '⚠️ **Asistente IA no configurado**\n\nPara habilitar el asistente inteligente con acceso a los datos de Sede de Bebidas OS, configurá tu clave de API en el archivo `.env` del servidor:\n\n```bash\n# Ejemplo con OpenAI:\nOPENAI_API_KEY="sk-..."\n\n# O con OpenRouter (Claude, DeepSeek, etc):\nOPENROUTER_API_KEY="sk-or-..."\n\n# O con servidor local (Ollama):\nLLM_BASE_URL="http://localhost:11434/v1"\n```\n\nUna vez agregada la clave, refrescá la página y podés comenzar a hacer preguntas en tiempo real.',
          });
          sendEvent({ type: 'done' });
          return;
        }

        let history: ChatMessage[] = [
          { role: 'system', content: buildSystemPrompt() },
          ...incomingMessages,
        ];

        for (let turn = 0; turn < MAX_TURNS; turn++) {
          let finalAssistantMessage: ChatMessage | null = null;
          // Last turn without tools: the model has to answer with what it already has.
          const tools = turn < MAX_TURNS - 1 ? TOOL_DEFINITIONS : [];
          for await (const event of streamLlm({ messages: history, tools, signal: request.signal })) {
            if (event.type === 'text') {
              sendEvent({ type: 'delta', text: event.text });
            } else if (event.type === 'done') {
              finalAssistantMessage = event.finalMessage;
            }
          }

          if (!finalAssistantMessage) break;

          history.push(finalAssistantMessage);

          const toolCalls = finalAssistantMessage.role === 'assistant' ? finalAssistantMessage.tool_calls : undefined;

          if (toolCalls && toolCalls.length > 0) {
            for (const tc of toolCalls) {
              const parsed = parseToolArgs(tc.function.name, tc.function.arguments);

              sendEvent({
                type: 'tool_start',
                id: tc.id,
                name: tc.function.name,
                args: parsed.ok ? parsed.args : {},
              });

              let toolResultContent = '';
              if (!parsed.ok) {
                toolResultContent = JSON.stringify({ error: 'Parámetros inválidos' });
              } else {
                try {
                  const result = await executeTool(tc.function.name, parsed.args);
                  toolResultContent = JSON.stringify(result);
                } catch (err) {
                  reportHandledError(err);
                  // DB/driver messages can carry SQL or row data: the model gets a generic error.
                  toolResultContent = JSON.stringify({ error: 'Error al ejecutar herramienta' });
                }
              }

              sendEvent({
                type: 'tool_result',
                id: tc.id,
                content: toolResultContent,
              });

              history.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: toolResultContent,
              });
            }
          } else {
            // No hubo llamados a herramientas, la respuesta fue final
            sendEvent({ type: 'done' });
            break;
          }
        }
      } catch (err) {
        if (!request.signal.aborted) {
          // Only our own clean message (provider failure) is shown; anything else stays generic.
          const known = err instanceof Error && err.message === AI_PROVIDER_ERROR;
          // Provider failures were already reported in llm.ts.
          if (!known) reportHandledError(err);
          sendEvent({
            type: 'error',
            error: known ? AI_PROVIDER_ERROR : 'Ocurrió un error inesperado al consultar el modelo de IA.',
          });
        }
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
};
