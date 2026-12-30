# Figma inspection and interaction decisions

Source: https://www.figma.com/design/Hy3mVWRxNcOPgTglY5yMyY

## Approved design references (recorded 5 December 2026)

The file's own handoff note (frame `13:32`, "START HERE / Polished Design System v2 and Codex Notes") says the `FINAL` frames supersede the appearance of the `ARCHIVE` frames, which document earlier wireframes.

- **`FINAL` frames are the approved visual direction:**

  | Surface | Frame |
  | --- | --- |
  | Attendee, mobile / desktop (submit) | `12:65` / `12:103` |
  | Moderator, desktop / mobile (live queue) | `12:136` / `12:194` |
  | Admin, desktop / mobile (overview) | `12:235` / `12:298` |
  | Staff sidebar | `12:32` |

- **`ARCHIVE` frames are historical UX specifications:** journeys, states and edge cases, not the approved appearance. Examples:
  - `1:58` attendee success and recovery
  - `5:21` attendee errors
  - `5:34` reading mode
  - `5:54` selected and offline
  - `5:64` event creation
  - `5:79` sessions
  - `5:90` team and invitations
  - `5:103` QR and publish
  - `5:113` mobile create and invite
- **The previews under `/preview` were built from the ARCHIVE frames listed below** and have not been rebuilt to the FINAL frames. The real attendee page and moderator screen are built to FINAL (see "Real attendee page" and "Real moderator screen" below). Rebuilding the admin and design-system previews is follow-up F6 in [status.md](status.md); this record does not change any screen.

## Original inspection (23 November 2026)

Inspected 23 November 2026 using Figma metadata, high-fidelity design context, screenshots and variable definitions before implementing each screen.

These are all `ARCHIVE` frames.

| Surface | Figma nodes |
| --- | --- |
| Attendee, mobile / desktop | `1:25`, `1:42` |
| Moderator, desktop / mobile | `1:91`, `1:131` |
| Organisation admin, mobile / desktop | `1:73`, `1:152` |
| Reusable component system | `7:36` |

No visible bitmap or SVG assets occur in these reference screens. Typography, borders, cards and controls form the visual system; no replacement imagery is needed.

## Tokens

Inter, regular / semibold / bold. Ink `#111827`; white `#ffffff`; primary blue `#2563eb`; light slate `#f1f5f9`; muted slate `#64748b`; green `#16a34a`; amber `#d97706`; border `#e2e8f0`; canvas `#f8fafc` (from screen context).

Cards: 12px radius and 16–18px padding. Desktop attendee panel: 16px radius and 30–32px padding. Mobile page gutter: 28px at 390px. Main headings: 26–30px; section headings 17–22px; body 13–15px. Controls: approximately 8–10px radius.

Section navigation uses the ink token on the light-slate surface: the original muted text on that surface measured 4.34:1, below the 4.5:1 requirement for small text. All other core Figma palette values are retained.

## Approved adjustment

The Figma specimens assign a 100px height to primary, secondary, disabled and destructive buttons and status badges. The user explicitly approved 44px minimum-height buttons and compact badges. Navigation targets are also at least 44px. Body text uses readable line heights, and success/warning text uses darker companion tokens where the original token would fail text contrast on a pale background. Destructive controls receive a distinct red treatment rather than looking identical to secondary actions.

## Missing or inconsistent interaction details

| Detail | Handling in this milestone / decision needed later |
| --- | --- |
| Admin overview says published; event details and mobile overview say draft | Consistent draft fixture. Previewing an attendee screen does not publish the fixture. Confirm final publishing prerequisites before Phase 2. |
| Queue badges say 12 new / 5 selected / 8 answered but only three example cards are shown | Use counts derived from the actual sample fixture; no simulated live totals. |
| Search scope, default filter and ordering unspecified | Local preview: New tab by default; case-insensitive search by question text or ID within the active tab, newest first. Documented preview behaviour only. |
| Mobile question detail transition unspecified | Open a labelled modal with focus management and an explicit close control; desktop keeps the master/detail layout. |
| Mobile Home / Events / Team / More and Sessions / Questions / Selected / More are text placeholders | Provide functional in-shell navigation for available content only; defer unspecified destinations. Review links switch previews, not account roles. |
| Error, disabled, loading, focus and keyboard styles incomplete | Use shadcn semantics and visible focus states; disabled mutations explain that the preview is not connected. |
| Submission length minimum, rate limits and retention not defined | Display the designed 1,000-character maximum. Do not invent server rules or accept submissions. Confirm limits, draft storage/expiry and privacy wording before Phase 3. |
| Staff role switching, invitations and organisation picker unspecified | Show organisation context, without a working role switch or tenant-access claims. Confirm membership model during authentication/RLS work. |
| Session close confirmation, restore semantics, reading-mode shortcuts and conflict resolution incomplete | Deferred in the previews. Resolved for the real moderator screen on 15 December 2026: see "Session controls and reading mode" below. |
| Dark mode is not designed | Ship the approved light theme only, independent of system theme. |
| QR layout uses a placeholder and example hostname | Do not generate a misleading QR; stable route shape is present, QR generation awaits an actual deployed origin. |

