# Majlis Q&A
## Product Requirements Document (PRD)

**Version:** 1.0  
**Date:** 30 November 2026  
**Status:** Approved by Product Owner  
**Product Owner:** Project Founder  
**Product Management:** ChatGPT  
**Engineering Execution:** Claude Code  
**First Pilot:** Knowledge Builder Course (KBC), Lagos, Nigeria

---

# 1. Executive Summary

Majlis Q&A is a responsive web platform that allows attendees at Islamic lectures, seminars, conferences, and other knowledge gatherings to submit questions electronically.

Attendees access the platform through a QR code displayed at the venue. They can submit questions anonymously without creating accounts or installing an application.

Authorised moderators receive questions through a private real-time dashboard, where they can review, select, dismiss, and mark questions as answered.

Organisation administrators manage events, lecture sessions, moderator assignments, and question-submission availability.

The initial pilot will target the Knowledge Builder Course (KBC) in Lagos, Nigeria.

Majlis Q&A will be designed as a reusable multi-organisation platform while deliberately limiting the first release to the functionality required for successful event operations.

# 2. Problem Statement

## 2.1 Current Situation

At Islamic knowledge gatherings such as KBC, attendees traditionally submit questions by writing them on paper and passing them forward to the moderators.

While this method works, it introduces accessibility and operational challenges.

### Accessibility

In venues where brothers and sisters sit separately, female attendees may experience difficulty passing written questions to moderators.

Some rely on children or other intermediaries to deliver their questions. Attendees without an available intermediary may be unable to participate fully.

### Operational Inefficiency

Moderators must collect, organise, read, and select handwritten questions.

This introduces several challenges:

- Questions may be difficult to read.
- Some questions may not reach the moderator.
- Similar questions may be submitted repeatedly.
- Paper submissions can become disorganised.
- Moderators may struggle to prioritise questions.
- There is limited visibility into how many unanswered questions remain.

### Limited Accessibility for Other Attendees

Elderly attendees, shy participants, people seated far from the moderators, and attendees with mobility limitations may also experience difficulties submitting questions.

## 2.2 Problem Definition

**How might we enable every attendee to submit a question conveniently and privately while helping moderators manage questions efficiently during live lectures?**

# 3. Product Vision

To make question-and-answer sessions at Islamic knowledge gatherings more accessible, organised, and efficient through simple, reliable technology.

## 3.1 Product Mission

Provide an easy-to-use platform that connects attendees' questions with authorised moderators without introducing unnecessary barriers.

## 3.2 Product Principles

**Accessibility first:** Attendees should be able to participate regardless of seating location.

**Simplicity:** Core tasks should require minimal steps.

**Privacy:** Questions should not be publicly accessible by default.

**Reliability:** The application must behave predictably during live events and poor connectivity.

**Human-led moderation:** Moderators and lecturers retain responsibility for selecting and answering questions.

**Reusability:** The platform must support different organisations and events without organisation-specific code.

**Progressive enhancement:** Advanced capabilities should be introduced only when they solve validated problems.

# 4. Goals and Success Metrics

## 4.1 Primary Goals

1. Enable attendees to submit questions anonymously using smartphones or desktop browsers.
2. Allow moderators to receive and manage submitted questions in real time.
3. Support multiple lecture sessions within a single event.
4. Provide administrators with event and moderator-management tools.
5. Ensure submitted questions are accessible only to authorised personnel.
6. Deliver a dependable experience on mobile networks common in Nigeria.

## 4.2 Proposed Pilot Success Metrics

These are initial measurement targets and must be validated during pilot planning.

| Metric | Initial Target |
|---|---|
| Attendee submission completion | At least 90% of started submissions, excluding abandoned drafts |
| Confirmed delivery | 100% of success confirmations correspond to persisted questions |
| Real-time update latency | 95% visible within 2 seconds under normal network conditions |
| Duplicate prevention | No duplicate records from retrying the same submission ID |
| Unauthorised question access | Zero known successful unauthorised accesses |
| Session isolation | Zero questions silently assigned to the wrong lecture |
| Mobile usability | All essential tasks completed at supported mobile widths |
| Moderator satisfaction | Positive feedback from the pilot moderation team |

Completion-rate measurement must respect anonymous participation and avoid unnecessary personal tracking.

A successful pilot does not require every submitted question to be answered.

# 5. Target Users

## 5.1 Attendee

An individual attending an Islamic lecture who wants to ask a question.

