import Customer from "../models/Customer.js";
import Order from "../models/Order.js";
import Shipment from "../models/Shipment.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import { escapeRegex, parseId, parsePagination, requireObject } from "../utils/validation.js";
import { parseShipmentCreateInput } from "../validation/shipments.js";
import { orderPriorities, orderStatuses, parseOrderInput } from "../validation/orders.js";

export async function listOrders(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.status !== undefined) {
    if (typeof req.query.status !== "string" || !orderStatuses.has(req.query.status)) {
      throw httpError(400, "INVALID_FILTER", "Invalid order status filter");
    }
    filter.status = req.query.status;
  }
  if (req.query.priority !== undefined) {
    if (typeof req.query.priority !== "string" || !orderPriorities.has(req.query.priority)) {
      throw httpError(400, "INVALID_FILTER", "Invalid order priority filter");
    }
    filter.priority = req.query.priority;
  }
  if (req.query.customerId !== undefined) {
    filter.customer = parseId(req.query.customerId, "Customer");
  }
  if (req.query.q !== undefined) {
    if (typeof req.query.q !== "string") {
      throw httpError(400, "INVALID_FILTER", "Search query must be a string");
    }
    const q = req.query.q.trim();
    if (q) {
      if (/^ORD-/i.test(q)) {
        filter.orderNumber = new RegExp(`^${escapeRegex(q.toUpperCase())}`);
      } else {
        const regex = new RegExp(escapeRegex(q), "i");
        filter.$or = [{ origin: regex }, { destination: regex }, { orderNumber: regex }];
      }
    }
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("customer", "customerCode companyName slaTier")
      .lean(),
    Order.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function getOrder(req, res) {
  const id = parseId(req.params.id, "Order");
  const order = await Order.findById(id)
    .populate("customer", "customerCode companyName contactName email slaTier")
    .populate("createdBy", "name email")
    .lean();
  if (!order) {
    throw httpError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  const shipments = await Shipment.find({ order: id }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: { order, shipments } });
}

export async function createOrder(req, res) {
  const input = parseOrderInput(req.body);
  const customer = await Customer.findById(input.customer).select("_id companyName status");
  if (!customer) {
    throw httpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }
  if (customer.status !== "active") {
    throw httpError(409, "CUSTOMER_INACTIVE", "Cannot create an order for an inactive customer");
  }

  const order = await Order.create({ ...input, createdBy: req.user._id });
  await order.populate("customer", "customerCode companyName slaTier");
  await recordAudit(req, {
    action: "order.created",
    entityType: "order",
    entityId: order._id,
    summary: `Created order ${order.orderNumber} for ${customer.companyName}`
  });
  res.status(201).json({ success: true, data: { order } });
}

export async function updateOrder(req, res) {
  const id = parseId(req.params.id, "Order");
  const order = await Order.findById(id);
  if (!order) {
    throw httpError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  const input = parseOrderInput(req.body, { partial: true });
  Object.assign(order, input);
  await order.save();
  await order.populate("customer", "customerCode companyName slaTier");
  await recordAudit(req, {
    action: "order.updated",
    entityType: "order",
    entityId: order._id,
    summary: `Updated order ${order.orderNumber} (${Object.keys(input).join(", ")})`
  });
  res.json({ success: true, data: { order } });
}

export async function createShipmentFromOrder(req, res) {
  const id = parseId(req.params.id, "Order");
  const order = await Order.findById(id).populate("customer", "_id companyName contactName");
  if (!order) {
    throw httpError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  if (order.status === "cancelled" || order.status === "completed") {
    throw httpError(409, "INVALID_ORDER_STATUS", `Cannot create shipment for ${order.status} order`);
  }
  if (req.body !== undefined) {
    requireObject(req.body);
  }

  const mergedBody = {
    origin: order.origin,
    destination: order.destination,
    senderName: order.customer?.companyName || "CargoLoop",
    recipientName: order.customer?.contactName || "Recipient",
    ...(order.requestedDeliveryDate ? { expectedDelivery: order.requestedDeliveryDate.toISOString() } : {}),
    ...req.body
  };
  const input = parseShipmentCreateInput(mergedBody);
  const totalWeight = (order.items || []).reduce((sum, item) => sum + item.weightKg * item.quantity, 0);

  const shipment = new Shipment({
    ...input,
    customer: order.customer._id,
    order: order._id,
    weightKg: input.weightKg ?? (totalWeight > 0 ? totalWeight : null),
    createdBy: req.user._id
  });
  shipment.milestones.push({
    status: "created",
    description: `Shipment registered from order ${order.orderNumber}`,
    occurredAt: new Date(),
    recordedBy: req.user._id
  });
  shipment.activityLog.push({
    actor: req.user._id,
    action: "shipment.created",
    details: `Order ${order.orderNumber}`,
    occurredAt: new Date()
  });
  await shipment.save();

  if (order.status === "confirmed" || order.status === "draft") {
    order.status = "in_fulfillment";
    await order.save();
  }

  await recordAudit(req, {
    action: "order.shipment_created",
    entityType: "order",
    entityId: order._id,
    summary: `Generated shipment ${shipment.trackingNumber} from order ${order.orderNumber}`,
    metadata: { shipmentId: shipment._id }
  });

  res.status(201).json({ success: true, data: { shipment, order } });
}
