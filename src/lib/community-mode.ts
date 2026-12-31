// Public data, anonymous counters and moderation have separate permissions.
// A remote database must not turn on resident posting or development review.
const remote = Boolean(process.env.DATABASE_URL?.trim());
export const localReview = process.env.NODE_ENV === "development" && !remote;
export const communityEnabled = localReview || (remote &&
  process.env.OSAN_ENABLE_COMMUNITY === "1" &&
  /^[A-Za-z0-9_-]{43,128}$/.test(process.env.OSAN_REVIEW_TOKEN?.trim() ?? ""));
