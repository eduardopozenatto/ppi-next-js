"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/Button/Button";

const printStyles = `
  @media print {
    body:has(> #inventory-label-layer) > :not(#inventory-label-layer),
    #inventory-label-dialog, #inventory-label-dialog::backdrop {
      display: none !important;
    }
    #inventory-label-sheet {
      display: block !important;
      width: 65mm;
      break-inside: avoid;
    }
  }
`;

function ItemLabel({ id, name, url }: { id: string; name: string; url: string }) {
  return (
    <div className="mx-auto flex w-full max-w-64 flex-col items-center rounded border border-black bg-white p-3 text-center text-black">
      <strong className="max-w-full break-words text-sm">{name}</strong>
      <QRCodeSVG value={url} size={150} marginSize={4} level="M" title={`QR para abrir ${name}`} />
      <p className="max-w-full break-all font-mono text-xs">Ref. {id}</p>
    </div>
  );
}

export function InventoryLabelDialog({ id, name, url, onClose }: {
  id: string;
  name: string;
  url: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  return createPortal(
    <div id="inventory-label-layer">
      <style>{printStyles}</style>
      <dialog id="inventory-label-dialog" ref={dialog} aria-labelledby="inventory-label-title"
        className="fixed inset-0 m-auto max-h-[90dvh] w-[min(25rem,92vw)] overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-5 text-[var(--color-text)] shadow-xl backdrop:bg-black/50"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <h2 id="inventory-label-title" className="text-lg font-semibold">Etiqueta do equipamento</h2>
        <div className="my-4"><ItemLabel id={id} name={name} url={url} /></div>
        <p className="mb-4 break-all text-sm text-[var(--color-text-subtle)]">{url}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Fechar</Button>
          <Button onClick={() => window.print()}>Imprimir etiqueta</Button>
        </div>
      </dialog>
      <div id="inventory-label-sheet" className="hidden">
        <ItemLabel id={id} name={name} url={url} />
      </div>
    </div>,
    document.body,
  );
}
