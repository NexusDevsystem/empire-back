import { Request, Response } from 'express';
import Item from '../models/Item';
import { logSystemAction } from '../utils/logger';
import { getNextSequence } from '../utils/sequence';

function buildSkuPrefix(type?: string): string {
    const clean = (type || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase();
    return clean.length >= 3 ? clean.slice(0, 3) : 'EMP';
}

async function generateUniqueSku(type?: string): Promise<string> {
    const prefix = buildSkuPrefix(type);
    for (let attempt = 0; attempt < 10; attempt++) {
        const seq = await getNextSequence('item_sku');
        const candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
        const exists = await Item.exists({ code: candidate });
        if (!exists) return candidate;
    }
    return `${prefix}-${Date.now().toString().slice(-6)}`;
}

// Get all items
export const getItems = async (req: Request, res: Response) => {
    try {
        const items = await Item.find().sort({ created_at: -1 });
        res.json(items);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Get single item
export const getItem = async (req: Request, res: Response) => {
    try {
        const item = await Item.findById(req.params.id);
        if (!item) {
            return res.status(404).json({ message: 'Item não encontrado' });
        }
        res.json(item);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Create item
export const createItem = async (req: Request, res: Response) => {
    try {
        const payload = { ...req.body };
        const rawCode = typeof payload.code === 'string' ? payload.code.trim().toUpperCase() : '';

        if (rawCode) {
            const duplicate = await Item.findOne({ code: rawCode }).select('name');
            if (duplicate) {
                return res.status(409).json({
                    message: `Código "${rawCode}" já está em uso pela peça "${duplicate.name}".`
                });
            }
            payload.code = rawCode;
        } else {
            payload.code = await generateUniqueSku(payload.type);
        }

        const item = await Item.create(payload);

        const user = (req as any).user;
        await logSystemAction(
            'Acervo',
            `${user?.full_name || 'Usuário'} cadastrou a peça <strong>${item.name}</strong> (Cód. ${item.code || '-'})`,
            user
        );

        res.status(201).json(item);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Update item
export const updateItem = async (req: Request, res: Response) => {
    try {
        const payload = { ...req.body };
        if (typeof payload.code === 'string') {
            const normalized = payload.code.trim().toUpperCase();
            if (normalized) {
                const duplicate = await Item.findOne({
                    _id: { $ne: String(req.params.id) },
                    code: normalized
                }).select('name');
                if (duplicate) {
                    return res.status(409).json({
                        message: `Código "${normalized}" já está em uso pela peça "${duplicate.name}".`
                    });
                }
            }
            payload.code = normalized;
        }

        const item = await Item.findByIdAndUpdate(req.params.id, payload, {
            new: true,
            runValidators: true
        });
        if (!item) {
            return res.status(404).json({ message: 'Item não encontrado' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Acervo',
            `${user?.full_name || 'Usuário'} atualizou a peça <strong>${item.name}</strong> (Status: ${item.status})`,
            user
        );

        res.json(item);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Delete item
export const deleteItem = async (req: Request, res: Response) => {
    try {
        const item = await Item.findByIdAndDelete(req.params.id);
        if (!item) {
            return res.status(404).json({ message: 'Item não encontrado' });
        }

        const user = (req as any).user;
        await logSystemAction(
            'Acervo',
            `${user?.full_name || 'Usuário'} removeu a peça <strong>${item.name}</strong>`,
            user
        );

        res.json({ message: 'Item deletado com sucesso' });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
