import mongoose from "mongoose";
import { connectDatabase } from "../src/config/db.js";
import { loadEnvironment } from "../src/config/env.js";
import AuditLog from "../src/models/AuditLog.js";
import Customer from "../src/models/Customer.js";
import Dispatch from "../src/models/Dispatch.js";
import Driver from "../src/models/Driver.js";
import Order from "../src/models/Order.js";
import ProofOfDelivery from "../src/models/ProofOfDelivery.js";
import Shipment from "../src/models/Shipment.js";
import ShipmentException from "../src/models/ShipmentException.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";

loadEnvironment();

async function seedDemo() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
    throw new Error("Refusing to seed demo data in production without --force");
  }

  await connectDatabase(process.env.MONGODB_URI);

  let actor = await User.findOne({ role: "admin" });
  if (!actor) {
    actor = await User.findOne({ email: "demo-admin@cargoloop.local" })
      || await User.createWithPassword({
        name: "Demo Control Admin",
        email: "demo-admin@cargoloop.local",
        password: "demo-admin-password-123",
        role: "admin"
      });
  }

  let agent = await User.findOne({ role: "agent" });
  if (!agent) {
    agent = await User.createWithPassword({
      name: "Demo Ops Agent",
      email: "demo-agent@cargoloop.local",
      password: "demo-agent-password-123",
      role: "agent"
    });
  }

  const customerSpecs = [
    {
      customerCode: "CUST-DEMO01",
      companyName: "Apex Industrial Supply",
      contactName: "Maya Lin",
      email: "logistics@apex-demo.invalid",
      phone: "+1-555-0101",
      slaTier: "enterprise",
      address: { city: "Chicago", country: "USA" }
    },
    {
      customerCode: "CUST-DEMO02",
      companyName: "Northstar Cold Chain",
      contactName: "Daniel Brooks",
      email: "ops@northstar-demo.invalid",
      phone: "+1-555-0102",
      slaTier: "gold",
      address: { city: "Dallas", country: "USA" }
    }
  ];

  const customers = [];
  for (const spec of customerSpecs) {
    let customer = await Customer.findOne({ customerCode: spec.customerCode });
    if (!customer) {
      customer = await Customer.create({ ...spec, createdBy: actor._id });
    }
    customers.push(customer);
  }

  const vehicleSpecs = [
    { unitCode: "TRK-DEMO01", licensePlate: "CL-901-TX", type: "box_truck", capacityKg: 6500, homeHub: "Chicago Hub", status: "on_route" },
    { unitCode: "VAN-DEMO02", licensePlate: "CL-902-IL", type: "van", capacityKg: 1800, homeHub: "Dallas Hub", status: "available" },
    { unitCode: "REF-DEMO03", licensePlate: "CL-903-TX", type: "reefer", capacityKg: 12000, homeHub: "Chicago Hub", status: "maintenance" }
  ];
  const vehicles = [];
  for (const spec of vehicleSpecs) {
    let vehicle = await Vehicle.findOne({ unitCode: spec.unitCode });
    if (!vehicle) vehicle = await Vehicle.create(spec);
    vehicles.push(vehicle);
  }

  const driverSpecs = [
    { employeeCode: "DRV-DEMO01", fullName: "Jordan Vance", phone: "+1-555-0201", licenseNumber: "CDL-88210", status: "on_duty", assignedVehicle: vehicles[0]._id },
    { employeeCode: "DRV-DEMO02", fullName: "Priya Nair", phone: "+1-555-0202", licenseNumber: "CDL-88211", status: "available", assignedVehicle: vehicles[1]._id }
  ];
  const drivers = [];
  for (const spec of driverSpecs) {
    let driver = await Driver.findOne({ employeeCode: spec.employeeCode });
    if (!driver) driver = await Driver.create(spec);
    drivers.push(driver);
  }

  const orderSpecs = [
    {
      orderNumber: "ORD-DEMO0001",
      customer: customers[0]._id,
      origin: "Chicago Hub",
      destination: "Detroit Distribution",
      priority: "high",
      status: "in_fulfillment",
      requestedDeliveryDate: new Date(Date.now() + 2 * 86400000),
      items: [{ sku: "AX-400", description: "Precision Valves", quantity: 12, weightKg: 42 }],
      createdBy: actor._id
    },
    {
      orderNumber: "ORD-DEMO0002",
      customer: customers[1]._id,
      origin: "Dallas Cold Storage",
      destination: "Austin Medical",
      priority: "urgent",
      status: "completed",
      requestedDeliveryDate: new Date(Date.now() - 86400000),
      items: [{ sku: "NC-110", description: "Temperature-Controlled Kits", quantity: 8, weightKg: 15 }],
      createdBy: actor._id
    }
  ];
  const orders = [];
  for (const spec of orderSpecs) {
    let order = await Order.findOne({ orderNumber: spec.orderNumber });
    if (!order) order = await Order.create(spec);
    orders.push(order);
  }

  const now = Date.now();
  const shipmentSpecs = [
    {
      trackingNumber: "CL-DEMO000001",
      customer: customers[0]._id,
      order: orders[0]._id,
      origin: "Chicago Hub",
      destination: "Detroit Distribution",
      senderName: "Apex Industrial Supply",
      recipientName: "Detroit Plant 4",
      status: "in_transit",
      serviceLevel: "express",
      weightKg: 504,
      expectedDelivery: new Date(now + 86400000),
      createdBy: actor._id,
      milestones: [
        { status: "created", description: "Order shipment registered", occurredAt: new Date(now - 6 * 3600000), recordedBy: actor._id },
        { status: "picked_up", description: "Loaded onto TRK-DEMO01", location: "Chicago Hub", occurredAt: new Date(now - 4 * 3600000), recordedBy: agent._id },
        { status: "in_transit", description: "Departed I-94 corridor", location: "Gary, IN", occurredAt: new Date(now - 2 * 3600000), recordedBy: agent._id }
      ]
    },
    {
      trackingNumber: "CL-DEMO000002",
      customer: customers[1]._id,
      order: orders[1]._id,
      origin: "Dallas Cold Storage",
      destination: "Austin Medical",
      senderName: "Northstar Cold Chain",
      recipientName: "Austin Receiving Dock",
      status: "delivered",
      serviceLevel: "priority",
      weightKg: 120,
      expectedDelivery: new Date(now - 2 * 3600000),
      deliveredAt: new Date(now - 3 * 3600000),
      createdBy: actor._id,
      milestones: [
        { status: "created", description: "Shipment registered", occurredAt: new Date(now - 12 * 3600000), recordedBy: actor._id },
        { status: "delivered", description: "Delivered intact at dock", location: "Austin Medical", occurredAt: new Date(now - 3 * 3600000), recordedBy: agent._id }
      ]
    },
    {
      trackingNumber: "CL-DEMO000003",
      customer: customers[0]._id,
      origin: "Chicago Hub",
      destination: "Milwaukee Depot",
      senderName: "Apex Industrial Supply",
      recipientName: "Milwaukee Warehouse",
      status: "delayed",
      serviceLevel: "standard",
      weightKg: 310,
      expectedDelivery: new Date(now - 4 * 3600000),
      createdBy: actor._id,
      milestones: [
        { status: "created", description: "Shipment registered", occurredAt: new Date(now - 24 * 3600000), recordedBy: actor._id },
        { status: "picked_up", description: "Picked up from shipper", occurredAt: new Date(now - 18 * 3600000), recordedBy: agent._id },
        { status: "delayed", description: "Weather hold at regional cross-dock", location: "Kenosha, WI", occurredAt: new Date(now - 5 * 3600000), recordedBy: agent._id }
      ]
    }
  ];

  const shipments = [];
  for (const spec of shipmentSpecs) {
    let shipment = await Shipment.findOne({ trackingNumber: spec.trackingNumber });
    if (!shipment) shipment = await Shipment.create(spec);
    shipments.push(shipment);
  }

  let dispatch = await Dispatch.findOne({ dispatchCode: "DSP-DEMO0001" });
  if (!dispatch) {
    dispatch = await Dispatch.create({
      dispatchCode: "DSP-DEMO0001",
      vehicle: vehicles[0]._id,
      driver: drivers[0]._id,
      shipments: [shipments[0]._id],
      routeLabel: "Midwest Corridor Run A",
      plannedDeparture: new Date(now - 4 * 3600000),
      actualDeparture: new Date(now - 4 * 3600000),
      status: "in_progress",
      createdBy: actor._id
    });
    await Shipment.updateOne({ _id: shipments[0]._id }, { $set: { dispatch: dispatch._id } });
  }

  const existingPod = await ProofOfDelivery.findOne({ shipment: shipments[1]._id });
  if (!existingPod) {
    await ProofOfDelivery.create({
      shipment: shipments[1]._id,
      deliveredAt: new Date(now - 3 * 3600000),
      recipientName: "Dr. Elena Ortiz",
      condition: "intact",
      deliveryLocation: "Austin Medical Dock B",
      signatureRef: "SIG-AUSTIN-4491",
      notes: "Seal verified intact on arrival.",
      recordedBy: agent._id
    });
  }

  const existingExc = await ShipmentException.findOne({ shipment: shipments[2]._id });
  if (!existingExc) {
    await ShipmentException.create({
      shipment: shipments[2]._id,
      category: "delay",
      priority: "high",
      description: "Highway closure delayed linehaul arrival past SLA window.",
      status: "investigating",
      assignedTo: agent._id,
      reportedBy: agent._id,
      assignedBy: actor._id,
      assignmentHistory: [{ assignedTo: agent._id, assignedBy: actor._id }],
      statusHistory: [{
        fromStatus: "open",
        toStatus: "investigating",
        note: "Contacted regional cross-dock for updated ETA.",
        actor: agent._id
      }]
    });
  }

  const auditCount = await AuditLog.countDocuments();
  if (auditCount === 0) {
    await AuditLog.create({
      actor: actor._id,
      actorRole: actor.role,
      action: "demo.seeded",
      entityType: "shipment",
      entityId: shipments[0]._id,
      summary: "Seeded CargoLoop Control Tower demonstration dataset"
    });
  }

  console.log("Demo dataset verified/seeded successfully.");
}

seedDemo()
  .catch((error) => {
    console.error("Demo seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
