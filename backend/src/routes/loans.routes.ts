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
import { AppError } from '../middlewares/errorHandler';
import { requireAuth, requirePermission } from '../middlewares/auth';

import {
  createLoanRequestCalendarEvent,
  createLoanRequestCalendarEvents,
  deleteLoanRequestCalendarEvent,
  getLoanRequestCalendar,
  listLoanRequestCalendarEvents,
  listPublishedLoanCalendar,
  listLoanAppointments,
  updateLoanRequestCalendar,
  updateLoanRequestCalendarEvent,
} from '../services/loan-request-calendar';
import { sendSuccess } from '../utils/response';

const router: RouterType = Router();

router.use(requireAuth);

router.get('/', listOwnLoans);
router.get('/queue', requirePermission('aprovar_emprestimos'), listAdministrativeLoans);
router.get('/queue/appointments', requirePermission('aprovar_emprestimos'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await listLoanAppointments(req.query, 'all'));
});
router.get('/queue/returns', requirePermission('aprovar_emprestimos'), listReturnSchedule);
router.get('/queue/:id', requirePermission('aprovar_emprestimos'), getQueueLoan);
router.get('/calendar', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await listPublishedLoanCalendar(req.query));
});
router.get('/calendar/appointments', async (req, res) => {
  if (!req.user) throw new AppError('Usuário não autenticado', 401);
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await listLoanAppointments(req.query, { borrowerId: req.user.id }));
});
const calendar: RouterType = Router();
calendar.use(requirePermission('gerenciar_calendario'));
calendar.get('/', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await getLoanRequestCalendar());
});
calendar.put('/', async (req, res) => {
  sendSuccess(res, await updateLoanRequestCalendar(req.body), 'Calendário salvo.');
});
calendar.get('/events', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await listLoanRequestCalendarEvents(req.query, req.user?.userPermissions.aprovar_emprestimos === true));
});
calendar.post('/events', async (req, res) => {
  sendSuccess(res, await createLoanRequestCalendarEvent(req.body), 'Evento cadastrado.', 201);
});
calendar.post('/events/bulk', async (req, res) => {
  sendSuccess(res, await createLoanRequestCalendarEvents(req.body), 'Exceções cadastradas.', 201);
});
calendar.put('/events/:id', async (req, res) => {
  sendSuccess(res, await updateLoanRequestCalendarEvent(req.params.id, req.body), 'Evento atualizado.');
});
calendar.delete('/events/:id', async (req, res) => {
  await deleteLoanRequestCalendarEvent(req.params.id, req.body);
  res.sendStatus(204);
});
router.use('/request-calendar', calendar);
router.get('/:id', getOwnLoan);
router.post('/late-fees/search', requirePermission('consultar_atrasos'), listLateLoanEstimates);
router.post('/search', requirePermission('aprovar_emprestimos'), listAdministrativeLoans);
router.post('/', requirePermission('pedir_emprestimos'), createLoan);
router.patch('/:id', editOwnPendingLoan);
router.post('/:id/cancel', cancelOwnPendingLoan);
router.put('/:id/status', requirePermission('aprovar_emprestimos'), updateLoanStatus);

export default router;
