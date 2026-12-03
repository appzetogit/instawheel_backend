import crypto from 'node:crypto';
import { PoolingRoute } from '../admin/models/PoolingRoute.js';
import { PoolingVehicle } from '../admin/models/PoolingVehicle.js';
import { PoolingBooking } from '../admin/models/PoolingBooking.js';
import { PoolingSeatReservation } from '../admin/models/PoolingSeatReservation.js';
import { PoolingTrip } from '../admin/models/PoolingTrip.js';
import { Driver } from '../driver/models/Driver.js';
import { User } from '../user/models/User.js';
import { ApiError } from '../../../utils/ApiError.js';

const clean = (v) => String(v || '').trim();

const normalizePhoneVariants = (phone) => {
  const raw = clean(phone);
  if (!raw) return [];
  const digits = raw.replace(/\D/g, '');
  const variants = new Set([raw]);
  if (digits) variants.add(digits);
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    variants.add(last10);
    variants.add(`+91${last10}`);
    variants.add(`91${last10}`);
  }
  return [...variants];
};

const normalizeTravelDate = (value) => {
  const raw = clean(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  throw new ApiError(400, 'travelDate must be in YYYY-MM-DD format');
};

export const generateSeatBlueprint = (capacity = 4, vehicleType = 'sedan') => {
  const safeCap = Math.max(1, Math.min(12, Number(capacity) || 4));
  const cols = safeCap <= 2 ? 2 : safeCap <= 4 ? 2 : 3;
  const rowsNeeded = Math.max(2, Math.ceil((safeCap + 1) / cols));
  const layout = [];
  let placed = 0;

  for (let r = 0; r < rowsNeeded; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (r === 0 && c === 0) {
        layout.push({ r, c, type: 'driver' });
      } else if (r === 0 && c === 1 && vehicleType !== 'van' && cols === 2 && rowsNeeded * cols - 2 >= safeCap) {
        layout.push({ r, c, type: 'empty' });
      } else if (placed < safeCap) {
        layout.push({ r, c, type: 'seat' });
        placed += 1;
      } else {
        layout.push({ r, c, type: 'empty' });
      }
    }
  }
  return { rows: rowsNeeded, cols, layout };
};

/**
 * Resolves all PoolingVehicle IDs owned/driven by the authenticated caller.
 * Supports both legacy `pooling_driver` (sub === vehicleId) and regular `driver` (linked by driverId, phone, or vehicleNumber).
 */
export const resolveDriverPoolingVehicleIds = async (auth) => {
  const role = clean(auth?.role).toLowerCase();
  const sub = clean(auth?.sub);
  if (!sub) throw new ApiError(401, 'Authentication required');

  if (role === 'pooling_driver') {
    return [sub];
  }
  if (role !== 'driver') {
    throw new ApiError(403, 'Driver access is required');
  }

  const driver = await Driver.findById(sub).select('name phone vehicleNumber').lean();
  if (!driver) throw new ApiError(404, 'Driver not found');

  const orClauses = [{ driverId: driver._id }];
  const phoneVariants = normalizePhoneVariants(driver.phone);
  if (phoneVariants.length) orClauses.push({ driverPhone: { $in: phoneVariants } });
  if (clean(driver.vehicleNumber)) {
    orClauses.push({ vehicleNumber: clean(driver.vehicleNumber) });
  }

  const vehicles = await PoolingVehicle.find({ $or: orClauses }).select('_id').lean();
  return vehicles.map((v) => String(v._id));
};

