# Sunshine Security School: Plan 1 (Foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the SpiritRealm codebase into a clean, fast, tested base for Sunshine Security School. This plan removes the church features, fixes the open LiveKit token hole, bounds every unbounded database read the app still uses, adds security headers, and sets up automated tests and CI.

**Architecture:** Next.js 16 App Router frontend, Convex backend (database, auth, real-time). We delete unused features outright instead of hiding them. Server-side queries get hard read limits, plus denormalized counters where a count used to need a full scan. Tests use Vitest with `convex-test`, which runs Convex functions in memory with no deployment needed.

**Tech Stack:** Next.js 16, React 19, Convex 1.31, @convex-dev/auth, Vitest, convex-test, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-28-sunshine-security-school-design.md` (sections 11, 12, 13, 14).

**Not in this plan (later plans):** splitting the 2,424-line channel page (Plan 3 reworks chat into cohort chat), Sentry (Plan 3), bundle and Lighthouse budgets (Plan 8), removing the `events` table (Plan 2 replaces it with `sessions`).

---

## File map

| Action | Path | Responsibility |
|---|---|---|
| Create | `vitest.config.ts` | Test runner config |
| Create | `convex/test.setup.ts` | Module glob for convex-test |
| Create | `convex/testing/fixtures.ts` | Test helpers: users, school, membership |
| Create | `convex/*.test.ts` (several) | Tests next to the code they cover |
| Create | `convex/lib/userLoader.ts` | Per-request cached user lookups |
| Create | `convex/migrations.ts` | One-off backfill of thread counters |
| Create | `src/lib/brand.ts` | One place for the school name |
| Create | `.github/workflows/ci.yml` | Lint, typecheck, test, build |
| Modify | `convex/schema.ts` | Drop curriculum/voice tables, add join-code index, thread counters |
| Modify | `convex/messages.ts` | Thread counters, bounded replies, remove unused query |
| Modify | `convex/directMessages.ts` | Remove unused unbounded query, bound conversation list |
| Modify | `convex/notifications.ts` | Bounded unread count and mark-all-read |
| Modify | `convex/workspaces.ts` | Join by index |
| Modify | `convex/events.ts` | Require membership, upcoming only, bounded |
| Modify | `next.config.ts` | Security headers, package import optimization |
| Modify | `src/app/layout.tsx`, `src/features/auth/components/signin-card.tsx`, `package.json`, `README.md` | Rebrand |
| Modify | `src/app/workspaces/[workspaceId]/sidebar.tsx`, `workspace-sidebar.tsx`, `toolbar.tsx`, `src/components/modals.tsx`, `src/i18n/resources.ts` | Remove references to deleted features |
| Delete | `src/app/api/ai/chat/`, `src/features/ai-assistant/` | AI assistant |
| Delete | `src/app/workspaces/[workspaceId]/learn-now/`, `.../courses/`, `convex/curriculum.ts`, `convex/curriculumComments.ts` | Church curriculum |
| Delete | `src/app/workspaces/[workspaceId]/voice-channels/`, `src/features/voice-channels/`, `src/hooks/use-voice-channel-id.ts`, `convex/voiceChannels.ts`, `src/app/api/livekit/` | Voice channels and the unauthenticated token route |
| Delete | `sampleData.jsonl` | Convex starter leftovers |

---

### Task 1: Branch and snapshot the current work

The working tree holds a lot of uncommitted SpiritRealm work (events, i18n, translation). Snapshot it on a branch so everything later is a clean, reversible diff.

**Files:** none changed.

- [ ] **Step 1: Create the branch**

Run:
```bash
git checkout -b sunshine/plan-1-foundation
```
Expected: `Switched to a new branch 'sunshine/plan-1-foundation'`

- [ ] **Step 2: Make sure no secrets get committed**

Run: `git check-ignore .env.local`
Expected: prints `.env.local`. If nothing prints, add `.env.local` to `.gitignore` before continuing.

- [ ] **Step 3: Commit the snapshot**

```bash
git add -A
git commit -m "chore: snapshot SpiritRealm work before Sunshine Security School repurpose

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
Expected: one commit containing the previously modified and untracked files (events, i18n, translate, calendar, docs).

---

### Task 2: Test infrastructure

**Files:**
- Create: `vitest.config.ts`
- Create: `convex/test.setup.ts`
- Create: `convex/testing/fixtures.ts`
- Create: `convex/smoke.test.ts`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Install test dependencies**

Run:
```bash
npm install --save-dev vitest@3 convex-test@0.0.38 @edge-runtime/vm@5
```
Expected: installs without peer-dependency errors. If npm says `convex-test@0.0.38` doesn't exist, run `npm view convex-test version` and install the latest 0.0.x version shown.

- [ ] **Step 2: Add the Vitest config**

Create `vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test"] } },
    include: ["convex/**/*.test.ts", "src/**/*.test.ts"],
  },
});
```

- [ ] **Step 3: Add the convex-test module glob**

Create `convex/test.setup.ts`. The double-dot file name keeps Convex from deploying it.
```ts
/// <reference types="vite/client" />
export const modules = import.meta.glob("./**/!(*.*.*)*.*s");
```

- [ ] **Step 4: Add test fixtures**

Create `convex/testing/fixtures.ts`:
```ts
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

export async function addMember(t: T, workspaceId: Id<"workspaces">, userId: Id<"users">) {
  return await t.run((ctx) => ctx.db.insert("members", { userId, workspaceId, role: "member" }));
}
```

- [ ] **Step 5: Write a smoke test**

Create `convex/smoke.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures";

