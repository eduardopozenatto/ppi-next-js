import { Router, type Router as RouterType } from 'express';
import { requireAuth } from '../middlewares/auth';
import { requirePermission } from '../middlewares/auth';
import {
  getInventoryReport,
  getInventoryDemand,
  getLoansReport,
  getReportLoanActivity,
  listReportLoans,
  listReportInventory,
  exportInventoryXlsx,
  exportLoansXlsx,
} from '../controllers/reports.controller';

const router: RouterType = Router();

router.use(requireAuth);
router.use(requirePermission('gerar_relatorios'));

router.get('/inventory', getInventoryReport);
router.get('/inventory/demand', getInventoryDemand);
router.get('/inventory/items', listReportInventory);
router.get('/loans', getLoansReport);
router.get('/loans/activity', getReportLoanActivity);
router.get('/loans/list', listReportLoans);
router.get('/export/inventory', exportInventoryXlsx);
router.get('/export/loans', exportLoansXlsx);

export default router;