const findOrCreatePoolingVehicle = async ({
  ownerField,
  ownerId,
  driverName,
  driverPhone,
  vehicleName,
  vehicleModel,
  vehicleNumber,
  vehicleType,
  capacity,
  color,
}) => {
  const safeCap = Math.max(1, Math.min(12, Number(capacity) || 4));
  const cleanNum = clean(vehicleNumber).toUpperCase();
  const validTypes = ['bike', 'sedan', 'hatchback', 'suv', 'van', 'luxury'];
  const safeType = validTypes.includes(clean(vehicleType).toLowerCase())
    ? clean(vehicleType).toLowerCase()
    : 'sedan';
  const blueprint = generateSeatBlueprint(safeCap, safeType);

  let existing = null;
  if (cleanNum) {
    existing = await PoolingVehicle.findOne({ vehicleNumber: cleanNum });
  }
  if (!existing) {
    existing = await PoolingVehicle.findOne({ [ownerField]: ownerId });
  }

  if (existing) {
    // Allow reuse if owned by this actor or unlinked
    const existingOwner = existing[ownerField] ? String(existing[ownerField]) : '';
    if (existingOwner && existingOwner !== String(ownerId)) {
      throw new ApiError(409, `Vehicle number ${cleanNum} is already registered to another user`);
    }
    existing[ownerField] = ownerId;
    existing.driverName = clean(driverName) || existing.driverName;
    existing.driverPhone = clean(driverPhone) || existing.driverPhone;
    if (clean(vehicleName)) existing.name = clean(vehicleName);
    if (clean(vehicleModel)) existing.vehicleModel = clean(vehicleModel);
    existing.capacity = safeCap;
    existing.vehicleType = safeType;
    existing.blueprint = blueprint;
    existing.status = 'active';
    existing.approve = true;
    existing.poolingEnabled = true;
    await existing.save();
    return existing;
  }

  const generatedNumber = cleanNum || `POOL-${String(ownerId).slice(-6).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  return PoolingVehicle.create({
    [ownerField]: ownerId,
    name: clean(vehicleName) || clean(vehicleModel) || 'Shared Car',
    vehicleModel: clean(vehicleModel) || clean(vehicleName) || 'Car',
    vehicleNumber: generatedNumber,
    driverName: clean(driverName),
    driverPhone: clean(driverPhone),
    color: clean(color),
    capacity: safeCap,
    vehicleType: safeType,
    blueprint,
    status: 'active',
    approve: true,
    poolingEnabled: true,
  });
};

export const createPoolingOffer = async ({ actorRole, actorId, body = {} }) => {
  const originLabel = clean(body.originLabel || body.from || body.origin || body.pickupAddress);
  const destinationLabel = clean(body.destinationLabel || body.to || body.destination || body.dropAddress);
  const departureTime = clean(body.departureTime || body.time || '09:00');
  const arrivalTime = clean(body.arrivalTime || '');
  const travelDate = normalizeTravelDate(body.travelDate || body.date || new Date().toISOString().slice(0, 10));
  const capacity = Math.max(1, Math.min(12, Number(body.seats || body.availableSeats || body.capacity || 3)));

  if (!originLabel || !destinationLabel) {
    throw new ApiError(400, 'Origin (from) and destination (to) locations are required');
  }

  let actorDoc = null;
  let ownerField = 'offeredByUserId';
  if (actorRole === 'driver') {
    actorDoc = await Driver.findById(actorId).lean();
    ownerField = 'driverId';
  } else {
    actorDoc = await User.findById(actorId).lean();
    ownerField = 'offeredByUserId';
  }
  if (!actorDoc) {
    throw new ApiError(404, actorRole === 'driver' ? 'Driver not found' : 'User not found');
  }

  const vehicle = await findOrCreatePoolingVehicle({
    ownerField,
    ownerId: actorDoc._id,
    driverName: actorDoc.name || body.driverName || 'Host',
    driverPhone: actorDoc.phone || body.driverPhone || '',
    vehicleName: body.vehicleName || actorDoc.vehicleName || actorDoc.vehicleModel || 'Shared Car',
    vehicleModel: body.vehicleModel || actorDoc.vehicleModel || 'Sedan',
    vehicleNumber: body.vehicleNumber || actorDoc.vehicleNumber || '',
    vehicleType: body.vehicleType || actorDoc.vehicleType || 'sedan',
    capacity,
    color: body.vehicleColor || actorDoc.vehicleColor || '',
  });

  const pickupPoints = Array.isArray(body.pickupPoints) && body.pickupPoints.length
    ? body.pickupPoints.map((p, idx) => ({
        id: clean(p.id) || `pick_${idx + 1}`,
        name: clean(p.name || p.address || originLabel),
        address: clean(p.address || p.name || originLabel),
        landmark: clean(p.landmark),
        stopType: 'pickup',
        sequence: Number(p.sequence || idx + 1),
        etaMinutes: Number(p.etaMinutes || 0),
        kmFromStart: Number(p.kmFromStart || 0),
        latitude: p.latitude ?? null,
        longitude: p.longitude ?? null,
      }))
    : [{
        id: 'pick_1',
        name: originLabel,
        address: originLabel,
        stopType: 'pickup',
        sequence: 1,
        etaMinutes: 0,
        kmFromStart: 0,
        latitude: body.originLat ?? null,
        longitude: body.originLng ?? null,
      }];

  const dropPoints = Array.isArray(body.dropPoints) && body.dropPoints.length
    ? body.dropPoints.map((d, idx) => ({
        id: clean(d.id) || `drop_${idx + 1}`,
        name: clean(d.name || d.address || destinationLabel),
        address: clean(d.address || d.name || destinationLabel),
        landmark: clean(d.landmark),
        stopType: 'drop',
        sequence: Number(d.sequence || pickupPoints.length + idx + 1),
        etaMinutes: Number(d.etaMinutes || 60),
        kmFromStart: Number(d.kmFromStart || 0),
        latitude: d.latitude ?? null,
        longitude: d.longitude ?? null,
      }))
    : [{
        id: 'drop_1',
        name: destinationLabel,
        address: destinationLabel,
        stopType: 'drop',
        sequence: pickupPoints.length + 1,
        etaMinutes: 60,
        kmFromStart: 0,
        latitude: body.destinationLat ?? null,
        longitude: body.destinationLng ?? null,
      }];

  const routeCode = `OFFER-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const route = await PoolingRoute.create({
    routeName: clean(body.routeName) || `${originLabel} to ${destinationLabel}`,
    routeCode,
    originLabel,
    destinationLabel,
    description: clean(body.description || body.notes),
    offeredByRole: actorRole,
    offeredByUserId: actorRole === 'user' ? actorDoc._id : null,
    offeredByDriverId: actorRole === 'driver' ? actorDoc._id : null,
    travelDate,
    assignedVehicleTypeIds: [vehicle._id],
    pickupPoints,
    dropPoints,
    stops: [],
    schedules: [
      {
        id: 'sched_1',
        label: clean(body.scheduleLabel) || 'Offered Ride',
        departureTime,
        arrivalTime,
        activeDays: [],
        status: 'active',
      },
    ],
    routeDistanceKm: 0,
    farePerSeat: 0,
    maxSeatsPerBooking: capacity,
    maxAdvanceBookingHours: 720,
    boardingBufferMinutes: 15,
    poolingRules: {
      allowInstantBooking: body.allowInstantBooking !== false,
      allowLuggage: body.allowLuggage !== false,
      womenOnly: Boolean(body.womenOnly),
      autoAssignNearestPickup: true,
      maxDetourKm: Math.max(0, Number(body.maxDetourKm || 5)),
    },
    status: 'active',
    active: true,
  });

  return PoolingRoute.findById(route._id).populate('assignedVehicleTypeIds').lean();
};

