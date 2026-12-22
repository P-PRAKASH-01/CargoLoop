import mongoose from "mongoose";

const driverSchema = new mongoose.Schema(
  {
    employeeCode: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    licenseNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 40 },
    status: {
      type: String,
      enum: ["available", "on_duty", "off_duty", "inactive"],
      default: "available",
      required: true,
      index: true
    },
    assignedVehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null }
  },
  { timestamps: true, optimisticConcurrency: true }
);

const Driver = mongoose.model("Driver", driverSchema);

export default Driver;
