import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireMembership } from "./lib/roles";

const timezoneValidator = v.union(v.literal("America/New_York"), v.literal("America/Chicago"));

export const DEFAULT_SETTINGS = {
  timezone: "America/New_York" as const,
  locationMode: "any_florida" as const,
  retakeMaxAttempts: 2,
  retakeWaitHours: 24,
};

async function loadSettings(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  return await ctx.db
    .query("schoolSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
}

export const getTimezone = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId);
    return (await loadSettings(ctx, workspaceId))?.timezone ?? DEFAULT_SETTINGS.timezone;
  },
});

export const getSettings = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    const row = await loadSettings(ctx, workspaceId);
    return {
      dsLicenseNumber: row?.dsLicenseNumber,
      dsLicenseExpiresAt: row?.dsLicenseExpiresAt,
      facilityAddress: row?.facilityAddress,
      timezone: row?.timezone ?? DEFAULT_SETTINGS.timezone,
      locationMode: row?.locationMode ?? DEFAULT_SETTINGS.locationMode,
      retakeMaxAttempts: row?.retakeMaxAttempts ?? DEFAULT_SETTINGS.retakeMaxAttempts,
      retakeWaitHours: row?.retakeWaitHours ?? DEFAULT_SETTINGS.retakeWaitHours,
      updatedAt: row?.updatedAt,
    };
  },
});

export const updateSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    dsLicenseNumber: v.optional(v.string()),
    dsLicenseExpiresAt: v.optional(v.number()),
    facilityAddress: v.optional(
      v.object({ line1: v.string(), line2: v.optional(v.string()), city: v.string(), state: v.literal("FL"), zip: v.string() })
    ),
    timezone: timezoneValidator,
    locationMode: v.union(v.literal("any_florida"), v.literal("licensed_address")),
    retakeMaxAttempts: v.number(),
    retakeWaitHours: v.number(),
  },
  handler: async (ctx, { workspaceId, ...input }) => {
    const { userId } = await requireMembership(ctx, workspaceId, ["admin"]);

    if (!Number.isInteger(input.retakeMaxAttempts) || input.retakeMaxAttempts < 1 || input.retakeMaxAttempts > 5) {
      throw new Error("Exam attempts must be a whole number from 1 to 5");
    }
    if (!Number.isInteger(input.retakeWaitHours) || input.retakeWaitHours < 0 || input.retakeWaitHours > 24 * 30) {
      throw new Error("Retake wait must be a whole number from 0 to 720 hours");
    }
    if (input.dsLicenseExpiresAt !== undefined && !Number.isFinite(input.dsLicenseExpiresAt)) {
      throw new Error("Enter a valid DS license expiry date");
    }
    const address = input.facilityAddress
      ? {
          line1: input.facilityAddress.line1.trim(),
          line2: input.facilityAddress.line2?.trim() || undefined,
          city: input.facilityAddress.city.trim(),
          state: "FL" as const,
          zip: input.facilityAddress.zip.trim(),
        }
      : undefined;
    if (address && !/^\d{5}(-\d{4})?$/.test(address.zip)) throw new Error("ZIP must be 5 digits (or ZIP+4)");
    if (address && (!address.line1 || !address.city)) throw new Error("Street and city are required");
    if (input.locationMode === "licensed_address" && !address) {
      throw new Error("Enter the licensed facility address to require teaching from it");
    }

    const doc = {
      workspaceId,
      dsLicenseNumber: input.dsLicenseNumber?.trim() || undefined,
      dsLicenseExpiresAt: input.dsLicenseExpiresAt,
      facilityAddress: address,
      timezone: input.timezone,
      locationMode: input.locationMode,
      retakeMaxAttempts: input.retakeMaxAttempts,
      retakeWaitHours: input.retakeWaitHours,
      updatedAt: Date.now(),
      updatedBy: userId,
    };
    const existing = await loadSettings(ctx, workspaceId);
    if (existing) await ctx.db.replace(existing._id, doc);
    else await ctx.db.insert("schoolSettings", doc);
    return { success: true };
  },
});
