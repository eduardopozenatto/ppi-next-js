import { Router, type Router as RouterType } from 'express';
import { requireAuth } from '../middlewares/auth';
import { requirePermission } from '../middlewares/auth';
import {
  getInventoryReport,
  getLoansReport,
  exportInventoryXlsx,
  exportLoansXlsx,
} from '../controllers/reports.controller';

import { listAdministrativeLoans } from '../controllers/loans.controller';

const router: RouterType = Router();

router.use(requireAuth);
router.use(requirePermission('gerar_relatorios'));

router.get('/inventory', getInventoryReport);
router.get('/loans', getLoansReport);
router.get('/loans/list', listAdministrativeLoans);
router.get('/export/inventory', exportInventoryXlsx);
router.get('/export/loans', exportLoansXlsx);

export default router;
