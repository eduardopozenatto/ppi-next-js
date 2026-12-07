import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { prisma } from '../config/database';
import { effectivePermissions } from '../utils/permissions';

const decisions = new EventEmitter();

export function notifyLoanDecision(userId: string, type: 'approval' | 'rejection', notificationId?: string) {
  decisions.emit(userId, type);
  if (notificationId) publish(userId, { type: 'decision', decision: type, notificationId });
}

const streams = new Set<Response>();
let closingStreams = false;

export function closeLoanStreams() {
  closingStreams = true;
  for (const response of streams) response.end();
}

function openLoanStream(res: Response, onClose: () => void) {
  if (closingStreams) {
    res.status(503).json({ success: false, message: 'API em reinicialização.' });
    return false;
  }

  streams.add(res);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
  // EventSource reconecta e a rota verifica novamente o cookie de sessão.
  const expiry = setTimeout(() => res.end(), 300_000);
  res.once('close', () => {
    streams.delete(res);
    clearInterval(heartbeat);
    clearTimeout(expiry);
    onClose();
  });
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.write(': conectado\n\n');
  return true;
}

export function streamLoanDecisions(req: Request, res: Response) {
  const userId = req.user!.id;
  const send = (type: string) => res.write(`data: ${type}\n\n`);
  if (openLoanStream(res, () => decisions.off(userId, send))) decisions.on(userId, send);
}

type LiveEvent =
  | { type: 'notifications' | 'loans' | 'queue' | 'session' }
  | { type: 'decision'; notificationId: string; decision: 'approval' | 'rejection' };

type LiveListener = { send: (event: LiveEvent) => void; watchesQueue: boolean };
const liveListeners = new Map<string, Set<LiveListener>>();

export function notifyNotificationsChanged(userId: string) {
  publish(userId, { type: 'notifications' });
}

export function notifySessionChanged(userId: string) {
  publish(userId, { type: 'session' });
}

export function notifyTagSessionsChanged(tagId: string) {
  const ids = [...liveListeners.keys()];
  if (!ids.length) return;
  void prisma.user.findMany({
    where: { id: { in: ids }, tagId, isActive: true },
    select: { id: true },
  }).then(users => {
    for (const user of users) notifySessionChanged(user.id);
  }).catch(error => {
    console.error('[live-updates] Falha ao atualizar sessões da tag', error instanceof Error ? error.name : 'Erro');
  });
}

function publish(userId: string, event: LiveEvent) {
  for (const listener of liveListeners.get(userId) ?? []) {
    if (event.type !== 'queue' || listener.watchesQueue) listener.send(event);
  }
}

export function notifyLoansChanged(userId: string) {
  publish(userId, { type: 'loans' });
  void notifyQueue().catch(error => {
    console.error('[loan-updates] Falha ao atualizar a fila', error instanceof Error ? error.name : 'Erro');
  });
}

async function notifyQueue() {
  const ids = [...liveListeners].filter(([, listeners]) => [...listeners].some(l => l.watchesQueue))
    .map(([id]) => id);
  if (!ids.length) return;
  const users = await prisma.user.findMany({
    where: { id: { in: ids }, isActive: true },
    select: {
      id: true, tagId: true, tag: { select: { permissions: true } },
      permissionOverrides: { select: { tagId: true, customOverrides: true } },
    },
  });
  for (const user of users) {
    if (effectivePermissions(user).aprovar_emprestimos === true) publish(user.id, { type: 'queue' });
  }
}

export function streamLiveUpdates(req: Request, res: Response) {
  const user = req.user!;
  const listener: LiveListener = {
    watchesQueue: user.userPermissions.aprovar_emprestimos === true,
    send: event => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
        if (res.writableLength > 16_384) res.end();
      }
    },
  };
  const listeners = liveListeners.get(user.id) ?? new Set<LiveListener>();
  if (!openLoanStream(res, () => {
    listeners.delete(listener);
    if (!listeners.size) liveListeners.delete(user.id);
  })) return;
  liveListeners.set(user.id, listeners);
  listeners.add(listener);
}
