// Lịch tuần có trục giờ. Kéo một buổi để dời; bấm để mở chi tiết.
import { DndContext, type DragEndEvent, type DragMoveEvent, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors } from "@dnd-kit/core";
import { CheckIcon, LifebuoyIcon } from "@phosphor-icons/react";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { brief, clock, parts, SHORT, WEEKDAYS } from "@/lib/date";
import { type Axis, buildAxis, shifted, yOf } from "@/lib/grid";
import { tint } from "./subject";

export interface GridItem {
  id: string; day: number; start: number; minutes: number; title: string; color: number;
  state?: "planned" | "done" | "missed" | "skipped"; note?: string | undefined; movable?: boolean; extra?: boolean;
}
export interface GridDay { date?: string; lunar?: string; note?: string | undefined }
interface Props {
  days: GridDay[]; items: GridItem[]; buffers?: { day: number; start: number; end: number }[]; today?: number; now?: number | null; full?: boolean;
  onOpen?: (id: string) => void; onMove?: (id: string, day: number, start: number) => void; className?: string; compact?: boolean;
}

function Item({ item, axis, onOpen, ghost, compact }: { item: GridItem; axis: Axis; onOpen: ((id: string) => void) | undefined; ghost: { start: number } | null; compact: boolean | undefined }) {
  const drag = useDraggable({ id: item.id, disabled: !item.movable });
  const start = ghost?.start ?? item.start, state = item.state ?? "planned";
  const top = yOf(axis, item.start), height = yOf(axis, item.start + item.minutes) - top;
  const Tag = onOpen ? "button" : "div";
  return (
    <Tag ref={drag.setNodeRef as never} {...(onOpen && { type: "button" as const, onClick: () => onOpen(item.id) })} {...(item.movable && drag.listeners)}
      style={{ ...tint(item.color), top: top + 1, height: height - 2, ...(drag.transform && { transform: `translate3d(${drag.transform.x}px, ${drag.transform.y}px, 0)` }) }}
      className={cn("absolute inset-x-1 z-10 flex min-w-0 flex-col items-start gap-0 overflow-hidden rounded-md border-l-3 border-(--c) py-1 text-left leading-tight subject-soft [overflow-wrap:normal]", compact ? "px-1 text-[.75rem]" : "px-2 text-xs",
        onOpen && "transition-shadow hover:shadow-md", item.movable && "cursor-grab touch-manipulation", drag.isDragging && "z-30 cursor-grabbing shadow-pop transition-none",
        state === "done" && "[--mix:7%]", (state === "missed" || state === "skipped") && "border border-l-3 border-dashed border-line-strong border-l-(--c) bg-none bg-panel! text-muted")}>
      <span className="sr-only">{item.title}, {WEEKDAYS[item.day]}, {clock(item.start)} đến {clock(item.start + item.minutes)}{{ planned: "", done: ", đã học", missed: ", đã lỡ", skipped: ", đã bỏ qua" }[state]}</span>
      <span aria-hidden className={cn("flex w-full items-center gap-1 font-semibold", state === "skipped" && "line-through")}>
        {state === "done" && <CheckIcon size={12} weight="bold" className="shrink-0" aria-hidden />}<span className={cn("min-w-0", height < 40 ? "truncate" : "line-clamp-2")}>{item.title}</span>
      </span>
      {height >= 34 && !compact && <span aria-hidden className="max-w-full truncate tabular-nums text-muted">{clock(start)} – {clock(start + item.minutes)}</span>}
      {height >= 74 && item.note && !compact && <span aria-hidden className={cn("mt-0.5 text-muted", height >= 110 ? "line-clamp-3" : "max-w-full truncate")}>{item.note}</span>}
    </Tag>
  );
}