test("a member can list channels in their school", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "Admin One");
  const { workspaceId } = await makeSchool(t, userId);

  const channels = await as.query(api.channels.get, { workspaceId });

  expect(channels.map((c) => c.name)).toEqual(["general"]);
});
```

- [ ] **Step 6: Add npm scripts**

In `package.json`, replace the `"scripts"` block with:
```json
  "scripts": {
    "dev": "next dev --webpack",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  },
```

- [ ] **Step 7: Run the smoke test**

Run: `npm test`
Expected: `1 passed`. If `channels.get` returns a different shape, read `convex/channels.ts:25-46` and adjust only the assertion so it matches the channel names. Don't change production code here.

- [ ] **Step 8: Commit**

```bash
git add vitest.config.ts convex/test.setup.ts convex/testing/fixtures.ts convex/smoke.test.ts package.json package-lock.json
git commit -m "test: add Vitest and convex-test infrastructure

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Remove the AI assistant

The spec drops it: a chatbot during class or the exam is an integrity risk. Translation (`/api/ai/translate`) stays.

**Files:**
- Delete: `src/app/api/ai/chat/`, `src/features/ai-assistant/`
- Modify: `src/components/modals.tsx`, `src/app/workspaces/[workspaceId]/workspace-sidebar.tsx`

- [ ] **Step 1: Delete the files**

```bash
git rm -r src/app/api/ai/chat src/features/ai-assistant
```

- [ ] **Step 2: Update `src/components/modals.tsx`**

Replace the whole file with:
```tsx
"use client";

import { CreateWorkspaceModal } from "@/features/workspaces/components/create-workspace-modal";
import { CreateDmModal } from "@/features/direct-messages/components/create-dm-modal";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function Modals() {
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const isWorkspaceRoute = pathname.startsWith("/workspaces/");

  return (
    <>
      <CreateWorkspaceModal />
      {isWorkspaceRoute ? <CreateDmModal /> : null}
    </>
  );
}
```

- [ ] **Step 3: Update `workspace-sidebar.tsx` (AI parts only)**

In `src/app/workspaces/[workspaceId]/workspace-sidebar.tsx`:
- Delete line 30: `import { useAiAssistantModal } from "@/features/ai-assistant/store/use-ai-assistant-modal";`
- Delete line 41: `const { setOpen: setAiOpen } = useAiAssistantModal();`
- Delete the `<SideBarItem label="Ai Assistant" ... onClick={() => setAiOpen(true)} />` block (lines 135-140).
- Remove `Atom` from the `lucide-react` import on line 8.

- [ ] **Step 4: Verify nothing references it**

Run: `git grep -n "ai-assistant\|AiAssistant\|api/ai/chat" -- src`
Expected: no output.

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: no errors from the files above. Errors about `api.curriculum` or `api.voiceChannels` are fine; Tasks 4 and 5 fix those.

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "feat: remove AI assistant (exam integrity risk)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Remove Learn Now, Courses, and the curriculum tables

**Files:**
- Delete: `src/app/workspaces/[workspaceId]/learn-now/`, `src/app/workspaces/[workspaceId]/courses/`, `convex/curriculum.ts`, `convex/curriculumComments.ts`
- Modify: `convex/schema.ts`, `src/app/workspaces/[workspaceId]/sidebar.tsx`, `workspace-sidebar.tsx`, `toolbar.tsx`, `src/i18n/resources.ts`

- [ ] **Step 1: Delete the files**

```bash
git rm -r "src/app/workspaces/[workspaceId]/learn-now" "src/app/workspaces/[workspaceId]/courses" convex/curriculum.ts convex/curriculumComments.ts
```

- [ ] **Step 2: Remove the tables from `convex/schema.ts`**

Delete the whole `curriculumPosts: defineTable({...})...` block and the whole `curriculumComments: defineTable({...})...` block, including their `.index(...)` chains. Leave every other table unchanged.

- [ ] **Step 3: Remove the Courses button from `sidebar.tsx`**

In `src/app/workspaces/[workspaceId]/sidebar.tsx`:
- Change the icon import to: `import { Bell, Home, MessagesSquare, MoreHorizontal, CalendarDays } from "lucide-react";`
- Delete the `<SideBarButton icon={Film} label="Courses" ... />` block.

- [ ] **Step 4: Remove Learn Now from `workspace-sidebar.tsx`**

Delete the `<SideBarItem label="Learn Now" ... href={`/workspaces/${workspaceId}/learn-now`} />` block. Remove `Book` from the `lucide-react` import.

- [ ] **Step 5: Remove curriculum search from `toolbar.tsx`**

In `src/app/workspaces/[workspaceId]/toolbar.tsx`:
- Remove `BookOpen,` from the `lucide-react` import (line 27).
- Delete line 70: `const curriculumPosts = useQuery(api.curriculum.listByWorkspace, { workspaceId });`
- On line 115 change the union to: `type: "channel" | "user" | "channelMessage" | "dm";`
- Delete the whole `for (const p of curriculumPosts ?? []) { ... }` loop (lines 170-189).
- On line 232 change the dependency array to:
```ts
    }, [channels, members, messageResults?.channelMessages, messageResults?.directMessages, normalizedQuery, query, router, workspaceId]);
```
- If `stripHtml` is now unused in the file (check with `git grep -n stripHtml -- "src/app/workspaces/[workspaceId]/toolbar.tsx"`), delete its `const stripHtml = React.useCallback(...)` definition too.

