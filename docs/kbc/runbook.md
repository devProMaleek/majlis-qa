# KBC 2026 runbook

**KBC 2026 has ended.** [Results](results.md) says what happened and what to change before using this page for another event.

For the KBC team, 25 to 27 December 2026, 9AM to 4PM Lagos time. Paper question slips run alongside Majlis Q&A the whole time. Print this page; write the admin's phone number on the printed copy, not here.

**Admin's phone:** ____________________

## Addresses

- **Attendees:** scan the QR code, or type **majlis-qa.vercel.app/kbc**. No sign-in, no personal details.
- **Moderators:** **majlis-qa.vercel.app/auth/sign-in**, then "Your lectures", then the lecture.

## Who does what

- **Admin (the product owner), all three days**, signed in with the organisation admin account. Can open and close any lecture, sorts out sign-in problems and decides when to switch to paper only.
- **Each lecture's moderators** sit with the lecturer. They press "Open questions" when question time starts and "Close questions" when it ends, choose questions with "Select", and read them out.
- **Only one lecture can be open at a time.** If "Open questions" says "'…' is still open. Close it first, or ask the admin.", the admin closes the earlier lecture. The admin also closes any lecture left open at the end of a session or the day.

## Before each day

- [ ] By 8AM, before anyone signs in, the admin restarts the production project in the Supabase dashboard (`supabase-apricot-grass`, not `majlis-qa-staging`: Project Settings → General → Restart project, then the red **Restart** button in the box that opens). The free server fills its memory over time, and a restart clears it. The site can't take questions for a few minutes. Wait a minute before checking; if the staff page says "Staff access is unavailable", press "Try again". It's back when the admin can sign in, choose a lecture under "Your lectures" and see both **Live** and "Last updated" with the current time, and no "Couldn't refresh the list." (don't press "Open questions"). **Live** alone isn't proof, because the list loads separately. Nor is the event page opening: it can open before that.
- [ ] Every moderator for the day signs in on their phone, opens their lecture, and sees **Live** at the top. Phones charged; chargers to hand.
- [ ] The QR code and the short address are ready on the projector or the printed signs. Show them all day, unless a [usage check](#vercel-usage-checks) was over its limit: then show them only near question time.
- [ ] The admin runs the checks in [setup.md](setup.md#3-checks): every lecture has a moderator, none is open.
- [ ] Paper slips and pens are out.

## Vercel usage checks

The free plan allows 1,000,000 requests in any 30 days, and going over can pause the site ([why](load-test.md#shared-lecture-check)). The admin reads "CDN Requests" on [Vercel's Usage page](https://vercel.com/devpromaleeks-projects/~/usage) at these times:

| When | Limit |
|---|---|
| 25 December, after the last lecture | 300,000 |
| 26 December, 12:30PM | 450,000 |
| 26 December, after the last lecture | 450,000 |
| 27 December, 12:30PM | 450,000 |

If the figure is over the limit, then from that moment until the end of KBC show the QR code and the short address only near question time, and ask attendees to close the page once questions close. If the site pauses anyway, [switch to paper](#switch-to-paper-only-when).

## After each day

- [ ] The admin closes any lecture still open.
- [ ] After 25 and 26 December, the admin does the [usage check](#vercel-usage-checks).

## Reading questions

Select the questions to read. Then "Open reading mode" shows them one at a time in large text; read one, press "Mark answered", and the next appears. Close reading mode to go back to the list.

## A moderator's phone loses connection

- Watch the indicator at the top: **Live**, **Reconnecting…** or **Offline**, and "Last updated" with the time.
- When the connection comes back, the list reloads by itself, and questions sent in the meantime appear. Attendees' questions are stored on the server, so nothing they sent is lost.
- Still not **Live** after a minute: reload the page. Still stuck: switch between Wi-Fi and mobile data, and read from paper while the admin opens the lecture on their phone.

## Sign-in problems

Go straight to the admin. There is no self-service password reset (the app can't send email yet). The admin fixes the account in the Supabase dashboard, and meanwhile runs the lecture from the admin account.

## Attendees told to wait although they've sent nothing

If several attendees see "You've sent several questions in the last few minutes" without having sent several, tell the admin at once. If the limit per network address is on, the admin turns it off ([setup.md](setup.md#6-per-address-limit)); the limit per phone stays.

## Switch to paper only when

- the event page has been down for more than 5 minutes, or
- moderators can't sign in and the admin can't cover their lecture.

The admin makes the call, closes the open lecture so no question arrives unseen, and notes the time and reason. Moderators carry on from paper. Go back to Majlis Q&A only at the start of a later lecture.

## Rehearsal checklist (before 25 December, hosted checkpoint H8)

On production, with the `kbc-rehearsal` event from [setup.md](setup.md#5-rehearsal) and real phones, iPhones included:

- [ ] Scan a printed QR code made with `npm run qr -- https://majlis-qa.vercel.app/e/dcl/kbc-rehearsal`, and type `majlis-qa.vercel.app/rehearsal` on another phone; both open the rehearsal page without a Vercel login.
- [ ] A moderator signs in and opens Lecture 1; attendees' phones show it within about a minute, without reloading.
- [ ] Questions sent from several phones appear on the moderator's screen within about 2 seconds.
- [ ] Select, reading mode and "Mark answered" work on a phone; "Close questions" stops new questions, and an attendee's unsent text stays on their phone.
- [ ] Opening Lecture 2 while Lecture 1 is open is refused; it opens once Lecture 1 is closed.
- [ ] An attendee types a question while Lecture 1 is open and doesn't send it. Once Lecture 2 opens, the text is still in the box and the button reads "Send to 'Rehearsal · Lecture 2'"; nothing is sent until they tap it.
- [ ] A moderator's phone switched to aeroplane mode and back shows Offline or Reconnecting…, then Live, with the questions it missed.
- [ ] A moderator's iPhone locked for five minutes while questions arrive shows Live again on unlocking, with those questions, without a reload.
- [ ] A question typed on an iPhone in Arabic with an emoji shows right to left, unchanged, on the moderator's card and in reading mode.
- [ ] Run the rehearsal cleanup in [setup.md](setup.md#cleanup); the dry-run query returns no row.
