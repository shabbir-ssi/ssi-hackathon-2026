"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A modal built on the native <dialog>: focus is trapped and Escape closes it, keyboard first. */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="w-[min(100vw-2rem,28rem)] rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-fg/40"
    >
      <div className="p-5">
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        <div className="mt-3">{children}</div>
      </div>
    </dialog>
  );
}
