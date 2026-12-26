import { BarbellIcon, BookOpenIcon, CalculatorIcon, CodeIcon, GraduationCapIcon, HeadphonesIcon, MusicNotesIcon, NetworkIcon, PaintBrushIcon, TranslateIcon } from "@phosphor-icons/react";
import { Popover } from "radix-ui";
import { type CSSProperties, useState } from "react";
import { cn } from "@/lib/cn";
import type { IconName } from "@/lib/types";

const ICONS: Record<IconName, [typeof BookOpenIcon, string]> = {
  sach: [BookOpenIcon, "Sách"], "ngon-ngu": [TranslateIcon, "Ngôn ngữ"], "tai-nghe": [HeadphonesIcon, "Tai nghe"], ma: [CodeIcon, "Lập trình"], mang: [NetworkIcon, "Mạng"],
  tinh: [CalculatorIcon, "Tính toán"], ve: [PaintBrushIcon, "Vẽ"], nhac: [MusicNotesIcon, "Nhạc"], "the-thao": [BarbellIcon, "Thể thao"], thi: [GraduationCapIcon, "Thi cử"],
};
export const tint = (color: number) => ({ "--c": `var(--s${color})` }) as CSSProperties;
export function SubjectIcon({ icon, color, size = 36, solid }: { icon: IconName; color: number; size?: number; solid?: boolean }) {
  const [Icon] = ICONS[icon] ?? ICONS.sach;
  return (
    <span aria-hidden style={{ ...tint(color), width: size, height: size }} className={cn("grid shrink-0 place-items-center rounded-[28%] text-ink", solid ? "bg-(--c) text-[#0e1012]" : "subject-soft")}>
      <Icon size={size * 0.55} weight={solid ? "fill" : "regular"} />
    </span>
  );
}
/** Biểu tượng của môn, bấm vào để đổi. */
export function IconPicker({ icon, color, name, onChange }: { icon: IconName; color: number; name: string; onChange: (icon: IconName) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={`Đổi biểu tượng ${name}, đang là ${ICONS[icon][1]}`} className="grid size-11 shrink-0 place-items-center rounded-xl border border-line-strong hover:border-ink"><SubjectIcon icon={icon} color={color} size={36} /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} aria-label="Chọn biểu tượng" className="z-60 grid animate-pop grid-cols-5 gap-1 rounded-xl border border-line bg-panel p-2 shadow-pop">
          {(Object.keys(ICONS) as IconName[]).map((k) => { const [Icon, label] = ICONS[k]; return <button key={k} type="button" aria-label={label} title={label} aria-pressed={k === icon} onClick={() => { onChange(k); setOpen(false); }} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink aria-pressed:bg-sunken aria-pressed:text-ink"><Icon size={22} weight={k === icon ? "fill" : "regular"} aria-hidden /></button>; })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export const Dot = ({ color, className }: { color: number; className?: string }) => <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)} style={{ background: `var(--s${color})` }} />;
