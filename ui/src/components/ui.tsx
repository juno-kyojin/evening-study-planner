// Bộ thành phần giao diện. Phần hành vi và khả năng tiếp cận dựa trên Radix.
import { CaretDownIcon, CaretLeftIcon, CaretRightIcon, CalendarBlankIcon, CheckIcon, MinusIcon, PlusIcon, SpinnerGapIcon, XIcon } from "@phosphor-icons/react";
import { cva, type VariantProps } from "class-variance-authority";
import { vi } from "date-fns/locale";
import { Checkbox as RCheckbox, Dialog as RDialog, Popover as RPopover, Select as RSelect, Slot, Switch as RSwitch, Tabs as RTabs, ToggleGroup, Tooltip as RTooltip } from "radix-ui";
import { type ComponentProps, type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { message } from "@/lib/api";
import { cn } from "@/lib/cn";
import { clock, dmy } from "@/lib/date";

const button = cva(
  "inline-flex max-w-full select-none items-center justify-center gap-2 rounded-lg text-center font-medium leading-tight transition-colors disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0",
  {
    variants: {
      look: {
        primary: "bg-brand text-on-brand hover:opacity-88",
        lamp: "bg-lamp text-[#16181b] hover:brightness-95",
        outline: "border border-line-strong bg-panel text-ink hover:bg-sunken",
        ghost: "text-muted hover:bg-sunken hover:text-ink",
        danger: "border border-line-strong bg-panel text-bad hover:bg-bad-soft",
        link: "px-0! text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink",
      },
      size: { md: "min-h-11 px-4 py-1.5 text-base sm:min-h-10", sm: "min-h-11 px-3 py-1 text-sm sm:min-h-9", lg: "min-h-12 px-5 py-2 text-base", icon: "size-11 shrink-0 sm:size-9" },
    },
    defaultVariants: { look: "outline", size: "md" },
  },
);
type ButtonProps = ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean; busy?: boolean };
export function Button({ look, size, asChild, busy, className, children, disabled, ...props }: ButtonProps) {
  const cls = cn(button({ look, size }), className);
  if (asChild) return <Slot.Root className={cls} {...props}>{children}</Slot.Root>;
  return (
    <button type="button" className={cls} disabled={disabled || busy} {...props}>
      {busy && <SpinnerGapIcon className="animate-spin" size={16} aria-hidden />}
      {children}
    </button>
  );
}

const control = "h-11 w-full min-w-0 rounded-lg border border-line-strong bg-panel px-3 text-base text-ink placeholder:text-muted hover:border-faint focus-visible:border-ink focus-visible:outline-1 focus-visible:outline-offset-0 sm:h-10 aria-invalid:border-bad";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(control, className)} {...p} />;

export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(control, "h-auto resize-y py-2 sm:h-auto", className)} {...p} />;

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | undefined; className?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const note = hint || error ? `${id}-note` : undefined;
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children(id, note)}
      {(error || hint) && <p id={note} className={cn("text-sm", error ? "text-bad" : "text-muted")}>{error || hint}</p>}
    </div>
  );
}

/** Biểu mẫu: chặn gửi hai lần, hiện lỗi của máy chủ ngay tại chỗ. */
export function Form({ onSubmit, children, className }: { onSubmit: () => Promise<unknown>; children: (busy: boolean) => ReactNode; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError("");
    try { await onSubmit(); } catch (err) { if (live.current) setError(message(err)); } finally { if (live.current) setBusy(false); }
  }
  return (
    <form noValidate onSubmit={submit} className={cn("grid gap-4", className)}>
      {children(busy)}
      <p role="alert" className={cn("text-sm font-medium text-bad", !error && "sr-only")}>{error}</p>
    </form>
  );
}