**Needs:**
- Access the question page quickly.
- Identify the active lecture.
- Submit anonymously.
- Receive reliable delivery confirmation.
- Avoid losing written questions during network failures.

**Authentication:** Not required.

## 5.2 Moderator

An authorised staff member responsible for reviewing and presenting questions to a lecturer.

**Needs:**
- View assigned sessions.
- Receive new questions.
- Review questions quickly.
- Select suitable questions.
- Track answered questions.
- Recover from disconnections.
- Use the dashboard on mobile or desktop.

**Authentication:** Required.

## 5.3 Organisation Administrator

An authorised representative of an organisation conducting events.

**Needs:**
- Create and manage events.
- Create lecture sessions.
- Invite team members.
- Assign moderators.
- Publish events.
- Generate QR codes.
- Control submission availability.

**Authentication:** Required.

## 5.4 Platform Administrator

A trusted operator responsible for platform-level administration.

**Needs:**
- Provision organisations.
- Manage operational configuration.
- Investigate platform incidents.
- Maintain platform availability.

**Authentication:** Required.

Platform administrator access to private question content must not be routine. Exceptional access must be explicitly authorised, restricted, and audited.

# 6. Product Scope

## 6.1 MVP In Scope

### Organisation Management
- Provision organisations.
- Maintain organisation identity.
- Manage authorised organisation staff.

### Event Management
- Create events.
- Save event drafts.
- Edit event information.
- Publish events.
- Archive events.
- Generate a stable event URL and QR code.

### Lecture Session Management
- Create multiple sessions per event.
- Configure session titles and optional lecturer information.
- Order sessions.
- Manually open and close submissions.
- Allow only one open session per event.
- Retain questions after a session closes.

### Attendee Submission
- Access an event through its QR code.
- Automatically display the currently open session.
- Submit questions anonymously.
- Validate question length and content.
- Receive confirmation.
- Retain drafts when delivery is unconfirmed.
- Enforce submission limits.

### Moderator Dashboard
- Access assigned sessions.
- View private questions.
- Receive real-time question notifications.
- Search and filter questions.
- Select, answer, dismiss, and restore questions.
- Use a distraction-free reading mode.
- Download an event's questions as a spreadsheet.
- Recover safely from connection interruptions.

### Security and Permissions
- Staff authentication.
- Organisation-level authorisation.
- Session-based moderator assignments.
- Server-side validation.
- Rate limiting.
- Protection against duplicate submissions.
- Audit records for important moderation actions.

## 6.2 Explicitly Out of Scope

The MVP will not include:

- Native iOS or Android applications.
- Attendee registration.
- Public question feeds.
- Attendee voting or upvoting.
- AI-generated religious answers.
- AI question categorisation or duplicate clustering.
- Payment processing.
- Subscription billing.
- Public self-service organisation registration.
- Advanced analytics.
- Audio transcription.
- Integration with YouTube or livestream platforms.
- Public lecturer profiles.
- Automated question-answer publication.

These features may be reconsidered after validating the first release.

# 7. Core Business Rules

The following rules are approved requirements and must be enforced by the backend.

**BR-001:** Every event belongs to exactly one organisation.

**BR-002:** An organisation may own multiple events.

**BR-003:** An event may contain multiple lecture sessions.

**BR-004:** An event must have one stable public QR-code URL.

**BR-005:** The public event page must resolve the current active session.

**BR-006:** Only one session per event may accept questions at any given time.

**BR-007:** Session opening and closing must be manual.

**BR-008:** Publishing an event must not automatically open its sessions.

**BR-009:** Attendees must not be required to register or provide personal information.

**BR-010:** Questions must be associated with the correct lecture session.

**BR-011:** A question drafted for a session must not silently move to another session.

**BR-012:** Questions must not be publicly readable.

**BR-013:** Only authorised organisation personnel and assigned moderators may access private questions.

**BR-014:** A moderator cannot access another organisation's private questions merely by knowing a URL or identifier.

**BR-015:** A submission is successful only after durable server persistence.

**BR-016:** Retrying an identical submission must not create duplicate records.

**BR-017:** Closing a session stops new submissions but does not delete existing questions.

**BR-018:** Reopening a closed session must preserve its original questions.

**BR-019:** Moderator status changes must be persisted and validated.

**BR-020:** Realtime notifications must not be treated as the authoritative question store.

# 8. Functional Requirements

## 8.1 Organisation Management