## Real attendee page (14 December 2026)

Built to FINAL `12:65` (mobile) and `12:103` (desktop). The FINAL frames show only the ready-to-send state, so the other states follow ARCHIVE `1:58` and `5:21`, with copy from the KBC pilot plan.

| Detail | Decision |
| --- | --- |
| Closed, loading, sending, sent, unsent, offline and rate-limited states are not in the FINAL frames | Closed and sent use the lecture card's style; the other messages appear under the send button. The send button reads "Try again" for a draft whose send was not confirmed, including after a reload. A lost reply says "We couldn't confirm that your question was sent" rather than "wasn't sent", because the question may have been stored. |
| Button and privacy copy | "Send question" and "Anonymous. Only the event team sees your question. No account needed." replace the frames' "Submit question" and privacy line (PRD wording). It said "the moderators" until 30 December 2026, when organisation admins could also download questions. |
| Lecture details line ("Session 01 · Questions open") | The page has no session number, so it shows the lecturer's name, when set, and "Questions open". |
| Desktop context text ("KBC 2026 • Public question page") and two subtitles | The event name appears once, beside the brand on desktop and under it on phones; one subtitle (the mobile frame's) at every width. |
| "Accepting questions" green | Uses the darker success text colour (see "Approved adjustment"); the dot keeps the frame's green. |
| Primary button hover | Darkens instead of lightening: white on the lighter hover blue failed text contrast (3.6:1). |

## Real moderator screen (15 December 2026)

Built to FINAL `12:136` (laptop) and `12:194` (phone). The FINAL frames show only a connected queue of new questions, so the selected and offline states follow ARCHIVE `5:54`, with copy from the KBC pilot plan.

| Detail | Decision |
| --- | --- |
| Page title | The lecture title stays the main heading so moderators always see which lecture they are in; "Live questions" and the frame's subtitle head the queue below it. |
| Connection label ("Connected", "Realtime connected") | Reads "Live", "Connecting…", "Reconnecting…" or "Offline", with the last update time under it. "Live" uses the darker success text colour: the frame's green on the light pill failed text contrast (3:1). |
| Status filters are not in the frames | Tabs for All, New, Selected, Answered and Dismissed, each with its count, under the search box. They wrap onto a second row on narrow phones. New is the default. |
| Actions are not in the frames, except "Select question" | Phones show the allowed actions on each card; laptops show them in the detail panel, with the first action as the wide blue button. Labels are the PRD section 9 action names ("Select", "Mark answered", "Return to queue", "Dismiss", "Reopen", "Restore") at every width. |
| Laptop detail panel on a long list | Not designed: the frames show only a short list. The panel stays in view while the list scrolls, and a question too long for the window scrolls inside it with the actions held at the bottom (added 23 December 2026, after the live rehearsal test). |
| Laptop detail panel after an action | Keeps showing the question just changed, so a second click cannot act on a different question. |
| Offline card ("Actions disabled until secure reconnection and reconciliation") | Reworded to "You can still read the questions already loaded. Actions come back once the screen reconnects and refreshes the list." Shown, with actions disabled, only while the device is offline. When Realtime alone is down, actions stay available (each one checks the revision the moderator saw) and a note says "Live updates are paused. The list refreshes every 30 seconds." |
| Totals on phones ("05 Selected" wrapping mid-word at 104 px) | Plain counts without leading zeros, smaller text and padding below 640 px, and no subtitles, so no word breaks at 320 px. |
| Phone navigation ("Questions" pill; ARCHIVE "Sessions Questions Selected More") | Not built: the screen has one view, and "All lectures" is the way back. |
| "Reading mode" card | Built in PR E; see "Session controls and reading mode". |
| List order | Oldest first for New and All, selection order for Selected, most recent change first for Answered and Dismissed; the frames show newest first. |

## Session controls and reading mode (15 December 2026)

The FINAL moderator frames show neither session controls nor a reading view, only the "Reading mode" card in the laptop detail panel (`12:191`). Behaviour follows ARCHIVE `5:34` (reading mode) and `5:79` ("Close submissions", confirmation required), with copy from the KBC pilot plan.

| Detail | Decision |
| --- | --- |
| Where opening and closing live | Under the lecture title, beside the status badge (Not started, Open, Closed): "Open questions" when the lecture isn't open, "Close questions" when it is. |
| Close confirmation (ARCHIVE `5:79`) | A dialog: "Close questions for '<lecture>'?", "Attendees won't be able to send new questions. Questions already sent stay here.", with "Close questions" and "Keep open". Opening needs no confirmation. |
| Refusals | Shown under the controls: the lecture still open is named ("'<lecture>' is still open. Close it first, or ask the admin."); a change from an out-of-date screen says "This lecture was changed by someone else. It has been refreshed." |
| Attendee's unsent question when the lecture changes | Not designed. The question stays in the box; a closed lecture with nothing open says "You can send it when the next lecture opens."; once one opens, the button reads "Send to '<lecture>'" and nothing is sent until the attendee taps it. "Discard question" asks "Discard this question?" first. |
| "Reading mode" card placement | FINAL `12:136` puts it in the laptop detail panel, which phones don't have, so the card (the frame's title and description, plus "Open reading mode") sits under the totals at every width. |
| Reading view layout (ARCHIVE `5:34`) | Full screen. Top bar: "Reading mode", "n of m" and Close. The question in large type (28 px on phones, 34 px on tablets, 40 px on laptops; the frame shows 36 px) that wraps any unbroken text. Bottom bar: Previous, Next and "Mark answered". Nothing advances by itself, as the frame's footnote says. |
| Font size buttons ("A−", "A+") and "QUESTION #103 · SELECTED" | Not built. Type scales with the screen instead, and "n of m" shows the place in the selected list; the question's number from the list is not shown yet. |
| Shortcuts | Left and Right arrows move between questions, Escape closes and returns focus to "Open reading mode". Other keys are left to the browser. |
| A question leaving the selected list while it is shown | The question now in its place shows; at the end of the list, the last one. Marking a question answered therefore moves on to the next. Each question starts at the top, whatever the last one was scrolled to. |
| "Mark answered" failing | Not designed. The message shows above the bottom bar. If the moderator has moved on, or the question has left the list, it names the question by its opening words ("About '<first 60 characters>…':"); it still shows when no selected question is left. While a question waits for its reply, neither reading mode nor the list can act on it, and reading mode marks no other question until the reply arrives. |
| Screen sleep | The view asks the browser to keep the screen on while it is open, where the browser allows it. |

