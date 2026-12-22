import mongoose from "mongoose";
import { connectDatabase } from "../src/config/db.js";
import { loadEnvironment } from "../src/config/env.js";
import AuditLog from "../src/models/AuditLog.js";
import Customer from "../src/models/Customer.js";
import Dispatch from "../src/models/Dispatch.js";
import Driver from "../src/models/Driver.js";
import GeofenceEvent from "../src/models/GeofenceEvent.js";
import Order from "../src/models/Order.js";
import OtpOutboxJob from "../src/models/OtpOutboxJob.js";
import OtpQuota from "../src/models/OtpQuota.js";
import ProofOfDelivery from "../src/models/ProofOfDelivery.js";
import Shipment from "../src/models/Shipment.js";
import ShipmentException from "../src/models/ShipmentException.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";
import VehicleTelemetry from "../src/models/VehicleTelemetry.js";

loadEnvironment();

async function migrate() {
  await connectDatabase(process.env.MONGODB_URI);
  await Promise.all([
    User.init(),
    Customer.init(),
    Order.init(),
    Vehicle.init(),
    VehicleTelemetry.init(),
    Driver.init(),
    Dispatch.init(),
    Shipment.init(),
    GeofenceEvent.init(),
    ShipmentException.init(),
    ProofOfDelivery.init(),
    OtpQuota.init(),
    OtpOutboxJob.init(),
    AuditLog.init()
  ]);

  const deliveredWithoutTimestamp = await Shipment.find({
    status: "delivered",
    deliveredAt: null
  });

  let backfilled = 0;
  for (const shipment of deliveredWithoutTimestamp) {
    const deliveredMilestone = [...(shipment.milestones || [])]
      .reverse()
      .find((entry) => entry.status === "delivered");
    shipment.deliveredAt = deliveredMilestone?.occurredAt || shipment.updatedAt || new Date();
    await shipment.save();
    backfilled += 1;
  }

  console.log(`Indexes verified. Backfilled deliveredAt on ${backfilled} shipment(s).`);
}

migrate()
  .catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
