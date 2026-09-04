/**
 * Motor de Asistente de Voz en tiempo real con Web Speech API + OpenAI TTS.
 * Portado y adaptado de horizon-finance-ai para Svelte 5 runes.
 */

export type VoiceAssistantStatus = 'idle' | 'listening' | 'processing' | 'speaking';

export interface VoiceAssistantOptions {
  language?: string;
  voice?: string;
  autoSendDelayMs?: number;
  keepListeningAfterReply?: boolean;
  onSendMessage?: (text: string) => Promise<string | void>;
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

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export class VoiceAssistant {
  status: VoiceAssistantStatus = $state('idle');
  transcript: string = $state('');
  assistantReply: string = $state('');
  isMuted: boolean = $state(false);
  audioLevel: number = $state(0);
  error: string | null = $state(null);

  language: string;
  voice: string;
  autoSendDelayMs: number;
  keepListeningAfterReply: boolean;
  onSendMessage?: (text: string) => Promise<string | void>;

  private isSessionActive = false;
  private isRecognitionRunning = false;
  private recognition: any = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private animFrameId: number | null = null;
  private silenceTimer: any = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentUtteranceText = '';
  private assistantSpeakingStartedAt = 0;

  constructor(options: VoiceAssistantOptions = {}) {
    this.language = options.language ?? 'es-AR';
    this.voice = options.voice ?? 'nova';
    this.autoSendDelayMs = options.autoSendDelayMs ?? 1400;
    this.keepListeningAfterReply = options.keepListeningAfterReply ?? false;
    this.onSendMessage = options.onSendMessage;
  }

  get isSupported(): boolean {
    return isSpeechRecognitionSupported();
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
      if (this.isSessionActive) {
        if (this.keepListeningAfterReply) {
          this.status = 'listening';
          this.transcript = '';
          this.currentUtteranceText = '';
          this.ensureRecognitionRunning();
        } else {
          this.stopListening();
        }
      }
      return;
    }

    this.stopAudio();
    this.status = 'speaking';
    this.assistantReply = text;
    this.assistantSpeakingStartedAt = Date.now();

    const onPlaybackFinished = () => {
      this.currentAudio = null;
      if (this.isSessionActive && this.keepListeningAfterReply) {
        this.status = 'listening';
        this.transcript = '';
        this.currentUtteranceText = '';
        this.ensureRecognitionRunning();
      } else {
        this.stopListening();
      }
    };

    try {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: this.voice }),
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

      const cleanSpeech = text
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/#+\s/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^[\s*-]+/gm, '')
        .replace(/\$\s*(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/g, '$1 pesos')
        .replace(/\$\s*(\d+)(?:,\d{1,2})?/g, (_match, n) => {
          const num = parseInt(n, 10);
          return (num >= 1000 ? num.toLocaleString('es-AR') : num) + ' pesos';
        })
        .replace(/[\n\r]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const utterance = new SpeechSynthesisUtterance(cleanSpeech);
      utterance.lang = this.language;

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

  submitSpeech = async (textToSubmit: string) => {
    const cleaned = textToSubmit.trim();
    if (!cleaned || this.status === 'processing') return;

    if (isPureStopCommand(cleaned)) {
      this.stopListening();
      return;
    }

    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    this.status = 'processing';
    this.transcript = cleaned;
    this.currentUtteranceText = '';

    try {
      if (this.onSendMessage) {
        const reply = await this.onSendMessage(cleaned);
        if (reply && typeof reply === 'string' && this.isSessionActive) {
          await this.speakText(reply);
        } else if (this.isSessionActive) {
          if (this.keepListeningAfterReply) {
            this.status = 'listening';
            this.transcript = '';
            this.ensureRecognitionRunning();
          } else {
            this.stopListening();
          }
        }
      } else if (this.isSessionActive) {
        this.stopListening();
      }
    } catch (err: unknown) {
      this.error = err instanceof Error ? err.message : 'Error al procesar la consulta';
      this.stopListening();
    }
  };

  private setupAudioMeter = async () => {
    try {
      if (typeof window === 'undefined') return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaStream = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      this.audioContext = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.3;
      source.connect(analyser);
      this.analyser = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        if (!this.analyser || !this.isSessionActive) return;
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        this.audioLevel = Math.min(1, avg / 70);

        this.animFrameId = requestAnimationFrame(updateMeter);
      };

      updateMeter();
    } catch {
      // Permiso de micrófono o Web Audio no disponible
    }
  };

  private teardownAudioMeter = () => {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close();
      this.audioContext = null;
    }
    this.audioLevel = 0;
  };

  startListening = async () => {
    this.error = null;
    this.stopAudio();
    this.isSessionActive = true;
    this.currentUtteranceText = '';
    this.transcript = '';

    if (typeof window === 'undefined') return;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      this.error = 'El reconocimiento de voz no es compatible con este navegador (usa Chrome, Edge o Safari).';
      return;
    }

    try {
      await this.setupAudioMeter();

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = this.language;

      recognition.onstart = () => {
        this.isRecognitionRunning = true;
        if (this.status !== 'processing' && this.status !== 'speaking') {
          this.status = 'listening';
        }
      };

      recognition.onresult = (event: any) => {
        let interim = '';
        let final = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const res = event.results[i];
          if (res.isFinal) {
            final += res[0].transcript;
          } else {
            interim += res[0].transcript;
          }
        }

        const currentText = (final || interim).trim();
        if (!currentText || !this.isSessionActive) return;

        // Barge-in inteligente: interrumpe el habla de la IA si el usuario habla
        if (this.status === 'speaking') {
          const timeSinceSpeechStarted = Date.now() - this.assistantSpeakingStartedAt;
          if (timeSinceSpeechStarted > 300 && currentText.length >= 2) {
            this.stopAudio();
            this.status = 'listening';

            if (isPureStopCommand(currentText)) {
              this.transcript = '';
              this.currentUtteranceText = '';
              return;
            }
          } else {
            return;
          }
        }

        this.transcript = currentText;
        this.currentUtteranceText = currentText;

        if (this.silenceTimer) {
          clearTimeout(this.silenceTimer);
        }
        this.silenceTimer = setTimeout(() => {
          if (this.currentUtteranceText && this.isSessionActive) {
            this.submitSpeech(this.currentUtteranceText);
          }
        }, this.autoSendDelayMs);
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
          setTimeout(() => {
            this.ensureRecognitionRunning();
          }, 100);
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

  stopListening = () => {
    this.isSessionActive = false;
    this.isRecognitionRunning = false;

    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    this.teardownAudioMeter();
    this.stopAudio();
    this.status = 'idle';
    this.transcript = '';
    this.currentUtteranceText = '';
  };

  interrupt = () => {
    this.stopAudio();
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.transcript = '';
    this.currentUtteranceText = '';
    this.stopListening();
  };

  destroy = () => {
    this.stopListening();
  };
}
