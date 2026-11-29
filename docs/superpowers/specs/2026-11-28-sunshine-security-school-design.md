# Sunshine Security School — Design Spec

**Date:** 2026-11-28
**Status:** Approved in brainstorming, pending written-spec review
**Repo:** this repo (formerly SpiritRealm), evolved in place (Approach A)

## 1. Goal

Repurpose the SpiritRealm community app into **Sunshine Security School**: a platform where students complete the Florida **40-hour Class D security officer course** online, taught live by a licensed **Class DI instructor** under the school's **Class DS** license. Every requirement of Rule 5N-1.140, F.A.C. and s. 493.6303, F.S. that software can enforce is enforced, and every record an investigator can ask for is producible immediately. The app must be fast (sub-second page loads, instant interactions) and reliable (no lost attendance or exam work from network problems).

Out of scope: marketing site, ads and payment collection. These live in a separate repo that hands enrollments to this app.

Compliance ownership: the software enforces and documents; the DS license holder confirms compliance with the Division of Licensing or counsel. Section 10 is the checklist for that review.

## 2. Regulatory basis

Rule 5N-1.140 (latest amendment found: effective 11/28/2024) and s. 493.6303(4), F.S.:

| Ref | Requirement |
|---|---|
| 493.6303(4)(a); 5N-1.140(1)(a) | 40 hours of training covering curriculum guide P-01878 (Rev. 11/2018) |
| (1)(b) | Testing of at least 2 hours; 170 questions total; Division-approved exam |
| (1)(c) | No more than 50% true/false per subject area; 128 correct to pass |
| (1)(d) | Certificate of Security Officer Training, Form FDACS-16103, issued within 3 business days of completion, generated through the school's LIAS account (see 5N-1.142(4)(c)) |
| (1)(f)1 | Live, real-time instruction by one or more DI instructors |
| (1)(f)2 | Online instruction conducted from a physical location in Florida |
| (1)(f)3 | Live access to each course for department investigators on request |
| (1)(f)4 | Secure website using SSL/TLS |
| (1)(f)5 | Instructor verifies identity with a U.S. state or federal photo ID |
| (1)(f)6 | Instructor verifies daily attendance, recorded in a digital log |
| (1)(f)7 | Student logged in on only one device at all times |
| (1)(f)8 | Security challenge at least every 2 hours; one re-attempt within 5 minutes; failure means absent; school may excuse with make-up or fail the student |
| (1)(f)9 | Text screens shown at least 1 minute per 50 words (prorated); instructor discusses each screen |
| (1)(f)10 | Students can submit questions to a DI instructor |
| (1)(f)11 | Up to 10 hours of missed instruction may be made up through recorded instruction; questions allowed |
| (1)(f)12 | Randomized test questions |
| (1)(f)13 | Online completion verified before reporting to the Division |
| (5)(a) | Records: session schedule (date, time, location, instructor); course file (materials, references, original final exams with grade and student signature); signed attendance log per session; completion records; instructor files; kept at least 2 years; produced immediately |
| (5)(b) | Online: digital attendance log; record of each session with name and license number of each instructor online; proof of security-protocol compliance; immediately accessible or provided within 3 business days |
| (5)(c) | Electronic records allowed if they can be reproduced or transmitted on request |
| 493.6303(4)(a) | Applicant receives a copy of training results |

| 5N-1.138(3)-(4) | Each school that employs a DI instructor must advise the Division; students supervised by a licensed instructor during all classes and under constant supervision during exams |
| 5N-1.142(4)(d) | Report each completing student in LIAS within 3 business days |
| 5N-1.134; FDACS-16003 | DS license valid only for the facility address on the license; Division notified within 10 days of relocation |

**Curriculum (P-01878 Rev. 11/18): 18 modules, 40 hours, plus a separate 2-hour exam.** These are seeded as course modules, and the exam bank is validated against the per-subject question counts:

| # | Subject | Hours | Exam Qs |
|---|---|---|---|
| 1 | Legal Aspects of Private Security | 6 | 26 |
| 2 | Role of Private Security Officers | 2 | 9 |
| 3 | Security Officer Conduct | 3 | 13 |
| 4 | Principles of Communications | 2 | 9 |
| 5 | Observation and Incident Reporting | 4 | 17 |
| 6 | Principles of Access Control | 1 | 4 |
| 7 | Patrols | 1 | 4 |
| 8 | Principles of Safeguarding Information | 1 | 4 |
| 9 | Physical Security | 1 | 4 |
| 10 | Interviewing Techniques | 1 | 4 |
| 11 | Emergency Preparedness | 1.5 | 6 |
| 12 | Safety Awareness | 2.5 | 11 |
| 13 | Medical Emergencies | 4.5 | 19 |
| 14 | Terrorism | 2.5 | 11 |
| 15 | Event Security and Special Assignments | 1 | 4 |
| 16 | Communications Systems | 1 | 4 |
| 17 | Special Issues | 4 | 17 |
| 18 | Introduction to Weapons | 1 | 4 |
| | **Total** | **40** | **170** |

