import { Request, Response } from 'express';
import Receipt from '../models/Receipt';
import Client from '../models/Client';
import { logSystemAction } from '../utils/logger';

export const getReceipts = async (req: Request, res: Response) => {
    try {
        const receipts = await Receipt.find().sort({ date: -1 });
        res.json(receipts);
    } catch (error) {
        res.status(500).json({ message: 'Erro ao buscar recibos', error });
    }
};

export const createReceipt = async (req: Request, res: Response) => {
    try {
        const payload = { ...req.body };
        if (!payload.clientId) delete payload.clientId;

        if (payload.clientId && (!payload.clientName || !payload.clientDoc)) {
            const clientDoc = await Client.findById(payload.clientId).select('name cpf');
            if (clientDoc) {
                if (!payload.clientName) payload.clientName = clientDoc.name;
                if (!payload.clientDoc && clientDoc.cpf) payload.clientDoc = clientDoc.cpf;
            }
        }

        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const newReceipt = await Receipt.create(payload);
                const user = (req as any).user;
                await logSystemAction(
                    'Financeiro',
                    `${user?.full_name || 'Usuário'} emitiu o recibo <strong>#${String(newReceipt.number).padStart(4, '0')}</strong> para <strong>${newReceipt.clientName}</strong> no valor de <strong>R$ ${Number(newReceipt.value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>`,
                    user
                );
                return res.status(201).json(newReceipt);
            } catch (err: any) {
                if (err?.code === 11000 && attempt < 2) continue;
                throw err;
            }
        }
    } catch (error) {
        console.error('Erro ao criar recibo:', error);
        res.status(400).json({ message: 'Erro ao criar recibo', error });
    }
};

export const deleteReceipt = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const deleted = await Receipt.findByIdAndDelete(id);
        if (!deleted) {
            return res.status(404).json({ message: 'Recibo não encontrado' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Financeiro',
            `${user?.full_name || 'Usuário'} removeu o recibo <strong>#${String(deleted.number || '').padStart(4, '0')}</strong>`,
            user
        );

        res.json({ message: 'Recibo removido com sucesso' });
    } catch (error) {
        res.status(500).json({ message: 'Erro ao remover recibo', error });
    }
};
