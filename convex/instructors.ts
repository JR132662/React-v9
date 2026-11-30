import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireMembership } from "./lib/roles";
import { instructorEligibility } from "./lib/eligibility";

const DAY_MS = 86_400_000;

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    const profiles = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId))
      .take(200);
    const now = Date.now();
    return await Promise.all(
      profiles.map(async (profile) => {
        const user = await ctx.db.get(profile.userId);
        return {
          userId: profile.userId,
          name: user?.name ?? null,
          email: user?.email ?? null,
          profile,
          licenseCopyUrl: profile.licenseCopyId ? await ctx.storage.getUrl(profile.licenseCopyId) : null,
          eligibleNow: instructorEligibility(profile, now),
        };
      })
    );
  },
});

export const upsertProfile = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    diLicenseNumber: v.string(),
    diLicenseExpiresAt: v.number(),
    divisionNotifiedAt: v.optional(v.number()),
    licenseCopyId: v.optional(v.id("_storage")),
    qualifications: v.optional(v.string()),
  },
  handler: async (ctx, { workspaceId, userId, ...input }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    if (!member) throw new Error("That person is not a member of this school");

    const diLicenseNumber = input.diLicenseNumber.trim();
    if (!diLicenseNumber) throw new Error("DI license number is required");
    if (!Number.isFinite(input.diLicenseExpiresAt)) throw new Error("Enter a valid DI license expiry date");
    if (input.divisionNotifiedAt !== undefined) {
      if (!Number.isFinite(input.divisionNotifiedAt)) throw new Error("Enter a valid Division notice date");
      // One day of slack so a date picked in Florida isn't rejected because of time zones.
      if (input.divisionNotifiedAt > Date.now() + DAY_MS) throw new Error("The Division notice date can't be in the future");
    }

    const existing = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    const doc = {
      workspaceId,
      userId,
      diLicenseNumber,
      diLicenseExpiresAt: input.diLicenseExpiresAt,
      divisionNotifiedAt: input.divisionNotifiedAt,
      licenseCopyId: input.licenseCopyId ?? existing?.licenseCopyId,
      qualifications: input.qualifications?.trim() || undefined,
      updatedAt: Date.now(),
    };
    if (existing) await ctx.db.replace(existing._id, doc);
    else await ctx.db.insert("instructorProfiles", doc);
    if (input.licenseCopyId && existing?.licenseCopyId && existing.licenseCopyId !== input.licenseCopyId) {
      await ctx.storage.delete(existing.licenseCopyId);
    }

    if (member.role !== "admin" && member.role !== "instructor") {
      await ctx.db.patch(member._id, { role: "instructor" });
    }
    return { success: true };
  },
});

export const generateLicenseUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    return await ctx.storage.generateUploadUrl();
  },
});
