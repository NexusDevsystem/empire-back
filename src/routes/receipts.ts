import express from 'express';
import { getReceipts, createReceipt, deleteReceipt } from '../controllers/receiptController';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'gerente', 'vendedor'));

router.get('/', getReceipts);
router.post('/', createReceipt);
router.delete('/:id', deleteReceipt);

export default router;
