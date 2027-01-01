// Read-only. Run with node --experimental-strip-types scripts/refresh-osan-rentals.mjs
// Use ESHARE_API_KEY for a key approved for both services, or configure
// ESHARE_LIST_API_KEY and ESHARE_DETAIL_API_KEY separately. Never use a public
// client variable or pass a key on the command line. Only prints review IDs.
import { createRentalAudit } from "../src/lib/live/osan-rentals-api.ts";
import { rentalCheckedAt, rentalPlaces } from "../src/lib/osan-rentals.ts";

const audit = createRentalAudit(rentalPlaces, rentalCheckedAt, {
  listKey: process.env.ESHARE_LIST_API_KEY || process.env.ESHARE_API_KEY,
  detailKey: process.env.ESHARE_DETAIL_API_KEY || process.env.ESHARE_API_KEY,
});

try {
  const result = await audit();
  console.log(JSON.stringify(result, null, 2));
  if (result.review.length) process.exitCode = 2;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
