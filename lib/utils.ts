export const COOLDOWN_SECONDS = 120; // 2-minute per-device cooldown

export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function parseTimeInput(input: string | number): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.floor(input) : null;
  }
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  const parts = trimmed.split(':').map((p) => p.trim());
  if (parts.length === 2 && parts.every((p) => /^\d+$/.test(p))) {
    const mins = parseInt(parts[0], 10);
    const secs = parseInt(parts[1], 10);
    if (secs >= 60) return null;
    return mins * 60 + secs;
  }
  if (parts.length === 3 && parts.every((p) => /^\d+$/.test(p))) {
    const hrs = parseInt(parts[0], 10);
    const mins = parseInt(parts[1], 10);
    const secs = parseInt(parts[2], 10);
    if (mins >= 60 || secs >= 60) return null;
    return hrs * 3600 + mins * 60 + secs;
  }
  return null;
}

export function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isValidRoomCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

export function generateRoomCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export function generateHostPin(): string {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  const key = 'vibedrop_device_id';
  try {
    let id = window.localStorage.getItem(key);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `dev_ephemeral_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getGuestName(): string {
  if (typeof window === 'undefined') return 'Guest';
  try {
    return window.localStorage.getItem('vibedrop_guest_name') || '';
  } catch {
    return '';
  }
}

export function setGuestName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('vibedrop_guest_name', name.trim().slice(0, 24));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredHostPin(roomCode: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return (
      window.sessionStorage.getItem(`vibedrop_host_pin_${roomCode}`) ||
      window.localStorage.getItem(`vibedrop_host_pin_${roomCode}`)
    );
  } catch {
    return null;
  }
}

export function storeHostPin(roomCode: string, pin: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`vibedrop_host_pin_${roomCode}`, pin);
    window.localStorage.setItem(`vibedrop_host_pin_${roomCode}`, pin);
  } catch {
    // ignore storage errors
  }
}

export function getUpvotedItemIds(roomCode: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`vibedrop_upvotes_${roomCode}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function setUpvotedItemId(roomCode: string, itemId: string, upvoted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const set = getUpvotedItemIds(roomCode);
    if (upvoted) {
      set.add(itemId);
    } else {
      set.delete(itemId);
    }
    window.localStorage.setItem(`vibedrop_upvotes_${roomCode}`, JSON.stringify([...set]));
  } catch {
    // ignore storage errors
  }
}

export function getCooldownEnd(roomCode: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`vibedrop_cooldown_${roomCode}`);
    if (!raw) return 0;
    const ts = parseInt(raw, 10);
    return Number.isFinite(ts) ? ts : 0;
  } catch {
    return 0;
  }
}

export function setCooldownEnd(roomCode: string, epochMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`vibedrop_cooldown_${roomCode}`, String(epochMs));
  } catch {
    // ignore storage errors
  }
}

export function getYoutubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function cn(...classes: Array<string | undefined | null | false>): string {
  return classes.filter(Boolean).join(' ');
}
