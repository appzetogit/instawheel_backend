// One-off: move base64 pictures stored inside documents out to files.
// Safe to re-run. Take a mongodump first. Usage (from Backend/): node scripts/migrate-inline-images.js
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { storeInlineImage } from '../src/utils/fileUpload.js';

const TARGETS = [
  ['taxivehicles', ['image', 'icon', 'map_icon'], 'vehicles'],
  ['taxirides', ['vehicleIconUrl'], 'vehicles'],
  ['deliveries', ['vehicleIconUrl'], 'vehicles'],
  ['taxidrivers', ['profileImage'], 'profiles'],
  ['taxiusers', ['profileImage'], 'profiles'],
];

if (!env.publicBackendUrl) {
  throw new Error('Set PUBLIC_BACKEND_URL first: the mobile apps need absolute image URLs');
}

await mongoose.connect(env.mongoUri, { dbName: env.mongoDbName, autoIndex: false });
const stored = new Map(); // one file per distinct picture

for (const [name, fields, folder] of TARGETS) {
  const collection = mongoose.connection.collection(name);
  let updated = 0;
  const cursor = collection.find(
    { $or: fields.map((field) => ({ [field]: /^data:image\// })) },
    { projection: Object.fromEntries(fields.map((field) => [field, 1])) },
  );
  for await (const doc of cursor) {
    const $set = {};
    for (const field of fields) {
      const value = doc[field];
      if (!String(value || '').startsWith('data:image/')) continue;
      if (!stored.has(value)) stored.set(value, await storeInlineImage(value, folder));
      if (stored.get(value) !== value) $set[field] = stored.get(value);
    }
    if (Object.keys($set).length) {
      await collection.updateOne({ _id: doc._id }, { $set });
      updated += 1;
    }
  }
  console.log(`${name}: ${updated} documents updated`);
}

console.log(`${stored.size} distinct pictures`);
await mongoose.disconnect();