- [ ] **Step 6: Update the search strings in `src/i18n/resources.ts`**

Replace each language's `searchPlaceholder` and `startTyping` values:

| Lang | searchPlaceholder | startTyping |
|---|---|---|
| en | `Search channels, people, messages…` | `Start typing to search channels, people, and messages.` |
| es | `Buscar canales, personas, mensajes…` | `Empieza a escribir para buscar canales, personas y mensajes.` |
| fr | `Rechercher des canaux, personnes, messages…` | `Commencez à taper pour rechercher des canaux, des personnes et des messages.` |
| de | `Kanäle, Personen, Nachrichten suchen…` | `Tippe, um Kanäle, Personen und Nachrichten zu durchsuchen.` |
| it | `Cerca canali, persone, messaggi…` | `Inizia a digitare per cercare canali, persone e messaggi.` |
| pt | `Pesquisar canais, pessoas, mensagens…` | `Comece a digitar para pesquisar canais, pessoas e mensagens.` |
| ja | `チャンネル、メンバー、メッセージを検索…` | `入力してチャンネル、メンバー、メッセージを検索します。` |
| ko | `채널, 사용자, 메시지 검색…` | `입력하여 채널, 사용자, 메시지를 검색하세요.` |
| zh-CN | `搜索频道、用户、消息…` | `开始输入以搜索频道、用户和消息。` |
| ar | `ابحث عن القنوات، الأشخاص، الرسائل…` | `ابدأ بالكتابة للبحث عن القنوات والأشخاص والرسائل.` |
| hi | `चैनल, लोग, संदेश खोजें…` | `चैनल, लोग और संदेश खोजने के लिए टाइप करें।` |
| ru | `Поиск каналов, людей, сообщений…` | `Начните ввод, чтобы искать каналы, людей и сообщения.` |

- [ ] **Step 7: Regenerate Convex types**

Run: `npx convex codegen`
Expected: `convex/_generated/api.d.ts` no longer mentions `curriculum` or `curriculumComments`. Check with `git grep -n curriculum -- convex/_generated`, which should print nothing.

- [ ] **Step 8: Verify and run the tests**

Run: `git grep -n -i "curriculum\|learn-now\|/courses" -- src convex ':!convex/_generated'`
Expected: no output.
Run: `npm test`
Expected: `1 passed`.

- [ ] **Step 9: Commit**

```bash
git add -A src convex
git commit -m "feat: remove Learn Now, Courses and curriculum tables

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Remove voice channels and the unauthenticated LiveKit routes

`/api/livekit/token` gives a LiveKit token to any signed-in caller for **any room, under any identity they type**, with room-create rights. That breaks the identity requirement in Rule 5N-1.140(1)(f)5. We delete it. Plan 3 replaces it with a Convex action that sets identity on the server and checks enrollment.

**Files:**
- Delete: `src/app/workspaces/[workspaceId]/voice-channels/`, `src/features/voice-channels/`, `src/hooks/use-voice-channel-id.ts`, `convex/voiceChannels.ts`, `src/app/api/livekit/`
- Modify: `convex/schema.ts`, `src/app/workspaces/[workspaceId]/workspace-sidebar.tsx`

- [ ] **Step 1: Delete the files**

```bash
git rm -r "src/app/workspaces/[workspaceId]/voice-channels" src/features/voice-channels src/hooks/use-voice-channel-id.ts convex/voiceChannels.ts src/app/api/livekit
```

- [ ] **Step 2: Remove the table**

In `convex/schema.ts`, delete the whole `voiceChannels: defineTable({...}).index("by_workspace_id", ["workspaceId"]),` block.

- [ ] **Step 3: Clean up `workspace-sidebar.tsx`**

In `src/app/workspaces/[workspaceId]/workspace-sidebar.tsx`, delete:
- line 4: `import { CreateVoiceChannelModal } ...`
- line 20: `import { useGetVoiceChannels } ...`
- line 21: `import { useVoiceChannelId } ...`
- line 22: `import { useCreateVoiceChannelModal } ...`
- `const voiceChannelId = useVoiceChannelId();`
- `const [voiceOpen, setVoiceOpen] = useCreateVoiceChannelModal();`
- `const { data: voiceChannels } = useGetVoiceChannels({ workspaceId });`
- the `<CreateVoiceChannelModal />` element
- the `<SideBarItem label="Calls" icon={PhoneCall} id="calls" />` block (it had no link)
- the whole `<WorkSpaceSection label="Voice Channels" ...>...</WorkSpaceSection>` block

Then remove `PhoneCall` from the `lucide-react` import.

- [ ] **Step 4: Check for leftovers**

Run: `git grep -n -i "voiceChannel\|voice-channels\|livekit" -- src convex ':!convex/_generated'`
Expected: no output. Plan 3 needs the LiveKit npm packages again, so they stay in `package.json`. If `@livekit/components-styles` is imported in `src/app/globals.css` or a layout, keep that import too.

- [ ] **Step 5: Regenerate types, typecheck, test**

Run: `npx convex codegen && npm run typecheck && npm test`
Expected: typecheck passes with no errors, and `1 passed`.

- [ ] **Step 6: Commit**

```bash
git add -A src convex
git commit -m "fix(security): remove voice channels and unauthenticated LiveKit token route

The token route let any signed-in user mint a token for any room under
any identity. The authenticated classroom token arrives in Plan 3.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Push the schema to the dev deployment

Removing tables changes the deployed schema. If old documents still exist in the removed tables, Convex may refuse the push.

- [ ] **Step 1: Push once**

