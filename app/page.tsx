'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Flame,
  Loader2,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { BrandLogo } from '@/components/BrandLogo';
import { storeHostPin } from '@/lib/utils';

export default function HomePage() {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [joining, setJoining] = useState(false);

  const handleCreateRoom = async () => {
    setCreating(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.room?.room_code) {
        toast.error(data.error || 'Could not create party room.');
        return;
      }

      const code = data.room.room_code as string;
      const pin = data.hostPin as string;
      storeHostPin(code, pin);

      toast.success(`Party Room ${code} is live!`, {
        description: `Host PIN: ${pin} — keep it safe.`,
      });
      router.push(`/host/${code}?pin=${encodeURIComponent(pin)}`);
    } catch {
      toast.error('Network error while creating room.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      toast.error('Please enter a valid 6-digit Room Code.');
      return;
    }

    setJoining(true);
    try {
      const res = await fetch(`/api/rooms/${cleaned}`, { cache: 'no-store' });
      if (!res.ok) {
        toast.error('Room not found. Double-check the 6-digit code!');
        return;
      }
      router.push(`/join/${cleaned}`);
    } catch {
      toast.error('Could not check room status. Try again.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-hidden">
      {/* Decorative Ambient Orbs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="animate-float-slow absolute -left-32 top-16 h-80 w-80 rounded-full bg-violet-600/20 blur-[110px]" />
        <div className="animate-float-slow absolute -right-24 top-32 h-96 w-96 rounded-full bg-amber-500/15 blur-[120px] [animation-delay:2s]" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-cyan-500/10 blur-[110px]" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Nav */}
        <header className="flex items-center justify-between">
          <BrandLogo size="md" />
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-300 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Zero API Quota • Zero Login
          </div>
        </header>

        {/* Hero */}
        <section className="mx-auto flex flex-1 flex-col items-center justify-center py-12 sm:py-16 text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
            <Flame className="h-3.5 w-3.5" />
            AI Heatmap Auto-DJ Jukebox
          </div>

          <h1 className="max-w-4xl text-4xl font-extrabold tracking-tight text-white sm:text-6xl lg:text-[64px] leading-[1.06]">
            Only the{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400">
              beat drops &amp; hooks.
            </span>
            <br />
            Never a dead verse.
          </h1>

          <p className="mt-5 max-w-2xl text-base text-slate-300 sm:text-lg leading-relaxed">
            Turn any laptop or phone into a collaborative party Auto-DJ. Guests scan the QR code,
            queue songs with zero login, and VibeDrop automatically plays YouTube&apos;s{' '}
            <span className="text-white font-semibold">&ldquo;Most Replayed&rdquo;</span> peak
            moment with smooth crossfades.
          </p>

          {/* Dual Primary Action Cards */}
          <div className="mt-10 grid w-full max-w-4xl gap-5 md:grid-cols-2 text-left">
            {/* HOST CARD */}
            <div className="glass-panel group relative overflow-hidden rounded-3xl p-7 transition hover:border-amber-400/40 hover:shadow-glow">
              <div className="absolute -right-12 -top-12 h-36 w-36 rounded-full bg-amber-500/15 blur-3xl transition group-hover:bg-amber-500/25" />
              <div className="relative flex h-full flex-col">
                <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-night-950 shadow-glow">
                  <Radio className="h-6 w-6" />
                </div>

                <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-400">
                  For Laptop / Aux Host
                </p>
                <h2 className="mt-1 text-2xl font-extrabold text-white">Create Party Room</h2>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                  Launch the Auto-DJ deck with a 6-digit Room Code, scannable QR code, drag-and-drop
                  queue moderation, and automatic heatmap fade transitions.
                </p>

                <div className="mt-auto pt-6">
                  <button
                    type="button"
                    onClick={handleCreateRoom}
                    disabled={creating}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 px-6 py-3.5 text-sm font-extrabold text-night-950 shadow-glow transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
                  >
                    {creating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Spinning up deck...
                      </>
                    ) : (
                      <>
                        Launch DJ Booth
                        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                      </>
                    )}
                  </button>
                  <p className="mt-2.5 text-center text-[11px] text-slate-500">
                    Tip: Run host deck in <strong className="text-slate-300">Brave Browser</strong>{' '}
                    for ad-free playback.
                  </p>
                </div>
              </div>
            </div>

            {/* GUEST CARD */}
            <div className="glass-panel group relative overflow-hidden rounded-3xl p-7 transition hover:border-violet-400/40 hover:shadow-glow-violet">
              <div className="absolute -right-12 -top-12 h-36 w-36 rounded-full bg-violet-500/20 blur-3xl transition group-hover:bg-violet-500/30" />
              <div className="relative flex h-full flex-col">
                <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-violet">
                  <Users className="h-6 w-6" />
                </div>

                <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">
                  For Party Guests
                </p>
                <h2 className="mt-1 text-2xl font-extrabold text-white">Join with Room Code</h2>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                  No app, no account. Type the 6-digit code from the host&apos;s screen (or scan the
                  QR code) to search, queue bangers, and upvote tracks live.
                </p>

                <form onSubmit={handleJoinRoom} className="mt-auto pt-6 space-y-2.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="0 0 0 0 0 0"
                    aria-label="6-digit room code"
                    className="w-full rounded-2xl border border-white/15 bg-night-950/80 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.35em] text-white placeholder:text-slate-600 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/25"
                  />
                  <button
                    type="submit"
                    disabled={joining || roomCode.length !== 6}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-violet-400/40 bg-violet-500/20 px-6 py-3 text-sm font-bold text-violet-100 transition hover:bg-violet-500/35 disabled:opacity-40"
                  >
                    {joining ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Joining Party...
                      </>
                    ) : (
                      <>
                        Enter Party Queue
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>
          </div>

          {/* Feature Strip */}
          <div className="mt-12 grid w-full max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              {
                icon: Sparkles,
                title: 'Heatmap Auto-Clip',
                desc: 'Hits the peak chorus automatically',
              },
              {
                icon: Zap,
                title: 'Smooth Auto-Fade',
                desc: '1.5s fade-in & 2.5s crossfade out',
              },
              {
                icon: QrCode,
                title: 'Instant QR Join',
                desc: 'Zero signups for guests',
              },
              {
                icon: ShieldCheck,
                title: 'Anti-Spam Rules',
                desc: 'Duplicate block + 2m cooldown',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="glass-card rounded-2xl p-4 text-left"
              >
                <item.icon className="h-4 w-4 text-amber-400 mb-2" />
                <p className="text-xs font-bold text-white">{item.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <footer className="py-4 text-center text-xs text-slate-500">
          VibeDrop • Collaborative Auto-DJ powered by YouTube IFrame &amp; Most Replayed Heatmaps
        </footer>
      </div>
    </main>
  );
}
