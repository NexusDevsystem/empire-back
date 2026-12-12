import express from 'express';
import { getAllContracts, createContract, updateContract, deleteContract } from '../controllers/contractController';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'gerente', 'vendedor'));

router.get('/', getAllContracts);
router.post('/', createContract);
router.put('/:id', updateContract);
router.delete('/:id', deleteContract);

export default router;