**FR-ORG-001:** Platform administrators can provision organisations.

**FR-ORG-002:** Every organisation must have a unique system identifier and public slug.

**FR-ORG-003:** Organisation administrators can update authorised organisation details.

**FR-ORG-004:** Organisation administrators can invite staff members by email.

**FR-ORG-005:** Invited users must accept invitations before receiving protected access.

**FR-ORG-006:** Organisation administrators can manage staff roles and session assignments.

**FR-ORG-007:** Organisation data must be isolated from other organisations.

## 8.2 Event Management

**FR-EVT-001:** Organisation administrators can create an event.

**FR-EVT-002:** Events can initially be saved as drafts.

**FR-EVT-003:** Events must support a title, slug, dates, and optional description.

**FR-EVT-004:** An organisation can manage multiple events.

**FR-EVT-005:** Event URLs must use a stable public identifier.

**FR-EVT-006:** Administrators can publish events after required information is supplied.

**FR-EVT-007:** Published events can be archived.

**FR-EVT-008:** Archiving must prevent new public submissions.

**FR-EVT-009:** Event slugs must be unique within their organisation.

## 8.3 Lecture Session Management

**FR-SES-001:** Administrators can create sessions within an event.

**FR-SES-002:** Sessions must support a title and display order.

**FR-SES-003:** Optional lecturer information may be stored.

**FR-SES-004:** Sessions use the following lifecycle:

- Scheduled
- Open
- Closed

**FR-SES-005:** Authorised staff can manually open submissions.

**FR-SES-006:** Authorised staff can manually close submissions.

**FR-SES-007:** The system must reject attempts to open another session when one is already open.

**FR-SES-008:** Session state transitions must be protected against concurrent conflicting requests.

**FR-SES-009:** Existing questions remain available after closure.

**FR-SES-010:** Closed sessions may be reopened by authorised staff.

## 8.4 Public Question Submission

**FR-QST-001:** Attendees can open the public event page without authentication.

**FR-QST-002:** The page displays event identity and current session information.

**FR-QST-003:** If no session is open, the page shows an appropriate unavailable state.

**FR-QST-004:** If a session is open, attendees can submit a question.

**FR-QST-005:** A question must contain valid non-whitespace content.

**FR-QST-006:** The proposed initial limit is 1,000 characters.

**FR-QST-007:** The proposed minimum is 10 characters.

**FR-QST-008:** Attendees receive confirmation only after persistence succeeds.

**FR-QST-009:** A failed or unconfirmed submission retains its draft.

**FR-QST-010:** Every submission attempt includes an idempotency identifier.

**FR-QST-011:** The backend checks the active session when receiving the submission.

**FR-QST-012:** The backend rejects submissions for closed, archived, unpublished, or mismatched sessions.

**FR-QST-013:** Attendees cannot read other attendees' submitted questions.

**FR-QST-014:** Server-side abuse protection must limit excessive submissions.

## 8.5 Question Moderation

Questions use four statuses:

- New
- Selected
- Answered
- Dismissed

**FR-MOD-001:** Moderators can view questions for authorised sessions.

**FR-MOD-002:** New questions appear without a full page reload during normal connectivity.

**FR-MOD-003:** Moderators can filter questions by status.

**FR-MOD-004:** Moderators can search question text.

**FR-MOD-005:** Moderators can select questions.

**FR-MOD-006:** Selected questions appear in a dedicated queue.

**FR-MOD-007:** Moderators can mark selected questions as answered.

**FR-MOD-008:** Moderators can dismiss questions.

**FR-MOD-009:** Dismissed questions may be restored.

**FR-MOD-010:** Answered questions may be returned to the selected state for correction.

**FR-MOD-011:** Moderators can open a distraction-free reading view.

**FR-MOD-012:** The dashboard must show connection status.

**FR-MOD-013:** The dashboard must reconcile question data after reconnection.

**FR-MOD-014:** Conflicting moderator updates must not silently overwrite one another.

**FR-MOD-015:** Significant question-status changes must be recorded in an audit trail.

**FR-MOD-016:** Organisation administrators and assigned moderators can download an event's questions as a spreadsheet, limited to the lectures they can access. Each download must be recorded.

# 9. Question Status Transitions

| Current Status | Action | Next Status |
|---|---|---|
| New | Select | Selected |
| New | Dismiss | Dismissed |
| Selected | Mark answered | Answered |
| Selected | Return to queue | New |
| Selected | Dismiss | Dismissed |
| Answered | Reopen | Selected |
| Dismissed | Restore | New |

