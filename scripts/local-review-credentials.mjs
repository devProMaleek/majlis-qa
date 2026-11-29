import { randomBytes } from "node:crypto";

export function requireLocalReviewPassword(value) {
  if (
    typeof value !== "string" ||
    value.trim().length < 12 ||
    value.length > 1024
  )
    throw new Error(
      "Set a valid TEST_REVIEW_PASSWORD in the ignored local test environment. Run backend:env, then backend:seed.",
    );
  return value;
}

export function getOrCreateLocalReviewPassword(value) {
  return value === undefined
    ? randomBytes(32).toString("base64url")
    : requireLocalReviewPassword(value);
}
