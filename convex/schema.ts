import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";
 
const schema = defineSchema({
  ...authTables,
  workspaces: defineTable({
    name: v.string(),
    userId: v.id("users"),
    joinCode: v.string(),
  }).index("by_join_code", ["joinCode"]),

  userSettings: defineTable({
    userId: v.id("users"),
    phone: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  }).index("by_user_id", ["userId"]),

  members: defineTable({
    userId: v.id("users"),
    workspaceId: v.id("workspaces"),
    role: v.union(v.literal("admin"), v.literal("instructor"), v.literal("student"), v.literal("auditor")),
    muted: v.optional(v.boolean()),
    notificationLevel: v.optional(
      v.union(v.literal("all"), v.literal("mentions"), v.literal("none"))
    ),
  })
  .index("by_User_Id", ["userId"])
  .index("by_Workspace_Id", ["workspaceId"])
  .index("by_workspace_id_user_id", ["workspaceId", "userId"])
  .index("by_workspace_role", ["workspaceId", "role"]),
  channels: defineTable({
    name: v.string(),
    workspaceId: v.id("workspaces"),
  createdBy: v.id("users"),
  }).index("by_workspace_id", ["workspaceId"]),

  messages: defineTable({
    channelId: v.id("channels"),
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    body: v.optional(v.string()),
    imageId: v.optional(v.id("_storage")),
    parentMessageId: v.optional(v.id("messages")),
    // Thread counters, kept on top-level messages only (maintained by messages.send/remove)
    replyCount: v.optional(v.number()),
    lastReplyAt: v.optional(v.number()),
    lastReplyId: v.optional(v.id("messages")),
    reactions: v.optional(
      v.array(
        v.object({
          emoji: v.string(),
          userId: v.id("users"),
        })
      )
    ),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_channel_id", ["channelId"])
    .index("by_parent_message_id", ["parentMessageId"])
    .index("by_channel_parent_createdAt", ["channelId", "parentMessageId", "createdAt"])
    .index("by_workspace_createdAt", ["workspaceId", "createdAt"])
    .index("by_workspace_user_createdAt", ["workspaceId", "userId", "createdAt"]),

  directConversations: defineTable({
    workspaceId: v.id("workspaces"),
    userIdA: v.id("users"),
    userIdB: v.id("users"),
    createdAt: v.number(),
    lastReadAtA: v.optional(v.number()),
    lastReadAtB: v.optional(v.number()),
  })
    .index("by_workspace_user_pair", ["workspaceId", "userIdA", "userIdB"])
    .index("by_workspace_user_a", ["workspaceId", "userIdA"])
    .index("by_workspace_user_b", ["workspaceId", "userIdB"]),

  directMessages: defineTable({
    conversationId: v.id("directConversations"),
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    body: v.optional(v.string()),
    imageId: v.optional(v.id("_storage")),
    reactions: v.optional(
      v.array(
        v.object({
          emoji: v.string(),
          userId: v.id("users"),
        })
      )
    ),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_conversation_id", ["conversationId"])
    .index("by_workspace_createdAt", ["workspaceId", "createdAt"]),

  notifications: defineTable({
    userId: v.id("users"),
    workspaceId: v.id("workspaces"),
    type: v.union(v.literal("dm"), v.literal("mention")),
    fromUserId: v.optional(v.id("users")),
    channelId: v.optional(v.id("channels")),
    conversationId: v.optional(v.id("directConversations")),
    messageId: v.optional(v.id("messages")),
    directMessageId: v.optional(v.id("directMessages")),
    preview: v.optional(v.string()),
    createdAt: v.number(),
    readAt: v.optional(v.number()),
  })
    .index("by_user_workspace_createdAt", ["userId", "workspaceId", "createdAt"])
    .index("by_user_workspace_readAt", ["userId", "workspaceId", "readAt"]),

  schoolSettings: defineTable({
    workspaceId: v.id("workspaces"),
    dsLicenseNumber: v.optional(v.string()),
    dsLicenseExpiresAt: v.optional(v.number()),
    facilityAddress: v.optional(
      v.object({
        line1: v.string(),
        line2: v.optional(v.string()),
        city: v.string(),
        state: v.literal("FL"),
        zip: v.string(),
      })
    ),
    timezone: v.union(v.literal("America/New_York"), v.literal("America/Chicago")),
    locationMode: v.union(v.literal("any_florida"), v.literal("licensed_address")),
    retakeMaxAttempts: v.number(),
    retakeWaitHours: v.number(),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  }).index("by_workspace", ["workspaceId"]),

  instructorProfiles: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    diLicenseNumber: v.string(),
    diLicenseExpiresAt: v.number(),
    divisionNotifiedAt: v.optional(v.number()),
    licenseCopyId: v.optional(v.id("_storage")),
    qualifications: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_workspace_user", ["workspaceId", "userId"]),

  cohorts: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    startDate: v.number(),
    endDate: v.number(),
    capacity: v.number(),
    status: v.union(v.literal("scheduled"), v.literal("in_progress"), v.literal("completed"), v.literal("cancelled")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_workspace_start", ["workspaceId", "startDate"]),

  sessions: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    kind: v.union(v.literal("lecture"), v.literal("exam")),
    startsAt: v.number(),
    endsAt: v.number(),
    moduleNumbers: v.array(v.number()),
    instructorUserId: v.id("users"),
    status: v.union(v.literal("scheduled"), v.literal("cancelled")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_cohort_start", ["cohortId", "startsAt"])
    .index("by_workspace_start", ["workspaceId", "startsAt"])
    .index("by_instructor_start", ["instructorUserId", "startsAt"]),

  enrollments: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    userId: v.id("users"),
    source: v.union(v.literal("manual"), v.literal("webhook")),
    externalOrderId: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("withdrawn")),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_cohort", ["cohortId"])
    .index("by_user", ["userId"])
    .index("by_user_workspace", ["userId", "workspaceId"])
    .index("by_cohort_user", ["cohortId", "userId"]),

  invites: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    email: v.string(), // lowercased
    name: v.string(),
    phone: v.optional(v.string()),
    tokenHash: v.string(), // SHA-256 of the emailed token; the token itself is never stored
    source: v.union(v.literal("webhook"), v.literal("manual")),
    externalOrderId: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("revoked")),
    expiresAt: v.number(),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
    acceptedAt: v.optional(v.number()),
    acceptedBy: v.optional(v.id("users")),
    emailStatus: v.union(v.literal("queued"), v.literal("sent"), v.literal("failed"), v.literal("not_configured")),
    emailError: v.optional(v.string()),
    emailSentAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_order", ["externalOrderId"])
    .index("by_cohort", ["cohortId"]),

  studentProfiles: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    legalName: v.optional(v.string()),
    phone: v.optional(v.string()),
    idType: v.optional(
      v.union(
        v.literal("fl_driver_license"),
        v.literal("fl_id_card"),
        v.literal("other_state_driver_license"),
        v.literal("other_state_id_card"),
        v.literal("us_passport"),
        v.literal("us_passport_card"),
        v.literal("military_id"),
        v.literal("permanent_resident_card")
      )
    ),
    idImageId: v.optional(v.id("_storage")), // private; never returned to the student
    selfieImageId: v.optional(v.id("_storage")), // private; never returned to the student
    idSubmittedAt: v.optional(v.number()),
    deviceCheckedAt: v.optional(v.number()),
    rulesVersion: v.optional(v.string()),
    rulesAcceptedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_workspace_user", ["workspaceId", "userId"])
    .index("by_id_image", ["idImageId"])
    .index("by_selfie_image", ["selfieImageId"]),
});
 
export default schema;