Credited hours are tracked per module: each lecture session is tagged with the modules it covers, and slide views are attributed to the module of the deck. Completion requires each module's hours, not only 40 in total. The exam is scheduled separately from the 40 lecture hours (42 hours of schedule in total) unless the Division says otherwise.

**Open items, to be resolved during implementation:**
1. Read 5N-1.142 in full and Form FDACS-16103 to get the exact certificate fields.
2. Confirm on flrules.org that there is no amendment newer than 11/28/2024.
3. Interpretation: we treat the "physical location in Florida" requirement as applying to the **instructor**. Students may be located anywhere. The DS holder is confirming with the Division whether instructors must teach from the licensed address. The location check supports both modes: any Florida location, or within a configurable radius of the licensed address.
4. Whether the exam counts toward the 40 hours (Division question).

## 3. Roles

| Role | Can do |
|---|---|
| **Student** | Onboard, attend live sessions, answer challenges, ask questions, chat, watch assigned make-ups, take the exam, view own hours, results and certificate |
| **Instructor (DI)** | Teach assigned sessions, verify ID, monitor attendance and alerts, answer questions, proctor exams, sign off completion. Blocked from teaching if their DI license is expired or missing |
| **Admin (DS manager)** | Manage cohorts, sessions, students, instructors, content and exam banks; review challenge failures; run the LIAS certificate queue; export records; issue auditor access |
| **Auditor** | Read-only, time-limited (default 7 days, revocable). Watch any live session as a hidden participant; view and export any record |

Roles are stored per user (`role` on the membership). Every Convex query and mutation checks the role on the server.

## 4. Data model (Convex)

The existing `workspaces` table becomes the single **school**, and the workspace switcher is hidden. School settings hold the DS license number, licensed facility address, license expiration, location mode (`any_florida` | `licensed_address`), retake policy, and renewal reminder dates (DS and each DI license, 90/60/30 days before expiration). Instructor profiles record the date the Division was advised that the school employs the instructor (5N-1.138(3)); an instructor cannot be assigned to sessions until that date is set. New and changed tables (all compliance tables are append-only, and corrections are written as new rows that point to the original):

- `cohorts`: a class run (name, start and end dates, instructor IDs, status).
- `sessions`: scheduled meetings (cohortId, kind: `lecture` | `exam`, scheduled start and end, LiveKit room name, status, actual start and end, instructor of record, `instructorLocation` {attested address, geolocation lat/lng, accuracy, timestamp}, deck version ID).
- `enrollments`: user ↔ cohort (source: `webhook` | `manual`, external order ID for idempotency, status, `creditedMinutes` counter, `makeupMinutesUsed` counter, `idStatus`).
- `identityDocs`: ID image and selfie storage IDs, ID type (must be a U.S. state or federal photo ID), verification by instructor, verifiedAt, verification kind (`initial` | `exam`).
- `instructorProfiles`: DI license number, expiration, license copy and qualifications (storage IDs).
- `attendanceEvents`: server-written events from LiveKit webhooks (`join`, `leave`, `camera_on`, `camera_off`, `duplicate_device`), deduplicated by webhook event ID.
- `attendanceMinutes`: per enrollment and session, the credited minutes, derived server-side from events.
- `attendanceSignatures`: daily e-signature per student per session (typed name, timestamp, IP, user agent).
- `challenges`: per session, scheduled time and window; `challengeResponses` per student (attempt 1 and 2, result, timestamps); `challengeReviews` (admin decision: `excuse_with_makeup` | `fail_student`, note, admin ID).
- `decks` and `deckVersions`: imported PDF, per-page extracted text, word count, and minimum reading time; reference sources. Versions are immutable.
- `slideViews`: per session, page, start and end time, instructor ID, and whether the instructor was live.
- `questions`: student → instructor questions (session or recording context, answer, timestamps).
- `recordings`: per session, egress ID, storage URL, time ranges.
- `makeupAssignments`: enrollment, recording ID, missed range, progress, completed.
- `examBanks` and `examBankVersions`: questions (subject, type `mc` | `tf`, prompt, choices, answer). Versions are locked after activation, and a new version needs an admin to confirm Division approval before it can be activated.
- `examAttempts`: per student, randomized order, answers (autosaved), start and submit time, score, pass/fail, e-signature.
- `certificates`: enrollment, deadline (3 business days from completion), instructor sign-off, admin filing status, LIAS certificate PDF (storage ID), emailed-at.
- `auditLog`: who did what, when, for every admin, instructor and auditor action.
- `auditorGrants`: auditor user, expiry, created by.

