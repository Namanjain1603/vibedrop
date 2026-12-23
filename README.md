# VibeDrop — AI/Heatmap Collaborative Party Auto-DJ Jukebox

**VibeDrop** turns any laptop or phone into a collaborative party Auto-DJ with **zero DJ gear, zero Spotify login, and zero YouTube Data API quota limits**.

Guests scan a QR code, search any song with YouTube-style live autocomplete, and drop it into the live queue. VibeDrop automatically scrapes YouTube's **"Most Replayed" heatmap** to jump straight to the song's peak **chorus / hook / beat drop** (~55s clip with a 4s lead-in), complete with smooth volume fade-in, fade-out, and auto-advance transitions.

---

## ✨ Features

- **Zero-Quota Search & Autocomplete**
  - Live debounced (300ms) autocomplete via Google/YouTube Suggest (`suggestqueries.google.com`).
  - Server-side `yt-search` API filtered to music-length tracks (60s–600s), top 8 results, with 15-minute normalized query caching.
- **YouTube "Most Replayed" Heatmap Auto-Detection**
  - Parses `ytInitialData` and extracts `heatMarkerRenderer` / `heatMarkers` peak intensity.
  - Plays `[peak - 4s, peak + 51s]` (~55s) so drops hit naturally.
  - Smart fallback (`45s – 105s` for tracks > 2 min) when a video has no heatmap yet.
  - Cached in `song_cache` so repeated lookups are instant.
  - Live mini heatmap waveform visualization inside the host player.
- **Auto-DJ IFrame Player (`components/AutoDJPlayer.tsx`)**
  - Smooth **1.5s fade-in** on track load.
  - **250ms** progress bar polling within the `[start_sec, end_sec]` clip window.
  - Smooth **2.5s fade-out** starting 3 seconds before `end_sec`, followed by automatic transition to the next track.
  - **Embed-error auto-fallback**: catches YouTube errors `100`, `101`, `150`, searches `${title} lyrics audio` automatically, or gracefully skips with a toast.
  - Prominent **"Start Party Player"** overlay for clean browser audio autoplay permission.
- **Real-Time Sync (Two Modes!)**
  - **Supabase Mode:** PostgreSQL + Supabase Realtime subscriptions across devices.
  - **Zero-Config Local Mode:** If Supabase env variables aren't set, VibeDrop automatically falls back to an in-memory store with **Server-Sent Events (SSE)** so Host and Guest tabs stay synced in real time right out of the box on `localhost`!
- **Host Moderation & Anti-Spam**
  - Protected by a generated 4-digit **Host PIN** (auto-saved via URL `?pin=` / storage on creator's device).
  - Drag-and-drop queue reorder (`@dnd-kit`), Play Now override, Delete, Pause Guest Requests, Best Part Only vs Full Song Mode toggle, Clear Queue, and manual `start_sec` / `end_sec` timestamp editor modal.
  - Duplicate prevention (`queued` or `playing` in the same room).
  - 2-minute per-device cooldown with live countdown timer (hosts bypass).
  - 1 upvote per device per song.

---

## 🚀 Quick Start (Zero-Config Localhost)

```bash
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.
- Click **"Launch DJ Booth"** to create a room and open `/host/[roomCode]`.
- Open the QR modal (or click `/join/[roomCode]` in a second tab/incognito window) to test the mobile-first Guest View synced in real time!

> **Pro Tip for Ad-Free Playback:** Run the Host Dashboard in **Brave Browser** (or with an ad blocker) so YouTube IFrame playback runs smoothly without ad interruptions.

---

## 🗄️ Supabase Setup (Production / Multi-Device Persistence)

1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**, paste the full contents of [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
3. Copy `.env.local.example` to `.env.local` and fill in your credentials from **Project Settings → API**:

```bash
cp .env.local.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
NEXT_PUBLIC_APP_URL=https://your-domain.com
```

4. Restart `npm run dev` (or redeploy). The status pill on the Host Dashboard will switch automatically from **Local Live Sync** to **Supabase Live**.

> **Security Note:** In production, keep `SUPABASE_SERVICE_ROLE_KEY` server-only (never prefixed with `NEXT_PUBLIC_`). All writes route through Next.js API handlers that verify `host_pin` using constant-time comparison, and `GET /api/rooms/[roomCode]` strips `host_pin` from public payloads. For strict multi-tenant hardening beyond MVP, consider moving `host_pin` into a private table without a public `SELECT` policy.

---

## 📁 Key Files

| Path | Purpose |
| --- | --- |
| `supabase/schema.sql` | PostgreSQL tables (`rooms`, `queue_items`, `song_cache`), indexes, RLS & Realtime |
| `lib/youtube-heatmap.ts` | YouTube watch-page HTML parser for "Most Replayed" heatmap peak detection |
| `lib/youtube-search.ts` | `yt-search` wrapper filtered to 60s–600s with 15-min TTL cache |
| `lib/store.ts` | Unified DB layer (Supabase + local in-memory SSE fallback) |
| `components/AutoDJPlayer.tsx` | YouTube IFrame Auto-DJ with fades, polling, heatmap bar & error fallback |
| `components/SearchAutocomplete.tsx` | 300ms debounced YouTube autocomplete + results + cooldown timer |
| `components/HostQueueList.tsx` | `@dnd-kit` drag-and-drop host moderation queue |
| `app/host/[roomCode]/page.tsx` | Split-screen laptop Host Dashboard |
| `app/join/[roomCode]/page.tsx` | Mobile-first zero-login Guest View |
