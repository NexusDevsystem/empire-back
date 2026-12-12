import express from 'express';
import { getAllAppointments, createAppointment, updateAppointment, deleteAppointment } from '../controllers/appointmentController';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'gerente', 'vendedor'));

router.get('/', getAllAppointments);
router.post('/', createAppointment);
router.put('/:id', updateAppointment);
router.delete('/:id', deleteAppointment);

export default router;
