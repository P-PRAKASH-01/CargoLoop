import Customer from "../models/Customer.js";
import Order from "../models/Order.js";
import Shipment from "../models/Shipment.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import { escapeRegex, parseId, parsePagination } from "../utils/validation.js";
import { customerSlaTiers, customerStatuses, parseCustomerInput } from "../validation/customers.js";

export async function listCustomers(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.status !== undefined) {
    if (typeof req.query.status !== "string" || !customerStatuses.has(req.query.status)) {
      throw httpError(400, "INVALID_FILTER", "Invalid customer status filter");
    }
    filter.status = req.query.status;
  }
  if (req.query.slaTier !== undefined) {
    if (typeof req.query.slaTier !== "string" || !customerSlaTiers.has(req.query.slaTier)) {
      throw httpError(400, "INVALID_FILTER", "Invalid SLA tier filter");
    }
    filter.slaTier = req.query.slaTier;
  }
  if (req.query.q !== undefined) {
    if (typeof req.query.q !== "string") {
      throw httpError(400, "INVALID_FILTER", "Search query must be a string");
    }
    const q = req.query.q.trim();
    if (q) {
      if (/^CUST-/i.test(q)) {
        filter.customerCode = new RegExp(`^${escapeRegex(q.toUpperCase())}`);
      } else {
        const regex = new RegExp(escapeRegex(q), "i");
        filter.$or = [{ companyName: regex }, { contactName: regex }, { email: regex }];
      }
    }
  }

  const [customers, total] = await Promise.all([
    Customer.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Customer.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { customers, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function getCustomer(req, res) {
  const id = parseId(req.params.id, "Customer");
  const customer = await Customer.findById(id).populate("createdBy", "name email").lean();
  if (!customer) {
    throw httpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }
  const [recentOrders, recentShipments] = await Promise.all([
    Order.find({ customer: id }).sort({ createdAt: -1 }).limit(10).lean(),
    Shipment.find({ customer: id }).sort({ createdAt: -1 }).limit(10).lean()
  ]);

  res.json({ success: true, data: { customer, recentOrders, recentShipments } });
}

export async function createCustomer(req, res) {
  const input = parseCustomerInput(req.body);
  const customer = await Customer.create({ ...input, createdBy: req.user._id });
  await recordAudit(req, {
    action: "customer.created",
    entityType: "customer",
    entityId: customer._id,
    summary: `Registered customer ${customer.companyName} (${customer.customerCode})`
  });
  res.status(201).json({ success: true, data: { customer } });
}

export async function updateCustomer(req, res) {
  const id = parseId(req.params.id, "Customer");
  const customer = await Customer.findById(id);
  if (!customer) {
    throw httpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }
  const input = parseCustomerInput(req.body, { partial: true });
  Object.assign(customer, input);
  await customer.save();
  await recordAudit(req, {
    action: "customer.updated",
    entityType: "customer",
    entityId: customer._id,
    summary: `Updated customer ${customer.companyName} (${Object.keys(input).join(", ")})`
  });
  res.json({ success: true, data: { customer } });
}
