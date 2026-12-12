import Contract from '../models/Contract';
import Appointment from '../models/Appointment';
import Transaction from '../models/Transaction';
import Settings from '../models/Settings';
import Profile from '../models/Profile';
import Notification from '../models/Notification';

const SYNC_COOLDOWN_MS = 10 * 60 * 1000;
let lastSyncAt = 0;
let activeSyncPromise: Promise<void> | null = null;

function formatLocalDayKey(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function startOfDay(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

/**
 * Generates idempotent operational and financial notifications for staff users
 * without duplicating alerts already emitted for the same day/resource.
 */
export async function syncSystemNotifications(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - lastSyncAt < SYNC_COOLDOWN_MS) {
        return;
    }

    if (activeSyncPromise) {
        return activeSyncPromise;
    }

    activeSyncPromise = (async () => {
        try {
            const [settings, activeProfiles] = await Promise.all([
                Settings.findOne(),
                Profile.find({ role: { $in: ['admin', 'gerente', 'vendedor'] } }).select('user_id role')
            ]);

            if (activeProfiles.length === 0) return;

            const allStaffIds = activeProfiles.map(p => p.user_id);
            const financeStaffIds = activeProfiles
                .filter(p => p.role === 'admin' || p.role === 'gerente')
                .map(p => p.user_id);

            const today = new Date();
            const todayKey = formatLocalDayKey(today);
            const dayStart = startOfDay(today);
            const dayEnd = endOfDay(today);

            const delayAlertsEnabled = settings ? settings.delay_alerts !== false : true;

            const pendingAlerts: Array<{
                userIds: any[];
                dedupeKey: string;
                title: string;
                message: string;
                type: 'info' | 'success' | 'warning' | 'error';
                link: string;
            }> = [];

            if (delayAlertsEnabled) {
                const overdueReturns = await Contract.find({
                    contract_type: { $ne: 'Venda' },
                    status: 'Ativo',
                    return_date: { $lt: dayStart }
                }).select('_id contract_id client_name return_date');

                for (const c of overdueReturns) {
                    const code = c.contract_id || String(c._id).slice(-6).toUpperCase();
                    const retDateStr = c.return_date
                        ? new Date(c.return_date).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
                        : '-';
                    pendingAlerts.push({
                        userIds: allStaffIds,
                        dedupeKey: `overdue_return:${c._id}:${todayKey}`,
                        title: 'Devolução em atraso',
                        message: `Contrato ${code} (${c.client_name || 'Cliente'}) tinha devolução prevista em ${retDateStr}.`,
                        type: 'error',
                        link: `/contracts/${c._id}`
                    });
                }
            }

            const pickupsToday = await Contract.find({
                status: 'Agendado',
                pickup_date: { $gte: dayStart, $lte: dayEnd }
            }).select('_id contract_id client_name start_time');

            for (const c of pickupsToday) {
                const code = c.contract_id || String(c._id).slice(-6).toUpperCase();
                pendingAlerts.push({
                    userIds: allStaffIds,
                    dedupeKey: `pickup_today:${c._id}:${todayKey}`,
                    title: 'Retirada prevista hoje',
                    message: `${code} · ${c.client_name || 'Cliente'}${c.start_time ? ` às ${c.start_time}` : ''}.`,
                    type: 'info',
                    link: `/contracts/${c._id}`
                });
            }

            const fittingsToday = await Appointment.find({
                type: 'Prova de Traje',
                status: 'Agendado',
                date: { $gte: dayStart, $lte: dayEnd }
            }).select('_id clientName time contractId');

            for (const apt of fittingsToday) {
                pendingAlerts.push({
                    userIds: allStaffIds,
                    dedupeKey: `fitting_today:${apt._id}:${todayKey}`,
                    title: 'Prova agendada hoje',
                    message: `${apt.clientName || 'Cliente'} às ${apt.time}.`,
                    type: 'info',
                    link: apt.contractId ? `/contracts/${apt.contractId}` : '/agenda'
                });
            }

            if (delayAlertsEnabled && financeStaffIds.length > 0) {
                const duePayables = await Transaction.find({
                    type: 'expense',
                    status: 'pendente',
                    due_date: { $lte: dayEnd }
                }).select('_id description amount due_date');

                for (const tx of duePayables) {
                    const isOverdue = tx.due_date && new Date(tx.due_date) < dayStart;
                    const amountLabel = Number(tx.amount || 0).toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL'
                    });
                    pendingAlerts.push({
                        userIds: financeStaffIds,
                        dedupeKey: `due_payable:${tx._id}:${todayKey}`,
                        title: isOverdue ? 'Conta a pagar atrasada' : 'Conta vence hoje',
                        message: `${tx.description} · ${amountLabel}`,
                        type: isOverdue ? 'warning' : 'info',
                        link: '/payables'
                    });
                }
            }

            if (pendingAlerts.length === 0) {
                lastSyncAt = Date.now();
                return;
            }

            const dedupeKeys = pendingAlerts.map(a => a.dedupeKey);
            const existingDocs = await Notification.find({
                'metadata.dedupeKey': { $in: dedupeKeys }
            }).select('user metadata.dedupeKey');

            const existingSet = new Set(
                existingDocs.map(d => `${String(d.user)}::${d.metadata?.dedupeKey}`)
            );

            const docsToInsert: any[] = [];
            for (const alert of pendingAlerts) {
                for (const uid of alert.userIds) {
                    const key = `${String(uid)}::${alert.dedupeKey}`;
                    if (existingSet.has(key)) continue;
                    existingSet.add(key);
                    docsToInsert.push({
                        user: uid,
                        title: alert.title,
                        message: alert.message,
                        type: alert.type,
                        link: alert.link,
                        read: false,
                        metadata: { dedupeKey: alert.dedupeKey, autoGenerated: true }
                    });
                }
            }

            if (docsToInsert.length > 0) {
                await Notification.insertMany(docsToInsert);
            }

            lastSyncAt = Date.now();
        } catch (error) {
            console.error('[syncSystemNotifications] Error:', error);
        } finally {
            activeSyncPromise = null;
        }
    })();

    return activeSyncPromise;
}
