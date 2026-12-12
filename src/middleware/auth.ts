import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import Profile from '../models/Profile';

export const protect = async (req: Request, res: Response, next: NextFunction) => {
    try {
        let token;

        if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return res.status(401).json({ message: 'Não autorizado - Token não fornecido' });
        }

        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
            const userId = decoded.id || decoded._id;
            const dbUser = await User.findById(userId).select('-password');

            if (!dbUser) {
                return res.status(401).json({ message: 'Não autorizado - Usuário não encontrado' });
            }

            const profile = await Profile.findOne({ user_id: dbUser._id });

            (req as any).user = {
                id: dbUser._id.toString(),
                _id: dbUser._id,
                email: dbUser.email,
                full_name: dbUser.full_name,
                role: profile?.role || 'pending'
            };
            next();
        } catch (error) {
            return res.status(401).json({ message: 'Não autorizado - Token inválido' });
        }
    } catch (error) {
        res.status(500).json({ message: 'Erro no servidor' });
    }
};

export const authorize = (...roles: string[]) => {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            const reqUser = (req as any).user;
            if (!reqUser) {
                return res.status(401).json({ message: 'Não autorizado' });
            }

            const userId = reqUser.id || reqUser._id;
            const profile = await Profile.findOne({ user_id: userId });

            if (!profile || !roles.includes(profile.role)) {
                return res.status(403).json({
                    message: `O seu cargo (${profile?.role || 'indefinido'}) não tem permissão para realizar esta ação.`
                });
            }

            next();
        } catch (error) {
            res.status(500).json({ message: 'Erro ao verificar permissões' });
        }
    };
};
