import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

const customerSchema = new mongoose.Schema(
  {
    customerCode: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true
    },
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    contactName: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    address: {
      street: { type: String, trim: true, maxlength: 120, default: "" },
      city: { type: String, trim: true, maxlength: 80, default: "" },
      state: { type: String, trim: true, maxlength: 80, default: "" },
      postalCode: { type: String, trim: true, maxlength: 20, default: "" },
      country: { type: String, trim: true, maxlength: 80, default: "" }
    },
    slaTier: {
      type: String,
      enum: ["standard", "silver", "gold", "enterprise"],
      default: "standard",
      required: true
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
      required: true
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true, optimisticConcurrency: true }
);

customerSchema.pre("validate", function generateCustomerCode() {
  if (!this.customerCode) {
    this.customerCode = `CUST-${randomBytes(3).toString("hex").toUpperCase()}`;
  }
});

customerSchema.index({ status: 1, slaTier: 1 });
customerSchema.index(
  { companyName: "text", contactName: "text", email: "text" },
  { name: "customer_text_search" }
);

const Customer = mongoose.model("Customer", customerSchema);

export default Customer;
