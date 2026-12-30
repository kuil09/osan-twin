// Production writes require persistent storage. Moderation stays local until admin authentication is configured.
export const localReview = process.env.NODE_ENV === "development";
export const communityEnabled = localReview || Boolean(process.env.DATABASE_URL?.trim());
