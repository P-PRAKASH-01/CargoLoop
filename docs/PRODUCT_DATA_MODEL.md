# CargoLoop — Product Data Model (Upgrade Step 2 & 4)

**Date:** 2026-12-16  
**Database:** MongoDB + Mongoose (`strictQuery: true`, `optimisticConcurrency: true` on mutable operational aggregates).

---

## 1. Entity Relationship Overview

```
Customer (1) ──────< (N) Order (1) ──────< (N) Shipment (1) ──────< (N) ShipmentException
   │                                              │  │
   └────────────── (optional ref) ────────────────┘  ├── (0..1) ProofOfDelivery
                                                     │
Vehicle (1) ──< (N) Dispatch (N) >── (1) Driver      └── (0..1) Dispatch (via dispatch ref)

User (1) ──────< (N) AuditLog (polymorphic entityType + entityId)
```

---

## 2. Existing Collections (Preserved & Extended)

### 2.1 `User` (`server/src/models/User.js`)
- **No breaking changes**: Keeps `name`, `email` (unique), `passwordHash`, `role` (`"admin" | "agent"`), `sessionVersion`, `timestamps`.
- Optional future expansion: `isActive: { type: Boolean, default: true }`.

### 2.2 `Shipment` (`server/src/models/Shipment.js`)
- **Existing fields preserved**: `trackingNumber` (unique, immutable), `origin`, `destination`, `senderName`, `recipientName`, `expectedDelivery`, `status` (7-state enum), `milestones[]`, `activityLog[]`, `createdBy`, `timestamps`.
- **New optional fields (all nullable / defaulted for backward compatibility)**:
  - `customer`: `ObjectId` ref `"Customer"`, `default: null`, indexed
  - `order`: `ObjectId` ref `"Order"`, `default: null`, indexed
  - `dispatch`: `ObjectId` ref `"Dispatch"`, `default: null`, indexed
  - `serviceLevel`: `String`, enum `["standard", "express", "priority"]`, `default: "standard"`
  - `weightKg`: `Number`, `min: 0`, `default: null`
  - `deliveredAt`: `Date`, `default: null`
- **New indexes**: `{ customer: 1, createdAt: -1 }`, `{ dispatch: 1, status: 1 }`, `{ expectedDelivery: 1, status: 1 }` (for SLA-at-risk queries).

### 2.3 `ShipmentException` (`server/src/models/ShipmentException.js`)
- **Existing fields preserved**: `shipment`, `category`, `priority`, `description`, `status`, `assignedTo`, `reportedBy`, `assignedBy`, `investigationNotes[]`, `assignmentHistory[]`, `statusHistory[]`, `activityLog[]`, `resolvedAt`, `closedAt`.
- **New optional fields**:
  - `dispatch`: `ObjectId` ref `"Dispatch"`, `default: null`
  - `proofOfDelivery`: `ObjectId` ref `"ProofOfDelivery"`, `default: null` (when triggered by a damaged/partial POD)

---

## 3. New Collections

### 3.1 `Customer` (`server/src/models/Customer.js`)
- `customerCode`: `String`, required, unique, immutable (auto-generated `CUST-<6 hex>` or normalized uppercase)
- `companyName`: `String`, required, trim, maxlength 120
- `contactName`: `String`, required, trim, maxlength 80
- `email`: `String`, required, lowercase, trim, maxlength 254
- `phone`: `String`, trim, maxlength 30
- `address`: `{ street, city, state, postalCode, country }` (bounded strings)
- `slaTier`: `String`, enum `["standard", "silver", "gold", "enterprise"]`, `default: "standard"`
- `status`: `String`, enum `["active", "inactive"]`, `default: "active"`
- `createdBy`: `ObjectId` ref `"User"`, required
- `timestamps: true`, `optimisticConcurrency: true`
- **Indexes**: `{ customerCode: 1 }` (unique), `{ companyName: "text", contactName: "text", email: "text" }`, `{ status: 1, slaTier: 1 }`.

### 3.2 `Order` (`server/src/models/Order.js`)
- `orderNumber`: `String`, required, unique, immutable (auto-generated `ORD-<8 hex>`)
- `customer`: `ObjectId` ref `"Customer"`, required, indexed
- `origin`: `String`, required, trim, maxlength 100
- `destination`: `String`, required, trim, maxlength 100
- `priority`: `String`, enum `["low", "normal", "high", "urgent"]`, `default: "normal"`
- `requestedDeliveryDate`: `Date`, `default: null`
- `status`: `String`, enum `["draft", "confirmed", "in_fulfillment", "completed", "cancelled"]`, `default: "confirmed"`
- `items`: `[{ sku: String, description: String, quantity: Number, weightKg: Number }]` (max 50 items)
- `notes`: `String`, maxlength 1000
- `createdBy`: `ObjectId` ref `"User"`, required
- `timestamps: true`, `optimisticConcurrency: true`
- **Indexes**: `{ orderNumber: 1 }` (unique), `{ customer: 1, createdAt: -1 }`, `{ status: 1, priority: 1, createdAt: -1 }`.

