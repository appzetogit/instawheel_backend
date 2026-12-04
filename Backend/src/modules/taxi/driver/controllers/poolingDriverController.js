import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { ApiError } from '../../../../utils/ApiError.js';
import {
  acceptPoolingBooking,
  boardPassenger,
  completeTrip,
  driverEarnings,
  listDriverTrips,
  rejectPoolingBooking,
  startTrip,
} from '../../services/poolingTripService.js';
import {
  cancelPoolingOffer,
  createPoolingOffer,
  listMyPoolingOffers,
  resolveDriverPoolingVehicleIds,
} from '../../services/poolingOfferService.js';
import { PoolingBooking } from '../../admin/models/PoolingBooking.js';
import { PoolingRoute } from '../../admin/models/PoolingRoute.js';

const ok = (res, data, message) => res.json({ success: true, data, message });
const created = (res, data, message) => res.status(201).json({ success: true, data, message });

const assertDriverOrPoolingRole = (req) => {
  const role = String(req.auth?.role || '').toLowerCase();
  if (!['driver', 'pooling_driver'].includes(role)) {
    throw new ApiError(403, 'Driver or pooling driver access is required');
  }
  return role;
};

const resolveTripVehicleId = async (req, body = {}) => {
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  if (vehicleIds.length === 0) {
    throw new ApiError(404, 'No pooling vehicle linked to this driver');
  }
  const requested = String(body.vehicleId || '').trim();
  if (requested && vehicleIds.includes(requested)) return requested;

  // If bookingId or routeId is provided, infer the matching vehicle from driver's vehicles
  if (body.routeId) {
    const route = await PoolingRoute.findById(body.routeId).select('assignedVehicleTypeIds').lean();
    const assigned = (route?.assignedVehicleTypeIds || []).map(String);
    const match = vehicleIds.find((id) => assigned.includes(id));
    if (match) return match;
  }
  return vehicleIds[0];
};

const tripParams = (body = {}) => {
  const routeId = String(body.routeId || '').trim();
  const scheduleId = String(body.scheduleId || '').trim();
  const travelDate = String(body.travelDate || '').trim();
  if (!routeId || !scheduleId || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) throw new ApiError(400, 'routeId, scheduleId and travelDate (YYYY-MM-DD) are required');
  return { routeId, scheduleId, travelDate };
};

export const getPoolingDriverTrips = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  return ok(res, await listDriverTrips({ vehicleIds }), 'Trips fetched');
});

export const startPoolingDriverTrip = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleId = await resolveTripVehicleId(req, req.body);
  return ok(res, await startTrip({ vehicleId, ...tripParams(req.body) }), 'Trip started');
});

export const boardPoolingPassenger = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  const booking = await PoolingBooking.findOne({ _id: req.params.id, vehicle: { $in: vehicleIds } }).select('vehicle').lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  return ok(res, await boardPassenger({ vehicleId: String(booking.vehicle), bookingId: req.params.id, otp: req.body?.otp }), 'Rider boarded');
});

export const acceptPoolingDriverBooking = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  const booking = await PoolingBooking.findOne({ _id: req.params.id, vehicle: { $in: vehicleIds } }).select('vehicle').lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  return ok(res, await acceptPoolingBooking({ vehicleId: String(booking.vehicle), bookingId: req.params.id }), 'Pooling request accepted');
});

export const rejectPoolingDriverBooking = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  const booking = await PoolingBooking.findOne({ _id: req.params.id, vehicle: { $in: vehicleIds } }).select('vehicle').lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  return ok(
    res,
    await rejectPoolingBooking({ vehicleId: String(booking.vehicle), bookingId: req.params.id, reason: req.body?.reason || '' }),
    'Pooling request declined',
  );
});

export const completePoolingDriverTrip = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleId = await resolveTripVehicleId(req, req.body);
  return ok(res, await completeTrip({ vehicleId, ...tripParams(req.body) }), 'Trip completed and settled');
});

export const getPoolingDriverEarnings = asyncHandler(async (req, res) => {
  assertDriverOrPoolingRole(req);
  const vehicleIds = await resolveDriverPoolingVehicleIds(req.auth);
  return ok(res, await driverEarnings({ vehicleId: vehicleIds[0] || '' }), 'Earnings fetched');
});

export const createDriverPoolingOffer = asyncHandler(async (req, res) => {
  const role = assertDriverOrPoolingRole(req);
  if (role !== 'driver') {
    throw new ApiError(403, 'Regular driver account is required to offer pooling rides');
  }
  const route = await createPoolingOffer({
    actorRole: 'driver',
    actorId: req.auth.sub,
    body: req.body || {},
  });
  return created(res, route, 'Car pooling ride offered successfully');
});

export const getDriverPoolingOffers = asyncHandler(async (req, res) => {
  const role = assertDriverOrPoolingRole(req);
  if (role !== 'driver') {
    return ok(res, [], 'Offered pooling rides fetched');
  }
  const offers = await listMyPoolingOffers({
    actorRole: 'driver',
    actorId: req.auth.sub,
  });
  return ok(res, offers, 'Offered pooling rides fetched');
});

export const cancelDriverPoolingOffer = asyncHandler(async (req, res) => {
  const role = assertDriverOrPoolingRole(req);
  if (role !== 'driver') {
    throw new ApiError(403, 'Driver access is required');
  }
  const result = await cancelPoolingOffer({
    actorRole: 'driver',
    actorId: req.auth.sub,
    routeId: req.params.id,
  });
  return ok(res, result, 'Offered pooling ride cancelled');
});
