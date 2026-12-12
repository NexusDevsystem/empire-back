import { Request, Response } from 'express';
import Settings from '../models/Settings';

export const getSettings = async (req: Request, res: Response) => {
    try {
        let settings = await Settings.findOne();
        if (!settings) {
            settings = await Settings.create({});
        }
        res.json(settings);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const updateSettings = async (req: Request, res: Response) => {
    try {
        const { _id, __v, updated_at, ...rawUpdates } = req.body || {};

        const allowedFields = [
            'store_name',
            'store_cnpj',
            'store_address',
            'store_phone',
            'store_email',
            'store_instagram',
            'monthly_goal',
            'delay_alerts'
        ];

        const updates: Record<string, any> = {};
        for (const key of allowedFields) {
            if (rawUpdates[key] !== undefined) {
                updates[key] = rawUpdates[key];
            }
        }

        const settings = await Settings.findOneAndUpdate(
            {},
            { ...updates, updated_at: new Date() },
            { new: true, upsert: true }
        );

        res.json(settings);
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
