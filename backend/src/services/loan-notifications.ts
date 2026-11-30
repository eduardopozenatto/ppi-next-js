import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';

const decisions = new EventEmitter();

export function notifyLoanDecision(userId: string, type: 'approval' | 'rejection') {
  decisions.emit(userId, type);
}

export function streamLoanDecisions(req: Request, res: Response) {
  const userId = req.user!.id;
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.write(': conectado\n\n');
  const send = (type: string) => res.write(`data: ${type}\n\n`);
  decisions.on(userId, send);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 20000);
  // EventSource reconecta e a rota verifica novamente o cookie de sessão.
  const expiry = setTimeout(() => res.end(), 300000);
  res.on('close', () => {
    decisions.off(userId, send);
    clearInterval(heartbeat);
    clearTimeout(expiry);
  });
}
