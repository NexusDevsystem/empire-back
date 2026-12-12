import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import Profile from '../models/Profile';

// Register
export const register = async (req: Request, res: Response) => {
    try {
        let { email, password, full_name } = req.body;
        email = email ? email.trim().toLowerCase() : '';

        if (!email || !password || !full_name) {
            return res.status(400).json({ message: 'Preencha nome, email e senha' });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ message: 'Email já cadastrado' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = await User.create({
            email,
            password: hashedPassword,
            full_name: full_name.trim()
        });

        await Profile.create({
            user_id: user._id,
            role: 'pending'
        });

        const token = jwt.sign(
            { id: user._id, _id: user._id, email: user.email, full_name: user.full_name },
            process.env.JWT_SECRET!,
            { expiresIn: '7d' }
        );

        res.status(201).json({
            token,
            user: {
                id: user._id,
                email: user.email,
                full_name: user.full_name,
                role: 'pending'
            }
        });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};

// Login
export const login = async (req: Request, res: Response) => {
    try {
        let { email, password } = req.body;
        email = email ? email.trim().toLowerCase() : '';

        if (!email || !password) {
            return res.status(400).json({ message: 'Informe email e senha' });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ message: 'Email ou senha incorretos' });
        }

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            return res.status(401).json({ message: 'Email ou senha incorretos' });
        }

        const profile = await Profile.findOne({ user_id: user._id });

        const token = jwt.sign(
            { id: user._id, _id: user._id, email: user.email, full_name: user.full_name },
            process.env.JWT_SECRET!,
            { expiresIn: '7d' }
        );

        res.json({
            token,
            user: {
                id: user._id,
                email: user.email,
                full_name: user.full_name,
                role: profile?.role || 'pending'
            }
        });
    } catch (error: any) {
        console.error('[LOGIN ERROR]', error);
        res.status(500).json({ message: error.message });
    }
};

// Get current user
export const getMe = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?.id || (req as any).user?._id;
        const user = await User.findById(userId).select('-password');
        if (!user) {
            return res.status(401).json({ message: 'Usuário não encontrado' });
        }

        const profile = await Profile.findOne({ user_id: user._id });

        res.json({
            id: user._id,
            email: user.email,
            full_name: user.full_name,
            role: profile?.role || 'pending'
        });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