Run: `npx convex dev --once`
Expected: `Convex functions ready!`

- [ ] **Step 2: If the push is refused because a removed table still has documents**

That data is SpiritRealm dev data only. Open the Convex dashboard (`npx convex dashboard`) → Data → delete the tables `curriculumPosts`, `curriculumComments` and `voiceChannels`. Then run `npx convex dev --once` again.
Expected: `Convex functions ready!`

No commit; nothing in the repo changed.

---

### Task 7: Rebrand to Sunshine Security School

**Files:**
- Create: `src/lib/brand.ts`
- Modify: `src/app/layout.tsx`, `src/features/auth/components/signin-card.tsx`, `package.json`, `README.md`
- Delete: `sampleData.jsonl`, `public/next.svg`, `public/vercel.svg`, `public/file.svg`, `public/globe.svg`, `public/window.svg`

- [ ] **Step 1: Create the brand constants**

Create `src/lib/brand.ts`:
```ts
export const BRAND = {
  name: "Sunshine Security School",
  shortName: "Sunshine",
  tagline: "Florida Class D security officer training, live online",
} as const;
```

- [ ] **Step 2: Update the app metadata**

In `src/app/layout.tsx`, add `import { BRAND } from "@/lib/brand";` with the other imports, and replace the `metadata` export with:
```ts
export const metadata: Metadata = {
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: BRAND.tagline,
  applicationName: BRAND.name,
};
```

- [ ] **Step 3: Update the sign-in card**

In `src/features/auth/components/signin-card.tsx`, add `import { BRAND } from "@/lib/brand";` and replace the text `Login to Spirit Realm` with `Sign in to {BRAND.name}`.

- [ ] **Step 4: Rename the package**

In `package.json`, change `"name": "spiritrealm"` to `"name": "sunshine-security-school"`. Then run `npm install` so `package-lock.json` picks up the new name.

- [ ] **Step 5: Replace the README**

Replace `README.md` with:
```markdown
# Sunshine Security School

Live online Florida Class D security officer course platform (Class DS school, Class DI instructors).

## Run locally
1. `npm install`
2. `npx convex dev` (backend; keep running)
3. `npm run dev` (frontend at http://localhost:3000)

## Checks
- `npm test` runs the unit and Convex function tests
- `npm run typecheck`
- `npm run lint`

## Docs
- Design spec: `docs/superpowers/specs/2026-11-28-sunshine-security-school-design.md`
- Plans: `docs/superpowers/plans/`
```

- [ ] **Step 6: Delete the starter leftovers**

```bash
git rm sampleData.jsonl public/next.svg public/vercel.svg public/file.svg public/globe.svg public/window.svg
```
Run: `git grep -n "next.svg\|vercel.svg\|file.svg\|globe.svg\|window.svg" -- src`
Expected: no output. If any file references one of them, remove that `<Image>`/`<img>` element.

- [ ] **Step 7: Verify**

Run: `git grep -n -i "spirit realm\|spiritrealm" -- . ':!docs' ':!package-lock.json'`
Expected: no output.
Run: `npm run typecheck && npm test`
Expected: pass.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: rebrand to Sunshine Security School

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Lock down events (auth plus bounded reads)

`events.listByWorkspace` and `events.create` currently need no sign-in at all, and the list query reads every event ever created. Plan 2 replaces events with `sessions`; until then, close the hole.

**Files:**
- Modify: `convex/events.ts`
- Test: `convex/events.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/events.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures";

const DAY = 24 * 60 * 60 * 1000;

test("signed-out users cannot list or create events", async () => {
  const t = makeTest();
  const { userId } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);

  await expect(t.query(api.events.listByWorkspace, { workspaceId })).rejects.toThrow(/Not authenticated/);
  await expect(
    t.mutation(api.events.create, { workspaceId, title: "x", startTime: Date.now() })
  ).rejects.toThrow(/Not authenticated/);
});

test("non-members cannot list events", async () => {
  const t = makeTest();
  const { userId } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);
  const outsider = await makeUser(t, "Outsider");

  await expect(outsider.as.query(api.events.listByWorkspace, { workspaceId })).rejects.toThrow(/Not authorized/);
});

test("lists only upcoming events (from 24h ago), soonest first", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);
  const now = Date.now();

  await as.mutation(api.events.create, { workspaceId, title: "old", startTime: now - 3 * DAY });
  await as.mutation(api.events.create, { workspaceId, title: "later", startTime: now + 2 * DAY });
  await as.mutation(api.events.create, { workspaceId, title: "soon", startTime: now + DAY });

  const events = await as.query(api.events.listByWorkspace, { workspaceId });

  expect(events.map((e) => e.title)).toEqual(["soon", "later"]);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run convex/events.test.ts`
Expected: FAIL. The signed-out calls resolve instead of rejecting, and "old" appears in the list.

- [ ] **Step 3: Implement**

