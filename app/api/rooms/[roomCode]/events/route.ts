import { NextRequest } from 'next/server';
import { subscribeRoomUpdate } from '@/lib/events';
import { getRoomSnapshot } from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await context.params;
  if (!isValidRoomCode(roomCode)) {
    return new Response('Invalid room code', { status: 400 });
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;

      const sendSnapshot = async (eventType = 'snapshot') => {
        if (closed) return;
        try {
          const snapshot = await getRoomSnapshot(roomCode);
          if (!snapshot) {
            controller.enqueue(
              encoder.encode(`event: notfound\ndata: ${JSON.stringify({ roomCode })}\n\n`)
            );
            return;
          }
          controller.enqueue(
            encoder.encode(`event: ${eventType}\ndata: ${JSON.stringify(snapshot)}\n\n`)
          );
        } catch {
          // ignore transient stream error
        }
      };

      const sendPlayback = (playback_state: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: playback\ndata: ${JSON.stringify({ playback_state })}\n\n`)
          );
        } catch {
          // ignore transient stream error
        }
      };

      await sendSnapshot('snapshot');

      const unsubscribe = subscribeRoomUpdate(roomCode, (payload) => {
        if (payload.type === 'playback') {
          sendPlayback(payload.playback_state);
        } else {
          void sendSnapshot('snapshot');
        }
      });

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          closed = true;
        }
      }, 20000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      req.signal.addEventListener('abort', cleanup);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
