import { useEffect, useRef, useState } from "react";

interface Props {
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
  align?: "left" | "right";
}

/**
 * Clickable bracketed `[?]` help trigger that opens an anchored explanation popover.
 * Closes on outside click or Escape key.
 */
export function HelpPopover({ title, body, action, align = "right" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span className="help-anchor" ref={rootRef}>
      <button
        type="button"
        className={`help-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={title}
        title={title}
      >
        [?]
      </button>
      {open && (
        <div
          className={`help-popover ${align === "left" ? "align-left" : "align-right"}`}
          role="dialog"
          aria-label={title}
        >
          <div className="help-popover-title">{title}</div>
          <p className="help-popover-body">{body}</p>
          {action && <button className="btn btn-sm" onClick={() => {
            setOpen(false);
            action.onClick();
          }}>{action.label}</button>}
        </div>
      )}
    </span>
  );
}
