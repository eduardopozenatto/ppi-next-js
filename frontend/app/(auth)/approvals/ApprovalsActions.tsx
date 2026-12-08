"use client";

import { Button } from "@/components/Button/Button";

interface ApprovalsActionsProps {
  isOwn: boolean;
  disabled?: boolean;
  onApprove: () => void;
  onReject: () => void;
}

export function ApprovalsActions({ isOwn, disabled, onApprove, onReject }: ApprovalsActionsProps) {
  return (
    <>
      <Button variant="secondary" disabled={disabled} onClick={onReject}>Rejeitar</Button>
      <Button disabled={isOwn || disabled} onClick={onApprove}>Aprovar</Button>
      {isOwn && <p className="w-full text-sm">Outro responsável precisa aprovar seu pedido.</p>}
    </>
  );
}
