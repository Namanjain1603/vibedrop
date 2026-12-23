'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Share2, X } from 'lucide-react';
import { toast } from 'sonner';

interface QRCodeModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
}

export function QRCodeModal({ open, onClose, roomCode }: QRCodeModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [joinUrl, setJoinUrl] = useState('');
  const [qrSize, setQrSize] = useState(210);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const base =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '') || window.location.origin;
    setJoinUrl(`${base}/join/${roomCode}`);
  }, [roomCode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateSize = () => {
      const w = window.innerWidth;
      if (w < 400) setQrSize(172);
      else if (w < 640) setQrSize(196);
      else if (w >= 1536) setQrSize(250);
      else setQrSize(216);
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (text: string, type: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'link') {
        setCopiedLink(true);
        toast.success('Guest join link copied!');
        setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedCode(true);
        toast.success('Room code copied!');
        setTimeout(() => setCopiedCode(false), 2000);
      }
    } catch {
      toast.error('Could not copy automatically');
    }
  };

  const shareLink = async () => {
    if (navigator.share && joinUrl) {
      try {
        await navigator.share({
          title: `Join VibeDrop Party (${roomCode})`,
          text: `Queue your favorite bangers! Enter code ${roomCode}`,
          url: joinUrl,
        });
        return;
      } catch {
        // user canceled share
      }
    }
    await copyText(joinUrl, 'link');
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel relative w-[calc(100%-0.5rem)] max-w-md 2xl:max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl p-4 sm:p-7 shadow-2xl border border-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close QR modal"
          className="absolute right-3 top-3 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="px-6 text-center">
          <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.18em] text-amber-400 mb-1">
            Scan To Drop Tracks
          </p>
          <h3 className="text-xl sm:text-2xl font-bold text-white">Join the Party Queue</h3>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Guests scan this QR code — zero app install, zero login.
          </p>
        </div>

        <div className="my-5 sm:my-6 flex flex-col items-center">
          <div className="rounded-3xl bg-white p-3 sm:p-4 shadow-glow">
            {joinUrl ? (
              <QRCodeSVG
                value={joinUrl}
                size={qrSize}
                level="M"
                includeMargin={false}
                bgColor="#ffffff"
                fgColor="#090b14"
              />
            ) : (
              <div
                style={{ width: qrSize, height: qrSize }}
                className="animate-pulse rounded-xl bg-slate-200"
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => copyText(roomCode, 'code')}
            className="mt-4 sm:mt-5 inline-flex min-h-[44px] items-center gap-2.5 sm:gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 sm:px-5 py-2.5 hover:bg-amber-500/15 transition"
          >
            <span className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.16em] sm:tracking-[0.22em] text-amber-300 tabular-nums">
              {roomCode}
            </span>
            {copiedCode ? (
              <Check className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 shrink-0 text-amber-300/80" />
            )}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-2xl border border-white/10 bg-night-950/70 p-2.5 sm:p-2 sm:pl-3.5">
          <span className="truncate font-mono text-[11px] sm:text-xs text-slate-300 sm:flex-1 min-w-0">
            {joinUrl}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText(joinUrl, 'link')}
              className="flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
            <button
              type="button"
              onClick={shareLink}
              className="flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-2 text-xs font-semibold text-night-950 hover:brightness-110 transition"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
