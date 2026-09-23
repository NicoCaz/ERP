import { json, type RequestHandler } from '@sveltejs/kit';
import { env } from '$lib/server/env';
import { requireAdmin } from '$lib/server/auth';
import { toSpeechText } from '$lib/speech-text';

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  try {
    const { text, voice = 'nova' } = await request.json().catch(() => ({}));

    if (!text || typeof text !== 'string') {
      return json({ error: 'Se requiere el texto para sintetizar voz.' }, { status: 400 });
    }

    const apiKey = env.OPENAI_API_KEY || env.LLM_API_KEY;
    if (!apiKey) {
      return json(
        { error: 'OpenAI API key no configurada en OPENAI_API_KEY.' },
        { status: 500 }
      );
    }

    const cleanText = toSpeechText(text);

    if (!cleanText) {
      return json({ error: 'No hay texto legible para pronunciar.' }, { status: 400 });
    }

    const allowedVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];
    const chosenVoice = allowedVoices.includes(voice) ? voice : 'nova';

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
    });

    if (!response.ok) {
      const errText = await response.text();
      return json(
        { error: `Error en OpenAI TTS: ${response.status} - ${errText}` },
        { status: response.status }
      );
    }

    const audioBuffer = await response.arrayBuffer();

    return new Response(audioBuffer, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': audioBuffer.byteLength.toString(),
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido al generar voz';
    return json({ error: message }, { status: 500 });
  }
};
