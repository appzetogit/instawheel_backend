import mongoose from 'mongoose';

const poolingBookingSchema = new mongoose.Schema(
  {
    bookingId: {
      type: String,
      unique: true,
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiUser',
      required: true,
    },
    route: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiPoolingRoute',
      required: true,
    },
    scheduleId: {
      type: String,
      required: true,
    },
    vehicle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiPoolingVehicle',
    },
    pickupStopId: {
      type: String,
      required: true,
    },
    dropStopId: {
      type: String,
      required: true,
    },
    seatsBooked: {
      type: Number,
      default: 1,
      min: 1,
    },
    fare: {
      type: Number,
      required: true,
    },
    baseFare: {
      type: Number,
      default: 0,
      min: 0,
    },
    serviceTaxPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    serviceTaxAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    driverCommissionPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    driverCommissionAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    ownerCommissionPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    ownerCommissionAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      trim: true,
    },
    selectedSeats: {
      type: [String],
      default: [],
    },
    pickupLabel: {
      type: String,
      default: '',
      trim: true,
    },
    dropLabel: {
      type: String,
      default: '',
      trim: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
    },
    bookingStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'boarded', 'cancelled', 'rejected', 'completed', 'no_show'],
      default: 'confirmed',
    },
    // Where on the route the rider gets on / off (km from the first stop).
    boardKm: { type: Number, default: 0 },
    dropKm: { type: Number, default: 0 },
    distancePriced: { type: Boolean, default: false },
    // `fare` is what was charged up front: the maximum, as if the rider were alone on their stretch.
    // After the trip the real share is worked out and the difference goes back to the rider.
    finalBaseFare: { type: Number, default: null },
    finalTaxAmount: { type: Number, default: null },
    finalFare: { type: Number, default: null },
    refundAmount: { type: Number, default: 0 },
    refundTo: { type: String, default: '' },
    platformCommissionAmount: { type: Number, default: 0 },
    ownerShareAmount: { type: Number, default: 0 },
    driverEarningAmount: { type: Number, default: 0 },
    boardedAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: String, default: '' },
    rejectionReason: { type: String, default: '' },
    settledAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: String, default: '' },
    travelDate: {
      type: Date,
      required: true,
    },
    otp: {
      type: String,
    },
    // Flat charge the rider paid online before this request was created (admin setting). Admin's own money.
    requestCharge: {
      amount: { type: Number, default: 0, min: 0 },
      orderId: { type: String, default: '' },
      paymentId: { type: String, default: '' },
      signature: { type: String, default: '' },
      status: { type: String, default: '' },
      paidAt: { type: Date, default: null },
    },
    payment: {
      provider: {
        type: String,
        default: 'razorpay',
        trim: true,
      },
      orderId: {
        type: String,
        default: '',
        trim: true,
      },
      paymentId: {
        type: String,
        default: '',
        trim: true,
      },
      signature: {
        type: String,
        default: '',
        trim: true,
      },
      status: {
        type: String,
        default: 'pending',
        trim: true,
      },
      paidAt: {
        type: Date,
        default: null,
      },
    },
  },
  { timestamps: true },
);

poolingBookingSchema.index({ user: 1 });
poolingBookingSchema.index({ route: 1 });
poolingBookingSchema.index({ travelDate: 1 });
poolingBookingSchema.index({ 'payment.orderId': 1 });
poolingBookingSchema.index({ 'payment.paymentId': 1 });
poolingBookingSchema.index({ 'requestCharge.paymentId': 1 });

export const PoolingBooking =
  mongoose.models.TaxiPoolingBooking ||
  mongoose.model('TaxiPoolingBooking', poolingBookingSchema);