Replace `convex/events.ts` with:
```ts
import { v } from "convex/values";
import { query, mutation, type QueryCtx } from "./_generated/server";
import { auth } from "./auth";

const UPCOMING_LIMIT = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

async function requireMember(ctx: QueryCtx, rawWorkspaceId: string) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Not authenticated");

  const workspaceId = ctx.db.normalizeId("workspaces", rawWorkspaceId);
  if (!workspaceId) throw new Error("Not authorized");

  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
  if (!member) throw new Error("Not authorized");

  return { userId, workspaceId, member };
}

export const listByWorkspace = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, { workspaceId }) => {
    await requireMember(ctx, workspaceId);
    return await ctx.db
      .query("events")
      .withIndex("by_workspace_start", (q) =>
        q.eq("workspaceId", workspaceId).gte("startTime", Date.now() - DAY_MS)
      )
      .order("asc")
      .take(UPCOMING_LIMIT);
  },
});

export const create = mutation({
  args: {
    workspaceId: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    startTime: v.number(),
    endTime: v.optional(v.number()),
    location: v.optional(v.string()),
    virtualLink: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.workspaceId);
    const title = args.title.trim();
    if (!title) throw new Error("Title is required");

    return await ctx.db.insert("events", {
      workspaceId: args.workspaceId,
      title,
      description: args.description,
      startTime: args.startTime,
      endTime: args.endTime,
      location: args.location,
      virtualLink: args.virtualLink,
      createdBy: userId,
      createdAt: Date.now(),
    });
  },
});
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run convex/events.test.ts`
Expected: `3 passed`.

- [ ] **Step 5: Commit**

```bash
git add convex/events.ts convex/events.test.ts
git commit -m "fix(security): require membership for events; list upcoming only

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Join by indexed join code

`workspaces.join` scans the whole `workspaces` table with `.filter`.

**Files:**
- Modify: `convex/schema.ts`, `convex/workspaces.ts:208-222`
- Test: `convex/workspaces.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/workspaces.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures";

test("joining with a valid code makes the user a member", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId); // joinCode "ABC123"
  const student = await makeUser(t, "Student");

  const joined = await student.as.mutation(api.workspaces.join, { joinCode: "ABC123" });

  expect(joined?._id).toBe(workspaceId);
  const member = await t.run((ctx) =>
    ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", student.userId))
      .unique()
  );
  expect(member?.role).toBe("member");
});

test("joining with a wrong code fails", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  await makeSchool(t, owner.userId);
  const student = await makeUser(t, "Student");

  await expect(student.as.mutation(api.workspaces.join, { joinCode: "NOPE00" })).rejects.toThrow(/Invalid join code/);
});
```

- [ ] **Step 2: Run the tests to get a baseline**

Run: `npx vitest run convex/workspaces.test.ts`
Expected: PASS. These tests pin the current behavior before the refactor, so a pass here is correct.

- [ ] **Step 3: Add the index**

In `convex/schema.ts`, change the `workspaces` table to:
```ts
  workspaces: defineTable({
    name: v.string(),
    userId: v.id("users"),
    joinCode: v.string(),
  }).index("by_join_code", ["joinCode"]),
```

- [ ] **Step 4: Use the index**

In `convex/workspaces.ts`, inside `join`, replace:
```ts
    const workspace = await ctx.db
      .query("workspaces")
      .filter((q) => q.eq(q.field("joinCode"), args.joinCode))
      .unique();
```
with:
```ts
    const workspace = await ctx.db
      .query("workspaces")
      .withIndex("by_join_code", (q) => q.eq("joinCode", args.joinCode.trim()))
      .first();
```
(`.first()` instead of `.unique()`: if two schools ever got the same code, a student would still get in instead of the app crashing.)

- [ ] **Step 5: Run the tests**

Run: `npx convex codegen && npx vitest run convex/workspaces.test.ts`
Expected: `2 passed`.

- [ ] **Step 6: Commit**

```bash
git add convex/schema.ts convex/workspaces.ts convex/workspaces.test.ts convex/_generated
git commit -m "perf: look up join codes by index instead of a table scan

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Bound unread counts and mark-all-read

`countUnreadByWorkspace` loads every unread notification just to count them, and it runs on every page (sidebar badge).

**Files:**
- Modify: `convex/notifications.ts:89-128`
- Test: `convex/notifications.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/notifications.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures";
import type { Id } from "./_generated/dataModel";

async function seedUnread(t: ReturnType<typeof makeTest>, userId: Id<"users">, workspaceId: Id<"workspaces">, n: number) {
  await t.run(async (ctx) => {
    for (let i = 0; i < n; i++) {
      await ctx.db.insert("notifications", { userId, workspaceId, type: "mention", createdAt: i });
    }
  });
}

test("unread count is exact below the cap", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 7);

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(7);
});

test("unread count stops at 100 (the badge shows 99+)", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 150);

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(100);
});

test("mark all read clears unread", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 12);

  await as.mutation(api.notifications.markAllRead, { workspaceId });

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(0);
});
```

- [ ] **Step 2: Run the tests and watch one fail**

Run: `npx vitest run convex/notifications.test.ts`
Expected: the cap test FAILS (gets 150), and the other two pass. If `markAllRead` takes different args, read `convex/notifications.ts:89-96` and fix only the test call.

- [ ] **Step 3: Implement**

In `convex/notifications.ts`, add near the top (after the imports):
```ts
/** The sidebar badge shows "99+" above this, so there's no point counting further. */
export const UNREAD_COUNT_CAP = 100;
const MARK_ALL_BATCH = 500;
```
In `markAllRead`, replace the `.collect();` that loads unread notifications with `.take(MARK_ALL_BATCH);`.
In `countUnreadByWorkspace`, replace the body after `requireWorkspaceMember` with:
```ts
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_workspace_readAt", (q: any) =>
        q.eq("userId", userId).eq("workspaceId", args.workspaceId).eq("readAt", undefined)
      )
      .take(UNREAD_COUNT_CAP);

    return unread.length;
```

- [ ] **Step 4: Show "99+" in the badge**

