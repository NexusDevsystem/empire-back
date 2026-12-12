import { Request, Response } from 'express';
import Client from '../models/Client';
import { logSystemAction } from '../utils/logger';

function digitsOnly(value?: string): string {
    return (value || '').replace(/\D/g, '');
}

function normalizeClientPayload(body: any) {
    const payload = { ...body };
    if (typeof payload.name === 'string') payload.name = payload.name.trim();
    if (typeof payload.email === 'string') payload.email = payload.email.trim().toLowerCase();
    if (typeof payload.phone === 'string') payload.phone = payload.phone.trim();
    if (typeof payload.cpf === 'string') payload.cpf = payload.cpf.trim();
    return payload;
}

async function findDuplicateClientByCpf(cpf: string, excludeId?: string) {
    const cleanCpf = digitsOnly(cpf);
    if (cleanCpf.length < 11) return null;

    // Build flexible regex matching both masked and unmasked CPF digits
    const pattern = cleanCpf.split('').join('\\D*');
    const query: any = {
        cpf: { $regex: `^\\D*${pattern}\\D*$` }
    };
    if (excludeId) {
        query._id = { $ne: excludeId };
    }
    return Client.findOne(query).select('name cpf');
}

export const getClients = async (req: Request, res: Response) => {
    try {
        const clients = await Client.find().sort({ created_at: -1 });
        res.json(clients);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const getClient = async (req: Request, res: Response) => {
    try {
        const client = await Client.findById(req.params.id);
        if (!client) {
            return res.status(404).json({ message: 'Cliente não encontrado' });
        }
        res.json(client);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const createClient = async (req: Request, res: Response) => {
    try {
        const payload = normalizeClientPayload(req.body);
        if (payload.cpf) {
            const duplicate = await findDuplicateClientByCpf(payload.cpf);
            if (duplicate) {
                return res.status(409).json({
                    message: `Já existe um cliente cadastrado com este CPF (${duplicate.name}).`
                });
            }
        }

        const client = await Client.create(payload);
        res.status(201).json(client);

        const user = (req as any).user;
        await logSystemAction(
            'Clientes',
            `${user?.full_name || 'Usuário'} cadastrou o cliente <strong>${client.name}</strong>`,
            user
        );
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const updateClient = async (req: Request, res: Response) => {
    try {
        const payload = normalizeClientPayload(req.body);
        if (payload.cpf) {
            const duplicate = await findDuplicateClientByCpf(payload.cpf, String(req.params.id));
            if (duplicate) {
                return res.status(409).json({
                    message: `Já existe outro cliente cadastrado com este CPF (${duplicate.name}).`
                });
            }
        }

        const client = await Client.findByIdAndUpdate(
            req.params.id,
            payload,
            { new: true, runValidators: true }
        );
        if (!client) {
            return res.status(404).json({ message: 'Cliente não encontrado' });
        }
        res.json(client);

        const user = (req as any).user;
        await logSystemAction(
            'Clientes',
            `${user?.full_name || 'Usuário'} atualizou os dados do cliente <strong>${client.name}</strong>`,
            user
        );
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteClient = async (req: Request, res: Response) => {
    try {
        const client = await Client.findByIdAndDelete(req.params.id);
        if (!client) {
            return res.status(404).json({ message: 'Cliente não encontrado' });
        }
        res.json({ message: 'Cliente deletado com sucesso' });

        const user = (req as any).user;
        await logSystemAction(
            'Clientes',
            `${user?.full_name || 'Usuário'} excluiu o cliente <strong>${client.name}</strong>`,
            user
        );
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
