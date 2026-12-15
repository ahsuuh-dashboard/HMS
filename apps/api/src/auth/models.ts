import { Schema, model } from "mongoose";

export const accountTypes = ["PLATFORM_ADMIN", "HOSPITAL_USER"] as const;
export const accountStatuses = ["ACTIVE", "SUSPENDED", "INVITED"] as const;
const id = { type: Schema.Types.ObjectId, required: true } as const;
const status = {
  type: String,
  enum: accountStatuses,
  required: true,
  default: "INVITED",
} as const;
const name = {
  type: String,
  required: true,
  trim: true,
  maxlength: 120,
} as const;

export const User = model(
  "User",
  new Schema(
    {
      email: {
        type: String,
        required: true,
        lowercase: true,
        trim: true,
        unique: true,
      },
      name,
      accountType: {
        type: String,
        enum: accountTypes,
        required: true,
        immutable: true,
      },
      status,
      passwordHash: { type: String, required: true, select: false },
      credentialVersion: { type: Number, required: true, default: 0 },
      authorizationFence: { type: Number, default: 0, select: false },
      membershipAcceptanceVersion: { type: Number, default: 0, select: false },
      resetDigest: { type: String, select: false },
      resetExpiresAt: { type: Date, select: false },
    },
    { timestamps: true },
  ).index({ resetDigest: 1 }, { sparse: true, unique: true }),
);

export const Hospital = model(
  "Hospital",
  new Schema(
    {
      code: {
        type: String,
        required: true,
        unique: true,
        uppercase: true,
        trim: true,
      },
      name,
      status: {
        type: String,
        enum: ["ACTIVE", "SUSPENDED"],
        required: true,
        default: "ACTIVE",
      },
      contactName: String,
      email: String,
      phone: String,
      address: String,
      city: String,
      lifecycleVersion: { type: Number, default: 0, select: false },
      workforceVersion: { type: Number, default: 0, select: false },
    },
    { timestamps: true },
  ),
);

export const Role = model(
  "Role",
  new Schema(
    {
      hospitalId: { ...id, immutable: true },
      name,
      nameKey: { type: String },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, name: 1 }, { unique: true })
    .index(
      { hospitalId: 1, nameKey: 1 },
      {
        unique: true,
        partialFilterExpression: { nameKey: { $type: "string" } },
      },
    ),
);

export const Membership = model(
  "HospitalMembership",
  new Schema(
    {
      hospitalId: { ...id, immutable: true },
      userId: { ...id, immutable: true },
      roleId: id,
      status,
      preferredName: { type: String, trim: true, maxlength: 120 },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, userId: 1 }, { unique: true })
    .index({ userId: 1, status: 1 }),
);

export const Permission = model(
  "Permission",
  new Schema({
    key: { type: String, required: true, unique: true, immutable: true },
    scope: {
      type: String,
      enum: ["PLATFORM", "HOSPITAL"],
      required: true,
      immutable: true,
    },
  }),
);

export const RolePermission = model(
  "RolePermission",
  new Schema({
    hospitalId: { ...id, immutable: true },
    roleId: { ...id, immutable: true },
    permission: { type: String, required: true, immutable: true },
  }).index({ hospitalId: 1, roleId: 1, permission: 1 }, { unique: true }),
);

export const PlatformGrant = model(
  "PlatformGrant",
  new Schema({
    userId: { ...id, immutable: true },
    permission: { type: String, required: true, immutable: true },
  }).index({ userId: 1, permission: 1 }, { unique: true }),
);

export const Session = model(
  "Session",
  new Schema(
    {
      tokenDigest: { type: String, required: true, unique: true },
      passkeyVerifiedAt: Date,
      authorizationFence: { type: Number, default: 0, select: false },
      userId: { ...id, immutable: true, index: true },
      membershipId: { type: Schema.Types.ObjectId, index: true },
      credentialVersion: { type: Number, required: true, immutable: true },
      expiresAt: { type: Date, required: true, immutable: true },
    },
    { timestamps: true },
  ).index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
);

export const Subscription = model(
  "Subscription",
  new Schema(
    {
      hospitalId: { ...id, immutable: true, unique: true },
      planCode: { type: String, required: true },
      status: {
        type: String,
        enum: ["ACTIVE", "EXPIRED", "CANCELLED"],
        required: true,
      },
      startsAt: { type: Date, required: true },
      endsAt: { type: Date },
    },
    { timestamps: true },
  ),
);

const auditFields = {
  event: { type: String, required: true },
  outcome: {
    type: String,
    enum: ["SUCCESS", "DENIED", "FAILED"],
    required: true,
  },
  actorId: Schema.Types.ObjectId,
  targetId: Schema.Types.ObjectId,
  requestId: { type: String, required: true },
  occurredAt: { type: Date, required: true },
} as const;

export const AuthenticationAudit = model(
  "AuthenticationAudit",
  new Schema(auditFields).index({ occurredAt: -1 }),
);
export const PlatformAudit = model(
  "PlatformAudit",
  new Schema(auditFields).index({ occurredAt: -1 }),
);
export const HospitalAudit = model(
  "HospitalAudit",
  new Schema({ ...auditFields, hospitalId: { ...id, immutable: true } }).index({
    hospitalId: 1,
    occurredAt: -1,
  }),
);

export const RateLimitBucket = model(
  "RateLimitBucket",
  new Schema({
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
  }).index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
);

export async function initializeAuthModels() {
  await Promise.all([
    User.init(),
    Hospital.init(),
    Role.init(),
    Membership.init(),
    Permission.init(),
    RolePermission.init(),
    PlatformGrant.init(),
    Session.init(),
    Subscription.init(),
    AuthenticationAudit.init(),
    PlatformAudit.init(),
    HospitalAudit.init(),
    RateLimitBucket.init(),
  ]);
}
