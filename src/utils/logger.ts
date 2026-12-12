import Log from '../models/Log';

export const logSystemAction = async (
    module: string,
    description: string,
    user: { _id?: any; id?: any; full_name?: string; email?: string } | null,
    details?: any
) => {
    try {
        const userName = user?.full_name || user?.email || 'Sistema/Desconhecido';
        const userId = user?._id || user?.id || null;

        await Log.create({
            module,
            description,
            user_id: userId,
            user_name: userName,
            details
        });
    } catch (error) {
        console.error('Failed to create system log:', error);
    }
};
