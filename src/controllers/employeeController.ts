import { Request, Response } from 'express';
import User from '../models/User';
import Profile from '../models/Profile';

const ALLOWED_ROLES = ['pending', 'vendedor', 'gerente', 'admin'];

export const getAllEmployees = async (req: Request, res: Response) => {
    try {
        const profiles = await Profile.find();

        const employees = await Promise.all(
            profiles.map(async profile => {
                const user = await User.findById(profile.user_id).select('-password');
                if (!user) return null;

                return {
                    id: user._id,
                    profileId: profile._id,
                    name: user.full_name,
                    email: user.email,
                    role: profile.role,
                    avatar_url: profile.avatar_url,
                    created_at: user.created_at
                };
            })
        );

        res.json(employees.filter(e => e !== null));
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const updateEmployeeRole = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { role } = req.body;

        if (!role || !ALLOWED_ROLES.includes(role)) {
            return res.status(400).json({ message: 'Permissão inválida' });
        }

        const profile = await Profile.findOne({ user_id: id });
        if (!profile) {
            return res.status(404).json({ message: 'Funcionário não encontrado' });
        }

        profile.role = role;
        await profile.save();

        res.json({ message: 'Permissão atualizada com sucesso', role: profile.role });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteEmployee = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        if ((req as any).user.id === id) {
            return res.status(400).json({ message: 'Você não pode excluir sua própria conta' });
        }

        const [deletedProfile, deletedUser] = await Promise.all([
            Profile.findOneAndDelete({ user_id: id }),
            User.findByIdAndDelete(id)
        ]);

        if (!deletedProfile && !deletedUser) {
            return res.status(404).json({ message: 'Funcionário não encontrado' });
        }

        res.json({ message: 'Funcionário removido com sucesso' });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
