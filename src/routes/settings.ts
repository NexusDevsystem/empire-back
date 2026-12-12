import express from 'express';
import { protect, authorize } from '../middleware/auth';
import { getSettings, updateSettings } from '../controllers/settingsController';

const router = express.Router();

router.use(protect);

router.get('/', authorize('admin', 'gerente', 'vendedor'), getSettings);
router.put('/', authorize('admin', 'gerente'), updateSettings);

export default router;
