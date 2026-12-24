'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Cake,
  CalendarHeart,
  Car,
  Check,
  Coffee,
  Drum,
  Dumbbell,
  Flower2,
  Globe2,
  GraduationCap,
  Heart,
  Home,
  Moon,
  Music2,
  PartyPopper,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AutoDJPrefs {
  mode?: 'language' | 'occasion';
  languages: string[];
  moodsByLanguage: Record<string, string[]>;
  occasions?: string[];
  occasionLanguages?: string[];
}

export const AUTODJ_LANGUAGES = [
  'Hindi',
  'Punjabi',
  'Kannada',
  'Bengali',
  'Marathi',
  'Haryanvi',
  'Bhojpuri',
  'Tamil',
  'Telugu',
  'Garba / Gujarati',
  'Rajasthani',
  'English',
] as const;

export const OCCASION_LANGUAGE_FILTERS = [
  'All',
  'Hindi',
  'Punjabi',
  'English',
  'Haryanvi',
  'Rajasthani',
  'Gujarati',
  'Bengali',
  'Marathi',
  'Tamil',
  'Telugu',
  'Kannada',
  'Bhojpuri',
] as const;

export const AUTODJ_MOODS_BY_LANGUAGE: Record<string, string[]> = {
  Hindi: ['Dance', 'Retro', 'Romantic', 'Sufi', 'Desi Hip-Hop'],
  Punjabi: ['Party', 'Wedding', 'Sad', 'Gym / Workout'],
  Kannada: ['Party', 'Dance', 'Hit Songs', 'Romantic'],
  Bengali: ['Party', 'Dance', 'Hit Songs', 'Romantic'],
  Marathi: ['Party', 'Dance', 'DJ / Lavani', 'Romantic'],
  Haryanvi: ['Party'],
  Bhojpuri: ['Party', 'Dance', 'Hit Songs'],
  Tamil: ['Party', 'Dance / Kuthu', 'Hit Songs', 'Romantic'],
  Telugu: ['Party', 'Mass / Dance', 'Hit Songs', 'Romantic'],
  'Garba / Gujarati': ['Garba / Dandiya', 'Party', 'Hit Songs', 'Romantic'],
  Rajasthani: ['Party', 'Folk / Dance', 'Hit Songs'],
  English: ['Pop', 'EDM / Dance', 'Hip-Hop', 'Chill'],
};

interface OccasionItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OCCASION_GROUPS: Array<{ title: string; items: OccasionItem[] }> = [
  {
    title: 'Wedding Functions',
    items: [
      { label: 'Haldi', icon: Sun },
      { label: 'Mehndi', icon: Flower2 },
      { label: 'Sangeet', icon: Music2 },
      { label: 'Baraat', icon: Drum },
      { label: 'Reception', icon: CalendarHeart },
    ],
  },
  {
    title: 'Parties & Celebrations',
    items: [
      { label: 'Birthday Party', icon: Cake },
      { label: 'House Party', icon: Home },
      { label: 'Anniversary', icon: Heart },
      { label: 'Farewell', icon: Users },
      { label: 'Freshers / College Party', icon: GraduationCap },
      { label: 'New Year / Festive', icon: PartyPopper },
    ],
  },
  {
    title: 'Vibe & Hangouts',
    items: [
      { label: 'Long Drive / Road Trip', icon: Car },
      { label: 'Gym / Workout', icon: Dumbbell },
      { label: 'Chill / Cafe', icon: Coffee },
      { label: 'Late Night', icon: Moon },
    ],
  },
];

export function getAutoDJPrefsKey(roomCode: string): string {
  return `vibedrop_autodj_prefs_${roomCode}`;
}

interface AutoDJVibeModalProps {
  open: boolean;
  initialPrefs: AutoDJPrefs | null;
  onClose: () => void;
  onSave: (prefs: AutoDJPrefs) => void;
}

