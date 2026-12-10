import mongoose from 'mongoose';

const ShippingAddressSchema = new mongoose.Schema(
  {
    recipientName: { type: String, trim: true },
    country: { type: String, trim: true },
    addressLine: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    postalCode: { type: String, trim: true },
    phoneCountry: { type: String, trim: true },
    phoneCode: { type: String, trim: true },
    phone: { type: String, trim: true },
  },
  { _id: false }
);

const PaymentOrderSchema = new mongoose.Schema(
  {
    paper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Paper',
      required: true,
    },
    paperId: {
      type: String,
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PortalUser',
      required: true,
    },
    nationalityTier: {
      type: String,
      enum: ['Indian', 'Foreign'],
      required: true,
    },
    includeApc: {
      type: Boolean,
      default: true,
    },
    hardcopyCount: {
      type: Number,
      default: 0,
    },
    apcAmount: {
      type: Number,
      default: 0,
    },
    hardcopyAmount: {
      type: Number,
      default: 0,
    },
    postageAmount: {
      type: Number,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    shippingAddress: ShippingAddressSchema,
    shippingAddresses: [ShippingAddressSchema],
    sameAddress: {
      type: Boolean,
      default: true,
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true,
    },
    razorpayPaymentId: {
      type: String,
    },
    razorpaySignature: {
      type: String,
    },
    status: {
      type: String,
      enum: ['created', 'paid', 'failed'],
      default: 'created',
    },
    paidAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

PaymentOrderSchema.index({ paper: 1, status: 1 });
PaymentOrderSchema.index({ user: 1, createdAt: -1 });

const PaymentOrder =
  mongoose.models.PaymentOrder ||
  mongoose.model('PaymentOrder', PaymentOrderSchema);

export default PaymentOrder;