Removed: `curriculumPosts`, `curriculumComments`, `voiceChannels`, `events` (replaced by `sessions`). Kept and reworked: `channels`, `messages`, `directConversations`, `directMessages`, `notifications`, `members`, `userSettings`.

## 5. Student flow

1. **Enrollment.** The marketing site POSTs to a Convex HTTP action `/webhooks/enrollment`, signed with HMAC-SHA256 using a shared secret and carrying a timestamp (replays older than 5 minutes are rejected). The payload is name, email, phone, cohort ID or start date, and external order ID. It is idempotent on the order ID. The app creates the enrollment and emails a one-time setup link. Admins can also add students manually.
2. **Onboarding** (one step per screen, about 5 minutes): profile → photo of a U.S. state or federal photo ID plus a selfie → camera and microphone check (the system-check page) → agree to rules (camera on, one device, challenges, recording consent).
3. **Dashboard.** One primary action: "Join class" (enabled from 10 minutes before session start), the hours progress bar (credited out of 40), the next session, make-ups due and exam status.
4. **Live class.** See section 6.
5. **Make-ups.** See section 7.
6. **Exam.** See section 8.
7. **Certificate and results.** See section 9.

## 6. Live classroom

- **Token endpoint.** Replaces the current unauthenticated `/api/livekit/token`. It requires a Convex-authenticated user, an active session window, and, for students, an enrollment in the cohort with ID uploaded. Identity is the user ID, never user-supplied. Students get `canPublish` camera and microphone only (no screen share) and no `roomCreate`. Instructors get publish, screen share, and room admin. Auditors get `hidden: true` and subscribe-only. The TTL matches the session length.
- **One device.** A fixed identity per user means LiveKit disconnects the older connection when a duplicate joins (`DUPLICATE_IDENTITY`). The webhook records `duplicate_device` and raises an instructor alert.
- **Attendance.** LiveKit webhooks go to a Convex HTTP action (signature verified with the LiveKit webhook receiver, deduplicated by event ID) and are written to `attendanceEvents`. Credited minutes are computed server-side: present, camera on, and not marked absent by a challenge. Gaps under 2 minutes are forgiven and the client auto-reconnects. Gaps of 2 minutes or more become absences eligible for make-up. Camera off for more than 1 minute flags the student, and camera-off minutes are not credited.
- **Session start.** The instructor confirms their Florida teaching address. The browser geolocation is captured and checked to be inside Florida (state bounding polygon), and both are stored. The instructor's name and DI license number are snapshotted onto the session. An expired license blocks the start.
- **ID verification.** On a student's first join, the instructor sees the ID photo next to the live tile and clicks Verified or Reject. Students cannot be credited until verified.
- **Daily attendance signature.** The student e-signs the attendance log on their first join each session day.
- **Slides.** The deck version is pinned per session. The current page is stored in Convex, so all clients update in real time. Next is disabled until `max(1 min × words / 50, prorated)` has elapsed. Each page view is written to `slideViews`. Time only counts as discussed while the instructor is connected and publishing audio.
- **Challenges.** When a session starts, a Convex scheduled function plans one challenge at a random time in each window of 2 hours or less. The client shows a modal (a short code or prompt). If attempt 1 fails or times out (window: 2 minutes), the student gets attempt 2 within 5 minutes. If both fail, the student is marked absent from the challenge time until they next pass, and the case goes to the admin review queue.
- **Instructor UI.** Slides, a 20-tile paged video grid with flagged students pinned, an alerts panel (camera off, duplicate device, failed challenge, disconnected), a questions inbox, and class chat. LiveKit adaptive stream, simulcast, and dynacast keep 40-person classes smooth.
- **Recording.** LiveKit Egress (room composite) writes to Cloudflare R2. Recordings are kept at least 2 years and used for make-ups and audits.
- **Auditor.** Hidden, subscribe-only participant with the instructor's view.

## 7. Make-ups

- An absence of 2 minutes or more creates a `makeupAssignment` covering exactly the missed recording range.
- The player has no seeking forward. Slide minimum times still apply. Challenges are injected at least every 2 hours of playback. The rule does not require this for recordings, but it makes the record more defensible.
- Questions from the player go to the instructor inbox with a recording timestamp.
- The 10-hour total make-up cap per enrollment is enforced. Absences beyond the cap require attending the equivalent live session in a later cohort.

## 8. Exam