### 3.3 `Vehicle` (`server/src/models/Vehicle.js`)
- `unitCode`: `String`, required, unique, uppercase, trim (e.g. `TRK-104`)
- `licensePlate`: `String`, required, unique, uppercase, trim, maxlength 20
- `type`: `String`, enum `["van", "box_truck", "semi_trailer", "reefer"]`, required
- `capacityKg`: `Number`, required, min 1
- `status`: `String`, enum `["available", "on_route", "maintenance", "retired"]`, `default: "available"`
- `homeHub`: `String`, required, trim, maxlength 100
- `timestamps: true`, `optimisticConcurrency: true`
- **Indexes**: `{ unitCode: 1 }` (unique), `{ licensePlate: 1 }` (unique), `{ status: 1, type: 1 }`.

### 3.4 `Driver` (`server/src/models/Driver.js`)
- `employeeCode`: `String`, required, unique, uppercase, trim (e.g. `DRV-201`)
- `fullName`: `String`, required, trim, minlength 2, maxlength 80
- `phone`: `String`, required, trim, maxlength 30
- `licenseNumber`: `String`, required, unique, uppercase, trim, maxlength 40
- `status`: `String`, enum `["available", "on_duty", "off_duty", "inactive"]`, `default: "available"`
- `assignedVehicle`: `ObjectId` ref `"Vehicle"`, `default: null`
- `timestamps: true`, `optimisticConcurrency: true`
- **Indexes**: `{ employeeCode: 1 }` (unique), `{ licenseNumber: 1 }` (unique), `{ status: 1 }`.

### 3.5 `Dispatch` (`server/src/models/Dispatch.js`)
- `dispatchCode`: `String`, required, unique, immutable (auto-generated `DSP-<8 hex>`)
- `vehicle`: `ObjectId` ref `"Vehicle"`, required, indexed
- `driver`: `ObjectId` ref `"Driver"`, required, indexed
- `shipments`: `[{ type: ObjectId, ref: "Shipment" }]` (validated non-empty on dispatch, max 50)
- `routeLabel`: `String`, required, trim, maxlength 120
- `plannedDeparture`: `Date`, required
- `actualDeparture`: `Date`, `default: null`
- `completedAt`: `Date`, `default: null`
- `status`: `String`, enum `["planned", "assigned", "in_progress", "completed", "cancelled"]`, `default: "planned"`, indexed
- `notes`: `String`, maxlength 1000
- `createdBy`: `ObjectId` ref `"User"`, required
- `timestamps: true`, `optimisticConcurrency: true`
- **Indexes**: `{ dispatchCode: 1 }` (unique), `{ status: 1, plannedDeparture: 1 }`, `{ driver: 1, status: 1 }`, `{ vehicle: 1, status: 1 }`.

### 3.6 `ProofOfDelivery` (`server/src/models/ProofOfDelivery.js`)
- `shipment`: `ObjectId` ref `"Shipment"`, required, unique (1 POD per shipment)
- `deliveredAt`: `Date`, required, `default: Date.now`
- `recipientName`: `String`, required, trim, maxlength 100
- `condition`: `String`, enum `["intact", "damaged", "partial"]`, required
- `deliveryLocation`: `String`, trim, maxlength 120
- `signatureRef`: `String`, trim, maxlength 120 (reference/hash or signer confirmation, no raw binary bloat)
- `notes`: `String`, maxlength 1000
- `recordedBy`: `ObjectId` ref `"User"`, required
- `timestamps: true`
- **Indexes**: `{ shipment: 1 }` (unique), `{ deliveredAt: -1 }`, `{ condition: 1 }`.

### 3.7 `AuditLog` (`server/src/models/AuditLog.js`)
- `actor`: `ObjectId` ref `"User"`, required, indexed
- `actorRole`: `String`, enum `["admin", "agent"]`, required
- `action`: `String`, required, maxlength 80, indexed (e.g. `shipment.created`, `dispatch.assigned`, `pod.recorded`)
- `entityType`: `String`, enum `["user", "customer", "order", "shipment", "vehicle", "driver", "dispatch", "exception", "pod"]`, required, indexed
- `entityId`: `ObjectId`, required, indexed
- `summary`: `String`, required, maxlength 300
- `metadata`: `mongoose.Schema.Types.Mixed` (sanitized diff/context; never passwords/tokens/cookies)
- `requestId`: `String`, maxlength 64
- `occurredAt`: `Date`, required, `default: Date.now`, indexed
- **Indexes**: `{ occurredAt: -1 }`, `{ entityType: 1, entityId: 1, occurredAt: -1 }`, `{ actor: 1, occurredAt: -1 }`.

---

## 4. Data Integrity & Atomicity Rules

1. **Dispatch Creation & Status Transitions**: Creating or starting a `Dispatch` validates that `vehicle.status === "available"` and `driver.status === "available"` and that target shipments are not already in a terminal state (`delivered`/`cancelled`) or on another active dispatch. On `in_progress`, `Vehicle` and `Driver` transition to `on_route`/`on_duty` and revert to `available` on `completed`/`cancelled` (using MongoDB transactions when replica set is available, with compensating rollback fallback for standalone dev instances).
2. **POD Recording**: `POST /api/shipments/:id/pod` verifies the shipment is in a deliverable state (`out_for_delivery`, `in_transit`, `delayed`, or `delivered` without existing POD), inserts `ProofOfDelivery` (unique index on `shipment` prevents duplicates), updates `Shipment.status = "delivered"` and `Shipment.deliveredAt`, and appends the `"delivered"` milestone.
3. **Referential Integrity**: Controllers validate existence of referenced `Customer`, `Order`, `Vehicle`, `Driver`, and `Shipment` IDs before persisting, returning `400` or `404` cleanly.
