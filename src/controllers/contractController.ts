import { Request, Response } from 'express';
import Contract from '../models/Contract';
import Item from '../models/Item';
import Client from '../models/Client';
import Transaction from '../models/Transaction';
import Appointment from '../models/Appointment';
import { logSystemAction } from '../utils/logger';
import { getNextSequence } from '../utils/sequence';

const mapToFrontend = (c: any) => ({
    id: c._id,
    customId: c.contract_id,
    contractType: c.contract_type || 'Aluguel',
    clientId: c.client_id,
    clientName: c.client_name,
    items: c.items || [],
    saleItems: c.sale_items || [],
    startDate: c.pickup_date || c.event_date,
    startTime: c.start_time || '09:00',
    endDate: c.return_date || c.event_date,
    endTime: c.end_time || '18:00',
    totalValue: c.total_value,
    discountAmount: c.discount_amount || 0,
    status: c.status,
    statusColor: c.status_color,
    eventType: c.event_type,
    terms: c.terms_text,
    debutanteDetails: c.debutante_details,
    packageDetails: c.package_details,
    packageId: c.package_id,
    packageName: c.package_name,
    lesseeSignature: c.lessee_signature,
    attendantSignature: c.attendant_signature,
    isPhysicallySigned: c.is_physically_signed,
    paidAmount: c.paid_amount,
    paymentMethod: c.payment_method,
    balance: c.balance,
    number: c.number,
    eventLocation: c.event_location,
    contact: c.contact,
    guestRole: c.guest_role,
    isFirstRental: c.is_first_rental,
    eventDate: c.event_date,
    fittingDate: c.fitting_date,
    fittingTime: c.fitting_time,
    measurements: c.measurements,
    observations: c.observations,
    created_at: c.created_at
});

const FULFILLED_STATUSES = ['Agendado', 'Ativo', 'Confirmado', 'Retirado', 'Alugado', 'Em Prova'];
const RELEASED_STATUSES = ['Cancelado', 'Finalizado', 'Devolvido'];
const OPERATIONAL_STATUSES = ['Devolução', 'Na Lavanderia', 'No Atelier', 'Quarentena'];
const SANITATION_BUFFER_DAYS = 2;

const STATUS_COLOR_MAP: Record<string, string> = {
    Rascunho: 'gray',
    Agendado: 'blue',
    Ativo: 'primary',
    Confirmado: 'blue',
    Retirado: 'primary',
    Alugado: 'primary',
    'Em Prova': 'amber',
    Finalizado: 'green',
    Devolvido: 'green',
    Cancelado: 'red',
    'Aguardando Assinatura': 'amber'
};

