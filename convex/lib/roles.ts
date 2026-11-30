import { v } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { auth } from "../auth";

export const ROLES = ["admin", "instructor", "student", "auditor"] as const;
export type Role = (typeof ROLES)[number];
export const STAFF: readonly Role[] = ["admin", "instructor"];
/** Roles that may read every class record. Auditors are read-only: mutations stay admin-only.
 *  TODO(Plan 7): auditor access becomes a time-limited grant instead of a standing role. */
export const READ_ALL: readonly Role[] = ["admin", "instructor", "auditor"];

export const roleValidator = v.union(
  v.literal("admin"),
  v.literal("instructor"),
  v.literal("student"),
  v.literal("auditor")
);

/** Throws unless the caller is signed in, belongs to the school and (if `allowed`
 *  is given) has one of those roles. Works with query and mutation contexts. */
export async function requireMembership(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  allowed?: readonly Role[]
): Promise<{ userId: Id<"users">; member: Doc<"members"> }> {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Not authenticated");

  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
  if (!member) throw new Error("Not authorized");
  if (allowed && !allowed.includes(member.role as Role)) throw new Error("Not authorized");

  return { userId, member };
}

export function isStaff(member: Doc<"members">): boolean {
  return STAFF.includes(member.role as Role);
}

export function canReadAll(member: Doc<"members">): boolean {
  return READ_ALL.includes(member.role as Role);
}
