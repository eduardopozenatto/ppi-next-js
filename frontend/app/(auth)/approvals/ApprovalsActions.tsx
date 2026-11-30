"use client";

import { Button } from "@/components/Button/Button";

interface ApprovalsActionsProps {
  isOwn: boolean;
  onApprove: () => void;
  onReject: () => void;
}

export function ApprovalsActions({ isOwn, onApprove, onReject }: ApprovalsActionsProps) {
  return (
    <>
      <Button variant="secondary" onClick={onReject}>Rejeitar</Button>
      <Button disabled={isOwn} onClick={onApprove}>Aprovar</Button>
      {isOwn && <p className="w-full text-sm">Outro responsável precisa aprovar seu pedido.</p>}
    </>
  );
}
