/** Cheap shape check for a Convex document id taken from a URL, so a mistyped link
 *  shows "not found" instead of crashing on argument validation. */
export function looksLikeConvexId(value: string | undefined): value is string {
  return typeof value === "string" && /^[a-z0-9]{20,40}$/.test(value);
}