export const listMyPoolingOffers = async ({ actorRole, actorId }) => {
  const filter = actorRole === 'driver'
    ? { offeredByDriverId: actorId }
    : { offeredByUserId: actorId };

  const routes = await PoolingRoute.find(filter)
    .populate('assignedVehicleTypeIds')
    .sort({ createdAt: -1 })
    .lean();

  if (!routes.length) return [];

  const routeIds = routes.map((r) => r._id);
  const [bookings, trips] = await Promise.all([
    PoolingBooking.find({ route: { $in: routeIds } })
      .populate({ path: 'user', model: User, select: 'name phone' })
      .sort({ createdAt: -1 })
      .lean(),
    PoolingTrip.find({ route: { $in: routeIds } }).lean(),
  ]);

  const bookingsByRoute = {};
  for (const b of bookings) {
    const key = String(b.route);
    bookingsByRoute[key] = bookingsByRoute[key] || [];
    bookingsByRoute[key].push({
      _id: String(b._id),
      bookingId: b.bookingId,
      passengerName: b.user?.name || 'Passenger',
      passengerPhone: b.user?.phone || '',
      seatsBooked: b.seatsBooked,
      selectedSeats: b.selectedSeats,
      pickupLabel: b.pickupLabel,
      dropLabel: b.dropLabel,
      bookingStatus: b.bookingStatus,
      travelDate: b.travelDate,
    });
  }

  const tripByRoute = Object.fromEntries(trips.map((t) => [String(t.route), t.status]));

  return routes.map((r) => ({
    ...r,
    tripStatus: tripByRoute[String(r._id)] || 'scheduled',
    bookings: bookingsByRoute[String(r._id)] || [],
  }));
};

export const cancelPoolingOffer = async ({ actorRole, actorId, routeId }) => {
  const filter = actorRole === 'driver'
    ? { _id: routeId, offeredByDriverId: actorId }
    : { _id: routeId, offeredByUserId: actorId };

  const route = await PoolingRoute.findOne(filter);
  if (!route) throw new ApiError(404, 'Offered pooling ride not found');

  route.status = 'paused';
  route.active = false;
  await route.save();

  const confirmedBookings = await PoolingBooking.find({
    route: route._id,
    bookingStatus: 'confirmed',
  }).select('_id').lean();

  if (confirmedBookings.length) {
    const bookingIds = confirmedBookings.map((b) => b._id);
    await PoolingBooking.updateMany(
      { _id: { $in: bookingIds } },
      { $set: { bookingStatus: 'cancelled', cancelledAt: new Date(), cancelledBy: 'driver' } },
    );
    await PoolingSeatReservation.deleteMany({ booking: { $in: bookingIds } });
  }

  return { routeId: String(route._id), status: 'cancelled' };
};
