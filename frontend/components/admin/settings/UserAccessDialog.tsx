"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function UserAccessDialog({ title, busy = false, onClose, children }: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { element.close(); };
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(34rem,94vw)] overflow-y-auto rounded-xl bg-[var(--color-bg)] p-4 text-[var(--color-text)] shadow-xl backdrop:bg-black/50 sm:p-5">
      <h2 id={titleId} className="break-words text-lg font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}
