'use client';

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  Flame,
  GripVertical,
  Play,
  Scissors,
  Sparkles,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import type { QueueItem } from '@/types';
import { cn, formatTime } from '@/lib/utils';

interface SortableRowProps {
  item: QueueItem;
  index: number;
  total: number;
  onPlayNow: (id: string) => void;
  onDelete: (id: string) => void;
  onEditClip: (item: QueueItem) => void;
  onMove: (index: number, direction: -1 | 1) => void;
}

function SortableQueueRow({
  item,
  index,
  total,
  onPlayNow,
  onDelete,
  onEditClip,
  onMove,
}: SortableRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'group flex flex-wrap min-[420px]:flex-nowrap items-center gap-2 sm:gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2 sm:p-2.5 transition min-w-0',
        isDragging
          ? 'z-30 border-amber-400/60 bg-night-800/95 shadow-glow scale-[1.01]'
          : 'hover:border-white/15 hover:bg-white/[0.06]'
      )}
    >
      {/* Top / Main Row: Drag Handle + Thumbnail + Metadata */}
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
        {/* Drag Handle */}
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
          className="flex min-h-[36px] min-w-[28px] sm:min-h-[40px] sm:min-w-[32px] shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-500 hover:bg-white/10 hover:text-slate-200 active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>

        {/* Thumbnail */}
        <div className="relative h-11 w-14 sm:h-12 sm:w-16 shrink-0 overflow-hidden rounded-xl bg-night-950">
          <img
            src={item.thumbnail || `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`}
            alt={item.title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
          <span className="absolute left-1 top-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            #{index + 1}
          </span>
        </div>

        {/* Track Metadata */}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs sm:text-sm font-semibold text-white">{item.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
            <span
              className={cn(
                'inline-flex items-center gap-1 font-mono font-semibold tabular-nums',
                item.has_heatmap ? 'text-amber-300' : 'text-violet-300'
              )}
            >
              <Flame className="h-3 w-3 shrink-0" />
              {formatTime(item.start_sec)}–{formatTime(item.end_sec)}
            </span>
            {item.added_by === 'Auto-DJ' ? (
              <span className="inline-flex items-center gap-0.5 rounded-full border border-violet-400/35 bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                <Sparkles className="h-2.5 w-2.5" />
                Auto-DJ
              </span>
            ) : (
              <span className="truncate">by {item.added_by}</span>
            )}
            {item.upvotes > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                <ThumbsUp className="h-2.5 w-2.5" />
                {item.upvotes}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Quick Actions — Wraps cleanly beneath track info on <420px phones */}
      <div className="flex w-full min-[420px]:w-auto shrink-0 items-center justify-end gap-1.5 min-[420px]:gap-1 border-t border-white/[0.06] pt-2 min-[420px]:border-t-0 min-[420px]:pt-0">
        <div className="flex flex-row min-[420px]:flex-col gap-1 min-[420px]:gap-0 mr-auto min-[420px]:mr-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(index, -1)}
            aria-label="Move up"
            className="flex min-h-[36px] min-w-[36px] min-[420px]:min-h-0 min-[420px]:min-w-0 items-center justify-center rounded-lg min-[420px]:rounded p-1 min-[420px]:p-0.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 border border-white/10 min-[420px]:border-0"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(index, 1)}
            aria-label="Move down"
            className="flex min-h-[36px] min-w-[36px] min-[420px]:min-h-0 min-[420px]:min-w-0 items-center justify-center rounded-lg min-[420px]:rounded p-1 min-[420px]:p-0.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 border border-white/10 min-[420px]:border-0"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onPlayNow(item.id)}
          title="Play Now"
          aria-label="Play Now"
          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500 hover:text-night-950 transition"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
        </button>

        <button
          type="button"
          onClick={() => onEditClip(item)}
          title="Edit Clip Timestamps"
          aria-label="Edit Clip Timestamps"
          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white transition"
        >
          <Scissors className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onDelete(item.id)}
          title="Remove Song"
          aria-label="Remove Song"
          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300 hover:bg-rose-500 hover:text-white transition"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface HostQueueListProps {
  items: QueueItem[];
  onReorder: (orderedIds: string[]) => Promise<void>;
  onPlayNow: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onEditClip: (item: QueueItem) => void;
}

export function HostQueueList({
  items,
  onReorder,
  onPlayNow,
  onDelete,
  onEditClip,
}: HostQueueListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(items, oldIndex, newIndex).map((i) => i.id);
    void onReorder(reordered);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const reordered = arrayMove(items, index, target).map((i) => i.id);
    void onReorder(reordered);
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-10 px-4 text-center">
        <p className="text-sm font-semibold text-slate-300">Queue is empty</p>
        <p className="mt-1 text-xs text-slate-500">
          Use the search bar above or share the QR code so guests can add tracks.
        </p>
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-2">
          {items.map((item, idx) => (
            <SortableQueueRow
              key={item.id}
              item={item}
              index={idx}
              total={items.length}
              onPlayNow={(id) => void onPlayNow(id)}
              onDelete={(id) => void onDelete(id)}
              onEditClip={onEditClip}
              onMove={handleMove}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