Other transitions must be rejected unless explicitly added to the product specification.

Each accepted status change must identify the authorised actor and preserve the action in the audit history.

# 10. User Journeys

## 10.1 Attendee Journey

1. Attendee scans the event QR code.
2. Browser opens the event's public page.
3. The system identifies the currently open session.
4. Attendee sees the event and lecture information.
5. Attendee enters a question.
6. Attendee taps Submit.
7. Backend validates the question and verifies the session.
8. Backend applies abuse limits and checks submission idempotency.
9. Question is persisted.
10. Attendee receives confirmation.

**Failure path:** If delivery cannot be confirmed, the question remains available as a draft and may be retried safely.

## 10.2 Moderator Journey

1. Moderator authenticates.
2. Moderator opens an assigned session.
3. The dashboard loads existing questions.
4. Moderator receives new question notifications.
5. Moderator reads a question.
6. Moderator selects or dismisses it.
7. Selected questions appear in the selected queue.
8. Moderator presents a question to the lecturer.
9. Moderator marks the question answered.
10. All authorised moderator dashboards receive the updated state.

## 10.3 Organisation Administrator Journey

1. Administrator signs in.
2. Administrator creates an event draft.
3. Administrator enters event details.
4. Administrator creates lecture sessions.
5. Administrator invites or selects moderators.
6. Administrator assigns moderators to appropriate sessions.
7. Administrator reviews and publishes the event.
8. Administrator generates and distributes the stable QR code.
9. Authorised staff manually open submissions for the relevant session.
10. After the lecture, authorised staff close the session.

# 11. Roles and Permissions

| Capability | Platform Admin | Organisation Admin | Assigned Moderator | Attendee |
|---|---|---|---|---|
| Provision organisations | Yes | No | No | No |
| Manage organisation settings | Restricted | Yes | No | No |
| Create events | Restricted | Yes | No | No |
| Create sessions | Restricted | Yes | No | No |
| Manage staff invitations | Restricted | Yes | No | No |
| Assign moderators | Restricted | Yes | No | No |
| Open/close authorised sessions | Restricted | Yes | Yes | No |
| View private questions | Exceptional audited access | Yes, own organisation | Yes, assigned sessions | No |
| Moderate questions | Exceptional audited access | Yes, own organisation | Yes, assigned sessions | No |
| Download private questions | Exceptional audited access | Yes, own organisation | Yes, assigned sessions | No |
| Submit anonymous questions | Yes | Yes | Yes | Yes |

Permissions must be enforced on the server and database, not merely through hidden interface elements.

# 12. User Interface and Experience

## 12.1 Design Direction

Majlis Q&A follows a modern, minimal SaaS aesthetic.

### Visual Foundations

- Primary: Blue `#2563EB`
- Main text: Slate `#111827`
- Background: `#F8FAFC`
- Surface: White `#FFFFFF`
- Borders: `#E2E8F0`
- Success: Green `#16A34A`
- Warning: Amber `#D97706`
- Error: Red `#DC2626`
- Typography: Inter
- Icons: Consistent vector icon system

## 12.2 Attendee Interface

Mobile-first, with a polished desktop experience.

Required UI elements:

- Event branding.
- Current session indicator.
- Question input.
- Character counter.
- Submit action.
- Privacy information.
- Submission status feedback.

## 12.3 Moderator Interface

Desktop-first, with complete mobile support.

Required UI elements:

- Assigned event/session information.
- Connection status.
- Question counts.
- Question filters.
- Search.
- Question queue.
- Question detail panel.
- Moderation actions.
- Selected-question queue.
- Reading mode.

## 12.4 Administrator Interface

Responsive across mobile and desktop.

Required UI elements:

- Organisation overview.
- Events.
- Event setup workflow.
- Lecture sessions.
- Team management.
- Moderator assignments.
- Event QR-code management.
- Session controls.

## 12.5 Responsive Requirements

| Viewport | General Behaviour |
|---|---|
| Below 640px | Single-column layout and mobile navigation |
| 640–1023px | Adaptive tablet layout |
| 1024px and above | Desktop sidebar and multi-column workspace |

Every essential moderation and administrative action must remain available on mobile.

## 12.6 Figma Reference

Approved visual direction and design references:

https://www.figma.com/design/Hy3mVWRxNcOPgTglY5yMyY