Open `src/app/workspaces/[workspaceId]/sidebar-button.tsx` and find where `badgeCount` is rendered. Render it as:
```tsx
{badgeCount >= 100 ? "99+" : badgeCount}
```
(Keep the existing condition that hides the badge when the count is 0.)

- [ ] **Step 5: Run the tests**

Run: `npx vitest run convex/notifications.test.ts`
Expected: `3 passed`.

- [ ] **Step 6: Commit**

```bash
git add convex/notifications.ts convex/notifications.test.ts "src/app/workspaces/[workspaceId]/sidebar-button.tsx"
git commit -m "perf: cap unread notification count and batch mark-all-read

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Thread counters (replace the full scan in the Threads page)

`listMyThreadsByWorkspace` reads **every message the user has ever written**, then every reply of every thread. We store `replyCount`, `lastReplyAt` and `lastReplyId` on the parent message, keep them current in `send` and `remove`, and backfill old data once.

**Files:**
- Modify: `convex/schema.ts` (messages table), `convex/messages.ts` (`send`, `remove`, `listMyThreadsByWorkspace`)
- Create: `convex/migrations.ts`
- Test: `convex/threads.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/threads.test.ts`:
```ts
import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures";

test("replying updates the parent's thread counters", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const b = await makeUser(t, "Bob");
  await addMember(t, workspaceId, b.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "question" });
  await b.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await b.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyId).toBe(r2);
});

test("deleting the latest reply rolls the counters back", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { channelId } = await makeSchool(t, a.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "q" });
  const { messageId: r1 } = await a.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await a.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });

  await a.as.mutation(api.messages.remove, { messageId: r2 });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(1);
  expect(parent?.lastReplyId).toBe(r1);
});

test("my threads include threads I started and threads I replied in", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const b = await makeUser(t, "Bob");
  await addMember(t, workspaceId, b.userId);

  const { messageId: mine } = await a.as.mutation(api.messages.send, { channelId, body: "my question" });
  await b.as.mutation(api.messages.send, { channelId, body: "answer", parentMessageId: mine });
  const { messageId: bobs } = await b.as.mutation(api.messages.send, { channelId, body: "bob question" });
  await a.as.mutation(api.messages.send, { channelId, body: "my reply", parentMessageId: bobs });
  await a.as.mutation(api.messages.send, { channelId, body: "no replies here" });

  const threads = await a.as.query(api.messages.listMyThreadsByWorkspace, { workspaceId });

  expect(threads.map((th: any) => th.parentMessageId).sort()).toEqual([mine, bobs].sort());
  expect(threads.every((th: any) => th.replyCount === 1)).toBe(true);
});

test("backfill sets counters on messages created before counters existed", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const parentId = await t.run(async (ctx) => {
    const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "legacy", createdAt: 1 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "x", parentMessageId: p, createdAt: 2 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "y", parentMessageId: p, createdAt: 3 });
    return p;
  });

  await t.mutation(internal.migrations.backfillThreadCounters, {});

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyAt).toBe(3);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run convex/threads.test.ts`
Expected: FAIL. `replyCount` is undefined, and `internal.migrations` doesn't exist yet.

- [ ] **Step 3: Add the fields to the schema**

In `convex/schema.ts`, in the `messages` table, add after `parentMessageId: v.optional(v.id("messages")),`:
```ts
    // Thread counters, kept on top-level messages only (maintained by messages.send/remove)
    replyCount: v.optional(v.number()),
    lastReplyAt: v.optional(v.number()),
    lastReplyId: v.optional(v.id("messages")),
```

- [ ] **Step 4: Maintain counters in `send`**

In `convex/messages.ts`, in `send`, right after the `const messageId = await ctx.db.insert("messages", {...});` statement, add:
```ts
    if (parentMessageId) {
      const parentDoc = await ctx.db.get(parentMessageId as Id<"messages">);
      if (parentDoc) {
        await ctx.db.patch(parentDoc._id, {
          replyCount: (parentDoc.replyCount ?? 0) + 1,
          lastReplyAt: Date.now(),
          lastReplyId: messageId,
        });
      }
    }
