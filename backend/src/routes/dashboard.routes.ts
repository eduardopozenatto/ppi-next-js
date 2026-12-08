import { Router, type Router as RouterType } from 'express';
import { requireAuth, requirePermission } from '../middlewares/auth';
import { AppError } from '../middlewares/errorHandler';
import { operationalDashboard } from '../services/operational-dashboard';
import { sendSuccess } from '../utils/response';

const router: RouterType = Router();

router.get('/summary', requireAuth, requirePermission('consultar_dashboard_operacional'), async (req, res) => {
  if (req.user!.mustChangePassword || req.user!.mustCompleteProfile) {
    throw new AppError('Conclua as etapas obrigatórias do primeiro acesso.', 403);
  }

  const summary = await operationalDashboard();
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, summary, 'Resumo do painel operacional');
});

export default router;