The `FINAL` frames represent the updated visual direction. Earlier `ARCHIVE` frames are historical references and must not override approved product behaviour.

Figma is a visual reference, not the authority for business logic or security requirements.

# 13. Non-Functional Requirements

## 13.1 Performance

- Public submission pages must be lightweight.
- Core functionality should work on common low-end smartphones.
- The application must minimise unnecessary network requests.
- Real-time update performance must be measured under realistic load.

## 13.2 Reliability

- Successful submissions must already be persisted.
- Retry handling must avoid duplicate questions.
- Network failures must not silently discard drafts.
- Real-time disconnections must not permanently hide persisted questions.
- Reconnecting dashboards must reload authoritative data.

## 13.3 Security

- All protected endpoints require authentication and authorisation.
- Organisation data must be isolated.
- Session assignments must be verified server-side.
- User-generated text must be rendered safely.
- Secret keys must never be exposed in client bundles.
- Abuse limits must use a shared server-side mechanism.
- Important administrative actions must be auditable.

## 13.4 Privacy

- Attendees are anonymous by default.
- Names, phone numbers, and email addresses are not required.
- Private questions must not appear in public APIs.
- Question content must not be included unnecessarily in analytics or routine logs.
- Retention and deletion policies must be documented.
- Question drafts stored locally should be cleared after successful submission.

## 13.5 Accessibility

Target WCAG 2.2 AA.

The interface must provide:

- Accessible labels.
- Keyboard navigation.
- Readable text.
- Sufficient colour contrast.
- Visible focus indicators.
- Touch-friendly controls.
- Clear error feedback.
- Screen-reader-compatible status announcements.

# 14. Data Model — Conceptual

The database design must support the following core entities:

### Organisation
Represents a company, Islamic organisation, or other event organiser.

### User / Profile
Represents an authenticated staff member.

### Organisation Membership
Associates a user with an organisation and role.

### Event
Represents a knowledge gathering owned by an organisation.

### Lecture Session
Represents an individual lecture or Q&A session belonging to an event.

### Moderator Assignment
Associates an authorised moderator with a lecture session.

### Question
Contains an attendee-submitted question, its session association, status, and submission metadata.

### Question Activity
Records important moderation actions.

### Staff Invitation
Represents an invitation awaiting acceptance or expiry.

Physical schemas, constraints, foreign keys, and migrations will be maintained in the engineering architecture specification.

# 15. Technology Direction

The proposed technical stack is:

| Layer | Technology |
|---|---|
| Web application | Next.js App Router |
| Language | TypeScript |
| Styling | Tailwind CSS |
| UI components | shadcn/ui |
| Database | PostgreSQL via Supabase |
| Authentication | Supabase Auth |
| Real-time | Supabase Realtime |
| Validation | Zod |
| Forms | React Hook Form |
| Deployment | Vercel |
| Monitoring | To be finalised during engineering setup |

The intended architectural approach is a modular monolith.

Major changes to the technical direction must be documented and reviewed before implementation.

# 16. MVP Release Milestones

## M0 — Product Definition

Deliverables:
- Approved PRD.
- Approved core business rules.
- Design references.
- Prioritised delivery backlog.

## M1 — Engineering Foundation

Deliverables:
- Project structure.
- Development environment.
- Shared design system.
- Authentication foundation.
- Database migration infrastructure.

## M2 — Organisation Management

Deliverables:
- Organisation provisioning.
- Staff memberships.
- Permissions.
- Organisation management.

## M3 — Events and Sessions

Deliverables:
- Event creation and publishing.
- Session creation and management.
- Manual session activation.
- Stable public event URLs.

## M4 — Attendee Questions

Deliverables:
- Public question page.
- QR-code generation.
- Anonymous submission API.
- Validation and abuse controls.
- Delivery confirmation and retry handling.

## M5 — Moderation

Deliverables:
- Assigned session dashboard.
- Real-time question queue.
- Status management.
- Selected-question workflow.
- Reading mode.
- Reconnection recovery.

## M6 — Event Readiness

Deliverables:
- Staff invitation completion.
- Security tests.
- Accessibility review.
- Mobile usability tests.
- Load testing.
- Monitoring and operational documentation.

## M7 — KBC Pilot

Deliverables:
- Organiser review.
- Pilot configuration.
- Test lecture.
- Production deployment.
- Post-event feedback.

# 17. MVP Acceptance Criteria

The MVP is ready for a supervised real-world pilot only when all the following conditions hold.

