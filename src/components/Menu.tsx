import { useEffect, useRef, useState, type ReactNode } from "react";

interface Props {
  label: string;
  button: ReactNode;
  className?: string;
  align?: "start" | "end";
  children: (close: () => void) => ReactNode;
}

/** A button that opens a list of actions. Escape, a choice or a click outside closes it. */
export function Menu({ label, button, className = "", align = "start", children }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [open]);

  const items = () => [...root.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
  const close = () => { setOpen(false); trigger.current?.focus(); };

  return (
    <div ref={root} className={`menu ${className}`} onKeyDown={e => {
      if (!open) return;
      if (e.key === "Escape") { e.stopPropagation(); close(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const list = items(), at = list.indexOf(document.activeElement as HTMLElement);
      list[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + list.length) % list.length]?.focus();
    }} onBlur={e => {
      if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className="btn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(!open)}>{button}</button>
      {open && <div role="menu" className={`menu-list ${align}`}>{children(close)}</div>}
    </div>
  );
}
