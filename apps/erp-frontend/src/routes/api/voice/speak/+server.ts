import { json, type RequestHandler } from '@sveltejs/kit';
import { env } from '$lib/server/env';
import { requireAdmin } from '$lib/server/auth';
import { reportEvent } from '$lib/server/observability';
import { toSpeechText } from '$lib/speech-text';
import { MAX_TTS_CHARS, TTS_MAX_BODY_BYTES, createRateLimiter, readCappedText } from '$lib/ai-guards';

const TTS_TIMEOUT_MS = 20_000;
const TTS_ERROR = 'No se pudo generar la voz en este momento.';
const limiter = createRateLimiter(20);

/** Only an OpenAI key goes to api.openai.com; LLM_API_KEY counts only when no other provider is configured. */
function openAiKey(): string | undefined {
  if (env.OPENAI_API_KEY) return env.OPENAI_API_KEY;
  if (!env.LLM_BASE_URL && !env.OPENROUTER_API_KEY) return env.LLM_API_KEY;
  return undefined;
}

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  if (!limiter.check(locals.user!.id)) {
    return json({ error: 'Demasiadas solicitudes de voz. Esperá un minuto.' }, { status: 429 });
  }
  const read = await readCappedText(request, TTS_MAX_BODY_BYTES);
  if (!read.ok) return json({ error: 'El texto es demasiado largo.' }, { status: 413 });

  let body: { text?: unknown; voice?: unknown } = {};
  try {
    body = JSON.parse(read.text) ?? {};
  } catch {}
  const { text, voice = 'nova' } = body;

  if (!text || typeof text !== 'string') {
    return json({ error: 'Se requiere el texto para sintetizar voz.' }, { status: 400 });
  }

  const apiKey = openAiKey();
  if (!apiKey) {
    return json({ error: 'OpenAI API key no configurada en OPENAI_API_KEY.' }, { status: 500 });
  }

  const cleanText = toSpeechText(text);
  if (!cleanText) {
    return json({ error: 'No hay texto legible para pronunciar.' }, { status: 400 });
  }
  if (cleanText.length > MAX_TTS_CHARS) {
    return json({ error: `El texto supera los ${MAX_TTS_CHARS} caracteres.` }, { status: 400 });
  }

  const allowedVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];
  const chosenVoice = typeof voice === 'string' && allowedVoices.includes(voice) ? voice : 'nova';

  try {
    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: cleanText,
        voice: chosenVoice,
        speed: 1.0,
        response_format: 'mp3',
      }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(TTS_TIMEOUT_MS)]),
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      reportEvent({ level: 'error', source: 'server', event: 'ai_tts_error', status: response.status });
      return json({ error: TTS_ERROR }, { status: 502 });
    }

    const audioBuffer = await response.arrayBuffer();

    return new Response(audioBuffer, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': audioBuffer.byteLength.toString(),
        'Cache-Control': 'no-cache',
      },
    });
  } catch {
    reportEvent({ level: 'error', source: 'server', event: 'ai_tts_error' });
    return json({ error: TTS_ERROR }, { status: 502 });
  }
};