**AC-001:** An authorised organisation administrator can create and publish an event.

**AC-002:** An event can contain multiple sessions.

**AC-003:** The system prevents multiple open sessions within one event.

**AC-004:** The event QR code links to a stable URL.

**AC-005:** An attendee can submit a question without registering.

**AC-006:** A submitted question belongs to the intended open session.

**AC-007:** A submission cannot succeed against a closed session.

**AC-008:** Successful submission confirms persisted data.

**AC-009:** Retrying the same submission identifier does not create another question.

**AC-010:** Unauthorised users cannot read private questions.

**AC-011:** Assigned moderators can access their permitted session queue.

**AC-012:** Moderators can select, answer, dismiss, and restore questions.

**AC-013:** Concurrent moderation changes are handled safely.

**AC-014:** A disconnected moderator can reconnect and recover the current question state.

**AC-015:** Admin and moderator workflows function on supported mobile widths.

**AC-016:** The system provides clear loading, empty, error, unavailable, and offline states.

**AC-017:** Rate-limiting controls are enforced by the backend.

**AC-018:** The application passes the agreed security, accessibility, and operational readiness checks.

**AC-019:** A downloaded file contains every question from the lectures the staff member can access, and no others.

# 18. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Poor internet connectivity | Lightweight interface, draft retention, safe retry |
| Excessive anonymous submissions | Rate limits and abuse protection |
| Unauthorised question access | Strong tenant isolation and session permissions |
| Duplicate submissions | Idempotency keys |
| Moderator conflicts | Conditional updates and state reconciliation |
| Session confusion | Server-controlled active session |
| Organisers resist adoption | Demonstration, usability feedback, gradual pilot |
| Attendees without smartphones | Retain paper submission as an alternative |
| Scope creep | Strict MVP exclusions and change approval |
| Event-day outage | Monitoring, tested recovery procedures and paper fallback |

# 19. Open Decisions and Proposed Defaults

The Product Owner has approved the following initial defaults for MVP planning. Operational settings may be tuned through testing, and material changes must follow the change-management process.

| Topic | Approved Initial Default |
|---|---|
| Product name | Majlis Q&A |
| Event pilot | KBC, subject to organiser approval |
| Public organisation signup | Disabled for MVP |
| Organisation provisioning | Platform administrator |
| Maximum question length | 1,000 characters |
| Minimum question length | 10 characters |
| Submission rate limit | Start with 3 accepted questions per 5 minutes per attendee context; tune through testing |
| Question retention | Initial proposal: 30 days after event |
| Staff invitation mechanism | Expiring email invitations |
| Event publication | Require valid details, at least one session, and a usable moderator assignment |
| Multiple halls / parallel sessions | Deferred |
| Language support | English interface initially; accept Unicode question text |
| Dark mode | Deferred |
| Permanent question export | Excel download for organisation administrators and assigned moderators (FR-MOD-016), approved by the Product Owner on 29 December 2026. PDF deferred |
| Analytics | Minimal operational metrics only |

# 20. Definition of Done

A development task is considered complete only when:

1. Its approved requirements are implemented.
2. Acceptance criteria are met.
3. Relevant automated tests pass.
4. Permissions and error handling have been considered.
5. Mobile and desktop behaviour has been checked where applicable.
6. The implementation follows the approved design direction.
7. Documentation is updated when necessary.
8. Any deviations are disclosed.
9. The Product Owner accepts the completed work.

Claude Code must not treat compilation success alone as proof that a feature is complete.

# 21. Change Management

The PRD is the authoritative source for product requirements.

Changes must be handled as follows:

1. A new need or problem is identified.
2. Product management evaluates its impact.
3. The Product Owner approves or rejects the proposed change.
4. Relevant requirements and acceptance criteria are updated.
5. The engineering backlog is adjusted.
6. Claude Code implements against the updated specification.

Engineering implementation choices may be delegated to Claude Code, but major changes affecting product behaviour, privacy, security, scope, or architecture require review.

---

## Document Status

**PRD v1.0 — Approved**

Approved by the Product Owner as the baseline for Majlis Q&A's initial release.

Changed on 29 December 2026 with the Product Owner's approval: question downloads (FR-MOD-016 and AC-019, with sections 6.1, 11 and 19).

The initial operating defaults in Section 19 are approved for MVP planning and remain subject to validation, testing, and documented change control.

This document is the authoritative product requirements baseline for implementation, backlog management, and acceptance testing.
