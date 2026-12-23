'use client';

import { useEffect, useState } from 'react';
import { Flame, RotateCcw, Save, X } from 'lucide-react';
import { formatTime, parseTimeInput } from '@/lib/utils';
import type { QueueItem } from '@/types';
import { toast } from 'sonner';

interface TimestampEditorModalProps {
  item: QueueItem | null;
  onClose: () => void;
  onSave: (itemId: string, startSec: number, endSec: number) => Promise<void>;
}

export function TimestampEditorModal({ item, onClose, onSave }: TimestampEditorModalProps) {
  const [startInput, setStartInput] = useState('0:00');
  const [endInput, setEndInput] = useState('0:55');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setStartInput(formatTime(item.start_sec));
      setEndInput(formatTime(item.end_sec));
    }
  }, [item]);

  if (!item) return null;

  const parsedStart = parseTimeInput(startInput);
  const parsedEnd = parseTimeInput(endInput);
  const valid =
    parsedStart !== null &&
    parsedEnd !== null &&
    parsedStart >= 0 &&
    parsedEnd <= item.duration_sec &&
    parsedEnd - parsedStart >= 5;

  const applyPreset = (start: number, end: number) => {
    const s = Math.max(0, Math.min(item.duration_sec - 5, Math.floor(start)));
    const e = Math.max(s + 5, Math.min(item.duration_sec, Math.floor(end)));
    setStartInput(formatTime(s));
    setEndInput(formatTime(e));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || parsedStart === null || parsedEnd === null) {
      toast.error(`Enter valid timestamps within 0:00 – ${formatTime(item.duration_sec)} (min 5s clip).`);
      return;
    }
    setSaving(true);
    try {
      await onSave(item.id, parsedStart, parsedEnd);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel relative w-[calc(100%-0.5rem)] max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl p-4 sm:p-6 shadow-2xl border border-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-3 top-3 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 pr-10">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 mb-1">
            <Flame className="h-3.5 w-3.5" />
            Override Clip Window
          </div>
          <h3 className="text-base sm:text-lg font-bold text-white line-clamp-2">{item.title}</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Track length: <span className="font-mono text-slate-200">{formatTime(item.duration_sec)}</span>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Start (mm:ss or sec)</span>
              <input
                type="text"
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                placeholder="1:12"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-night-950/80 px-3.5 py-2.5 font-mono text-base text-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-300">End (mm:ss or sec)</span>
              <input
                type="text"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                placeholder="2:07"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-night-950/80 px-3.5 py-2.5 font-mono text-base text-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
              />
            </label>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 px-1">
            <span>
              Clip duration:{' '}
              <strong className={valid ? 'text-emerald-400 font-mono' : 'text-rose-400 font-mono'}>
                {valid && parsedStart !== null && parsedEnd !== null
                  ? `${parsedEnd - parsedStart}s`
                  : 'Invalid'}
              </strong>
            </span>
            {item.has_heatmap && (
              <span className="text-amber-300/90">Auto-detected from Most Replayed</span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                applyPreset((parsedStart ?? item.start_sec) - 5, (parsedEnd ?? item.end_sec) - 5)
              }
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Shift -5s
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset((parsedStart ?? item.start_sec) + 5, (parsedEnd ?? item.end_sec) + 5)
              }
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Shift +5s
            </button>
            <button
              type="button"
              onClick={() => applyPreset(parsedStart ?? item.start_sec, (parsedStart ?? item.start_sec) + 30)}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              30s Hook
            </button>
            <button
              type="button"
              onClick={() => applyPreset(parsedStart ?? item.start_sec, (parsedStart ?? item.start_sec) + 55)}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              55s Drop
            </button>
            <button
              type="button"
              onClick={() => applyPreset(0, item.duration_sec)}
              className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
            >
              Full Song
            </button>
            <button
              type="button"
              onClick={() => applyPreset(item.start_sec, item.end_sec)}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!valid || saving}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2.5 text-sm font-bold text-night-950 hover:brightness-110 disabled:opacity-40 transition"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Window'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
