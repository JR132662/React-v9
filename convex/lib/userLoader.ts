import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export type UserSummary = { _id: Id<"users">; name: string | null; image: string | null };

/** Caches user lookups for one query or mutation, so a page of 50 messages
 *  from 3 people does 3 reads instead of 50. */
export function makeUserLoader(ctx: QueryCtx) {
  const cache = new Map<Id<"users">, Promise<UserSummary>>();
  return {
    summary(userId: Id<"users">): Promise<UserSummary> {
      let hit = cache.get(userId);
      if (!hit) {
        hit = ctx.db.get(userId).then((u) => ({
          _id: userId,
          name: u?.name ?? null,
          image: u?.image ?? null,
        }));
        cache.set(userId, hit);
      }
      return hit;
    },
  };
}
