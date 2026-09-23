import { json, type RequestHandler } from '@sveltejs/kit';
import { streamLlm, resolveLlmConfig, type ChatMessage } from '$lib/server/ai/llm';
import { TOOL_DEFINITIONS, executeTool } from '$lib/server/ai/tools';
import { buildSystemPrompt } from '$lib/server/ai/prompt';
import { requireAdmin } from '$lib/server/auth';

const MAX_TURNS = 5;

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.messages)) {
    return json({ error: 'Formato inválido de mensajes' }, { status: 400 });
  }

  const incomingMessages: ChatMessage[] = body.messages;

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
          for await (const event of streamLlm({ messages: history, tools: TOOL_DEFINITIONS })) {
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
              let parsedArgs: Record<string, any> = {};
              try {
                parsedArgs = JSON.parse(tc.function.arguments || '{}');
              } catch {}

              sendEvent({
                type: 'tool_start',
                id: tc.id,
                name: tc.function.name,
                args: parsedArgs,
              });

              let toolResultContent = '';
              try {
                const result = await executeTool(tc.function.name, parsedArgs);
                toolResultContent = JSON.stringify(result);
              } catch (err: any) {
                toolResultContent = JSON.stringify({ error: err?.message || 'Error al ejecutar herramienta' });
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
      } catch (err: any) {
        sendEvent({
          type: 'error',
          error: err?.message || 'Ocurrió un error inesperado al consultar el modelo de IA.',
        });
      } finally {
        controller.close();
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
