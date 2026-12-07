import { Router, type Router as RouterType } from 'express';
import {
  listOwnLoans,
  listAdministrativeLoans,
  listReturnSchedule,
  getOwnLoan,
  getQueueLoan,
  createLoan,
  editOwnPendingLoan,
  cancelOwnPendingLoan,
  updateLoanStatus,
} from '../controllers/loans.controller';
import { listLateLoanEstimates } from '../controllers/late-loans.controller';
import { requireAuth, requirePermission } from '../middlewares/auth';

import { getLoanRequestCalendar, updateLoanRequestCalendar } from '../services/loan-request-calendar';
import { sendSuccess } from '../utils/response';

const router: RouterType = Router();

router.use(requireAuth);

router.get('/', listOwnLoans);
router.get('/queue', requirePermission('aprovar_emprestimos'), listAdministrativeLoans);
router.get('/queue/returns', requirePermission('aprovar_emprestimos'), listReturnSchedule);
router.get('/queue/:id', requirePermission('aprovar_emprestimos'), getQueueLoan);
router.get('/request-calendar', requirePermission('aprovar_emprestimos'), async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await getLoanRequestCalendar());
});
router.put('/request-calendar', requirePermission('aprovar_emprestimos'), async (req, res) => {
  sendSuccess(res, await updateLoanRequestCalendar(req.body), 'Calendário salvo.');
});
router.get('/:id', getOwnLoan);
router.post('/late-fees/search', requirePermission('consultar_atrasos'), listLateLoanEstimates);
router.post('/search', requirePermission('aprovar_emprestimos'), listAdministrativeLoans);
router.post('/', requirePermission('pedir_emprestimos'), createLoan);
router.patch('/:id', editOwnPendingLoan);
router.post('/:id/cancel', cancelOwnPendingLoan);
router.put('/:id/status', requirePermission('aprovar_emprestimos'), updateLoanStatus);

export default router;
