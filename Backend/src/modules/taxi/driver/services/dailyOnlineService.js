/**
 * A driver gets a fixed number of online hours per India calendar day.
 *
 * Going online starts the clock, going offline pauses it, and what is left can
 * be used later the same day. At 12 AM IST the day ends: the driver is put
 * offline and the next day starts with the full hours again.
 * The admin sets the hours (Settings > Wallet); 0 means no limit.
 */
import { Driver } from '../models/Driver.js';
import { getWalletSettings } from '../../services/appSettingsService.js';
import { buildDriverTodaySummaryFromDocument, mergeOnlineSessionIntoTracking } from './driverTodaySummaryService.js';
import { sendPushNotificationToEntities } from '../../services/pushNotificationService.js';

const HOUR_MS = 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * HOUR_MS;
const SWEEP_INTERVAL_MS = 60 * 1000;

export const istDate = (now) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const nextIstMidnight = (now) => new Date(new Date(`${istDate(now)}T00:00:00+05:30`).getTime() + 24 * HOUR_MS);

/** Time used today, including the session still running. A record from another day counts as nothing. */
const usedMs = (daily, now) => {
  if (daily?.date !== istDate(now)) return 0;
  const running = daily.startedAt ? Math.max(0, now - new Date(daily.startedAt)) : 0;
  return Number(daily.usedMs || 0) + running;
};

export const startSession = (daily, now) => {
  const sameDay = daily?.date === istDate(now);
  return { date: istDate(now), usedMs: sameDay ? Number(daily.usedMs || 0) : 0, startedAt: (sameDay && daily.startedAt) || now };
};

export const stopSession = (daily, now, limitMs) => ({
  date: istDate(now),
  usedMs: limitMs > 0 ? Math.min(limitMs, usedMs(daily, now)) : usedMs(daily, now),
  startedAt: null,
});

/** What the driver app shows. */
export const onlineHoursStatus = (daily, now, limitMs) => {
  if (limitMs <= 0) return { limited: false };
  const used = Math.min(limitMs, usedMs(daily, now));
  const remaining = limitMs - used;
  const running = daily?.date === istDate(now) && Boolean(daily.startedAt);
  return {
    limited: true,
    date: istDate(now),
    limitSeconds: Math.round(limitMs / 1000),
    usedSeconds: Math.round(used / 1000),
    remainingSeconds: Math.round(remaining / 1000),
    canGoOnline: remaining > 0,
    autoOfflineAt: running ? new Date(Math.min(now.getTime() + remaining, nextIstMidnight(now).getTime())) : null,
    resetsAt: nextIstMidnight(now),
  };
};

/** Why a driver who is online must now be put offline, or null. */
export const offlineReason = (daily, now, limitMs) => {
  if (limitMs <= 0 || !daily?.date) return null;
  if (daily.date !== istDate(now)) return 'day_ended';
  return usedMs(daily, now) >= limitMs ? 'hours_used' : null;
};

export const getDailyLimitMs = async () => {
  const hours = Number((await getWalletSettings())?.driver_daily_online_hours ?? 12);
  return Number.isFinite(hours) && hours > 0 ? Math.min(24, hours) * HOUR_MS : 0;
};

const MESSAGES = {
  day_ended: 'The day has ended, so you are now offline. Go online again to start today.',
  hours_used: 'You have used your online hours for today. You can go online again after 12 AM.',
};

export const sweepDriverOnlineHours = async (emitToDriver) => {
  const limitMs = await getDailyLimitMs();
  if (limitMs <= 0) return;
  const now = new Date();
  // A driver on a trip finishes it first and is put offline on the next sweep.
  // Only the clock is needed for most drivers; the whole document is loaded just
  // for the few being put offline.
  const online = await Driver.find({ isOnline: true, isOnRide: { $ne: true } }).select('dailyOnline').lean();

  for (let driver of online) {
    // Online since before this feature (or without a running clock): count from now.
    if (!driver.dailyOnline?.date || (driver.dailyOnline.date === istDate(now) && !driver.dailyOnline.startedAt)) {
      await Driver.updateOne({ _id: driver._id }, { dailyOnline: startSession(driver.dailyOnline, now) });
      continue;
    }
    const reason = offlineReason(driver.dailyOnline, now, limitMs);
    if (!reason) continue;
    driver = await Driver.findById(driver._id);
    if (!driver) continue;

    const tracking = mergeOnlineSessionIntoTracking(driver.incentiveTracking || {}, driver.incentiveTracking?.currentOnlineStartedAt, now);
    const daily = reason === 'day_ended' ? { date: istDate(now), usedMs: 0, startedAt: null } : stopSession(driver.dailyOnline, now, limitMs);
    const result = await Driver.updateOne(
      { _id: driver._id, isOnline: true, isOnRide: { $ne: true } },
      {
        isOnline: false,
        dailyOnline: daily,
        incentiveTracking: { ...tracking, currentOnlineStartedAt: null },
        todaySummary: buildDriverTodaySummaryFromDocument(driver),
      },
    );
    if (!result.modifiedCount) continue;

    emitToDriver(driver._id, 'driver:auto-offline', { reason, message: MESSAGES[reason], onlineHours: onlineHoursStatus(daily, now, limitMs) });
    sendPushNotificationToEntities({
      driverIds: [String(driver._id)],
      title: 'You are now offline',
      body: MESSAGES[reason],
      data: { type: 'driver_auto_offline', reason },
    }).catch((error) => console.error('Auto offline push failed', String(driver._id), error.message));
  }
};

let sweepTimer = null;
export const startDriverOnlineHoursLoop = (emitToDriver) => {
  if (sweepTimer) return;
  const run = () => sweepDriverOnlineHours(emitToDriver).catch((error) => console.error('Driver online hours sweep failed', error));
  sweepTimer = setInterval(run, SWEEP_INTERVAL_MS);
  sweepTimer.unref?.();
  run();
};
