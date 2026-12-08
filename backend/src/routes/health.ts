import { Router, type Router as RouterType, type Response } from 'express';
import { prisma } from '../config/database';
import { sendSuccess } from '../utils/response';

const router: RouterType = Router();

function unavailable(res: Response, database: 'connected' | 'disconnected', component?: string) {
  res.status(503).json({
    success: false,
    message: 'API ainda indisponível.',
    data: { status: 'degraded', database, readiness: 'not_ready', ...(component && { component }) },
  });
}

router.get('/', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return unavailable(res, 'disconnected');
  }

  let component = 'users';
  try {
    await prisma.user.findFirst({
      select: { mustChangePassword: true, mustCompleteProfile: true, phoneVerifiedAt: true, deletedAt: true },
    });
    component = 'institutional-identity';
    await prisma.sigaaIdentity.findFirst({ select: { provider: true } });
    component = 'loans';
    await prisma.loan.findFirst({
      where: { status: 'in_review' },
      select: { returnCondition: true, returnObservation: true },
    });
    component = 'inventory';
    await prisma.inventoryItem.findFirst({
      select: { availableQuantity: true, quarantinedQuantity: true },
    });
    component = 'loan-request-calendar';
    await prisma.loanRequestCalendar.findFirst({ select: { id: true } });
    component = 'loan-request-calendar-events';
    await prisma.loanRequestCalendarEvent.findFirst();
  } catch {
    return unavailable(res, 'connected', component);
  }

  sendSuccess(res, { status: 'ok', database: 'connected', readiness: 'ready' }, 'Server is healthy');
});

export default router;
