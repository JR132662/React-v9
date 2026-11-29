import { convexTest } from "convex-test";
import schema from "../schema";
import { modules } from "../test.setup";
import type { Id } from "../_generated/dataModel";

export function makeTest() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof makeTest>;

/** Creates a user and returns a client that is signed in as that user.
 *  @convex-dev/auth reads the user id from identity.subject ("<userId>|<sessionId>"). */
export async function makeUser(t: T, name = "Test User") {
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", { name, email: `${name.replace(/\s+/g, ".").toLowerCase()}@example.test` })
  );
  return { userId, as: t.withIdentity({ subject: `${userId}|test-session`, name }) };
}

/** Creates a school (workspace) with the given user as admin. */
export async function makeSchool(t: T, ownerId: Id<"users">, name = "Sunshine Security School") {
  return await t.run(async (ctx) => {
    const workspaceId = await ctx.db.insert("workspaces", { name, userId: ownerId, joinCode: "ABC123" });
    await ctx.db.insert("members", { userId: ownerId, workspaceId, role: "admin" });
    const channelId = await ctx.db.insert("channels", { name: "general", workspaceId, createdBy: ownerId });
    return { workspaceId, channelId };
  });
}

export async function addMember(
  t: T,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
  role: "admin" | "instructor" | "student" | "auditor" = "student"
) {
  return await t.run((ctx) => ctx.db.insert("members", { userId, workspaceId, role }));
}