```

- [ ] **Step 5: Maintain counters in `remove`**

Replace the `remove` mutation in `convex/messages.ts` with:
```ts
export const remove = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const { message } = await requireMessageOwnerOrAdmin(ctx, args.messageId);
    await ctx.db.delete(message._id);

    if (message.parentMessageId) {
      const parent = await ctx.db.get(message.parentMessageId);
      if (parent) {
        const [latest] = await ctx.db
          .query("messages")
          .withIndex("by_parent_message_id", (q: any) => q.eq("parentMessageId", parent._id))
          .order("desc")
          .take(1);
        await ctx.db.patch(parent._id, {
          replyCount: Math.max(0, (parent.replyCount ?? 1) - 1),
          lastReplyAt: latest?.createdAt,
          lastReplyId: latest?._id,
        });
      }
    }

    return { success: true };
  },
});
```

- [ ] **Step 6: Rewrite `listMyThreadsByWorkspace`**

In `convex/messages.ts`, add near the top, below the existing helpers:
```ts
/** How many of the user's recent messages we scan to find their threads. */
const THREAD_SCAN_LIMIT = 200;
const THREAD_RESULT_LIMIT = 50;
```
Replace the whole `listMyThreadsByWorkspace` export with:
```ts
export const listMyThreadsByWorkspace = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q: any) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", userId)
      )
      .unique();
    if (!member) throw new Error("Not authorized");

    const recent = await ctx.db
      .query("messages")
      .withIndex("by_workspace_user_createdAt", (q: any) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", userId)
      )
      .order("desc")
      .take(THREAD_SCAN_LIMIT);

    const parentIds = new Set<Id<"messages">>();
    for (const m of recent) {
      if (m.parentMessageId) parentIds.add(m.parentMessageId);
      else if ((m.replyCount ?? 0) > 0) parentIds.add(m._id);
    }

    const users = makeUserLoader(ctx);
    const results: any[] = [];
    for (const parentId of parentIds) {
      const parent = await ctx.db.get(parentId);
      if (!parent || parent.workspaceId !== args.workspaceId || parent.parentMessageId) continue;

      const channel = await ctx.db.get(parent.channelId);
      if (!channel) continue;

      const parentImageUrl = parent.imageId ? await ctx.storage.getUrl(parent.imageId) : null;
      const lastReply = parent.lastReplyId ? await ctx.db.get(parent.lastReplyId) : null;
      const lastReplyImageUrl = lastReply?.imageId ? await ctx.storage.getUrl(lastReply.imageId) : null;

      const parentText = parent.body ? stripHtmlToText(parent.body) : "";
      const lastText = lastReply?.body ? stripHtmlToText(lastReply.body) : "";

      results.push({
        parentMessageId: parent._id,
        channelId: parent.channelId,
        channelName: channel.name,
        parent: {
          _id: parent._id,
          createdAt: parent.createdAt,
          preview: parentText || (parentImageUrl ? "Sent an image" : ""),
          imageUrl: parentImageUrl,
          user: await users.summary(parent.userId),
        },
        replyCount: parent.replyCount ?? 0,
        lastReplyAt: parent.lastReplyAt ?? parent.createdAt,
        lastReply: lastReply
          ? {
              _id: lastReply._id,
              createdAt: lastReply.createdAt,
              preview: lastText || (lastReplyImageUrl ? "Sent an image" : ""),
              imageUrl: lastReplyImageUrl,
              user: await users.summary(lastReply.userId),
            }
          : null,
      });
    }

    results.sort((a, b) => (b.lastReplyAt ?? 0) - (a.lastReplyAt ?? 0));
    return results.slice(0, THREAD_RESULT_LIMIT);
  },
});
```

- [ ] **Step 7: Create the user loader**

Create `convex/lib/userLoader.ts`:
```ts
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
```
In `convex/messages.ts`, add `import { makeUserLoader } from "./lib/userLoader";` to the imports.

- [ ] **Step 8: Create the backfill migration**

Create `convex/migrations.ts`:
```ts
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

const BATCH = 100;

/** One-off: sets replyCount/lastReplyAt/lastReplyId on top-level messages created
 *  before thread counters existed. Processes one batch and schedules the next.
 *  Run once per deployment: npx convex run migrations:backfillThreadCounters */
export const backfillThreadCounters = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("messages")
      .withIndex("by_parent_message_id", (q) => q.eq("parentMessageId", undefined))
      .paginate({ numItems: BATCH, cursor: cursor ?? null });

    for (const parent of page.page) {
      const replies = await ctx.db
        .query("messages")
        .withIndex("by_parent_message_id", (q) => q.eq("parentMessageId", parent._id))
        .collect();
      if (replies.length === 0) continue;
      const latest = replies.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      await ctx.db.patch(parent._id, {
        replyCount: replies.length,
        lastReplyAt: latest.createdAt,
        lastReplyId: latest._id,
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.backfillThreadCounters, {
        cursor: page.continueCursor,
      });
    }
    return { processed: page.page.length, done: page.isDone };
  },
});
```

- [ ] **Step 9: Run the tests**

Run: `npx convex codegen && npx vitest run convex/threads.test.ts`
Expected: `4 passed`.

- [ ] **Step 10: Run the whole suite**

Run: `npm test && npm run typecheck`
Expected: everything passes.

- [ ] **Step 11: Push and backfill the dev deployment**

Run: `npx convex dev --once && npx convex run migrations:backfillThreadCounters`
Expected: `{ "processed": <n>, "done": true }` (or `done: false` while it reschedules itself for more batches).

- [ ] **Step 12: Commit**

```bash
git add convex/schema.ts convex/messages.ts convex/migrations.ts convex/lib/userLoader.ts convex/threads.test.ts convex/_generated
git commit -m "perf: store thread counters on parent messages instead of scanning history

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Bound the remaining hot reads and delete unused unbounded queries

`messages.listByChannel` and `directMessages.listByConversation` load an entire channel or conversation. Neither is called by the app (it uses the paginated versions), so delete them. `listReplies` and `listConversations` get hard caps, and the paginated lists use the user loader.

**Files:**
- Modify: `convex/messages.ts`, `convex/directMessages.ts`
- Test: `convex/limits.test.ts`

- [ ] **Step 1: Confirm the two queries are unused**

Run: `git grep -n "messages.listByChannel\b\|directMessages.listByConversation\b" -- src`
Expected: no output (only the `...Paginated` versions are used). If either is used, stop and switch that caller to the paginated version first.

- [ ] **Step 2: Write the failing test**

Create `convex/limits.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures";

test("listReplies returns at most 500 replies, oldest first", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const parentId = await t.run(async (ctx) => {
    const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "q", createdAt: 0 });
    for (let i = 1; i <= 510; i++) {
      await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: `r${i}`, parentMessageId: p, createdAt: i });
    }
    return p;
  });

  const replies = await a.as.query(api.messages.listReplies, { parentMessageId: parentId });

  expect(replies).toHaveLength(500);
  expect(replies[0].body).toBe("r1");
});
```

