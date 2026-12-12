import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { storeInlineImage } from '../src/utils/fileUpload.js';
import { isDriverNearPickup } from '../src/modules/taxi/services/dispatchService.js';
import { trimRoutePath } from '../../frontend/src/modules/shared/utils/routeProgress.js';

test('an inline picture becomes a small file URL; anything else is left alone', async () => {
  const png = await sharp({ create: { width: 1600, height: 800, channels: 4, background: '#f00' } }).png().toBuffer();
  const url = await storeInlineImage(`data:image/png;base64,${png.toString('base64')}`, 'test-tmp');
  assert.match(url, /\/uploads\/test-tmp\/img-.+\.webp$/);
  const file = path.resolve('uploads', url.split('/uploads/')[1]);
  assert.equal((await sharp(await fs.readFile(file)).metadata()).width, 600);
  await fs.rm(path.resolve('uploads/test-tmp'), { recursive: true, force: true });

  for (const value of ['', undefined, 'https://x/y.png', 'data:image/svg+xml;base64,PHN2Zz4=']) {
    assert.equal(await storeInlineImage(value, 'test-tmp'), value);
  }
});

test('only drivers within the search radius (by position or route anchor) are matched', () => {
  const pickup = [75.85, 22.72];
  const at = (lat) => ({ coordinates: [75.85, lat] });
  assert.equal(isDriverNearPickup({ location: at(22.73) }, pickup, 3000), true);
  assert.equal(isDriverNearPickup({ location: at(23.0) }, pickup, 3000), false);
  assert.equal(isDriverNearPickup({ location: at(23.0), routeBooking: { anchorLocation: at(22.72) } }, pickup, 3000), true);
});

test('a position between two far-apart points is still on the route', () => {
  const route = [{ lat: 22, lng: 75 }, { lat: 22, lng: 75.01 }, { lat: 22, lng: 75.02 }];
  assert.equal(trimRoutePath(route, { lat: 22.0002, lng: 75.005 }, 60).length, 3);
  assert.equal(trimRoutePath(route, { lat: 22.002, lng: 75.005 }, 60), null);
  assert.equal(trimRoutePath(route, { lat: 22, lng: 75.03 }, 2000).length, 1);
});
