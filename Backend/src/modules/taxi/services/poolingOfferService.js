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

export const istDay = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

export const departureAtIst = (travelDate, schedule) => {
  const day = clean(travelDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [hh = '00', mm = '00'] = String(schedule?.departureTime || '00:00').split(':');
  const parsed = new Date(`${day}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const isOfferRouteExpired = (route, nowMs = Date.now()) => {
  if (!route || !['user', 'driver'].includes(String(route.offeredByRole || ''))) return false;
  if (!route.travelDate) return false;
  const sched = Array.isArray(route.schedules) ? route.schedules[0] : null;
  const dep = departureAtIst(route.travelDate, sched);
  if (!dep) return false;
  return nowMs >= dep.getTime();
};

export const expirePassedOfferedRoutes = async () => {
  const today = istDay();
  const nowMs = Date.now();
  const candidates = await PoolingRoute.find({
    offeredByRole: { $in: ['user', 'driver'] },
    status: 'active',
    active: { $ne: false },
    travelDate: { $ne: '', $lte: today },
  })
    .select('_id offeredByRole travelDate schedules assignedVehicleTypeIds')
    .lean();

  if (!candidates.length) return 0;

  const expiredCandidates = candidates.filter((r) => isOfferRouteExpired(r, nowMs));
  if (!expiredCandidates.length) return 0;

  const candidateIds = expiredCandidates.map((r) => r._id);
  const trips = await PoolingTrip.find({ route: { $in: candidateIds } }).select('route status').lean();
  const runningOrDoneSet = new Set(
    trips.filter((t) => ['started', 'completed'].includes(t.status)).map((t) => String(t.route)),
  );

  const toExpireIds = expiredCandidates
    .filter((r) => !runningOrDoneSet.has(String(r._id)))
    .map((r) => r._id);

  if (!toExpireIds.length) return 0;

  await PoolingRoute.updateMany(
    { _id: { $in: toExpireIds }, status: 'active' },
    { $set: { status: 'expired', active: false } },
  );
  await PoolingTrip.updateMany(
    { route: { $in: toExpireIds }, status: 'scheduled' },
    { $set: { status: 'expired' } },
  );

  const pendingBookings = await PoolingBooking.find({
    route: { $in: toExpireIds },
    bookingStatus: 'pending',
  }).select('_id').lean();
  if (pendingBookings.length) {
    const pendingIds = pendingBookings.map((b) => b._id);
    await PoolingBooking.updateMany(
      { _id: { $in: pendingIds } },
      { $set: { bookingStatus: 'cancelled', cancelledAt: new Date(), cancelledBy: 'system' } },
    );
    await PoolingSeatReservation.deleteMany({ booking: { $in: pendingIds } });
  }

  return toExpireIds.length;
};

export const CAPACITY_BY_VEHICLE_TYPE = {
  bike: 1,
  hatchback: 4,
  sedan: 4,
  luxury: 4,
  suv: 6,
  van: 7,
};

const VALID_POOLING_VEHICLE_TYPES = ['bike', 'sedan', 'hatchback', 'suv', 'van', 'luxury'];

export const normalizePoolingVehicleType = (rawType) => {
  const t = clean(rawType).toLowerCase();
  if (VALID_POOLING_VEHICLE_TYPES.includes(t)) return t;
  if (t.includes('bike') || t.includes('scooter') || t.includes('2wheeler')) return 'bike';
  if (t.includes('suv')) return 'suv';
  if (t.includes('van') || t.includes('ehcb') || t.includes('mini')) return 'van';
  if (t.includes('lux')) return 'luxury';
  if (t.includes('hatch')) return 'hatchback';
  return 'sedan';
};

export const deriveCapacityFromType = (vehicleType) => {
  const safeType = normalizePoolingVehicleType(vehicleType);
  return CAPACITY_BY_VEHICLE_TYPE[safeType] || 4;
};

export const deriveDriverVehicleCapacity = (driver = {}) => {
  const typeDoc = driver?.vehicleTypeId && typeof driver.vehicleTypeId === 'object' ? driver.vehicleTypeId : null;
  const dbCap = Number(typeDoc?.capacity || 0);
  if (dbCap > 0) return Math.max(1, Math.min(12, dbCap));
  const rawType = clean(typeDoc?.icon_types || typeDoc?.category || driver?.vehicleType || 'sedan').toLowerCase();
  if (rawType === 'auto') return 3;
  return deriveCapacityFromType(rawType);
};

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

export const normalizeTravelDate = (value) => {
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

export const getUserPoolingVehicle = async (userId) => {
  const vehicle = await PoolingVehicle.findOne({ offeredByUserId: userId }).lean();
  if (!vehicle) return null;
  return {
    _id: String(vehicle._id),
    name: vehicle.name || '',
    vehicleModel: vehicle.vehicleModel || '',
    vehicleNumber: vehicle.vehicleNumber || '',
    vehicleType: vehicle.vehicleType || 'sedan',
    color: vehicle.color || '',
    capacity: Number(vehicle.capacity || 4),
    approve: Boolean(vehicle.approve),
    status: vehicle.status || 'pending',
    poolingEnabled: Boolean(vehicle.poolingEnabled),
    blueprint: vehicle.blueprint || generateSeatBlueprint(vehicle.capacity || 4, vehicle.vehicleType || 'sedan'),
  };
};

export const registerUserPoolingVehicle = async ({ userId, body = {} }) => {
  const user = await User.findById(userId).select('name phone').lean();
  if (!user) throw new ApiError(404, 'User not found');

  const vehicleModel = clean(body.vehicleModel || body.model);
  const vehicleNumber = clean(body.vehicleNumber || body.number).toUpperCase();
  const rawType = clean(body.vehicleType || body.type || 'sedan').toLowerCase();
  const color = clean(body.color || body.vehicleColor);
  const name = clean(body.name || body.vehicleName) || vehicleModel;

  if (!vehicleModel) throw new ApiError(400, 'Vehicle model is required');
  if (!vehicleNumber) throw new ApiError(400, 'Vehicle number is required');
  if (!VALID_POOLING_VEHICLE_TYPES.includes(rawType)) {
    throw new ApiError(400, `vehicleType must be one of: ${VALID_POOLING_VEHICLE_TYPES.join(', ')}`);
  }

  const capacity = deriveCapacityFromType(rawType);
  const blueprint = generateSeatBlueprint(capacity, rawType);

  const numberConflict = await PoolingVehicle.findOne({
    vehicleNumber,
    offeredByUserId: { $ne: userId },
  }).lean();
  if (numberConflict) {
    throw new ApiError(409, `Vehicle number ${vehicleNumber} is already registered`);
  }

  let vehicle = await PoolingVehicle.findOne({ offeredByUserId: userId });
  if (vehicle) {
    vehicle.name = name;
    vehicle.vehicleModel = vehicleModel;
    vehicle.vehicleNumber = vehicleNumber;
    vehicle.vehicleType = rawType;
    vehicle.color = color;
    vehicle.capacity = capacity;
    vehicle.blueprint = blueprint;
    vehicle.driverName = clean(user.name) || vehicle.driverName;
    vehicle.driverPhone = clean(user.phone) || vehicle.driverPhone;
    vehicle.approve = false;
    vehicle.status = 'pending';
    vehicle.poolingEnabled = false;
    await vehicle.save();
  } else {
    vehicle = await PoolingVehicle.create({
      offeredByUserId: userId,
      name,
      vehicleModel,
      vehicleNumber,
      driverName: clean(user.name),
      driverPhone: clean(user.phone),
      color,
      capacity,
      vehicleType: rawType,
      blueprint,
      approve: false,
      status: 'pending',
      poolingEnabled: false,
    });
  }

  return getUserPoolingVehicle(userId);
};

const resolveOrSyncDriverPoolingVehicle = async (driver) => {
  const lockedCapacity = deriveDriverVehicleCapacity(driver);
  const typeDoc = driver?.vehicleTypeId && typeof driver.vehicleTypeId === 'object' ? driver.vehicleTypeId : null;
  const safeType = normalizePoolingVehicleType(typeDoc?.icon_types || typeDoc?.category || driver?.vehicleType || 'sedan');
  const cleanNum = clean(driver.vehicleNumber).toUpperCase();

  const orClauses = [{ driverId: driver._id }];
  const phoneVariants = normalizePhoneVariants(driver.phone);
  if (phoneVariants.length) orClauses.push({ driverPhone: { $in: phoneVariants } });
  if (cleanNum) orClauses.push({ vehicleNumber: cleanNum });

  let existing = await PoolingVehicle.findOne({ $or: orClauses });
  if (existing) {
    if (!existing.approve || existing.status !== 'active') {
      throw new ApiError(403, 'Your pooling vehicle is pending admin approval');
    }
    const effectiveCap = Math.max(1, Number(existing.capacity || lockedCapacity));
    if (!existing.driverId) {
      existing.driverId = driver._id;
    }
    if (!Array.isArray(existing.blueprint?.layout) || existing.blueprint.layout.length === 0) {
      existing.blueprint = generateSeatBlueprint(effectiveCap, existing.vehicleType || safeType);
    }
    await existing.save();
    return { vehicle: existing, capacity: effectiveCap };
  }

  const blueprint = generateSeatBlueprint(lockedCapacity, safeType);
  const generatedNumber = cleanNum || `DRV-${String(driver._id).slice(-6).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createdVehicle = await PoolingVehicle.create({
    driverId: driver._id,
    name: clean(driver.vehicleModel || driver.vehicleMake) || 'Driver Car',
    vehicleModel: clean(driver.vehicleModel || driver.vehicleMake) || 'Car',
    vehicleNumber: generatedNumber,
    driverName: clean(driver.name) || 'Driver',
    driverPhone: clean(driver.phone),
    color: clean(driver.vehicleColor),
    capacity: lockedCapacity,
    vehicleType: safeType,
    blueprint,
    status: 'active',
    approve: true,
    poolingEnabled: true,
  });
  return { vehicle: createdVehicle, capacity: lockedCapacity };
};

/** The user's vehicle, or an error saying why they cannot offer a ride with it yet. */
export const getReadyUserVehicle = async (userId) => {
  const vehicle = await PoolingVehicle.findOne({ offeredByUserId: userId });
  if (!vehicle) {
    throw new ApiError(403, 'Please register your vehicle first before offering a ride');
  }
  if (!vehicle.approve || vehicle.status !== 'active') {
    throw new ApiError(403, 'Your vehicle is pending admin approval');
  }
  return vehicle;
};

export const createPoolingOffer = async ({ actorRole, actorId, body = {}, offerCharge = null }) => {
  const originLabel = clean(body.originLabel || body.from || body.origin || body.pickupAddress);
  const destinationLabel = clean(body.destinationLabel || body.to || body.destination || body.dropAddress);
  const departureTime = clean(body.departureTime || body.time || '09:00');
  const arrivalTime = clean(body.arrivalTime || '');
  const travelDate = normalizeTravelDate(body.travelDate || body.date || new Date().toISOString().slice(0, 10));

  if (!originLabel || !destinationLabel) {
    throw new ApiError(400, 'Origin (from) and destination (to) locations are required');
  }

  let vehicle = null;
  let capacity = 4;

  if (actorRole === 'driver') {
    const driver = await Driver.findById(actorId)
      .populate('vehicleTypeId', 'name capacity icon_types category')
      .lean();
    if (!driver) throw new ApiError(404, 'Driver not found');
    if (driver.approve !== true) {
      throw new ApiError(403, 'Driver account not approved');
    }
    const resolved = await resolveOrSyncDriverPoolingVehicle(driver);
    vehicle = resolved.vehicle;
    capacity = resolved.capacity;
  } else {
    const userVehicle = await getReadyUserVehicle(actorId);
    vehicle = userVehicle;
    capacity = Math.max(1, Number(userVehicle.capacity || 1));
  }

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
    offeredByUserId: actorRole === 'user' ? actorId : null,
    offeredByDriverId: actorRole === 'driver' ? actorId : null,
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
      allowInstantBooking: body.allowInstantBooking === true,
      allowLuggage: body.allowLuggage !== false,
      womenOnly: Boolean(body.womenOnly),
      autoAssignNearestPickup: true,
      maxDetourKm: Math.max(0, Number(body.maxDetourKm || 5)),
    },
    status: 'active',
    active: true,
    ...(offerCharge ? { offerCharge } : {}),
  });

  return PoolingRoute.findById(route._id).populate('assignedVehicleTypeIds').lean();
};

