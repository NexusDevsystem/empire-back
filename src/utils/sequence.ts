import Counter from '../models/Counter';

/**
 * Atomically increments and returns the next sequence number for a named counter.
 * When initialized for the first time, starts at least above `minFloor`.
 */
export async function getNextSequence(key: string, minFloor = 0): Promise<number> {
    const existing = await Counter.findById(key);
    if (!existing && minFloor > 0) {
        try {
            await Counter.create({ _id: key, seq: minFloor });
        } catch {
            // Concurrent initialization race is safe to ignore
        }
    }

    const updated = await Counter.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
    );

    if (updated && updated.seq <= minFloor) {
        const bumped = await Counter.findOneAndUpdate(
            { _id: key },
            { $set: { seq: minFloor + 1 } },
            { new: true }
        );
        return bumped?.seq ?? minFloor + 1;
    }

    return updated?.seq ?? minFloor + 1;
}
