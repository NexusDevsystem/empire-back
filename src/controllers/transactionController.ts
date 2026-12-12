import { Request, Response } from 'express';
import Transaction from '../models/Transaction';
import { logSystemAction } from '../utils/logger';

const mapTransaction = (t: any) => ({
    id: t._id,
    type: t.type,
    amount: t.amount,
    description: t.description,
    category: t.category,
    date: t.date,
    status: t.status,
    dueDate: t.due_date,
    contractId: t.contract_id
});

// Get all transactions
export const getAllTransactions = async (req: Request, res: Response) => {
    try {
        const transactions = await Transaction.find().sort({ date: -1 });
        res.json(transactions.map(mapTransaction));
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Create transaction
export const createTransaction = async (req: Request, res: Response) => {
    try {
        const { type, amount, description, category, date, status, dueDate, contractId } = req.body;
        const parsedAmount = Number(amount);
        if (isNaN(parsedAmount)) {
            return res.status(400).json({ message: 'Valor inválido para a transação.' });
        }

        const transaction = new Transaction({
            type,
            amount: parsedAmount,
            description,
            category,
            status: status || 'pago',
            due_date: dueDate || undefined,
            date: date || new Date(),
            contract_id: contractId || undefined
        });
        const saved = await transaction.save();

        const user = (req as any).user;
        const msgType = saved.type === 'income' ? 'Entrada' : 'Saída';
        await logSystemAction(
            'Financeiro',
            `${user?.full_name || 'Usuário'} lançou uma <strong>${msgType}</strong> de <strong>R$ ${saved.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong> (${saved.description})`,
            user
        );

        res.status(201).json(mapTransaction(saved));
    } catch (error: any) {
        res.status(400).json({ message: error.message });
    }
};

// Update transaction
export const updateTransaction = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { type, status, amount, description, category, date, dueDate, contractId } = req.body;

        const updateData: any = {};
        if (type !== undefined) updateData.type = type;
        if (status !== undefined) updateData.status = status;
        if (amount !== undefined) {
            const parsed = Number(amount);
            if (isNaN(parsed)) {
                return res.status(400).json({ message: 'Valor inválido.' });
            }
            updateData.amount = parsed;
        }
        if (description !== undefined) updateData.description = description;
        if (category !== undefined) updateData.category = category;
        if (date !== undefined) updateData.date = date;
        if (dueDate !== undefined) updateData.due_date = dueDate || null;
        if (contractId !== undefined) updateData.contract_id = contractId;

        const updated = await Transaction.findByIdAndUpdate(id, updateData, {
            new: true,
            runValidators: true
        });

        if (!updated) {
            return res.status(404).json({ message: 'Transação não encontrada' });
        }

        if (status) {
            const user = (req as any).user;
            await logSystemAction(
                'Financeiro',
                `${user?.full_name || 'Usuário'} atualizou o status da conta <strong>${updated.description}</strong> para <strong>${status.toUpperCase()}</strong>`,
                user
            );
        }

        res.json(mapTransaction(updated));
    } catch (error: any) {
        res.status(400).json({ message: error.message });
    }
};

// Delete transaction
export const deleteTransaction = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const deleted = await Transaction.findByIdAndDelete(id);
        if (!deleted) {
            return res.status(404).json({ message: 'Transação não encontrada' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Financeiro',
            `${user?.full_name || 'Usuário'} removeu um lançamento de <strong>R$ ${deleted.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong> (${deleted.description})`,
            user
        );

        res.json({ message: 'Transação removida com sucesso' });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
