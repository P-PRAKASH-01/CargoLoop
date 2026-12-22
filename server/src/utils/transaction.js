import mongoose from "mongoose";
import { httpError } from "./httpError.js";

function isStandaloneTransactionError(error) {
  return (
    error?.code === 20
    || error?.code === 263
    || /Transaction|replica set|mongos|CannotRunInTransaction/i.test(error?.message || "")
  );
}

export function supportsTransactions() {
  const type = mongoose.connection.client?.topology?.description?.type;
  return type === "ReplicaSetWithPrimary" || type === "ReplicaSetNoPrimary" || type === "Sharded";
}

/**
 * Executes `work(session)` inside a MongoDB ACID transaction.
 * In production, a replica set or mongos is strictly required.
 * In non-production (development/test), standalone nodes fall back to sequential execution.
 */
export async function withAcidTransaction(work, { env = process.env } = {}) {
  const isProduction = env.NODE_ENV === "production";

  if (!supportsTransactions()) {
    if (isProduction) {
      throw httpError(
        500,
        "DATABASE_TRANSACTIONS_REQUIRED",
        "MongoDB replica set is required for transactional consistency in production"
      );
    }
    return await work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (!isProduction && isStandaloneTransactionError(error)) {
      return await work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
