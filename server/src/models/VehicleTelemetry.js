import mongoose from "mongoose";

const TELEMETRY_TTL_SECONDS = 30 * 24 * 60 * 60;

const vehicleTelemetrySchema = new mongoose.Schema(
  {
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
    gpsDeviceId: { type: String, required: true, trim: true, maxlength: 64, index: true },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true
      },
      coordinates: {
        type: [Number],
        required: true
      }
    },
    speedKmh: { type: Number, min: 0, default: 0 },
    heading: { type: Number, min: 0, max: 360 },
    ignition: { type: Boolean },
    accuracyMeters: { type: Number, min: 0 },
    isStale: { type: Boolean, default: false },
    recordedAt: { type: Date, required: true, default: Date.now }
  },
  { timestamps: false }
);

vehicleTelemetrySchema.index({ vehicle: 1, recordedAt: 1 }, { unique: true });
vehicleTelemetrySchema.index({ location: "2dsphere" });
vehicleTelemetrySchema.index({ recordedAt: 1 }, { expireAfterSeconds: TELEMETRY_TTL_SECONDS });

const VehicleTelemetry = mongoose.model("VehicleTelemetry", vehicleTelemetrySchema);

export default VehicleTelemetry;