/** Bản danh sách của cùng dữ liệu, dùng trên màn hình hẹp. */
export function WeekList({ items, buffers = [], className }: Pick<Props, "items" | "buffers" | "className">) {
  return (
    <ol className={cn("divide-y divide-line", className)}>
      {WEEKDAYS.map((name, i) => {
        const mine = items.filter((x) => x.day === i).sort((a, b) => a.start - b.start), spare = buffers.find((b) => b.day === i);
        return (
          <li key={name} className="grid grid-cols-[5.5rem_1fr] gap-3 px-4 py-2.5">
            <span className="text-muted">{name}</span>
            {mine.length ? <ul className="grid gap-1.5">{mine.map((x) => <li key={x.id} className="flex items-center gap-2" style={tint(x.color)}><span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px] border-[1.5px] border-(--c)", x.state !== "missed" && "bg-(--c)")} /><span className={cn("min-w-0 flex-1 truncate font-medium", x.state === "missed" && "text-muted")}>{x.title}{x.state === "missed" && ", đã lỡ"}</span><span className="text-sm tabular-nums text-muted">{clock(x.start)}, {brief(x.minutes)}</span></li>)}</ul>
              : <span className="text-muted">{spare ? `Dự phòng ${clock(spare.start)}` : "Nghỉ"}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function WeekGrid({ days, items, buffers = [], today, now, full = false, onOpen, onMove, className, compact }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ id: string; day: number; start: number } | null>(null);
  const axis = useMemo(() => buildAxis([...items.map((i) => ({ start: i.start, end: i.start + i.minutes })), ...buffers], full), [items, buffers, full]);
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }), useSensor(KeyboardSensor, { keyboardCodes: { start: [], cancel: ["Escape"], end: [] } }));
  const target = (e: DragMoveEvent | DragEndEvent) => {
    const item = items.find((i) => i.id === e.active.id)!;
    const col = (body.current?.clientWidth ?? 700) / 7;
    return { id: item.id, day: Math.min(6, Math.max(0, item.day + Math.round(e.delta.x / col))), start: shifted(axis, item.start, item.minutes, e.delta.y) };
  };
  const lines = axis.segments.flatMap((s) => (s.folded ? [] : Array.from({ length: (s.to - s.from) / 60 }, (_, i) => s.from + i * 60)));
  const showNow = now != null && today !== undefined && axis.segments.some((s) => !s.folded && now >= s.from && now <= s.to);
  return (
    <div className={cn("relative min-w-0", className)}>
      <div className="grid grid-cols-[3rem_1fr] border-b border-line">
        <span />
        <div className="grid grid-cols-7">
          {days.map((d, i) => (
            <div key={i} className={cn("grid justify-items-center gap-0.5 py-2 text-center", compact && "py-1.5")} title={d.lunar ? `${d.lunar} âm lịch` : undefined}>
              <span className="text-xs text-muted"><span aria-hidden>{SHORT[i]}</span><span className="sr-only">{WEEKDAYS[i]}</span></span>
              {d.date && <span className={cn("grid h-7 min-w-7 place-items-center rounded-full px-1 font-semibold tabular-nums", i === today && "bg-lamp text-[#16181b]")}>{parts(d.date)[2]}</span>}
              {!compact && d.lunar && <span className="text-[.75rem] tabular-nums leading-none text-muted">{d.lunar}</span>}
            </div>
          ))}
        </div>
      </div>
      <DndContext sensors={sensors} onDragMove={(e) => setGhost(target(e))} onDragCancel={() => setGhost(null)}
        onDragEnd={(e) => { const t = target(e), was = items.find((i) => i.id === t.id)!; setGhost(null); if (t.day !== was.day || t.start !== was.start) onMove?.(t.id, t.day, t.start); }}
        accessibility={{ screenReaderInstructions: { draggable: "Bấm Enter để mở buổi học, trong đó có mục Dời buổi học." } }}>
        <div className="grid grid-cols-[3rem_1fr]">
          <div aria-hidden className="relative text-right text-[.75rem] tabular-nums text-muted" style={{ height: axis.height }}>
            {lines.map((m) => <span key={m} className="absolute right-2 -translate-y-1/2" style={{ top: Math.max(8, yOf(axis, m)) }}>{clock(m)}</span>)}
          </div>
          <div ref={body} className="relative grid grid-cols-7" style={{ height: axis.height }}>
            {lines.map((m) => <span key={m} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: yOf(axis, m) }} />)}
            {axis.segments.filter((s) => s.folded).map((s) => <span key={s.from} className="pointer-events-none absolute inset-x-0 z-5 grid place-items-center border-y border-line bg-canvas text-[.75rem] text-muted" style={{ top: s.y, height: s.h }}>{clock(s.from)} đến {clock(s.to)} không có buổi học</span>)}
            {days.map((d, i) => (
              <div key={i} className={cn("relative min-w-0 border-l border-line", d.note && "hatch")}>
                {d.note && <span className="absolute inset-x-1 top-2 z-5 rounded-md bg-panel px-1 py-0.5 text-center text-xs text-muted">{d.note}</span>}
                {buffers.filter((b) => b.day === i).map((b) => (
                  <div key={b.start} className="absolute inset-x-1 grid place-items-center rounded-md border border-dashed border-line-strong text-center text-xs text-muted" style={{ top: yOf(axis, b.start) + 1, height: yOf(axis, b.end) - yOf(axis, b.start) - 2 }}>
                    <span className="grid justify-items-center gap-0.5"><LifebuoyIcon size={15} aria-hidden /><span className={cn(compact && "sr-only")}>Dự phòng</span></span>
                  </div>
                ))}
                {ghost && ghost.day === i && (() => { const it = items.find((x) => x.id === ghost.id)!; return <div aria-hidden style={{ ...tint(it.color), top: yOf(axis, ghost.start) + 1, height: yOf(axis, ghost.start + it.minutes) - yOf(axis, ghost.start) - 2 }} className="absolute inset-x-1 rounded-md border-2 border-dashed border-(--c)" />; })()}
                {items.filter((x) => x.day === i).map((x) => <Item key={x.id} item={x} axis={axis} onOpen={onOpen} ghost={ghost?.id === x.id ? ghost : null} compact={compact} />)}
                {showNow && i === today && <span aria-hidden className="absolute inset-x-0 z-20 border-t-2 border-ink" style={{ top: yOf(axis, now!) }}><span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-ink" /></span>}
              </div>
            ))}
          </div>
        </div>
      </DndContext>
    </div>
  );
}
