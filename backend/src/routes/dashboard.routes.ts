import { Router, type Router as RouterType } from 'express';
import { prisma } from '../config/database';
import { requireAuth, requirePermission } from '../middlewares/auth';
import { AppError } from '../middlewares/errorHandler';
import { awaitingDecision } from '../utils/loan-status';
import { sendSuccess } from '../utils/response';

const router: RouterType = Router();

router.get('/summary', requireAuth, requirePermission('consultar_dashboard_operacional'), async (req, res) => {
  if (req.user!.mustChangePassword || req.user!.mustCompleteProfile) {
    throw new AppError('Conclua as etapas obrigatórias do primeiro acesso.', 403);
  }

  const awaitingDecisionCount = await prisma.loan.count({
    where: { status: { in: awaitingDecision } },
  });
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { awaitingDecisionCount }, 'Resumo do painel operacional');
});

export default router;
