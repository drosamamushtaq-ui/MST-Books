import React, { useRef, useState } from 'react';
import { Camera, Grid3X3, Loader2, Mic, MicOff, Sparkles, X } from 'lucide-react';
import type { AiExtractedTransaction } from '../types/accounting.ts';

interface ChoiceBottomSheetProps {
  isOpen: boolean;
  direction: 'GAVE' | 'GOT';
  partyName?: string;
  onClose: () => void;
  onSelectManual: () => void;
  onExtracted: (data: AiExtractedTransaction) => void;
}

export const ChoiceBottomSheet: React.FC<ChoiceBottomSheetProps> = ({
  isOpen,
  direction,
  partyName,
  onClose,
  onSelectManual,
  onExtracted,
}) => {
  const [subMode, setSubMode] = useState<'menu' | 'voice'>('menu');
  const [voiceText, setVoiceText] = useState('');
  const [listening, setListening] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const isGot = direction === 'GOT';
  const titleText = isGot ? 'You Got' : 'You Gave';

  const handleClose = () => {
    setSubMode('menu');
    setVoiceText('');
    setError(null);
    setLoadingAi(false);
    onClose();
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoadingAi(true);

    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Could not read image file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/ai/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'image',
          imageBase64: base64,
          mimeType: file.type || 'image/jpeg',
          contextPartyName: partyName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not extract details from image.');
      }
      setSubMode('menu');
      onExtracted(data.extracted as AiExtractedTransaction);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process invoice image.');
    } finally {
      setLoadingAi(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVoiceExtract = async (textToProcess?: string) => {
    const clean = (textToProcess ?? voiceText).trim();
    if (!clean) {
      setError('Speak or type a short voice note first.');
      return;
    }
    setError(null);
    setLoadingAi(true);
    try {
      const res = await fetch('/api/ai/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'voice',
          text: clean,
          contextPartyName: partyName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not extract details from voice note.');
      }
      setSubMode('menu');
      setVoiceText('');
      onExtracted(data.extracted as AiExtractedTransaction);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract voice note.');
    } finally {
      setLoadingAi(false);
    }
  };

  const startSpeechCapture = () => {
    setError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError('Speech recognition is unavailable in this browser. Type your note below and tap Extract.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-PK';
    rec.interimResults = true;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error === 'not-allowed') {
        setError('Microphone permission denied.');
      }
    };
    rec.onresult = (ev) => {
      let txt = '';
      for (let i = 0; i < ev.results.length; i++) {
        txt += ev.results[i][0].transcript;
      }
      setVoiceText(txt.trim());
    };
    rec.start();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] animate-fade-in"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden transition-transform duration-200"
      >
        {/* Top Colored Edge Marker matching Screenshot 2 */}
        <div className="relative pt-3 pb-2 px-5">
          <div
            className={`absolute top-0 left-0 h-2 w-24 rounded-br-xl ${
              isGot ? 'bg-[#0E8A3E]' : 'bg-[#C62828]'
            }`}
          />
          <div className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto mb-4" />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="absolute right-4 top-4 w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="text-center space-y-1">
            <h3 className="text-xl font-bold text-slate-900 font-display">{titleText}</h3>
            <p className="text-sm text-slate-600">
              {subMode === 'menu' ? 'Choose an option' : 'Speak or type note for AI extraction'}
            </p>
          </div>
        </div>

        <div className="px-5 pb-7 pt-3">
          {error && (
            <div className="mb-4 px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {loadingAi ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-8 h-8 text-[#EE5A24] animate-spin" />
              <p className="text-sm font-medium text-slate-800">
                Extracting transaction details with Gemini AI...
              </p>
            </div>
          ) : subMode === 'menu' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                className="hidden"
              />
              <div className="grid grid-cols-3 gap-3 text-center">
                {/* Image */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="group flex flex-col items-center p-2.5 rounded-2xl hover:bg-orange-50/70 transition-colors cursor-pointer"
                >
                  <div className="relative w-16 h-16 rounded-full bg-[#FF8A1E] text-white flex items-center justify-center shadow-md shadow-orange-500/20 group-active:scale-95 transition-transform">
                    <Camera className="w-7 h-7" />
                    <Sparkles className="w-4 h-4 text-[#FF8A1E] fill-[#FF8A1E] absolute -top-0.5 -right-1 bg-white rounded-full p-0.5 shadow-xs" />
                  </div>
                  <span className="mt-2.5 text-sm font-semibold text-slate-900">Image</span>
                  <span className="mt-1 text-[11px] leading-snug text-slate-500">
                    Use AI to extract details from Invoice/Image
                  </span>
                </button>

                {/* Voice */}
                <button
                  type="button"
                  onClick={() => {
                    setSubMode('voice');
                    setError(null);
                  }}
                  className="group flex flex-col items-center p-2.5 rounded-2xl hover:bg-blue-50/70 transition-colors cursor-pointer border-x border-slate-100"
                >
                  <div className="relative w-16 h-16 rounded-full bg-[#4F6EF7] text-white flex items-center justify-center shadow-md shadow-blue-500/20 group-active:scale-95 transition-transform">
                    <Mic className="w-7 h-7" />
                    <Sparkles className="w-4 h-4 text-[#FF8A1E] fill-[#FF8A1E] absolute -top-0.5 -right-1 bg-white rounded-full p-0.5 shadow-xs" />
                  </div>
                  <span className="mt-2.5 text-sm font-semibold text-slate-900">Voice</span>
                  <span className="mt-1 text-[11px] leading-snug text-slate-500">
                    Use AI to extract details from voice note
                  </span>
                </button>

                {/* Manual */}
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onSelectManual();
                  }}
                  className="group flex flex-col items-center p-2.5 rounded-2xl hover:bg-emerald-50/70 transition-colors cursor-pointer"
                >
                  <div className="w-16 h-16 rounded-full bg-[#0E8A3E] text-white flex items-center justify-center shadow-md shadow-emerald-600/20 group-active:scale-95 transition-transform">
                    <Grid3X3 className="w-7 h-7" />
                  </div>
                  <span className="mt-2.5 text-sm font-semibold text-slate-900">Manual</span>
                  <span className="mt-1 text-[11px] leading-snug text-slate-500">
                    Fill all details manually
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startSpeechCapture}
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    listening
                      ? 'bg-red-600 text-white'
                      : 'bg-[#4F6EF7] text-white hover:bg-blue-700'
                  }`}
                >
                  {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
                <input
                  type="text"
                  value={voiceText}
                  onChange={(e) => setVoiceText(e.target.value)}
                  placeholder='e.g. "25,000 received for bill 14"'
                  className="flex-1 h-12 px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubMode('menu')}
                  className="h-11 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleVoiceExtract()}
                  className="flex-1 h-11 rounded-xl text-xs font-semibold text-white bg-[#4F6EF7] hover:bg-blue-700 cursor-pointer"
                >
                  Extract Details with AI
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
