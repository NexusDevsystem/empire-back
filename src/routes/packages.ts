import { Router } from 'express';
import { packageController } from '../controllers/packageController';
import { protect, authorize } from '../middleware/auth';

const router = Router();

router.use(protect);

router.get('/', authorize('admin', 'gerente', 'vendedor'), packageController.getAll);
router.get('/:id', authorize('admin', 'gerente', 'vendedor'), packageController.getById);
router.post('/', authorize('admin', 'gerente'), packageController.create);
router.put('/:id', authorize('admin', 'gerente'), packageController.update);
router.delete('/:id', authorize('admin', 'gerente'), packageController.delete);

export default router;