## Question downloads (30 December 2026)

Neither FINAL admin frame (`12:235`, `12:298`) has a download or export control, so the section uses the staff page's existing cards.

| Detail | Decision |
| --- | --- |
| Where it lives | A "Download questions" section on the staff page, under "Your lectures", with one card for each event. Admins and moderators see the same section; the file holds only the lectures each can access. |
| Button | "Download questions (Excel)", in the outline style so "Moderate" stays the main action. It reads "Preparing file…" and ignores more taps until the file arrives. |
| Messages | Under the button: "Downloaded. Look in your downloads.", "No questions to download yet.", "You have been signed out. Sign in again to download.", "You no longer have access to this event." and "The file could not be prepared. Check your connection and try again." |
| Care of the file | One line under the heading: keep it within the event team, and delete it when it is no longer needed. |
| Times | Shown in the time zone of the device that downloads the file, named in the column heading, because events have no time zone of their own. |

## Scope boundary

Review-only links, sample fixtures and disabled actions are deliberate additions needed to make the shells inspectable. The previews store and send no attendee draft. Production loading, success, offline/retry, auth and invitation screens must be inspected separately before implementation.

## Backend foundation: staff sign-in

The Figma file was inspected again on 23 November 2026 before adding authentication. It now contains newer FINAL attendee/admin/moderator frames, but no staff sign-in or account-access frame. The backend milestone preserves the first shell implementation; it does not redesign those screens.

The user explicitly selected a minimal email/password sign-in screen using the existing components. Missing interactions are resolved as follows: existing staff accounts only, no registration; labelled email/password fields; generic invalid-credentials feedback; pending/disabled states; no invented password-recovery or invitation links; fixed success destination `/staff`; an explicit no-membership state; sign-out with error feedback. The protected workspace is a read-only access summary, not an implementation of the final event/moderation dashboards.