export function Dialog({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode; children: ReactNode; wide?: boolean }) {
  const opener = useRef<Element | null>(null); // hộp thoại mở bằng trạng thái, nên tự nhớ nơi đã bấm
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 animate-fade bg-[#0b0d0f]/45" />
        <RDialog.Content onOpenAutoFocus={() => { opener.current = document.activeElement; }} onCloseAutoFocus={(e) => { e.preventDefault(); if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus(); }} {...(!description && { "aria-describedby": undefined })} className={cn("fixed z-50 max-h-[88dvh] overflow-y-auto bg-panel p-5 shadow-pop focus:outline-none",
          "inset-x-0 bottom-0 animate-sheet rounded-t-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]",
          "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(27rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:animate-pop sm:rounded-2xl sm:p-6", wide && "sm:w-[min(38rem,calc(100vw-2rem))]")}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <RDialog.Title className="text-lg font-semibold tracking-tight">{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-0.5 text-sm text-muted">{description}</RDialog.Description>}
            </div>
            <RDialog.Close asChild><Button look="ghost" size="icon" aria-label="Đóng" className="-mr-2 -mt-1.5"><XIcon size={18} /></Button></RDialog.Close>
          </div>
          {children}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Confirm({ open, onOpenChange, title, text, action, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; text: string; action: string; onConfirm: () => Promise<unknown> }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={text}>
      <Form onSubmit={async () => { await onConfirm(); onOpenChange(false); }}>
        {(busy) => (
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => onOpenChange(false)}>Giữ lại</Button>
            <Button look="danger" type="submit" busy={busy}>{action}</Button>
          </div>
        )}
      </Form>
    </Dialog>
  );
}

export function Select({ value, onChange, options, id, label, className, describedBy }: { value: string; onChange: (v: string) => void; options: { value: string; label: string; icon?: ReactNode }[]; id?: string; label?: string; className?: string; describedBy?: string | undefined }) {
  return (
    <RSelect.Root value={value} onValueChange={onChange}>
      <RSelect.Trigger id={id} aria-label={label} aria-describedby={describedBy} className={cn(control, "inline-flex items-center justify-between gap-2 text-left", className)}>
        <span className="truncate"><RSelect.Value /></span>
        <RSelect.Icon><CaretDownIcon size={14} className="text-muted" /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content position="popper" sideOffset={6} className="z-60 max-h-72 min-w-(--radix-select-trigger-width) max-w-[calc(100vw-2rem)] animate-pop overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-pop">
          <RSelect.Viewport>
            {options.map((o) => (
              <RSelect.Item key={o.value} value={o.value} className="flex min-h-10 cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-8 text-base outline-none data-highlighted:bg-sunken relative sm:min-h-9">
                {o.icon}
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator className="absolute right-2.5"><CheckIcon size={15} weight="bold" /></RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

/** Chọn giờ theo bước 15 phút, luôn hiện 24 giờ dù máy đặt ngôn ngữ nào. */
export function TimeSelect({ value, onChange, from = 0, to = 1440, ...rest }: { value: number; onChange: (v: number) => void; from?: number; to?: number; id?: string; label?: string; className?: string }) {
  const list: number[] = [];
  for (let m = Math.ceil(from / 15) * 15; m <= to; m += 15) list.push(m);
  if (!list.includes(value)) { list.push(value); list.sort((a, b) => a - b); }
  return <Select value={String(value)} onChange={(v) => onChange(Number(v))} options={list.map((m) => ({ value: String(m), label: m === 1440 ? "24:00" : clock(m) }))} {...rest} />;
}

const toDate = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y!, m! - 1, d); };
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function DatePicker({ value, onChange, min, max, id, placeholder = "Chọn ngày", clearable, describedBy }: { value: string | null; onChange: (v: string | null) => void; min?: string; max?: string; id?: string; placeholder?: string; clearable?: boolean; describedBy?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const nav = "grid size-9 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink aria-disabled:opacity-30";
  return (
    <RPopover.Root open={open} onOpenChange={setOpen}>
      <RPopover.Trigger id={id} aria-describedby={describedBy} className={cn(control, "inline-flex items-center gap-2 text-left", !value && "text-muted")}>
        <CalendarBlankIcon size={16} className="text-muted" aria-hidden />{value ? dmy(value) : placeholder}
      </RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content align="start" sideOffset={6} collisionPadding={12} className="z-60 animate-pop rounded-xl border border-line bg-panel p-3 shadow-pop">
          <DayPicker mode="single" required={false} autoFocus locale={vi} weekStartsOn={1} fixedWeeks captionLayout="dropdown" navLayout="around"
            startMonth={toDate(min ?? "2020-01-01")} endMonth={toDate(max ?? "2036-12-31")}
            defaultMonth={toDate(value ?? min ?? max ?? toIso(new Date()))} selected={value ? toDate(value) : undefined}
            disabled={[...(min ? [{ before: toDate(min) }] : []), ...(max ? [{ after: toDate(max) }] : [])]}
            onSelect={(d) => { if (d) { onChange(toIso(d)); setOpen(false); } }}
            components={{ Chevron: ({ orientation }) => (orientation === "left" ? <CaretLeftIcon size={16} /> : orientation === "right" ? <CaretRightIcon size={16} /> : <CaretDownIcon size={12} />) }}
            classNames={{
              months: "relative", month: "grid grid-cols-[2.25rem_1fr_2.25rem] items-center gap-y-2", button_previous: nav, button_next: nav,
              month_caption: "flex justify-center", dropdowns: "flex gap-1 text-sm font-semibold", dropdown_root: "relative flex items-center rounded-md px-1.5 py-1 hover:bg-sunken",
              dropdown: "absolute inset-0 cursor-pointer opacity-0", caption_label: "inline-flex items-center gap-1 capitalize",
              month_grid: "col-span-3 border-collapse", weekday: "h-8 w-10 text-xs font-medium text-muted", day: "p-0 text-center",
              day_button: "grid size-10 place-items-center rounded-lg text-sm tabular-nums hover:bg-sunken", today: "font-bold underline underline-offset-4",
              selected: "[&>button]:bg-brand! [&>button]:text-on-brand!", outside: "text-faint", disabled: "pointer-events-none opacity-35", hidden: "invisible",
            }} />
          {clearable && value && <Button look="ghost" size="sm" className="mt-1 w-full" onClick={() => { onChange(null); setOpen(false); }}>Xoá ngày này</Button>}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

export function Stepper({ value, onChange, step, min, max, label, format = String, id }: { value: number; onChange: (v: number) => void; step: number; min: number; max: number; label: string; format?: (v: number) => string; id?: string }) {
  const cell = "grid size-11 place-items-center text-muted hover:bg-sunken hover:text-ink disabled:opacity-30 sm:size-9";
  return (
    <div role="group" aria-label={label} id={id} className="inline-flex items-center overflow-hidden rounded-lg border border-line-strong bg-panel">
      <button type="button" className={cell} aria-label={`Bớt ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}><MinusIcon size={14} weight="bold" /></button>
      <output className="min-w-20 px-1 text-center text-sm font-medium tabular-nums">{format(value)}</output>
      <button type="button" className={cell} aria-label={`Thêm ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}><PlusIcon size={14} weight="bold" /></button>
    </div>
  );
}

export function Check({ checked, onChange, children, className }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex min-h-11 items-center gap-3 sm:min-h-10", className)}>
      <RCheckbox.Root id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="grid size-5 shrink-0 place-items-center rounded-md border border-faint bg-panel text-on-brand transition-colors data-[state=checked]:border-brand data-[state=checked]:bg-brand">
        <RCheckbox.Indicator><CheckIcon size={13} weight="bold" /></RCheckbox.Indicator>
      </RCheckbox.Root>
      <label htmlFor={id} className="flex-1 cursor-pointer py-2">{children}</label>
    </div>
  );
}

export function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  const id = useId();
  return (
    <span className="inline-flex min-h-11 items-center gap-2.5 sm:min-h-9">
      <RSwitch.Root id={id} checked={checked} onCheckedChange={onChange} className="relative h-5.5 w-9.5 shrink-0 rounded-full border border-faint bg-sunken transition-colors data-[state=checked]:border-brand data-[state=checked]:bg-brand">
        <RSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-faint transition-transform data-[state=checked]:translate-x-4.5 data-[state=checked]:bg-on-brand" />
      </RSwitch.Root>
      <label htmlFor={id} className="cursor-pointer text-sm">{children}</label>
    </span>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <ToggleGroup.Root type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className="inline-flex max-w-full flex-wrap rounded-lg bg-sunken p-0.5">
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} className="min-h-11 rounded-md px-3.5 text-sm font-medium text-muted data-[state=on]:bg-panel data-[state=on]:text-ink data-[state=on]:shadow-sm sm:min-h-8">{o.label}</ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

export const Tabs = RTabs.Root;
export const TabPanel = RTabs.Content;
export function TabList({ tabs, label }: { tabs: { value: string; label: string }[]; label: string }) {
  return (
    <RTabs.List aria-label={label} className="flex gap-5 overflow-x-auto border-b border-line">
      {tabs.map((t) => <RTabs.Trigger key={t.value} value={t.value} className="-mb-px h-11 whitespace-nowrap border-b-2 border-transparent font-medium text-muted hover:text-ink data-[state=active]:border-ink data-[state=active]:text-ink">{t.label}</RTabs.Trigger>)}
    </RTabs.List>
  );
}

export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <RTooltip.Provider delayDuration={250}>
      <RTooltip.Root>
        <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
        <RTooltip.Portal><RTooltip.Content sideOffset={6} className="z-60 max-w-60 animate-pop rounded-lg bg-brand px-2.5 py-1.5 text-sm text-on-brand">{text}</RTooltip.Content></RTooltip.Portal>
      </RTooltip.Root>
    </RTooltip.Provider>
  );
}

export const Card = ({ className, ...p }: ComponentProps<"section">) => <section className={cn("rounded-xl border border-line bg-panel p-5", className)} {...p} />;
export const Heading = ({ className, ...p }: ComponentProps<"h2">) => <h2 className={cn("text-base font-semibold", className)} {...p} />;
export function Bar({ value, max, color, className }: { value: number; max: number; color?: string; className?: string }) {
  return <div aria-hidden className={cn("h-1.5 overflow-hidden rounded-full bg-sunken", className)}><div className="h-full rounded-full" style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: color ?? "var(--ink)" }} /></div>;
}
export function Notice({ children, actions, tone = "lamp" }: { children: ReactNode; actions?: ReactNode; tone?: "lamp" | "plain" }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl px-4 py-3", tone === "lamp" ? "bg-lamp-soft text-lamp-ink" : "border border-line bg-panel")}>
      <div className="min-w-0 flex-1 basis-72">{children}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
export function Loading() {
  return <div role="status" className="grid gap-4"><span className="sr-only">Đang tải</span>{[14, 48, 32].map((h) => <div key={h} className="animate-pulse rounded-xl bg-sunken" style={{ height: `${h * 4}px` }} />)}</div>;
}
export function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return <Card className="mx-auto mt-10 grid max-w-md gap-3 text-center"><Heading>Chưa mở được trang này</Heading><p className="text-muted">{message(error)}</p><div><Button look="primary" onClick={retry}>Tải lại trang này</Button></div></Card>;
}
