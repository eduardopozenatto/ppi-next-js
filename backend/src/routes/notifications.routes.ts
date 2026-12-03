import { Router, type Router as RouterType } from 'express';
import { streamLiveUpdates, streamLoanDecisions } from '../services/loan-notifications';
import { requireAuth } from '../middlewares/auth';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
} from '../controllers/notifications.controller';

const router: RouterType = Router();

router.use(requireAuth);

router.get('/live', streamLiveUpdates);
router.get('/decisions', streamLoanDecisions);
router.get('/', getNotifications);
router.put('/read-all', markAllAsRead);
router.put('/:id/read', markAsRead);
router.delete('/:id', deleteNotification);

export default router;
