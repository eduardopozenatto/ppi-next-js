import { Router, type Router as RouterType } from 'express';
import { streamLiveUpdates, streamLoanDecisions } from '../services/loan-notifications';
import { requireAuth, requirePermission } from '../middlewares/auth';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllNotifications,
} from '../controllers/notifications.controller';
import {
  getAnnouncementTags, getNotificationPreferences, previewAnnouncement, sendAnnouncement, updateNotificationPreferences,
} from '../controllers/notification-settings.controller';

const router: RouterType = Router();

router.use(requireAuth);

router.get('/live', streamLiveUpdates);
router.get('/decisions', streamLoanDecisions);
router.get('/preferences', requirePermission('ver_notificacoes'), getNotificationPreferences);
router.put('/preferences', requirePermission('ver_notificacoes'), updateNotificationPreferences);

const announcements = Router();
announcements.use(requirePermission('ver_notificacoes'), requirePermission('enviar_comunicados'));
announcements.get('/tags', getAnnouncementTags);
announcements.post('/preview', previewAnnouncement);
announcements.post('/', sendAnnouncement);
router.use('/announcements', announcements);
router.get('/', getNotifications);
router.put('/read-all', markAllAsRead);
router.put('/:id/read', markAsRead);
router.delete('/', deleteAllNotifications);
router.delete('/:id', deleteNotification);

export default router;