- [ ] **Step 3: Run the test and watch it fail**

Run: `npx vitest run convex/limits.test.ts`
Expected: FAIL (returns 510).

- [ ] **Step 4: Change `convex/messages.ts`**

1. Delete the whole `export const listByChannel = query({...});` block.
2. Add below `THREAD_RESULT_LIMIT`: `const REPLIES_LIMIT = 500;`
3. In `listReplies`, change `.order("asc").collect();` to `.order("asc").take(REPLIES_LIMIT);`, and inside its loop replace
```ts
      const user = await ctx.db.get(message.userId);
```
with
```ts
      const user = await users.summary(message.userId);
```
and the `user: user ? {...} : {...}` property with just `user,`. Declare `const users = makeUserLoader(ctx);` just before the loop.
4. Make the same `users` change in `listByChannelPaginated`'s loop.

- [ ] **Step 5: Change `convex/directMessages.ts`**

1. Delete the whole `export const listByConversation = query({...});` block.
2. Add near the top: `const CONVERSATION_LIMIT = 200;`
3. In `listConversations`, change both `.collect(),` calls to `.take(CONVERSATION_LIMIT),`.
4. In `listByConversationPaginated`, replace its per-message `ctx.db.get(message.userId)` user lookup with `makeUserLoader` in the same way as Step 4 (add `import { makeUserLoader } from "./lib/userLoader";`).

- [ ] **Step 6: Run the tests and typecheck**

Run: `npx convex codegen && npm test && npm run typecheck`
Expected: all pass. If typecheck flags a client file that read a field the old `user` object had, the summary carries the same `_id`, `name`, `image` fields, so the fix belongs in the loader call, not the client.

- [ ] **Step 7: Commit**

```bash
git add convex/messages.ts convex/directMessages.ts convex/limits.test.ts convex/_generated
git commit -m "perf: cap reply and conversation reads, cache user lookups, drop unused full-history queries

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Security headers and faster icon imports

**Files:**
- Modify: `next.config.ts`

- [ ] **Step 1: Replace `next.config.ts`**

```ts
import type { NextConfig } from "next";

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // The classroom (Plan 3) needs camera, mic, location (instructor) and screen share on our own origin only.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), display-capture=(self)" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "react-icons", "date-fns"],
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: build succeeds. Note the "First Load JS" figure for `/workspaces/[workspaceId]/channel/[channelId]` in the output; Plan 3 measures against it.

- [ ] **Step 3: Check the headers**

Run `npm run start`, then in a second terminal: `curl -sI http://localhost:3000/auth`
Expected: the response includes `strict-transport-security`, `x-frame-options: DENY` and `permissions-policy`, and has no `x-powered-by`. Stop the server.

- [ ] **Step 4: Commit**

```bash
git add next.config.ts
git commit -m "feat: add security headers and optimize icon/date package imports

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Continuous integration

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Create the workflow**

```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request:

jobs:
  check:
    runs-on: ubuntu-latest
    env:
      NEXT_PUBLIC_CONVEX_URL: https://placeholder.convex.cloud
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
```

- [ ] **Step 2: Check it works locally**

Run: `npm run lint && npm run typecheck && npm test && npm run build`
Expected: all four succeed. If lint fails on files this plan didn't touch, fix only rules that are real errors and list any remaining warnings in the PR description. Don't turn off lint rules.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: lint, typecheck, test and build on every push and PR

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Final check by hand

- [ ] **Step 1: Run the app**

Run `npx convex dev` in one terminal and `npm run dev` in another. Open http://localhost:3000.

- [ ] **Step 2: Click through**
- The browser tab reads "Sunshine Security School", and the sign-in card says "Sign in to Sunshine Security School".
- After sign-in the rail shows Home, DM's, Alerts, Events, More. There's no Courses.
- The workspace sidebar shows Threads, Channels, Direct Messages. There's no Learn Now, AI Assistant, Calls or Voice Channels.
- Sending a message and a thread reply works, and the Threads page lists the thread with the right reply count.
- Search (toolbar) finds channels, people and messages.
- Visiting `/api/livekit/token` returns 404.

- [ ] **Step 3: Report**

List anything that didn't behave as above. If everything did, Plan 1 is done: hand the branch to review (superpowers:requesting-code-review), then merge.

---

## Next plans (each written after the previous one merges)

| Plan | Scope (spec section) |
|---|---|
| 2: Roles, cohorts and enrollment | Roles, school settings and DS license fields, instructor profiles and Division-notification date, cohorts, sessions (replaces events), signed enrollment webhook, magic-link setup, onboarding with ID upload (spec 3, 4, 5) |
| 3: Live classroom | Authenticated token action, LiveKit webhooks → attendance, one device, Florida location check, ID verification, slide import (PDF) with reading-time enforcement, instructor console, cohort chat (channel page split), Sentry (spec 6) |
| 4: Security challenges | Scheduler, student modal, retry/absence logic, admin review queue (spec 6) |
| 5: Recordings and make-ups | Egress to R2, make-up assignments, no-seek player, 10-hour cap (spec 7) |
| 6: Exam | Bank import with P-01878 per-subject validation, version locking, proctored attempt, autosave, grading, e-signature, retakes (spec 8) |
| 7: Completion and records | Instructor sign-off, LIAS queue with business-day deadline, certificate upload/email, audit packets, auditor role (spec 9) |
| 8: Hardening | Bundle and Lighthouse budgets in CI, end-to-end test, compliance checklist document (spec 10, 12, 14) |
