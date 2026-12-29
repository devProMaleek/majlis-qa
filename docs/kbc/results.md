# KBC 2026 results

What happened when Majlis Q&A was first used at a real event: KBC 2026 in Lagos, 25 to 27 December 2026. The figures come from the production database and the Vercel and Supabase usage pages, read on 27 December. Times are Lagos time. Nobody's question is quoted here.

## In short

- Attendees sent **158 questions** over the three days. Two of them look like a moderator trying the app out, so about 156 were real.
- The product owner called the first day a success, and counted 2 or 3 paper questions that day against 76 in the app.
- No outage was reported, and the free plans were enough: usage stayed far below every limit.
- Moderators opened sessions and read questions, but didn't use **Select** or **Mark answered** in the sessions themselves. The app therefore can't show which questions were answered.

## The three days

| Day | Session used | Open | Questions | When they came |
| --- | --- | --- | --- | --- |
| Friday 25 | Lecture 1 | 12:32 to 12:33, then 15:01 to 18:41 | 77 | 1 at 12:33, then 76 from 15:01 to 16:12 |
| Saturday 26 | Lecture 4 | 9:08 to 9:09, then 9:47 to 20:00 | 35 | 1 at 9:08, then 34 from 10:30 to 16:05 |
| Sunday 27 | Day 3: Questions and Answers | 14:37 to 18:45 | 46 | 14:43 to 15:51 |

- **Questions come in bursts at question time.** Friday's busiest half hour brought 47 and Sunday's 32. On Saturday, with the session open all day, they were spread out, 12 at most in half an hour.
- **The busiest minute brought 7 questions.** The [load test](load-test.md) sends 500 in a minute.
- The questions at 12:33 on Friday and 9:08 on Saturday were each selected within about a minute, in a session closed again straight away. That is why they look like tests.

## How it was set up

- **Event:** on 25 December, from the organisers' timetable: nine sessions, two lectures and a question-and-answer session each day. Attendees reached it by QR code or at `/kbc`.
- **Moderators:** one shared account for everyone, the product owner's choice. It was simple, but the history can't show which moderator did what.
- **SQL:** the blocks in [setup.md](setup.md) were adapted to nine sessions and run with the Supabase CLI. It runs one statement at a time, so they were rewritten as `do` blocks.
- **Rehearsal:** on production on 23 December. It covered opening and closing sessions, Select, return to queue, dismiss, restore and Mark answered. It also led to two fixes, live before the event ([PR #20](https://github.com/devProMaleek/majlis-qa/pull/20)). On the morning of 25 December the product owner tested it on real phones, and confirmed that a question sent while the moderator's phone was locked arrived. How long the phone was locked wasn't recorded.

## Hosting

| Measure | Used | Allowance |
| --- | --- | --- |
| Vercel requests, last 30 days | 27,300 | 1,000,000 |
| Supabase data out, 29 November to 27 December, production and staging together, load tests included | 0.167 GB | 5 GB |

Vercel's figure at each reading:

| When | Requests | Runbook limit |
| --- | --- | --- |
| 22 December, before the event | 19,100 | |
| 25 December, evening | 23,300 | 300,000 |
| 26 December, 12:42 | 24,900 | 450,000 |
| 26 December, 19:56 | 25,400 | 450,000 |
| 27 December, 12:30 | Not checked | 450,000 |
| 27 December, 18:43 | 27,300 | |

- **Far fewer people opened the page than we planned for.** Vercel's figure grew by about 2,000 requests a day on Saturday and Sunday. A first visit takes about 20, so that is roughly 100 new visitors a day at most. We planned for 1,100. This is an estimate: the app doesn't count visitors, and attendance wasn't recorded.
- **So the event didn't test a full hall.** The staging load test is still the only evidence for that.
- **The database was restarted each morning,** at 9:52, 8:58 and 7:24. The last two took about a minute each, and no questions were lost. Whether it was needed at this level of use isn't known.

## What went wrong

| What happened | Effect | Next time |
| --- | --- | --- |
| On Friday a moderator opened Lecture 1 instead of Lecture 2. It was first in the list, and the two titles were almost the same. | Friday's questions are all stored under Lecture 1. | Give sessions short, clearly different titles. Show moderators only the sessions they need that day. |
| On Saturday Lecture 4 stayed open all day, although Lecture 5 was due at 12:00. The product owner left it open, because switching would have made the questions seem to disappear. | Saturday's questions are all stored under Lecture 4. | Use one session for the whole day. |
| On Sunday the one session was meant to open in the morning, but was opened at 14:37. | Attendees couldn't send questions during that day's two lectures. | Name the person who opens the session, and have the admin check it at 9:00. |
| Nobody used Mark answered. | There is no record of which questions were read out. | See [Before the next event](#before-the-next-event). |
| The staff page said "Staff access is unavailable" just after Saturday's restart. | None: **Try again** worked. | Wait a minute after a restart, then check the staff page as well as the event page. |
| The first restart on 25 December didn't go through. Supabase asks for a second confirmation, which is easy to miss. | A short delay. | The [runbook](runbook.md#before-each-day) now says so. |
| 2 or 3 questions came on paper on Friday, probably from people without a phone or internet. | None: paper ran alongside, as planned. | Have a helper type paper questions in at the short address. |

## Before the next event

Suggestions, not decisions:

1. **Keep one session a day.** It asks the least of moderators, and questions can be sorted by time afterwards.
2. **Make Mark answered worth using, or do without it.** Moderators seem to have read straight from the list. Ask them why before changing the screen.
3. **Tell people about the app more than once.** Show the QR code on the screen, and have the lecturer or host mention it. Reaching more of the hall is likely to matter more than handling more load.
4. **Use one account per moderator** if knowing who did what matters. With a shared account, change its password as soon as the event ends.
5. **Build the admin screens.** Every change to sessions and moderators needed SQL.

## Still to do

- [ ] Read or save the questions the organisers want to keep. They are deleted on or after 26 January 2027 ([retention](setup.md#7-retention)).
- [ ] Do that soon: Supabase pauses a free project after about a week without activity. The questions stay stored, but nobody can read them until the project is restored. Restore it before the deletion too.
- [ ] Remove the rehearsal event, its two lectures and its 11 questions ([cleanup](setup.md#cleanup)).
