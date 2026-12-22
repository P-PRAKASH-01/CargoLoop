import mongoose from "mongoose";

const geoPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator(coords) {
          return (
            Array.isArray(coords)
            && coords.length === 2
            && Number.isFinite(coords[0])
            && Number.isFinite(coords[1])
            && coords[0] >= -180
            && coords[0] <= 180
            && coords[1] >= -90
            && coords[1] <= 90
          );
        },
        message: "coordinates must be [longitude, latitude]"
      }
    }
  },
  { _id: false }
);

const vehicleSchema = new mongoose.Schema(
  {
    unitCode: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
    licensePlate: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 20 },
    type: {
      type: String,
      enum: ["van", "box_truck", "semi_trailer", "reefer"],
      required: true
    },
    capacityKg: { type: Number, required: true, min: 1, max: 100000 },
    status: {
      type: String,
      enum: ["available", "on_route", "maintenance", "retired"],
      default: "available",
      required: true,
      index: true
    },
    homeHub: { type: String, required: true, trim: true, maxlength: 100 },
    gpsDeviceId: { type: String, unique: true, sparse: true, trim: true, maxlength: 64 },
    lastLocation: { type: geoPointSchema },
    lastSpeedKmh: { type: Number, min: 0 },
    lastHeading: { type: Number, min: 0, max: 360 },
    ignition: { type: Boolean },
    lastTelemetryAt: { type: Date }
  },
  { timestamps: true, optimisticConcurrency: true }
);

vehicleSchema.index({ status: 1, type: 1 });
vehicleSchema.index({ lastLocation: "2dsphere" }, { sparse: true });

const Vehicle = mongoose.model("Vehicle", vehicleSchema);

export default Vehicle;