- **Import.** The admin uploads a CSV/XLSX template (subject, type, prompt, choices, correct answer). Validation: exactly 170 questions, the per-subject counts in the section 2 curriculum table, no more than 50% true/false per subject, and no malformed rows. The version is saved locked. Activating a new version requires the admin to confirm "Division-approved" with an approval date or reference.
- **Eligibility.** 40 hours credited, ID verified, and all make-ups complete.
- **Delivery.** Only during a scheduled `exam` session with a live instructor, after an ID re-check. Question and choice order are randomized per attempt and stored. Every answer autosaves to Convex, with a local browser backup that resyncs after reconnecting. Submitting before 2 hours have elapsed is blocked. One device is enforced as in class.
- **Scoring.** Server-side; 128 or more correct passes. The student e-signs on submit. The attempt, randomized order, answers, score and signature are stored as the original exam record.
- **Retakes.** School-configurable: maximum attempts and waiting period. Default is 1 retake after 24 hours, which the admin should confirm.

## 9. Completion, certificates and records

- **Completion.** Requires a pass, 40 credited hours, and no unresolved challenge reviews. The instructor signs off ("I verified identity, attendance, and completion").
- **LIAS queue.** Shows each student ready for filing, with all FDACS-16103 fields on one screen, copy buttons, and a business-day countdown (Florida state holidays considered; deadline = completion date + 3 business days). The admin files in LIAS, then uploads the LIAS certificate PDF. The app stores it and emails it to the student with their training results (hours, exam score).
- **Audit packets.** One-click PDF export per student (identity verification, attendance and signatures, challenges, make-ups, exam, certificate) and per session (schedule, instructor and license, location attestation, deck version and references, slide timings, attendance roster, challenge log, recording link). A bulk export (ZIP) covers a date range.
- **Retention.** Compliance data is never deleted for at least 2 years. Deletion after that is manual and admin-only.

## 10. Compliance checklist (for the DS holder's review)

The implementation will produce a document that maps each row in section 2 to the feature that enforces it and the record that proves it, with screenshots. That document is what the DS holder or counsel reviews before launch.

## 11. Rebrand and removals

- Rename to "Sunshine Security School" in the app title, metadata, emails, and package name. Theme tokens (colors, logo) live in one place.
- Remove Learn Now, Courses, the AI assistant (`/api/ai/chat`, `features/ai-assistant`), voice channels, the workspace switcher, `sampleData.jsonl`, and the curriculum tables.
- Keep translation for interface strings and chat only. Never translate course decks or exam content (they are Division-approved as written).
- Chat channels become per-cohort class chat. DMs remain (student ↔ instructor/admin).

## 12. Performance

- Replace every unbounded `.collect()` (18 found) with indexed `.take(n)` or `.paginate()`. Chat loads the latest 50 messages, with older ones loaded on scroll.
- Add an index for the join code (replaces the `.filter` scan in `workspaces.ts`). Normalize index names.
- Use denormalized counters (`creditedMinutes`, `makeupMinutesUsed`, unread counts) instead of recomputing.
- Split the 2,424-line channel page into focused components. Use `next/dynamic` for the video, slides/PDF and exam modules. Render server layouts where data is not live.
- Optimistic updates for chat sends, challenge answers and exam answers.
- Targets: LCP under 1.0 s on the dashboard over broadband; interaction to next paint under 200 ms; dashboard JS bundle under 200 KB gzipped. Bundle-size and Lighthouse budgets enforced in CI.

## 13. Reliability and security

- Video auto-reconnects. Exam answers survive refreshes and connection drops.
- The server owns attendance, the challenge schedule and grading. The client is never trusted.
- If LiveKit is unavailable, the instructor sees a banner and the session clock pauses, so no student is marked absent for platform downtime. These pauses are logged.
- Webhooks are signature-verified and idempotent.
- Sentry for client and server errors. A pre-class system-check page.
- Role checks in every Convex function. ID images and recordings are private and served by short-lived URLs to instructor, admin and auditor only.
- Fix the unauthenticated LiveKit token endpoint (section 6).

## 14. Testing

- Unit tests: challenge scheduling (every window of 2 hours or less), retry and absence logic, credited-minute calculation including the 2-minute grace, 10-hour make-up cap, reading-time math, exam import validation, randomization, scoring, business-day deadline.
- Convex function tests for role permissions on every compliance query and mutation.
- One end-to-end test: webhook enrollment → onboarding → live session (simulated LiveKit webhooks) → challenge pass and fail → make-up → exam → sign-off → LIAS queue.

## 15. Build order (for the implementation plan)

1. Rebrand plus removals.
2. Performance and security fixes on the remaining code.
3. Roles, cohorts, sessions, enrollment webhook, onboarding.
4. Live classroom: token, attendance, one device, location, ID verification, slides.
5. Challenges and admin review.
6. Recording and make-ups.
7. Exam engine.
8. Completion, LIAS queue, audit packets, compliance checklist.
