import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, RotateCcw, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import type { ChatTurn } from '../types/accounting.ts';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

interface VoiceAssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  turns: ChatTurn[];
  isProcessing: boolean;
  mode: 'ai' | 'offline';
  onModeChange: (mode: 'ai' | 'offline') => void;
  ttsEnabled: boolean;
  onToggleTts: () => void;
  onSendCommand: (command: string) => Promise<void>;
  onResetChat: () => Promise<void>;
}

const QUICK_EXAMPLES = [
  'Paid 15,000 office rent via bank',
  'Talha Mushtaq se 25,000 cash wasool kiye',
  'Record 8,500 utilities bill paid from cash',
  'What is my cash balance and net income?',
];

export const VoiceAssistantPanel: React.FC<VoiceAssistantPanelProps> = ({
  isOpen,
  onClose,
  turns,
  isProcessing,
  mode,
  onModeChange,
  ttsEnabled,
  onToggleTts,
  onSendCommand,
  onResetChat,
}) => {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [speechLang, setSpeechLang] = useState<'en-US' | 'en-PK'>('en-PK');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, isProcessing, interimText]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  if (!isOpen) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    setVoiceError(null);
    await onSendCommand(trimmed);
  };

  const toggleVoice = () => {
    setVoiceError(null);
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceError('Voice input requires Chrome, Edge, or Safari. You can type commands below.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = speechLang;
      rec.interimResults = true;
      rec.continuous = false;

      let latestTranscript = '';
      let sentFinal = false;

      rec.onstart = () => {
        setListening(true);
        setInterimText('');
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let combined = '';
        let finalStr = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          combined += res[0].transcript;
          if (res.isFinal) finalStr += res[0].transcript;
        }
        latestTranscript = (finalStr || combined).trim();
        setInterimText(combined.trim());

        if (finalStr.trim() && !sentFinal) {
          sentFinal = true;
          setInterimText('');
          void onSendCommand(finalStr.trim());
        }
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        setListening(false);
        setInterimText('');
        if (event.error === 'not-allowed') {
          setVoiceError('Microphone access was denied.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setVoiceError(`Voice recognition error: ${event.error}`);
        }
      };

      rec.onend = () => {
        setListening(false);
        setInterimText('');
        if (latestTranscript && !sentFinal) {
          sentFinal = true;
          void onSendCommand(latestTranscript);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setVoiceError('Could not start microphone recognition.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Khata Assistant"
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:w-[420px] h-full bg-white shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Warm Gradient Header */}
        <div className="khata-gradient text-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display">AI Khata Assistant</h2>
                <p className="text-[11px] text-white/85">English & Roman Urdu · Voice & Khata</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onResetChat}
                disabled={isProcessing || turns.length === 0}
                title="Clear chat"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/15 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI Assistant"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-white/15 rounded-xl">
              <button
                type="button"
                onClick={() => onModeChange('ai')}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'ai' ? 'bg-white text-[#D9381E]' : 'text-white'
                }`}
              >
                Gemini AI
              </button>
              <button
                type="button"
                onClick={() => onModeChange('offline')}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'offline' ? 'bg-white text-[#D9381E]' : 'text-white'
                }`}
              >
                Offline Parser
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleTts}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              {ttsEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {ttsEnabled ? 'Voice On' : 'Voice Off'}
            </button>
          </div>
        </div>

        {/* Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F5F6F8]">
          {turns.length === 0 ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed">
                Speak or type in English or Roman Urdu to record party Khata entries, expenses, or check your P&L and cash balances.
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500">Try a command</p>
                {QUICK_EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void onSendCommand(example)}
                    className="w-full text-left px-3.5 py-2.5 text-xs text-slate-800 bg-white hover:border-[#EE5A24] border border-slate-200 rounded-xl transition-colors cursor-pointer"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    turn.role === 'user'
                      ? 'khata-gradient text-white'
                      : turn.role === 'error'
                        ? 'bg-red-50 border border-red-200 text-red-800'
                        : 'bg-white border border-slate-200 text-slate-900'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{turn.text}</p>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 px-1">
                  <span>{turn.timestamp}</span>
                  {turn.toolsUsed &&
                    turn.toolsUsed.map((t, idx) => (
                      <React.Fragment key={`${turn.id}-t-${idx}`}>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#D9381E]">{t.summary}</span>
                      </React.Fragment>
                    ))}
                </div>
              </div>
            ))
          )}

          {isProcessing && (
            <div className="inline-block rounded-2xl px-3.5 py-2.5 text-xs text-slate-600 bg-white border border-slate-200">
              Processing accounting command...
            </div>
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Input */}
        <div className="p-3.5 border-t border-slate-200 bg-white space-y-2">
          {listening && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              <span className="truncate">{interimText || 'Listening...'}</span>
              <button type="button" onClick={toggleVoice} className="font-bold cursor-pointer">
                Stop
              </button>
            </div>
          )}
          {voiceError && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {voiceError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleVoice}
              disabled={isProcessing}
              className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                listening
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type or speak command..."
              disabled={isProcessing}
              className="flex-1 h-11 px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-full focus:outline-none focus:bg-white focus:border-[#EE5A24]"
            />
            <button
              type="submit"
              disabled={isProcessing || !input.trim()}
              className="h-11 w-11 rounded-full khata-gradient text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>Voice Locale</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSpeechLang('en-US')}
                className={`cursor-pointer ${speechLang === 'en-US' ? 'font-bold text-[#D9381E]' : ''}`}
              >
                English (US)
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => setSpeechLang('en-PK')}
                className={`cursor-pointer ${speechLang === 'en-PK' ? 'font-bold text-[#D9381E]' : ''}`}
              >
                English / Roman Urdu
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
