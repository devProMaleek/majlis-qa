# KBC load test

Checks that Majlis Q&A copes with a full KBC hall before the event. The load runs on staging at hosted checkpoint H7 (21 December 2026), never against production: the scripts accept only the staging or local Data API, and for page loads only a branch preview or this computer. The one thing pointed at production is the page timing in step 4, five page loads from one phone-like browser.

## Pass bar

From the KBC pilot design, which follows PRD section 4.2:

| Check | Passes when | Measured by |
| --- | --- | --- |
| Confirmations match stored questions, retries included | The stored count equals k6's `questions_accepted`, although 1 in 10 questions is sent twice. The database refuses a second copy of a question, so this count is the proof; `--check` also looks for duplicates | `load:latency --check` |
| New questions appear on the moderator screen | 95% in a moderator's list within 2,000 ms of being sent, and none missing | `load:latency` |
| The attendee page is usable on a slow phone connection | Median within 5,000 ms at 1.6 Mbps down, 750 kbps up and 300 ms round trips | `load:page` |
| Failed requests | Fewer than 1%; a rate-limited reply isn't a failure | k6 (`http_req_failed`) |

k6 also fails the run if 99% of page loads, lecture look-ups or questions don't succeed, each judged on its own, if 95% of page requests take longer than 2 seconds, or if it skips any of the burst's questions because every simulated device was busy. Each command prints PASS or FAIL and exits with an error on FAIL.

## What it simulates

