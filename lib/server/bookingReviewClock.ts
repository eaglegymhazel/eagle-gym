import "server-only";
import { cache } from "react";

// One clock snapshot per server request, serialized to the client so that the
// initial next-class date renders identically before the price preview arrives.
export const getBookingReviewTime = cache(async () => Date.now());
