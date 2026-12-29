import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/** A modal window. The browser keeps the focus inside it and closes it with Escape. */
export function Dialog({ label, className = "", onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={label} className={`dialog ${className}`} onCancel={e => { e.preventDefault(); onClose(); }}>
      {children}
    </dialog>
  );
}
