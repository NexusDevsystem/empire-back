import { Request, Response } from 'express';
import Appointment from '../models/Appointment';
import Client from '../models/Client';
import { logSystemAction } from '../utils/logger';

const mapAppointment = (a: any) => ({
    id: a._id,
    clientId: a.clientId,
    clientName: a.clientName,
    contractId: a.contractId,
    date: a.date,
    time: a.time,
    type: a.type,
    notes: a.notes,
    status: a.status
});

export const getAllAppointments = async (req: Request, res: Response) => {
    try {
        const appointments = await Appointment.find().sort({ date: 1, time: 1 });
        res.json(appointments.map(mapAppointment));
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const createAppointment = async (req: Request, res: Response) => {
    try {
        const payload = { ...req.body };

        if (!payload.clientName && payload.clientId) {
            const clientDoc = await Client.findById(payload.clientId).select('name');
            if (clientDoc?.name) {
                payload.clientName = clientDoc.name;
            }
        }

        const appointment = new Appointment(payload);
        const saved = await appointment.save();

        const user = (req as any).user;
        let formattedDate = '';
        try {
            const parsed = saved.date instanceof Date ? saved.date : new Date(saved.date);
            formattedDate = !isNaN(parsed.getTime())
                ? parsed.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
                : String(saved.date);
        } catch {
            formattedDate = String(saved.date);
        }

        await logSystemAction(
            'Agendamentos',
            `${user?.full_name || 'Usuário'} agendou <strong>${saved.type}</strong> para o cliente <strong>${saved.clientName || 'Não informado'}</strong> em <strong>${formattedDate}</strong>, às ${saved.time}`,
            user
        );

        res.status(201).json(mapAppointment(saved));
    } catch (error: any) {
        res.status(400).json({ message: error.message });
    }
};

export const updateAppointment = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const payload = { ...req.body };

        if (payload.clientId && !payload.clientName) {
            const clientDoc = await Client.findById(payload.clientId).select('name');
            if (clientDoc?.name) {
                payload.clientName = clientDoc.name;
            }
        }

        const updated = await Appointment.findByIdAndUpdate(id, payload, { new: true });

        if (!updated) {
            return res.status(404).json({ message: 'Agendamento não encontrado' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Agendamentos',
            `${user?.full_name || 'Usuário'} alterou o agendamento de <strong>${updated.type}</strong> para o cliente <strong>${updated.clientName || 'Não informado'}</strong>`,
            user
        );

        res.json(mapAppointment(updated));
    } catch (error: any) {
        res.status(400).json({ message: error.message });
    }
};

export const deleteAppointment = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const deleted = await Appointment.findByIdAndDelete(id);

        if (!deleted) {
            return res.status(404).json({ message: 'Agendamento não encontrado' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Agendamentos',
            `${user?.full_name || 'Usuário'} removeu um agendamento de <strong>${deleted.type}</strong> do cliente <strong>${deleted.clientName || 'Não informado'}</strong>`,
            user
        );

        res.json({ message: 'Agendamento removido' });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
