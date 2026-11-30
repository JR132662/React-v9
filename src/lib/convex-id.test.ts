import { expect, test } from "vitest";
import { looksLikeConvexId } from "./convex-id";

test("accepts Convex-shaped ids and rejects junk", () => {
  expect(looksLikeConvexId("jd7f3k2m9q8w4e5r6t7y8u9i0o1p2a3s")).toBe(true);
  expect(looksLikeConvexId("not-an-id")).toBe(false);
  expect(looksLikeConvexId("ABC123")).toBe(false);
  expect(looksLikeConvexId("")).toBe(false);
  expect(looksLikeConvexId(undefined)).toBe(false);
});
