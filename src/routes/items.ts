import express from 'express';
import { getItems, getItem, createItem, updateItem, deleteItem } from '../controllers/itemController';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router.use(protect);

router.route('/')
    .get(authorize('admin', 'gerente', 'vendedor'), getItems)
    .post(authorize('admin', 'gerente'), createItem);

router.route('/:id')
    .get(authorize('admin', 'gerente', 'vendedor'), getItem)
    .put(authorize('admin', 'gerente', 'vendedor'), updateItem)
    .delete(authorize('admin', 'gerente'), deleteItem);

export default router;
