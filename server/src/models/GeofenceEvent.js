import mongoose from "mongoose";

const geofenceEventSchema = new mongoose.Schema(
  {
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
    dispatch: { type: mongoose.Schema.Types.ObjectId, ref: "Dispatch", required: true, index: true },
    shipment: { type: mongoose.Schema.Types.ObjectId, ref: "Shipment", required: true },
    eventType: { type: String, enum: ["entered"], required: true, default: "entered" },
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
    distanceMeters: { type: Number, min: 0, required: true },
    occurredAt: { type: Date, required: true, default: Date.now }
  },
  { timestamps: false }
);

geofenceEventSchema.index({ shipment: 1, eventType: 1 }, { unique: true });
geofenceEventSchema.index({ occurredAt: -1 });

const GeofenceEvent = mongoose.model("GeofenceEvent", geofenceEventSchema);

export default GeofenceEvent;