export const listMyPoolingOffers = async ({ actorRole, actorId }) => {
  await expirePassedOfferedRoutes();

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
  const nowMs = Date.now();

  return routes.map((r) => {
    const rawTripStatus = tripByRoute[String(r._id)] || 'scheduled';
    const tripStatus =
      rawTripStatus === 'scheduled' && (r.status === 'expired' || isOfferRouteExpired(r, nowMs))
        ? 'expired'
        : rawTripStatus;
    return {
      ...r,
      tripStatus,
      isExpired: tripStatus === 'expired' || r.status === 'expired',
      bookings: bookingsByRoute[String(r._id)] || [],
    };
  });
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
    bookingStatus: { $in: ['pending', 'confirmed'] },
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

export const cleanupUserPoolingAssets = async (userId) => {
  if (!userId) return;
  const userVehicles = await PoolingVehicle.find({ offeredByUserId: userId }).select('_id').lean();
  const vehicleIds = userVehicles.map((v) => v._id);

  const userRoutes = await PoolingRoute.find({ offeredByUserId: userId }).select('_id').lean();
  const routeIds = userRoutes.map((r) => r._id);

  if (routeIds.length) {
    const confirmedBookings = await PoolingBooking.find({
      route: { $in: routeIds },
      bookingStatus: { $in: ['pending', 'confirmed'] },
    }).select('_id').lean();
    if (confirmedBookings.length) {
      const bookingIds = confirmedBookings.map((b) => b._id);
      await PoolingBooking.updateMany(
        { _id: { $in: bookingIds } },
        { $set: { bookingStatus: 'cancelled', cancelledAt: new Date(), cancelledBy: 'system' } },
      );
      await PoolingSeatReservation.deleteMany({ booking: { $in: bookingIds } });
    }
    await PoolingRoute.updateMany(
      { _id: { $in: routeIds } },
      { $set: { status: 'paused', active: false } },
    );
  }

  if (vehicleIds.length) {
    await PoolingRoute.updateMany(
      { assignedVehicleTypeIds: { $in: vehicleIds } },
      { $pull: { assignedVehicleTypeIds: { $in: vehicleIds } } },
    );
    await PoolingVehicle.deleteMany({ _id: { $in: vehicleIds } });
  }
};
