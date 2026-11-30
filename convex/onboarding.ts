import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { requireMembership } from "./lib/roles";
import { onboardingSteps, normalizeUsPhone, RULES_VERSION } from "./lib/onboarding";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_UPLOAD_AGE_MS = 60 * 60 * 1000;

const idTypeValidator = v.union(
  v.literal("fl_driver_license"),
  v.literal("fl_id_card"),
  v.literal("other_state_driver_license"),
  v.literal("other_state_id_card"),
  v.literal("us_passport"),
  v.literal("us_passport_card"),
  v.literal("military_id"),
  v.literal("permanent_resident_card")
);

async function loadProfile(ctx: QueryCtx, workspaceId: Id<"workspaces">, userId: Id<"users">) {
  return await ctx.db
    .query("studentProfiles")
    .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
}

async function requireStudent(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  return await requireMembership(ctx, workspaceId, ["student"]);
}

/** Where to send a signed-in user who opens the school. */
export const nextStep = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }): Promise<"signin" | "none" | "staff" | "onboarding" | "home"> => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return "signin";
    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    if (!member) return "none";
    if (member.role !== "student") return "staff";
    return onboardingSteps(await loadProfile(ctx, workspaceId, userId)).complete ? "home" : "onboarding";
  },
});

/** The caller's own onboarding state. Never includes the ID or selfie storage IDs. */
export const getMine = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    const p = await loadProfile(ctx, workspaceId, userId);
    return {
      steps: onboardingSteps(p),
      legalName: p?.legalName ?? null,
      phone: p?.phone ?? null,
      idType: p?.idType ?? null,
      idSubmittedAt: p?.idSubmittedAt ?? null,
    };
  },
});

type ProfilePatch = Partial<Omit<Doc<"studentProfiles">, "_id" | "_creationTime" | "workspaceId" | "userId" | "updatedAt">>;

/** Creates or patches the caller's profile; returns the previous row (or null). */
async function upsert(ctx: MutationCtx, workspaceId: Id<"workspaces">, userId: Id<"users">, patch: ProfilePatch) {
  const existing = await loadProfile(ctx, workspaceId, userId);
  const updatedAt = Date.now();
  if (existing) await ctx.db.patch(existing._id, { ...patch, updatedAt });
  else await ctx.db.insert("studentProfiles", { workspaceId, userId, ...patch, updatedAt });
  return existing;
}

export const saveProfile = mutation({
  args: { workspaceId: v.id("workspaces"), legalName: v.string(), phone: v.string() },
  handler: async (ctx, { workspaceId, legalName, phone }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    const name = legalName.trim().replace(/\s+/g, " ");
    if (name.length < 3 || !name.includes(" ")) throw new ConvexError("Enter your full legal name as it appears on your ID");
    const normalized = normalizeUsPhone(phone);
    if (!normalized) throw new ConvexError("Enter a 10-digit U.S. phone number");
    await upsert(ctx, workspaceId, userId, { legalName: name, phone: normalized });
    return { success: true };
  },
});

export const generateUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireStudent(ctx, workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const submitId = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    idType: idTypeValidator,
    idImageId: v.id("_storage"),
    selfieImageId: v.id("_storage"),
  },
  handler: async (ctx, { workspaceId, idType, idImageId, selfieImageId }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    if (idImageId === selfieImageId) throw new ConvexError("Use two different photos for your ID and selfie");
    for (const id of [idImageId, selfieImageId]) {
      const meta = await ctx.db.system.get(id);
      if (!meta || !meta.contentType?.startsWith("image/")) throw new ConvexError("Upload a photo (image file)");
      if (meta.size > MAX_IMAGE_BYTES) throw new ConvexError("Each photo must be under 10 MB");
      // Only freshly uploaded files may be attached, so old file IDs can't be replayed.
      if (Date.now() - meta._creationTime > MAX_UPLOAD_AGE_MS) throw new ConvexError("Upload a new photo");
      const usedAsId = await ctx.db.query("studentProfiles").withIndex("by_id_image", (q) => q.eq("idImageId", id)).collect();
      const usedAsSelfie = await ctx.db.query("studentProfiles").withIndex("by_selfie_image", (q) => q.eq("selfieImageId", id)).collect();
      if ([...usedAsId, ...usedAsSelfie].some((row) => row.userId !== userId)) throw new ConvexError("Upload a new photo");
    }
    const previous = await upsert(ctx, workspaceId, userId, { idType, idImageId, selfieImageId, idSubmittedAt: Date.now() });
    for (const old of [previous?.idImageId, previous?.selfieImageId]) {
      if (old && old !== idImageId && old !== selfieImageId) await ctx.storage.delete(old);
    }
    return { success: true };
  },
});

export const recordDeviceCheck = mutation({
  args: { workspaceId: v.id("workspaces"), camera: v.boolean(), microphone: v.boolean() },
  handler: async (ctx, { workspaceId, camera, microphone }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    if (!camera) throw new ConvexError("Your camera must work to take this class");
    if (!microphone) throw new ConvexError("Your microphone must work to take this class");
    await upsert(ctx, workspaceId, userId, { deviceCheckedAt: Date.now() });
    return { success: true };
  },
});

export const acceptRules = mutation({
  args: { workspaceId: v.id("workspaces"), rulesVersion: v.string() },
  handler: async (ctx, { workspaceId, rulesVersion }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    if (rulesVersion !== RULES_VERSION) throw new ConvexError("Please reload the page to read the latest class rules");
    await upsert(ctx, workspaceId, userId, { rulesVersion, rulesAcceptedAt: Date.now() });
    return { success: true };
  },
});
