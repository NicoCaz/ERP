import { error, json, type RequestHandler } from '@sveltejs/kit';
import { env } from '$lib/server/env';

const ADMIN_ROLES = ['PROPIETARIO', 'ADMIN'];

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) {
    throw error(403, 'No tenés permisos para usar el módulo de voz.');
  }

  try {
    const { text, voice = 'nova', speed = 1.0 } = await request.json().catch(() => ({}));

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

    // Limpiamos formato markdown y preparamos monedas/números para pronunciación natural en español argentino
    const cleanText = text
      .replace(/```[\s\S]*?```/g, '') // bloques de código
      .replace(/`([^`]+)`/g, '$1') // código en línea
      .replace(/\*\*([^*]+)\*\*/g, '$1') // negrita
      .replace(/\*([^*]+)\*/g, '$1') // cursiva
      .replace(/#+\s/g, '') // encabezados
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links markdown
      .replace(/^[\s*-]+/gm, '') // viñetas de listas
      // Prevenir que TTS confunda montos en pesos con dólares o decimales
      .replace(/\$\s*(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/g, '$1 pesos')
      .replace(/\$\s*(\d+)(?:,\d{1,2})?/g, (_match, n) => {
        const num = parseInt(n, 10);
        return (num >= 1000 ? num.toLocaleString('es-AR') : num) + ' pesos';
      })
      .replace(/[\n\r]+/g, ' ') // saltos de línea
      .replace(/\s+/g, ' ')
      .trim();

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
        speed: Math.max(0.25, Math.min(4.0, speed)),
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
