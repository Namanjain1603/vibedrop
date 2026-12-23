import { NextResponse } from 'next/server';
import { createRoom, getStorageMode, toPublicRoom } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const room = await createRoom();
    return NextResponse.json(
      {
        room: toPublicRoom(room),
        hostPin: room.host_pin,
        mode: getStorageMode(),
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create party room';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