function toDayStart(d: any): Date | null {
    if (!d) return null;
    const parsed = new Date(d);
    if (isNaN(parsed.getTime())) return null;
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

function addDaysUTC(d: Date, days: number): Date {
    const next = new Date(d.getTime());
    next.setUTCDate(next.getUTCDate() + days);
    return next;
}

async function releaseUnheldItems(itemIds: any[], excludeContractId?: any) {
    for (const rawId of itemIds) {
        const itemDoc = await Item.findById(rawId);
        if (!itemDoc || OPERATIONAL_STATUSES.includes(itemDoc.status)) continue;

        const stillRentedElsewhere = await Contract.exists({
            ...(excludeContractId ? { _id: { $ne: excludeContractId } } : {}),
            status: { $in: FULFILLED_STATUSES },
            $or: [{ items: rawId }, { sale_items: rawId }]
        });

        if (!stillRentedElsewhere) {
            await Item.findByIdAndUpdate(rawId, {
                status: 'Disponível',
                status_color: 'primary'
            });
        }
    }
}

async function checkItemAvailabilityConflicts(
    itemIds: any[],
    contractType: string,
    pickupDate: any,
    returnDate: any,
    excludeContractId?: any
): Promise<string | null> {
    if (itemIds.length === 0) return null;
    const reqStart = toDayStart(pickupDate);
    const reqEnd = toDayStart(returnDate || pickupDate);
    if (!reqStart || !reqEnd) return null;

    const reqEndEffective =
        contractType === 'Venda' ? new Date(Date.UTC(2100, 0, 1)) : addDaysUTC(reqEnd, SANITATION_BUFFER_DAYS);

    const uniqueIds = Array.from(new Set(itemIds.map(id => String(id))));
    const itemDocs = await Item.find({ _id: { $in: uniqueIds } });
    const itemMap = new Map(itemDocs.map(i => [String(i._id), i]));

    const potentiallyConflictingContracts = await Contract.find({
        ...(excludeContractId ? { _id: { $ne: excludeContractId } } : {}),
        status: { $in: FULFILLED_STATUSES },
        $or: [{ items: { $in: uniqueIds } }, { sale_items: { $in: uniqueIds } }]
    });

    for (const idStr of uniqueIds) {
        const itemDoc = itemMap.get(idStr);
        if (!itemDoc) continue;

        const requestedCount = itemIds.filter(id => String(id) === idStr).length;
        const totalQty = itemDoc.total_quantity ?? 1;
        if (itemDoc.status === 'Vendido' || totalQty <= 0) {
            return `A peça "${itemDoc.name}" está vendida ou sem unidades disponíveis.`;
        }

        const blockedUnits = OPERATIONAL_STATUSES.includes(itemDoc.status) ? 1 : 0;
        let overlappingUnits = 0;

        for (const other of potentiallyConflictingContracts) {
            const occ = [...(other.items || []), ...(other.sale_items || [])].filter(
                x => String(x) === idStr
            ).length;
            if (occ === 0) continue;

            const cStart = toDayStart(other.pickup_date || other.event_date);
            const cEnd = toDayStart(other.return_date || other.event_date);
            if (!cStart || !cEnd) continue;

            const cEndEffective =
                other.contract_type === 'Venda'
                    ? new Date(Date.UTC(2100, 0, 1))
                    : addDaysUTC(cEnd, SANITATION_BUFFER_DAYS);

            const overlaps = !(reqEndEffective < cStart || reqStart > cEndEffective);
            if (overlaps) overlappingUnits += occ;
        }

        if (overlappingUnits + blockedUnits + requestedCount > totalQty) {
            return `Conflito de agenda: "${itemDoc.name}" não possui unidades livres para o período selecionado (considerando higienização de 2 dias).`;
        }
    }

    return null;
}

const syncItemStatuses = async (
    contract: any,
    options?: { previousStatus?: string; previousItemIds?: any[] }
) => {
    try {
        const itemIds = [...(contract.items || []), ...(contract.sale_items || [])];

        // Release any items removed from the contract during an update
        if (options?.previousItemIds && options.previousItemIds.length > 0) {
            const currentSet = new Set(itemIds.map(id => String(id)));
            const removedIds = options.previousItemIds.filter(id => !currentSet.has(String(id)));
            if (removedIds.length > 0) {
                await releaseUnheldItems(removedIds, contract._id);
            }
        }

        if (itemIds.length === 0) return;

        if (FULFILLED_STATUSES.includes(contract.status)) {
            const targetStatus = contract.contract_type === 'Venda' ? 'Vendido' : 'Alugado';
            await Item.updateMany(
                {
                    _id: { $in: itemIds },
                    status: { $nin: OPERATIONAL_STATUSES }
                },
                {
                    $set: {
                        status: targetStatus,
                        status_color: 'red'
                    }
                }
            );
        } else if (RELEASED_STATUSES.includes(contract.status)) {
            const isDefinitiveSale =
                contract.contract_type === 'Venda' && contract.status === 'Finalizado';
            const justEnteredReturn =
                contract.contract_type !== 'Venda' &&
                (contract.status === 'Finalizado' || contract.status === 'Devolvido') &&
                options?.previousStatus !== contract.status;

            for (const rawId of itemIds) {
                const itemDoc = await Item.findById(rawId);
                if (!itemDoc) continue;
                if (OPERATIONAL_STATUSES.includes(itemDoc.status)) continue;

                if (isDefinitiveSale) {
                    await Item.findByIdAndUpdate(rawId, { status: 'Vendido', status_color: 'red' });
                    continue;
                }

                const stillRentedElsewhere = await Contract.exists({
                    _id: { $ne: contract._id },
                    status: { $in: FULFILLED_STATUSES },
                    $or: [{ items: rawId }, { sale_items: rawId }]
                });

                if (!stillRentedElsewhere) {
                    if (justEnteredReturn && itemDoc.status === 'Alugado') {
                        // Returned rentals enter triage automatically instead of skipping cleaning
                        await Item.findByIdAndUpdate(rawId, {
                            status: 'Devolução',
                            status_color: 'orange'
                        });
                    } else if (contract.status === 'Cancelado') {
                        await Item.findByIdAndUpdate(rawId, {
                            status: 'Disponível',
                            status_color: 'primary'
                        });
                    }
                }
            }
        }
    } catch (error) {
        console.error('[syncItemStatuses] Error syncing items:', error);
    }
};

async function recordContractPaymentTransaction(
    contract: any,
    amountDelta: number,
    isInitial: boolean
) {
    if (!amountDelta || amountDelta <= 0.009) return;
    try {
        const rounded = Math.round(amountDelta * 100) / 100;
        const label = isInitial ? 'Entrada / Sinal' : 'Recebimento de Saldo';
        const code = contract.contract_id || String(contract._id).slice(-6).toUpperCase();
        await Transaction.create({
            type: 'income',
            amount: rounded,
            description: `${label} · Contrato ${code} (${contract.client_name || 'Cliente'})${
                contract.payment_method ? ` [${contract.payment_method}]` : ''
            }`,
            category: contract.contract_type === 'Venda' ? 'Venda de Traje' : 'Locação de Traje',
            date: new Date(),
            status: 'pago',
            contract_id: code
        });
    } catch (err) {
        console.error('[recordContractPaymentTransaction] Error:', err);
    }
}

async function syncFittingAppointment(contract: any) {
    if (!contract.fitting_date || contract.status === 'Cancelado') return;
    try {
        const existing = await Appointment.findOne({
            contractId: contract._id,
            type: 'Prova de Traje'
        });

        if (existing) {
            existing.date = contract.fitting_date;
            if (contract.fitting_time) existing.time = contract.fitting_time;
            if (contract.client_name) existing.clientName = contract.client_name;
            await existing.save();
            return;
        }

        await Appointment.create({
            contractId: contract._id,
            clientId: contract.client_id || undefined,
            clientName: contract.client_name || undefined,
            date: contract.fitting_date,
            time: contract.fitting_time || '14:00',
            type: 'Prova de Traje',
            notes: `Prova vinculada ao contrato ${contract.contract_id}`,
            status: 'Agendado'
        });
    } catch (err) {
        console.error('[syncFittingAppointment] Error:', err);
    }
}

export const getAllContracts = async (req: Request, res: Response) => {
    try {
        const contracts = await Contract.find().sort({ created_at: -1 });
        res.json(contracts.map(mapToFrontend));
    } catch (error: any) {
        console.error('[getAllContracts] Error:', error);
        res.status(500).json({ message: error.message });
    }
};

export const createContract = async (req: Request, res: Response) => {
    try {
        const lastContract = await Contract.findOne().sort({ number: -1 }).select('number');
        const nextNumber = await getNextSequence('contract', lastContract?.number || 0);

        const contractType = req.body.contractType || 'Aluguel';
        const status = req.body.status || 'Agendado';
        const pickupDate = req.body.startDate || req.body.eventDate || undefined;
        const returnDate = req.body.endDate || req.body.eventDate || undefined;
        const allItems = [...(req.body.items || []), ...(req.body.saleItems || [])];

        if (FULFILLED_STATUSES.includes(status) && allItems.length > 0) {
            const conflictMsg = await checkItemAvailabilityConflicts(
                allItems,
                contractType,
                pickupDate,
                returnDate
            );
            if (conflictMsg) {
                return res.status(409).json({ message: conflictMsg });
            }
        }

        let clientName = req.body.clientName;
        let contact = req.body.contact;
        if (req.body.clientId && (!clientName || !contact)) {
            const clientDoc = await Client.findById(req.body.clientId).select('name phone');
            if (clientDoc) {
                if (!clientName) clientName = clientDoc.name;
                if (!contact && clientDoc.phone) contact = clientDoc.phone;
            }
        }

        const totalValue = Number(req.body.totalValue ?? 0);
        const discountAmount = Number(req.body.discountAmount ?? 0);
        const rawPaid = Number(req.body.paidAmount ?? 0);
        const paidAmount =
            contractType === 'Venda' && rawPaid === 0 && totalValue > 0 ? totalValue : rawPaid;
        const computedBalance = Math.max(0, Math.round((totalValue - paidAmount) * 100) / 100);

        const dbData = {
            contract_id: req.body.id || `CN-${nextNumber}`,
            contract_type: contractType,
            client_id: req.body.clientId || undefined,
            client_name: clientName,
            items: req.body.items || [],
            sale_items: req.body.saleItems || [],
            event_type: req.body.eventType,
            pickup_date: req.body.startDate || undefined,
            start_time: req.body.startTime || '09:00',
            return_date: req.body.endDate || undefined,
            end_time: req.body.endTime || '18:00',
            event_date: req.body.eventDate || req.body.startDate || undefined,
            fitting_date: req.body.fittingDate || undefined,
            fitting_time: req.body.fittingTime,
            measurements: req.body.measurements,
            observations: req.body.observations,
            total_value: totalValue,
            discount_amount: discountAmount,
            status,
            status_color: req.body.statusColor || STATUS_COLOR_MAP[status] || 'blue',
            terms_text: req.body.terms,
            debutante_details: req.body.debutanteDetails,
            package_details: req.body.packageDetails,
            package_id: req.body.packageId || undefined,
            package_name: req.body.packageName,
            paid_amount: paidAmount,
            payment_method: req.body.paymentMethod,
            balance: computedBalance,
            event_location: req.body.eventLocation,
            contact,
            guest_role: req.body.guestRole,
            is_first_rental: req.body.isFirstRental,
            is_physically_signed: req.body.isPhysicallySigned,
            number: nextNumber
        };

        const contract = new Contract(dbData);
        const saved = await contract.save();

        await syncItemStatuses(saved);
        await recordContractPaymentTransaction(saved, paidAmount, true);
        await syncFittingAppointment(saved);

        const user = (req as any).user;
        await logSystemAction(
            'Contratos',
            `${user?.full_name || 'Usuário'} criou o contrato <strong>${saved.contract_id}</strong> para o cliente <strong>${saved.client_name}</strong> no valor de <strong>R$ ${saved.total_value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>`,
            user
        );

        res.status(201).json(mapToFrontend(saved));
    } catch (error: any) {
        console.error('[createContract] Error:', error);
        res.status(400).json({ message: error.message });
    }
};

export const updateContract = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const targetId = id as string;

        const existing = targetId.match(/^[0-9a-fA-F]{24}$/)
            ? await Contract.findById(targetId)
            : await Contract.findOne({ contract_id: id });

        if (!existing) {
            return res.status(404).json({ message: 'Contrato não encontrado' });
        }

        const previousItemIds = [...(existing.items || []), ...(existing.sale_items || [])];
        const previousStatus = existing.status;
        const previousPaid = Number(existing.paid_amount || 0);

        const updates: any = {};
        if (req.body.contractType !== undefined) updates.contract_type = req.body.contractType;
        if (req.body.clientId !== undefined) updates.client_id = req.body.clientId || null;
        if (req.body.clientName !== undefined) updates.client_name = req.body.clientName;
        if (req.body.items !== undefined) updates.items = req.body.items;
        if (req.body.saleItems !== undefined) updates.sale_items = req.body.saleItems;
        if (req.body.eventType !== undefined) updates.event_type = req.body.eventType;
        if (req.body.startDate !== undefined) updates.pickup_date = req.body.startDate || null;
        if (req.body.startTime !== undefined) updates.start_time = req.body.startTime;
        if (req.body.endDate !== undefined) updates.return_date = req.body.endDate || null;
        if (req.body.endTime !== undefined) updates.end_time = req.body.endTime;
        if (req.body.totalValue !== undefined) updates.total_value = Number(req.body.totalValue);
        if (req.body.discountAmount !== undefined)
            updates.discount_amount = Number(req.body.discountAmount);
        if (req.body.status !== undefined) {
            updates.status = req.body.status;
            if (req.body.statusColor === undefined && STATUS_COLOR_MAP[req.body.status]) {
                updates.status_color = STATUS_COLOR_MAP[req.body.status];
            }
        }
        if (req.body.statusColor !== undefined) updates.status_color = req.body.statusColor;
        if (req.body.terms !== undefined) updates.terms_text = req.body.terms;
        if (req.body.debutanteDetails !== undefined)
            updates.debutante_details = req.body.debutanteDetails;
        if (req.body.packageDetails !== undefined) updates.package_details = req.body.packageDetails;
        if (req.body.packageId !== undefined) updates.package_id = req.body.packageId || null;
        if (req.body.packageName !== undefined) updates.package_name = req.body.packageName;
        if (req.body.lesseeSignature !== undefined)
            updates.lessee_signature = req.body.lesseeSignature;
        if (req.body.attendantSignature !== undefined)
            updates.attendant_signature = req.body.attendantSignature;
        if (req.body.paidAmount !== undefined) updates.paid_amount = Number(req.body.paidAmount);
        if (req.body.paymentMethod !== undefined) updates.payment_method = req.body.paymentMethod;
        if (req.body.balance !== undefined) updates.balance = Number(req.body.balance);
        if (req.body.eventLocation !== undefined) updates.event_location = req.body.eventLocation;
        if (req.body.contact !== undefined) updates.contact = req.body.contact;
        if (req.body.guestRole !== undefined) updates.guest_role = req.body.guestRole;
        if (req.body.isFirstRental !== undefined) updates.is_first_rental = req.body.isFirstRental;
        if (req.body.isPhysicallySigned !== undefined)
            updates.is_physically_signed = req.body.isPhysicallySigned;

        if (req.body.eventDate !== undefined) updates.event_date = req.body.eventDate || null;
        if (req.body.fittingDate !== undefined) updates.fitting_date = req.body.fittingDate || null;
        if (req.body.fittingTime !== undefined) updates.fitting_time = req.body.fittingTime || '';
        if (req.body.measurements !== undefined) updates.measurements = req.body.measurements || null;
        if (req.body.observations !== undefined) updates.observations = req.body.observations || '';

        // Always keep server balance canonical when financial amounts are touched
        if (updates.total_value !== undefined || updates.paid_amount !== undefined) {
            const effectiveTotal = updates.total_value ?? Number(existing.total_value || 0);
            const effectivePaid = updates.paid_amount ?? previousPaid;
            updates.balance = Math.max(0, Math.round((effectiveTotal - effectivePaid) * 100) / 100);
        }

        // Validate item date conflicts if schedule or items changed on an active rental
        const nextStatus = updates.status || existing.status;
        const scheduleOrItemsChanged =
            req.body.items !== undefined ||
            req.body.saleItems !== undefined ||
            req.body.startDate !== undefined ||
            req.body.endDate !== undefined;

        if (scheduleOrItemsChanged && FULFILLED_STATUSES.includes(nextStatus)) {
            const nextItems = [
                ...(updates.items ?? existing.items ?? []),
                ...(updates.sale_items ?? existing.sale_items ?? [])
            ];
            const conflictMsg = await checkItemAvailabilityConflicts(
                nextItems,
                updates.contract_type || existing.contract_type || 'Aluguel',
                updates.pickup_date ?? existing.pickup_date ?? existing.event_date,
                updates.return_date ?? existing.return_date ?? existing.event_date,
                existing._id
            );
            if (conflictMsg) {
                return res.status(409).json({ message: conflictMsg });
            }
        }

        const updated = await Contract.findByIdAndUpdate(existing._id, updates, { new: true });
        if (!updated) {
            return res.status(404).json({ message: 'Contrato não encontrado' });
        }

        await syncItemStatuses(updated, { previousStatus, previousItemIds });

        const newPaid = Number(updated.paid_amount || 0);
        if (newPaid > previousPaid) {
            await recordContractPaymentTransaction(updated, newPaid - previousPaid, false);
        }

        if (req.body.fittingDate !== undefined || req.body.fittingTime !== undefined) {
            await syncFittingAppointment(updated);
        }

        if (updates.status === 'Cancelado') {
            await Appointment.updateMany(
                { contractId: updated._id, status: 'Agendado' },
                { $set: { status: 'Cancelado' } }
            );
        }

        const user = (req as any).user;
        await logSystemAction(
            'Contratos',
            `${user?.full_name || 'Usuário'} atualizou o contrato <strong>${updated.contract_id}</strong> do cliente <strong>${updated.client_name}</strong> (Status: ${updated.status})`,
            user
        );

        res.json(mapToFrontend(updated));
    } catch (error: any) {
        console.error('[updateContract] Error:', error);
        res.status(400).json({ message: error.message });
    }
};

export const deleteContract = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        let deleted = null;

        const targetId = id as string;
        if (targetId.match(/^[0-9a-fA-F]{24}$/)) {
            deleted = await Contract.findByIdAndDelete(targetId);
        }

        if (!deleted) {
            deleted = await Contract.findOneAndDelete({ contract_id: id });
        }

        if (!deleted) {
            return res.status(404).json({ message: 'Contrato não encontrado' });
        }

        const itemIds = [...(deleted.items || []), ...(deleted.sale_items || [])];
        await releaseUnheldItems(itemIds);
        await Appointment.updateMany(
            { contractId: deleted._id, status: 'Agendado' },
            { $set: { status: 'Cancelado' } }
        );

        const user = (req as any).user;
        await logSystemAction(
            'Contratos',
            `${user?.full_name || 'Usuário'} removeu o contrato <strong>${deleted.contract_id}</strong> do cliente <strong>${deleted.client_name}</strong>`,
            user
        );

        res.json({ message: 'Contrato removido' });
    } catch (error: any) {
        res.status(500).json({ message: error.message });
    }
};
