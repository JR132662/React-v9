/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as channels from "../channels.js";
import type * as cohorts from "../cohorts.js";
import type * as directMessages from "../directMessages.js";
import type * as enrollments from "../enrollments.js";
import type * as http from "../http.js";
import type * as instructors from "../instructors.js";
import type * as invites from "../invites.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_curriculum from "../lib/curriculum.js";
import type * as lib_eligibility from "../lib/eligibility.js";
import type * as lib_enrollmentPayload from "../lib/enrollmentPayload.js";
import type * as lib_inviteEmail from "../lib/inviteEmail.js";
import type * as lib_onboarding from "../lib/onboarding.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_userLoader from "../lib/userLoader.js";
import type * as members from "../members.js";
import type * as messages from "../messages.js";
import type * as migrations from "../migrations.js";
import type * as notifications from "../notifications.js";
import type * as onboarding from "../onboarding.js";
import type * as school from "../school.js";
import type * as search from "../search.js";
import type * as sessions from "../sessions.js";
import type * as userSettings from "../userSettings.js";
import type * as users from "../users.js";
import type * as webhooks from "../webhooks.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  channels: typeof channels;
  cohorts: typeof cohorts;
  directMessages: typeof directMessages;
  enrollments: typeof enrollments;
  http: typeof http;
  instructors: typeof instructors;
  invites: typeof invites;
  "lib/crypto": typeof lib_crypto;
  "lib/curriculum": typeof lib_curriculum;
  "lib/eligibility": typeof lib_eligibility;
  "lib/enrollmentPayload": typeof lib_enrollmentPayload;
  "lib/inviteEmail": typeof lib_inviteEmail;
  "lib/onboarding": typeof lib_onboarding;
  "lib/roles": typeof lib_roles;
  "lib/userLoader": typeof lib_userLoader;
  members: typeof members;
  messages: typeof messages;
  migrations: typeof migrations;
  notifications: typeof notifications;
  onboarding: typeof onboarding;
  school: typeof school;
  search: typeof search;
  sessions: typeof sessions;
  userSettings: typeof userSettings;
  users: typeof users;
  webhooks: typeof webhooks;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
