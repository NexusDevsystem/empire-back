import express from 'express';
import { getMyNotifications, markNotificationRead, markAllRead } from '../controllers/notificationController';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'gerente', 'vendedor'));

router.get('/', getMyNotifications);
router.put('/read-all', markAllRead);
router.put('/:id/read', markNotificationRead);

export default router;