- **The hall:** 1,100 attendees arrive over 2 minutes and each opens the event page, which costs the database one look-up. From then on the phones ask Vercel, not the database, which lecture is open (see [Shared lecture check](#shared-lecture-check)). The test sends the database what Vercel would: one look-up every 2 seconds, as if the phones reached five of Vercel's regions, for the 2 minutes of arrivals and the 10 minutes after. Until the change on 22 December 2026 every phone asked the database itself, so the results up to that day are for a far heavier load.
- **Not simulated:** Vercel. Its [fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines) don't allow load tests without permission, so a full hall asking Vercel at once is untested. A few requests to the deployed site show whether it keeps the answers.
- **Question time:** once the hall is full, 500 questions arrive within a minute, each from a new phone. Every tenth is sent again a second later with the same IDs and text, like a phone whose confirmation was lost.
- **Moderators:** 5 connections signed in as the review moderator, each doing what the moderator screen does: listen for the lecture's live signal, read the question list a quarter of a second after it, and again every 30 seconds. A question counts when it first appears in a list read; the live signal's own time is shown beside it.

## Shared lecture check

Phones ask `/api/lecture/<organisation>/<event>` on the app's own site which lecture is open. Vercel keeps each answer for 10 seconds and may serve it for 20 more while it fetches a new one, so the database gets about 6 look-ups a minute from each Vercel region the phones reach, instead of about 2,200 from a full hall. If the database stops answering, Vercel can serve the last answer for up to 5 minutes.

- **How often a phone asks:** every 30 seconds while it waits for a lecture and every 2 minutes while one is open, only while the page is on screen, and at once when the attendee returns to the page or comes back online.
- **What attendees notice:** a phone that is waiting shows a newly opened lecture within about a minute. A phone still showing the last lecture can take up to about two and a half minutes to show the next. Questions are safe meanwhile: the database refuses one sent to a closed lecture, and the page then checks at once, keeps the text and offers to send it to the lecture now open.
- **An old answer can't reopen a closed lecture.** After such a refusal, if the shared answer still says that lecture is open, the phone asks the database itself.
- **Vercel's allowance:** 1,000,000 requests in any 30 days on Hobby, answers it has kept included; going over can pause the site. If all 1,100 phones kept the page on screen for three days of 7 hours, that would be about 2.8 million checks at one every 30 seconds, and about 700,000 at one every 2 minutes. The real figure lies between, depending on how long no lecture is open, and is lower because phones lock. Vercel's Usage page showed 19,100 used on 22 December 2026. The admin checks it after the first two KBC days and at 12:30PM on the last two ([limits](runbook.md#vercel-usage-checks)). From one check to the next, or to 4PM on the last day, is 3.5 hours of lectures: even a full hall asking every 30 seconds adds about 462,000 in that time. So the limit is 450,000, which leaves about 88,000 for page loads (a first visit takes about 20 requests). It's 300,000 after the first day, because two more days have to fit. If it's over a limit, show the QR code and the short address (majlis-qa.vercel.app/kbc) only near question time, and ask attendees to close the page once questions close. Hiding them alone isn't enough: a page that is already open keeps asking while it's on screen.

## Before starting

- H7 is a hosted checkpoint: run it only with the product owner's approval. The design asks for staging on the same Supabase plan as production, so the result applies to the event. Both are on the Free plan ([status.md](../status.md), F8) and share one allowance of 5 GB of data out a month with the event itself, so run the full test only as often as needed. Note the egress figure on the organisation's Supabase Usage page before the run and again once it has updated afterwards: the difference is what a full hall uses in 10 minutes, which shows whether three days of lectures fit in the allowance.
- `.env.staging.local` exists (`npm run staging:env`, see [staging-tests.md](../staging-tests.md)), and `npm run backend:seed:staging` has provided the review moderator and the practice event `dcl/moderator-practice`. Its Practice Lecture 1 (`a4000000-0000-4000-8000-000000000004`) must be open, with the review moderator assigned.
- k6 runs from a connection that can hold hundreds of connections at once: each question comes from its own simulated phone. Until 22 December 2026 all 1,100 phones kept one open. On 16 December 2026 a home connection couldn't, so that attempt measured the connection, not staging, and on 17 December the moderators, still on this computer, missed the bar over an unsteady home connection (see Results). The attendees and the moderators therefore both run on a GitHub runner (step 2). The stored-count check and the cleanup need the database, so they stay on this computer (step 3).
- For the runner, the repository's `staging-load` environment holds three secrets: the staging Data API address and its publishable key, which every preview build already sends to browsers, and the review moderator's password, so the listeners can sign in as the moderator. Neither the database password nor the secret key goes to GitHub: the listeners read only what a moderator can. The first two were set on 16 December 2026 from this computer, without printing them, with:

  ```sh
  gh api -X PUT repos/devProMaleek/majlis-qa/environments/staging-load
  node --env-file=.env.staging.local -e 'process.stdout.write(process.env.TEST_SUPABASE_URL)' | gh secret set STAGING_SUPABASE_URL --env staging-load
  node --env-file=.env.staging.local -e 'process.stdout.write(process.env.TEST_SUPABASE_KEY)' | gh secret set STAGING_SUPABASE_PUBLISHABLE_KEY --env staging-load
  ```

  The product owner sets the third the same way, from this computer:

  ```sh
  node --env-file=.env.staging.local -e 'process.stdout.write(process.env.TEST_REVIEW_PASSWORD)' | gh secret set STAGING_REVIEW_PASSWORD --env staging-load
  ```

- Wherever k6 runs, it uses the pinned image `grafana/k6:1.8.3`. The times to the moderator screen compare the clock k6 stamps questions with to the listeners' clock. On the runner both use the runner's clock. When the listeners run on another machine, both machines check theirs against the same time server (`time.google.com`) before starting, and they still do on the runner: each stops if its machine is more than 125 ms off, which keeps two machines within 250 ms of each other, and prints the offset (on 16 December this computer was 16 to 21 ms ahead). The wrapper then checks that Docker's clock agrees with its machine's. Afterwards, `load:latency` also fails a run whose send times are more than 250 ms ahead of the database's own times.
- Leave out `--page-url` for a full-size run: it would load-test Vercel, which needs Vercel's permission (see Not simulated, above). Time the page on production at the rehearsal instead (see step 4). A preview's bypass token is a separate approval too.
- If the per-address limit is to be on for KBC ([setup.md](setup.md#6-per-address-limit)), turn it on in staging first: every k6 request comes from one address (the runner's or this computer's), so a passing run shows a full burst stays under it.

## Running it

1. Run one test at a time. Before starting, make sure no earlier run of the workflow is queued or in progress (`gh run list --workflow load-staging.yml --limit 3`) and that step 3 has removed the last run's questions. The moderators refuse to start while questions from an earlier run are still stored.

2. Start the test on GitHub: Actions → **Load test (staging)** → **Run workflow**, keeping the defaults, or:

   ```sh
   gh workflow run load-staging.yml
   ```

   After the failure on 21 December 2026, which began about 9 minutes in, run it for the longest time allowed, so a slow build-up has time to show:

   ```sh
   gh workflow run load-staging.yml -f poll-minutes=15
   ```

   On the Free plan, restart staging in the Supabase dashboard a few minutes before, and record its memory and swap before and after the restart: on 22 December 2026 it was already short of memory when the test began. A restart clears most of it: before the run that passed that afternoon, swap fell from 532 MB to 166 MB. Wait until the processor is mostly idle again, about 3 minutes.

   Both commands test `main`. To test a branch before merging it, add `--ref <branch>`.

   The job takes about 16 minutes with the defaults, or about 21 with 15 minutes of the full hall, a minute or two of which is starting up, and loads no pages. It starts the moderators, waits until they're listening, runs k6, then waits for the moderators' report, which comes about 90 seconds after the last question arrives (k6 spreads the questions over a minute, so a small run's can come 30 seconds apart). The scale must stay below 1.999, because a moderator's read stops at 1,000 questions. Its log (`gh run view --log`) shows, in order: the moderators' clock offset and "Listening", k6's summary with `questions_accepted` and PASS or FAIL, the moderators' times with PASS or FAIL, and whether the moderators found as many questions as k6 confirmed. The job fails if any of the three fails.

   Only from a connection that can hold the hall, the test can run on this computer instead. Start listening as the moderators and wait for "Listening":

   ```sh
   npm run load:latency -- --session a4000000-0000-4000-8000-000000000004
   ```

   Then start the attendees from a second terminal:

   ```sh
   npm run load:attendee -- --session a4000000-0000-4000-8000-000000000004 --org dcl --event moderator-practice
   ```

   This takes about 13 minutes. The first terminal reports about 20 seconds after the last question arrives.

3. When k6 finishes, compare what it confirmed with what was stored, and remove the test questions. This needs the database, so it runs on this computer:

   ```sh
   npm run load:latency -- --session a4000000-0000-4000-8000-000000000004 --check --expect <questions_accepted> --cleanup
   ```

4. Time the page on a slow phone connection, 5 runs with an empty cache. On a preview this needs a bypass token: type it at the hidden prompt so it stays out of the shell history.

   ```sh
   read -rs LOAD_BYPASS_TOKEN && export LOAD_BYPASS_TOKEN
   npm run load:page -- https://majlis-qa-git-<branch>-devpromaleeks-projects.vercel.app/e/dcl/moderator-practice
   ```

   Without a bypass token, do this at the rehearsal (H8) instead, with a rehearsal lecture open: it times the real attendee page on production, five loads and not a load test. Record it as "page usable".

   ```sh
   npm run load:page -- https://majlis-qa.vercel.app/e/dcl/kbc-rehearsal
   ```

## Trying it locally

The same scripts at a hundredth of the volume, against the local stack. Serve the production build on port 3100 for the page (`npm run build`, then `npm run start -- --hostname 127.0.0.1 --port 3100`):

```sh
npm run backend:seed
node --env-file=.env.test.local --import tsx scripts/load/moderator-latency.ts --session a4000000-0000-4000-8000-000000000004 --idle 15
node --env-file=.env.test.local scripts/load/run-attendee-load.mjs --session a4000000-0000-4000-8000-000000000004 --org dcl --event moderator-practice --page-url http://127.0.0.1:3100/e/dcl/moderator-practice --scale 0.01 --ramp-seconds 15 --poll-minutes 1
node --env-file=.env.test.local --import tsx scripts/load/moderator-latency.ts --session a4000000-0000-4000-8000-000000000004 --check --expect <questions_accepted> --cleanup
npm run load:page -- http://127.0.0.1:3100/e/dcl/moderator-practice
```

On 16 December 2026 this passed: k6 had no failed requests and 6 of 6 questions confirmed and stored; questions appeared in all 5 moderators' lists within 337 ms at p95 (the live signal took 47 ms); and the page was usable in 3.2 seconds (median). That shows the scripts work, not that hosting copes. A run with the page address pointing nowhere failed on the page-load thresholds alone, and a question stamped 5 seconds ahead failed the clock check.

The GitHub flow, locally: the moderators read only what a moderator can, and the two counts are compared. k6 writes its summary through Docker, so keep the files in your home folder, which Colima shares with Docker:

```sh
mkdir -p ~/majlis-load
node --env-file=.env.test.local --import tsx scripts/load/moderator-latency.ts --session a4000000-0000-4000-8000-000000000004 --idle 15 --moderator-only --report-file ~/majlis-load/moderators.json
node --env-file=.env.test.local scripts/load/run-attendee-load.mjs --session a4000000-0000-4000-8000-000000000004 --org dcl --event moderator-practice --scale 0.01 --ramp-seconds 15 --poll-minutes 1 --summary-file ~/majlis-load/k6-summary.json
node scripts/load/compare-counts.mjs --k6-summary ~/majlis-load/k6-summary.json --moderators ~/majlis-load/moderators.json
```

Then run the check and cleanup as above. On 17 December 2026 this passed: 6 of 6 questions confirmed, all 30 sightings in the 5 moderators' lists within 343 ms at p95, and both counts 6. A second start was refused while those questions were still stored. The workflow's own step scripts passed the same way. With k6 left out, so no questions came, the step that finishes the moderators stopped them after its 60-second wait, and they reported FAIL, as they should.

On 22 December 2026, with the shared lecture check, it passed again: 5 of 5 questions confirmed and stored, all in the 5 moderators' lists within 1,109 ms at p95, and lecture look-ups within 104 ms at p95.

## When a check fails

- **`lecture-found` fails:** the practice lecture isn't open. Reopen it as the database owner: `update public.lecture_sessions set status = 'open' where id = 'a4000000-0000-4000-8000-000000000004';`.
- **`page-opens` or `event-page` fails:** these run only with `--page-url`, which is for the small local run. Check the address, and that the production build is being served on it.
- **Questions refused as too many (`accepted` fails) with the per-address limit on:** the limit would block a full hall. Turn it off ([setup.md](setup.md#6-per-address-limit)) and record that.
- **"Docker's clock is … off", "Couldn't confirm that Docker's clock…" or "Docker's clock runs ahead":** restart Docker (for Colima, `colima restart`) and run again.
- **`dropped_iterations` fails:** k6 skipped some requests because every simulated device was still busy, so the load wasn't sent in full. Note how long questions took (`http_req_duration{name:submit_question}`) and run again; if it repeats, the replies are too slow for the burst and that is the finding.
- **`lecture-found`, `http_req_failed` and the page requests' p95 fail together, with "request timeout" in the log:** the database stopped answering in time, as on 21 December 2026. Look at staging's memory, swap and CPU graphs in the Supabase dashboard for the minutes of the run, and record them. The choices are the ones in the next item.
- **Questions slower than 2 seconds to appear, or never appearing:** compare with the live signal's times. A slow signal means live updates can't keep up; fast signals with slow list reads mean the database can't. Record the numbers. On the Free plan the database server can't be made bigger without paying, so the choice goes back to the product owner: a paid plan for December, or paper questions only.
- **Stored count differs from what k6 confirmed, or duplicates:** a question was stored without its confirmation, or the reverse. Don't go live until it's understood.
- **The moderators found a different number of questions from what k6 confirmed** (the workflow's last step): a question was stored that a moderator can't see, or a confirmation was lost. Step 3's stored count shows which side is wrong. Don't go live until it's understood.
- **"The moderators didn't start listening":** the lines above it say why.
  - "The review moderator couldn't sign in.": the `STAGING_REVIEW_PASSWORD` secret is wrong or out of date, or staging is paused (Free projects pause when idle; [status.md](../status.md), F8) or limiting sign-ins. Check that staging answers, then reset the secret as in Before starting.
  - "Set a valid TEST_REVIEW_PASSWORD…": the secret is shorter than 12 characters, so it can't be the review password. Reset it.
  - Questions from an earlier run still stored: step 3 hasn't run since. Run it.
  - A clock more than 125 ms off, or a time server that answered too slowly: run it again later.

## Results

Filled in at H7, including the Supabase egress the run used.

**16 December 2026, first attempt: stopped, not a result.** Run on staging from a home connection, with k6 in Docker on this computer and no page loads. After 3 minutes 50 seconds, about 1,180 of roughly 9,000 requests had failed, almost all connections that timed out before reaching Supabase ("dial: i/o timeout"); the rest were dropped connections. Supabase sent no error replies. Meanwhile this computer's own connections to staging slowed from about 0.3 seconds to over 5, so the run was measuring the home connection and was stopped. The burst stored 184 questions, none of them twice, and they were deleted. Two measurements from it still hold:

- One attendee check on staging returns 219 bytes of data and about 930 bytes of headers, about 1.15 KB in all.
- From the same connection, a moderator's sign-in took 1 to 7 seconds and joining the lecture's private channel 1 to 9 seconds, close to the 10-second join limit. The moderator screen retries a failed join; `load:latency` stops instead, so it may need starting more than once.

**17 December 2026, second attempt: the attendees passed, the moderators missed the bar.** The attendees ran on a GitHub runner ([run 50081624936](https://github.com/devProMaleek/majlis-qa/actions/runs/50081624936), `main` at `9ed4b8b`) with no page loads; the moderators and the check ran on this computer. Its connection was losing up to 5% of packets that afternoon, with round trips up to 678 ms, and two starts of `load:latency` failed when it dropped (one connecting to the database, one reaching the time server), so the third waited until three one-minute rounds of pings had lost nothing. The runner's clock was 1 ms behind `time.google.com` and this computer's 5 ms ahead.

- k6 passed. All 500 questions were confirmed and stored, 50 of them sent twice and none stored twice, and no burst question was skipped. 1 request of 49,080 failed (a lecture look-up). The attendees' requests, lecture look-ups and questions together, took 111 ms at the median and 154 ms at p95 for the whole run, burst included.
- All 500 questions reached all 5 moderators' lists, but 95% took up to 2,482 ms against the 2,000 ms bar (median 672 ms, slowest 4,700 ms). From storing to the list, on the database's own clock, they took 605 ms at the median and 2,364 ms at p95, so the time was spent after each question was stored: the live signal reached this computer in 223 ms at the median and 1,040 ms at p95, and the list reload after it took the rest.
- Both the signal and the list reloads end at this computer's connection, while the database answered the runner within 154 ms at p95 throughout. This run therefore can't tell whether staging or the connection made the moderators late.
- k6 received 38 MB in 12 minutes, about 3 KB per attendee a minute: about 0.2 GB for each hour that a full hall of 1,100 keeps the page open. Supabase's Usage page later showed about 60 MB of data out for the day, which covers this run and a small one.

**21 December 2026, third attempt: the moderators passed, the attendees failed.** The attendees and the moderators ran together on a GitHub runner ([run 50903836524](https://github.com/devProMaleek/majlis-qa/actions/runs/50903836524), `main` at `1c15446`) with no page loads, and each attendee checked every 15 seconds. The runner's clock was 1 ms behind `time.google.com`.

- The burst passed. All 500 questions were confirmed and stored, 50 of them sent twice and none stored twice, and no burst question was skipped.
- The moderators passed. All 500 questions reached all 5 lists, 95% within 600 ms of being sent.
- The attendees' lecture checks failed. For about 9 minutes staging answered steadily, about 73 requests a second once the hall was full. Then it nearly stopped answering until the end of the run: 1,073 of 40,187 requests failed (2.67%), every one a lecture check that got no reply within 60 seconds, and 95% of page requests took up to 36.2 seconds. Supabase sent no error replies. The burst comes early in the run, so sending questions during such a stall is untested.
- Staging's graphs showed memory use and swap jumping at about the time of the stall, swap to 325 to 400 MB on a server with 0.5 GB of memory, while the CPU was about half idle. Running out of memory is therefore the likely cause, but it isn't proven, and what used the memory isn't known. Supabase's status page showed no matching incident.
- The same load passed on 17 December, so it is at the limit of what this server can carry. On 22 December the product owner chose to halve the checks, to one every 30 seconds, and test again before considering a paid plan.
- k6 received 31 MB.

**22 December 2026, fourth attempt, checking every 30 seconds: failed, and worse.** The same test from the `perf/attendee-check-30s` branch at `d8ab0cf`, with 15 minutes of checking ([run 50974103866](https://github.com/devProMaleek/majlis-qa/actions/runs/50974103866)). The runner's clock was 3 ms ahead of `time.google.com`.

- Staging began to stall about 2 and a half minutes in, as the questions started, and never recovered for long. 5,071 of 17,472 requests failed (29%), all but one logged as a lecture check that got no reply within 60 seconds.
- The burst failed. k6 couldn't send 115 of the 500 questions because its simulated phones were still waiting for replies. It got confirmation for 281, but 370 were stored: 89 were stored without k6 seeing the confirmation. None was stored twice.
- The moderators couldn't read the questions, so there are no times for them.
- Lack of memory is now the well-supported cause. Before the test began, staging already had about 500 MB in swap on a server with 0.5 GB of memory, more than at the stall the evening before. During the stall swap passed 600 MB, the dashboard marked memory commitment "Severe" (1.66 GB), and the CPU spent over 70% of its time waiting for the disk. The database's own work was light: a lecture check takes 2.5 ms on average.
- So this run started in a worse state than the one on 21 December, and the two don't show whether 30 seconds helps. They do show that the free server doesn't hold a full hall reliably, and that it doesn't recover on its own between lectures hours apart.
- This run waited 30 seconds after each reply, so it asked less often than the page would have during a stall.
- A paid plan isn't affordable, so on the same day the product owner chose to have Vercel answer the phones instead ([Shared lecture check](#shared-lecture-check)). The next run tests that.
- Supabase's Usage page showed 0.13 GB of data out for the billing cycle from 29 November, before this run's data was counted, against an allowance of 5 GB. Data use isn't the limit.

**22 December 2026, fifth attempt, with the shared lecture check: passed.** The full test from the `perf/attendee-check-30s` branch at `b8be1d9`, with 15 minutes of the full hall, about 4 minutes after restarting staging ([run 51102893705](https://github.com/devProMaleek/majlis-qa/actions/runs/51102893705)). The runner's clock was 1 ms behind the time server.

- All 2,164 requests were answered, and none was skipped. Lecture look-ups took 394 ms at p95 and 2.8 s at most.
- k6 confirmed 501 questions and 501 were stored, none twice. All were then deleted.
- Every question reached all 5 moderators' lists (2,505 of 2,505), within 1,394 ms of being sent at p95 and 5.4 s at most.
- The restart took swap from 532 MB to 166 MB and committed memory from 1.41 GB to 1.05 GB, of a limit of 1.4 GB. Swap rose to about 280 MB during the questions and then held steady, with the processor about 98% idle.
- Both things changed at once, the lighter load and the restart, so the run doesn't show that either is enough alone. KBC uses both: the runbook has the admin restart production each morning.
- It doesn't cover a full hall asking Vercel at once (see Not simulated, above), or a whole day without a restart. A single browser on the branch's preview did get Vercel's kept answers, renewed after about 10 seconds.

| Date | Supabase and Vercel plans | Per-address limit | Confirmed / stored | In a moderator's list p50 / p95 / max | Live signal p95 | Page requests p95 | Failed requests | Page usable (median) | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 17 Dec 2026 | Free, Hobby | Off | 500 / 500 | 672 / 2,482 / 4,700 ms | 1,040 ms | 154 ms (lecture look-ups; no page loads) | 1 of 49,080 | Not timed (step 4 at H8) | FAIL: moderators' p95 over 2,000 ms, measured over an unsteady home connection |
| 21 Dec 2026 | Free, Hobby | Off | 500 / 500 | 359 / 600 / 824 ms | 155 ms | 36.2 s (lecture checks; no page loads) | 1,073 of 40,187 | Not timed (step 4 at H8) | FAIL: staging nearly stopped answering lecture checks after about 9 minutes |
| 22 Dec 2026 | Free, Hobby | Off | 281 / 370 | No report | No report | 60 s (lecture checks; no page loads) | 5,071 of 17,472 | Not timed (step 4 at H8) | FAIL: staging stalled after about 2 and a half minutes, short of memory |
| 22 Dec 2026, after the restart | Free, Hobby | Off | 501 / 501 | 381 / 1,394 / 5,357 ms | 669 ms | 394 ms (lecture look-ups; no page loads) | 0 of 2,164 | Not timed (step 4 at H8) | PASS, with the shared lecture check |