export function AutoDJVibeModal({
  open,
  initialPrefs,
  onClose,
  onSave,
}: AutoDJVibeModalProps) {
  const [mode, setMode] = useState<'language' | 'occasion'>('language');
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [moodsByLanguage, setMoodsByLanguage] = useState<Record<string, string[]>>({});
  const [selectedOccasions, setSelectedOccasions] = useState<string[]>([]);
  const [occasionLanguages, setOccasionLanguages] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setMode(initialPrefs?.mode === 'occasion' ? 'occasion' : 'language');
    setStep(1);
    setSelectedLanguages(initialPrefs?.languages ? [...initialPrefs.languages] : []);
    const nextMoods: Record<string, string[]> = {};
    if (initialPrefs?.moodsByLanguage) {
      for (const [lang, moods] of Object.entries(initialPrefs.moodsByLanguage)) {
        if (Array.isArray(moods)) nextMoods[lang] = [...moods];
      }
    }
    setMoodsByLanguage(nextMoods);
    setSelectedOccasions(initialPrefs?.occasions ? [...initialPrefs.occasions] : []);
    setOccasionLanguages(
      initialPrefs?.occasionLanguages ? [...initialPrefs.occasionLanguages] : []
    );
  }, [open, initialPrefs]);

  if (!open) return null;

  const toggleLanguage = (lang: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(lang) ? prev.filter((item) => item !== lang) : [...prev, lang]
    );
  };

  const toggleMood = (lang: string, mood: string) => {
    setMoodsByLanguage((prev) => {
      const current = prev[lang] || [];
      const next = current.includes(mood)
        ? current.filter((item) => item !== mood)
        : [...current, mood];
      return { ...prev, [lang]: next };
    });
  };

  const toggleOccasion = (occasion: string) => {
    setSelectedOccasions((prev) =>
      prev.includes(occasion) ? prev.filter((item) => item !== occasion) : [...prev, occasion]
    );
  };

  const toggleOccasionLanguage = (lang: string) => {
    if (lang === 'All') {
      setOccasionLanguages([]);
      return;
    }
    setOccasionLanguages((prev) =>
      prev.includes(lang) ? prev.filter((item) => item !== lang) : [...prev, lang]
    );
  };

  const handleSave = () => {
    const cleanedMoods: Record<string, string[]> = {};
    for (const lang of selectedLanguages) {
      const chosen = (moodsByLanguage[lang] || []).filter(Boolean);
      if (chosen.length > 0) {
        cleanedMoods[lang] = chosen;
      }
    }
    onSave({
      mode,
      languages: selectedLanguages,
      moodsByLanguage: cleanedMoods,
      occasions: selectedOccasions,
      occasionLanguages,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel relative flex w-[calc(100%-0.5rem)] max-w-lg max-h-[90dvh] flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + 2-Tab Mode Switcher */}
        <div className="relative border-b border-white/[0.08] px-4 py-4 sm:px-6 sm:py-5 pr-12">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute right-3 top-3 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-300">
            {mode === 'occasion' ? (
              <PartyPopper className="h-3.5 w-3.5" />
            ) : step === 1 ? (
              <Globe2 className="h-3.5 w-3.5" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {mode === 'occasion'
              ? 'Auto-DJ Setup • Occasion Mode'
              : `Auto-DJ Setup • Step ${step} of 2`}
          </div>

          <h3 className="text-base sm:text-lg font-extrabold text-white">
            {mode === 'occasion'
              ? 'Pick Your Occasion'
              : step === 1
              ? 'Choose Languages'
              : 'Pick Moods / Kinds (Optional)'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {mode === 'occasion'
              ? 'Select one or more occasions and optionally filter by language.'
              : step === 1
              ? 'Select one or more languages Auto-DJ should play when the queue runs empty.'
              : 'Skip moods to play random hits across your selected languages.'}
          </p>

          <div className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-night-950/70 p-1">
            <button
              type="button"
              onClick={() => setMode('language')}
              className={cn(
                'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition',
                mode === 'language'
                  ? 'bg-gradient-to-r from-amber-500/25 to-violet-500/25 text-amber-100 border border-amber-400/35'
                  : 'text-slate-400 hover:text-white border border-transparent'
              )}
            >
              <Globe2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">By Language &amp; Mood</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('occasion')}
              className={cn(
                'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition',
                mode === 'occasion'
                  ? 'bg-gradient-to-r from-amber-500/25 to-violet-500/25 text-amber-100 border border-amber-400/35'
                  : 'text-slate-400 hover:text-white border border-transparent'
              )}
            >
              <PartyPopper className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">By Occasion</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {mode === 'language' ? (
            step === 1 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {AUTODJ_LANGUAGES.map((lang) => {
                  const active = selectedLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => toggleLanguage(lang)}
                      className={cn(
                        'inline-flex min-h-[44px] items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs font-bold transition active:scale-95',
                        active
                          ? 'border-amber-400/50 bg-gradient-to-r from-amber-500/20 to-violet-500/20 text-amber-100 shadow-glow'
                          : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                      )}
                    >
                      <span className="truncate">{lang}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4">
                {selectedLanguages.map((lang) => {
                  const moods = AUTODJ_MOODS_BY_LANGUAGE[lang] || ['Party', 'Hit Songs', 'Romantic'];
                  const chosen = moodsByLanguage[lang] || [];
                  return (
                    <div
                      key={lang}
                      className="rounded-2xl border border-white/[0.08] bg-night-950/50 p-3.5"
                    >
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                          {lang}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {chosen.length > 0 ? `${chosen.length} selected` : 'All moods'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {moods.map((mood) => {
                          const active = chosen.includes(mood);
                          return (
                            <button
                              key={mood}
                              type="button"
                              onClick={() => toggleMood(lang, mood)}
                              className={cn(
                                'inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95',
                                active
                                  ? 'border-violet-400/55 bg-violet-500/25 text-violet-100'
                                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                              )}
                            >
                              {active && <Check className="h-3 w-3 text-violet-300" />}
                              <span>{mood}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-4">
              {OCCASION_GROUPS.map((group) => (
                <div key={group.title} className="space-y-2">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300/90">
                    {group.title}
                  </h4>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {group.items.map(({ label, icon: Icon }) => {
                      const active = selectedOccasions.includes(label);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleOccasion(label)}
                          className={cn(
                            'inline-flex min-h-[44px] items-center justify-between gap-1.5 rounded-2xl border px-2.5 py-2 text-left text-xs font-bold transition active:scale-95',
                            active
                              ? 'border-amber-400/50 bg-gradient-to-r from-amber-500/20 to-violet-500/20 text-amber-100 shadow-glow'
                              : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                          )}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <Icon
                              className={cn(
                                'h-3.5 w-3.5 shrink-0',
                                active ? 'text-amber-300' : 'text-violet-300/80'
                              )}
                            />
                            <span className="leading-tight line-clamp-2">{label}</span>
                          </span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Optional Language Filter */}
              <div className="rounded-2xl border border-white/[0.08] bg-night-950/50 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-violet-300">
                    Language Filter (Optional)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {occasionLanguages.length === 0
                      ? 'All languages'
                      : `${occasionLanguages.length} selected`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {OCCASION_LANGUAGE_FILTERS.map((lang) => {
                    const active =
                      lang === 'All'
                        ? occasionLanguages.length === 0
                        : occasionLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleOccasionLanguage(lang)}
                        className={cn(
                          'inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition active:scale-95',
                          active
                            ? 'border-violet-400/55 bg-violet-500/25 text-violet-100'
                            : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                        )}
                      >
                        {active && lang !== 'All' && <Check className="h-3 w-3 text-violet-300" />}
                        <span>{lang}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-3.5 sm:px-6">
          {mode === 'language' ? (
            step === 1 ? (
              <>
                <span className="text-xs text-slate-400">
                  {selectedLanguages.length === 0
                    ? 'Select at least 1 language'
                    : `${selectedLanguages.length} language${selectedLanguages.length > 1 ? 's' : ''} selected`}
                </span>
                <button
                  type="button"
                  disabled={selectedLanguages.length === 0}
                  onClick={() => setStep(2)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2 text-xs font-extrabold text-night-950 shadow-glow hover:brightness-110 transition active:scale-95 disabled:opacity-40"
                >
                  <span>NEXT</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2 text-xs font-extrabold text-night-950 shadow-glow hover:brightness-110 transition active:scale-95"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save / Apply
                </button>
              </>
            )
          ) : (
            <>
              <span className="text-xs text-slate-400">
                {selectedOccasions.length === 0
                  ? 'Select at least 1 occasion'
                  : `${selectedOccasions.length} occasion${selectedOccasions.length > 1 ? 's' : ''} selected`}
              </span>
              <button
                type="button"
                disabled={selectedOccasions.length === 0}
                onClick={handleSave}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2 text-xs font-extrabold text-night-950 shadow-glow hover:brightness-110 transition active:scale-95 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Save / Apply
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
