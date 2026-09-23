/**
 * Motor de Asistente de Voz en tiempo real con Web Speech API + OpenAI TTS.
 * Portado y optimizado para móviles y escritorio con Svelte 5 runes.
 */

import { toSpeechText } from '$lib/speech-text';

export type VoiceAssistantStatus = 'idle' | 'listening' | 'processing' | 'speaking';

const LANGUAGE = 'es-AR';
const VOICE = 'nova';
const AUTO_SEND_DELAY_MS = 1000;

export interface VoiceAssistantOptions {
  onSendMessage?: (text: string) => Promise<string | void>;
  onTranscriptChange?: (text: string) => void;
}

const STOP_WORDS = new Set([
  'para',
  'pará',
  'para para',
  'pará pará',
  'stop',
  'espera',
  'esperá',
  'corta',
  'cortá',
  'silencio',
  'callate',
  'cállate',
  'basta',
  'ya está',
  'listo',
  'pausa',
  'pause',
  'shh',
]);

function isPureStopCommand(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '');
  return STOP_WORDS.has(normalized);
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
  private silenceTimer: any = null;
  private maxUtteranceTimer: any = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentUtteranceText = '';
  private lastHeardText = '';
  private assistantSpeakingStartedAt = 0;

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

  speakText = async (text: string) => {
    if (!text || this.isMuted || !this.isSessionActive) {
      if (this.isSessionActive) this.cancelListening();
      return;
    }

    this.stopAudio();
    this.status = 'speaking';
    this.assistantSpeakingStartedAt = Date.now();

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

      const utterance = new SpeechSynthesisUtterance(toSpeechText(text));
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
    const textToSubmit = (this.currentUtteranceText || this.transcript).trim();
    if (!textToSubmit) {
      this.cancelListening();
      return;
    }
    this.submitSpeech(textToSubmit);
  };

  submitSpeech = async (textToSubmit: string) => {
    const cleaned = textToSubmit.trim();
    if (!cleaned || this.status === 'processing') return;

    if (isPureStopCommand(cleaned)) {
      this.cancelListening();
      return;
    }

    this.clearTimers();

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
    this.currentUtteranceText = '';
    this.lastHeardText = '';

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

  private clearTimers = () => {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.maxUtteranceTimer) {
      clearTimeout(this.maxUtteranceTimer);
      this.maxUtteranceTimer = null;
    }
  };

  /** Envía lo transcripto si en `ms` no llegó nada nuevo. */
  private submitAfter = (ms: number) =>
    setTimeout(() => {
      if (this.currentUtteranceText && this.isSessionActive) {
        this.submitSpeech(this.currentUtteranceText);
      }
    }, ms);

  startListening = async () => {
    this.error = null;
    this.stopAudio();
    this.clearTimers();
    this.isSessionActive = true;
    this.currentUtteranceText = '';
    this.lastHeardText = '';
    this.transcript = '';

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
        let interim = '';
        let final = '';
        let hasFinalResult = false;

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const res = event.results[i];
          if (res.isFinal) {
            final += res[0].transcript;
            hasFinalResult = true;
          } else {
            interim += res[0].transcript;
          }
        }

        const currentText = (final || interim).trim();
        if (!currentText || !this.isSessionActive) return;

        // Barge-in: interrumpe el habla de la IA si el usuario habla
        if (this.status === 'speaking') {
          const timeSinceSpeechStarted = Date.now() - this.assistantSpeakingStartedAt;
          if (timeSinceSpeechStarted > 300 && currentText.length >= 2) {
            this.stopAudio();
            this.status = 'listening';

            if (isPureStopCommand(currentText)) {
              this.transcript = '';
              this.currentUtteranceText = '';
              this.lastHeardText = '';
              return;
            }
          } else {
            return;
          }
        }

        const isNewText = currentText !== this.lastHeardText;
        this.lastHeardText = currentText;
        this.transcript = currentText;
        this.currentUtteranceText = currentText;

        if (this.onTranscriptChange) {
          this.onTranscriptChange(currentText);
        }

        // Si el usuario dijo algo nuevo, reseteamos el timer de silencio
        if (isNewText) {
          if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
          }

          // Si el motor ya finalizó la frase gramatical, cortamos más rápido (700ms); si es interim, esperamos 1000ms
          this.silenceTimer = this.submitAfter(hasFinalResult ? 700 : AUTO_SEND_DELAY_MS);

          // Timer máximo de seguridad: si después de 4.5s no se ha cortado, enviar
          if (!this.maxUtteranceTimer) {
            this.maxUtteranceTimer = this.submitAfter(4500);
          }
        } else {
          // El texto no cambió (el motor solo emite ruido de fondo o eventos duplicados)
          // NO reseteamos el timer para permitir que corte con seguridad
          if (!this.silenceTimer) {
            this.silenceTimer = this.submitAfter(700);
          }
        }
      };

      // Detección nativa del navegador cuando finaliza el habla
      recognition.onspeechend = () => {
        if (this.currentUtteranceText.trim() && this.isSessionActive) {
          this.clearTimers();
          this.silenceTimer = this.submitAfter(450);
        }
      };

      recognition.onsoundend = () => {
        if (this.currentUtteranceText.trim() && this.isSessionActive && !this.silenceTimer) {
          this.silenceTimer = this.submitAfter(500);
        }
      };

      recognition.onerror = (event: any) => {
        if (event.error === 'not-allowed') {
          this.error = 'Permiso de micrófono denegado en el navegador.';
          this.isSessionActive = false;
          this.status = 'idle';
        }
      };

      recognition.onend = () => {
        this.isRecognitionRunning = false;
        if (this.isSessionActive && this.status === 'listening') {
          if (this.currentUtteranceText.trim()) {
            this.submitSpeech(this.currentUtteranceText);
          } else {
            setTimeout(() => {
              this.ensureRecognitionRunning();
            }, 100);
          }
        } else if (!this.isSessionActive) {
          this.status = 'idle';
        }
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
    this.clearTimers();

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    this.stopAudio();
    this.status = 'idle';
    this.transcript = '';
    this.currentUtteranceText = '';
    this.lastHeardText = '';
  };
}
