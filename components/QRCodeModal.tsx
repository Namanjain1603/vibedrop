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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const base =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '') || window.location.origin;
    setJoinUrl(`${base}/join/${roomCode}`);
  }, [roomCode]);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel relative w-full max-w-md rounded-3xl p-6 sm:p-7 shadow-2xl border border-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close QR modal"
          className="absolute right-4 top-4 rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400 mb-1">
            Scan To Drop Tracks
          </p>
          <h3 className="text-2xl font-bold text-white">Join the Party Queue</h3>
          <p className="text-sm text-slate-400 mt-1">
            Guests scan this QR code — zero app install, zero login.
          </p>
        </div>

        <div className="my-6 flex flex-col items-center">
          <div className="rounded-3xl bg-white p-4 shadow-glow">
            {joinUrl ? (
              <QRCodeSVG
                value={joinUrl}
                size={210}
                level="M"
                includeMargin={false}
                bgColor="#ffffff"
                fgColor="#090b14"
              />
            ) : (
              <div className="h-[210px] w-[210px] animate-pulse rounded-xl bg-slate-200" />
            )}
          </div>

          <button
            type="button"
            onClick={() => copyText(roomCode, 'code')}
            className="mt-5 inline-flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-5 py-2.5 hover:bg-amber-500/15 transition"
          >
            <span className="font-mono text-3xl font-bold tracking-[0.22em] text-amber-300">
              {roomCode}
            </span>
            {copiedCode ? (
              <Check className="h-5 w-5 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 text-amber-300/80" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-night-950/70 p-2 pl-3.5">
          <span className="truncate font-mono text-xs text-slate-300 flex-1">{joinUrl}</span>
          <button
            type="button"
            onClick={() => copyText(joinUrl, 'link')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            Copy
          </button>
          <button
            type="button"
            onClick={shareLink}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-2 text-xs font-semibold text-night-950 hover:brightness-110 transition"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
}
