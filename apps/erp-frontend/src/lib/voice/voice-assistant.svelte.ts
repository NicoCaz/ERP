/**
 * Motor de Asistente de Voz en tiempo real con Web Speech API + OpenAI TTS.
 * Portado y optimizado para móviles y escritorio con Svelte 5 runes.
 */

import { toSpokenReply } from '$lib/speech-text';
import { joinSpeech } from './transcript';

export type VoiceAssistantStatus = 'idle' | 'listening' | 'processing' | 'speaking';

const LANGUAGE = 'es-AR';
const VOICE = 'nova';
/** The mic turns itself off after this long without a new word. Nothing is sent on its own. */
const IDLE_MS = 60_000;

const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'El navegador no tiene permiso para usar el micrófono. Tocá el candado junto a la dirección y permitilo.',
  'service-not-allowed': 'El navegador no tiene permiso para usar el micrófono. Tocá el candado junto a la dirección y permitilo.',
  'audio-capture': 'No se encontró un micrófono.',
  network: 'Se cortó la conexión y dejé de escuchar. Revisá internet y probá de nuevo.',
};

export interface VoiceAssistantOptions {
  onSendMessage?: (text: string) => Promise<string | void>;
  onTranscriptChange?: (text: string) => void;
}

function getSR(): any {
  if (typeof window === 'undefined') return undefined;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSR());
}

export class VoiceAssistant {
  status: VoiceAssistantStatus = $state('idle');
  transcript: string = $state('');
  isMuted: boolean = $state(false);
  error: string | null = $state(null);

  onSendMessage?: (text: string) => Promise<string | void>;
  onTranscriptChange?: (text: string) => void;

  private isSessionActive = false;
  private isRecognitionRunning = false;
  private recognition: any = null;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private currentAudio: HTMLAudioElement | null = null;
  /** Said before the engine last restarted (it stops by itself after a pause on phones). */
  private saidBefore = '';

  constructor(options: VoiceAssistantOptions = {}) {
    this.onSendMessage = options.onSendMessage;
    this.onTranscriptChange = options.onTranscriptChange;
  }

  stopAudio = () => {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.src = '';
      } catch {}
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  };

  private ensureRecognitionRunning = () => {
    if (!this.isSessionActive || !this.recognition) return;
    if (!this.isRecognitionRunning) {
      try {
        this.recognition.start();
      } catch (err: any) {
        if (err.name === 'InvalidStateError') {
          this.isRecognitionRunning = true;
        }
      }
    }
  };

  speakText = async (reply: string) => {
    const text = toSpokenReply(reply);
    if (!text || this.isMuted || !this.isSessionActive) {
      if (this.isSessionActive) this.cancelListening();
      return;
    }

    this.stopAudio();
    this.status = 'speaking';

    const onPlaybackFinished = () => {
      this.currentAudio = null;
      this.cancelListening();
    };

    try {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: VOICE }),
      });

      if (res.ok) {
        const blob = await res.blob();
        if (!this.isSessionActive || this.status !== 'speaking') {
          return;
        }

        const audioUrl = URL.createObjectURL(blob);
        const audio = new Audio(audioUrl);
        this.currentAudio = audio;

        audio.onended = () => {
          URL.revokeObjectURL(audioUrl);
          onPlaybackFinished();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(audioUrl);
          onPlaybackFinished();
        };

        await audio.play();
        return;
      }
    } catch {
      // Fallback a Web Speech API si el endpoint falla
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (!this.isSessionActive || this.status !== 'speaking') return;

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = LANGUAGE;

      const voices = window.speechSynthesis.getVoices();
      const spanishVoice =
        voices.find((v) => v.lang.startsWith('es-AR')) ||
        voices.find((v) => v.lang.startsWith('es')) ||
        null;
      if (spanishVoice) {
        utterance.voice = spanishVoice;
      }

      utterance.onend = onPlaybackFinished;
      utterance.onerror = onPlaybackFinished;
      window.speechSynthesis.speak(utterance);
    } else {
      onPlaybackFinished();
    }
  };

  /**
   * Envía inmediatamente lo transcripto hasta el momento, deteniendo el micrófono
   */
  submitNow = () => {
    const textToSubmit = this.transcript.trim();
    if (!textToSubmit) {
      this.cancelListening();
      return;
    }
    this.submitSpeech(textToSubmit);
  };

  submitSpeech = async (textToSubmit: string) => {
    const cleaned = textToSubmit.trim();
    if (!cleaned || this.status === 'processing') return;

    clearTimeout(this.idleTimer);

    // Detenemos el reconocimiento antes de procesar para liberar el micrófono
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    this.isRecognitionRunning = false;

    this.status = 'processing';
    this.transcript = cleaned;

    try {
      const reply = await this.onSendMessage?.(cleaned);
      if (reply && this.isSessionActive) {
        await this.speakText(reply);
      } else if (this.isSessionActive) {
        this.cancelListening();
      }
    } catch (err: unknown) {
      this.error = err instanceof Error ? err.message : 'Error al procesar la consulta';
      this.cancelListening();
    }
  };

  private restartIdleTimer = () => {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      // What was said stays in the text box, ready to send.
      const heard = Boolean(this.transcript);
      this.cancelListening();
      if (!heard) this.error = 'No te escuché. Tocá el micrófono y probá de nuevo.';
    }, IDLE_MS);
  };

  /** `draft` is what the text box already has: dictation continues it. */
  startListening = async (draft = '') => {
    this.error = null;
    this.stopAudio();
    this.isSessionActive = true;
    this.saidBefore = draft;
    this.transcript = '';
    this.restartIdleTimer();

    const SpeechRecognition = getSR();

    if (!SpeechRecognition) {
      this.error = 'El reconocimiento de voz no es compatible con este navegador (usa Chrome, Edge o Safari).';
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = LANGUAGE;

      recognition.onstart = () => {
        this.isRecognitionRunning = true;
        if (this.status !== 'processing' && this.status !== 'speaking') {
          this.status = 'listening';
        }
      };

      recognition.onresult = (event: any) => {
        // Late results from a session already sent or cancelled.
        if (this.recognition !== recognition) return;
        const phrases = Array.from(event.results as ArrayLike<any>, (res) => res[0].transcript as string);
        const heard = joinSpeech([this.saidBefore, ...phrases]);
        if (!heard || heard === this.transcript) return;

        this.transcript = heard;
        this.onTranscriptChange?.(heard);
        this.restartIdleTimer();
      };

      recognition.onerror = (event: any) => {
        // 'no-speech' and 'aborted' are normal pauses: onend restarts the engine.
        const message = MIC_ERRORS[event.error];
        if (!message || this.recognition !== recognition) return;
        this.cancelListening();
        this.error = message;
      };

      recognition.onend = () => {
        if (this.recognition !== recognition) return;
        this.isRecognitionRunning = false;
        this.saidBefore = this.transcript || this.saidBefore;
        setTimeout(this.ensureRecognitionRunning, 100);
      };

      this.recognition = recognition;
      this.ensureRecognitionRunning();
    } catch (err: unknown) {
      this.error = err instanceof Error ? err.message : 'Error al acceder al micrófono.';
      this.isSessionActive = false;
      this.status = 'idle';
    }
  };

  /**
   * Cancela la escucha sin enviar nada y resetea
   */
  cancelListening = () => {
    this.isSessionActive = false;
    this.isRecognitionRunning = false;
    clearTimeout(this.idleTimer);

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    this.stopAudio();
    this.status = 'idle';
    this.transcript = '';
  };
}
