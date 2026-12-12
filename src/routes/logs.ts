import express from 'express';
import Log from '../models/Log';
import User from '../models/User';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.use(protect);
router.use(authorize('admin', 'gerente'));

// GET /api/logs
router.get('/', async (req, res) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 10;
        const skip = (page - 1) * limit;

        const { user, module, startDate, endDate, search } = req.query;

        const query: any = {};

        if (search && typeof search === 'string') {
            const searchRegex = { $regex: escapeRegex(search.trim()), $options: 'i' };
            query.$or = [
                { description: searchRegex },
                { user_name: searchRegex }
            ];
        }

        if (user && typeof user === 'string' && user !== 'Todos usuários') {
            query.user_name = { $regex: escapeRegex(user.trim()), $options: 'i' };
        }

        if (module && module !== 'Todos módulos') {
            query.module = module;
        }

        if (startDate || endDate) {
            const timestampQuery: any = {};
            if (startDate) {
                const start = new Date(`${String(startDate).split('T')[0]}T00:00:00.000Z`);
                if (!isNaN(start.getTime())) timestampQuery.$gte = start;
            }
            if (endDate) {
                const end = new Date(`${String(endDate).split('T')[0]}T23:59:59.999Z`);
                if (!isNaN(end.getTime())) timestampQuery.$lte = end;
            }
            if (Object.keys(timestampQuery).length > 0) {
                query.timestamp = timestampQuery;
            }
        }

        const total = await Log.countDocuments(query);
        const logs = await Log.find(query)
            .sort({ timestamp: -1 })
            .skip(skip)
            .limit(limit);

        res.json({
            data: logs,
            pagination: {
                total,
                page,
                pages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error('Error fetching logs:', error);
        res.status(500).json({ message: 'Error fetching logs' });
    }
});

// GET /api/logs/users (for filter dropdown)
router.get('/users', async (req, res) => {
    try {
        const users = await User.find({}, 'full_name').sort({ full_name: 1 });
        res.json(users);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching users for logs' });
    }
});

export default router;
