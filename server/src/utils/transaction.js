import mongoose from "mongoose";

function isStandaloneTransactionError(error) {
  return (
    error?.code === 20
    || error?.code === 263
    || /Transaction|replica set|mongos|CannotRunInTransaction/i.test(error?.message || "")
  );
}

function supportsTransactions() {
  const type = mongoose.connection.client?.topology?.description?.type;
  return type === "ReplicaSetWithPrimary" || type === "ReplicaSetNoPrimary" || type === "Sharded";
}

/**
 * Executes `work(session)` inside a MongoDB ACID transaction when running on a
 * replica set / mongos, and falls back to non-transactional execution on standalone nodes.
 */
export async function withOptionalTransaction(work) {
  if (!supportsTransactions()) {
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
    if (isStandaloneTransactionError(error)) {
      return await work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
