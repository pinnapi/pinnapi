# pinnapi and PinnFeed WebSocket feeds side by side

**Who ran this:** pinnapi. We operate one of the two feeds being compared, so this is not an independent test. The scripts to run it again, and the arrival times to recalculate the figures, are in this folder.

**What it does:** it connects to both WebSocket feeds at the same moment, from one machine, and counts which feed delivers each identical price change first.

**Results:** the first full measurement was two hours of live games on 30 December 2026, from our machine in Europe. Both feeds delivered 613,276 identical price changes, and pinnapi delivered 87.0% of them first. Its details are in the next section. Runs made since then, short and failed ones included, are listed under [Every run](#every-run).

That measurement was one evening, from one machine. PinnFeed's connection was often slow to answer during it; see [Reading this measurement](#reading-this-measurement).

**Second location:** the same test also runs on GitHub's own machines, which we do not control. In a 15-minute run from the US on 31 December, both feeds delivered 69,056 identical price changes and pinnapi delivered 80.6% of them first. PinnFeed's median ping was the quicker one in that run: 156 ms against 184 ms. Results are in the [Actions tab](https://github.com/pinnapi/pinnapi/actions/workflows/benchmark.yml). The script and the keys are still ours, so this is a second location, not an independent test.

## 30 December 2026: two hours from our machine

| | Both hours | Hour 1, 18:28 to 19:34 UTC | Hour 2, 20:40 to 21:40 UTC |
|---|---|---|---|
| Price changes delivered by both feeds | 613,276 | 405,198 | 208,078 |
| pinnapi delivered it first | 533,681 (87.0%) | 352,843 (87.1%) | 180,838 (86.9%) |
| PinnFeed delivered it first | 79,595 (13.0%) | 52,355 (12.9%) | 27,240 (13.1%) |

Counting any gap under 100 ms as a tie, over both hours: pinnapi 83.5%, PinnFeed 11.2%, ties 5.3%.

A market often moves several prices at once. Grouping those into single moves gives 19,081 moves: pinnapi first in 80.4%, PinnFeed first in 19.5%, and 9 at the same instant.

### A stricter check

The count above pairs each price change with the nearest identical one within 60 seconds. To rule out wrong pairings when a price comes back to an earlier value, we repeated the count on the raw recordings using only prices that appeared exactly once on each side for a selection:

| Pairs counted | Pairs | pinnapi first |
|---|---|---|
| Every once-only pair | 474,314 | 87.5% |
| At most 60 seconds apart | 473,954 | 87.5% |
| At most 30 seconds apart | 473,107 | 87.5% |
| At most 10 seconds apart | 434,057 | 86.6% |
| At most 5 seconds apart | 323,897 | 82.3% |

The result holds under the stricter rule. `check-pairs.cjs` prints these rows from a raw recording. All rows but the first can also be recalculated from `timings.csv` in this folder, where the `once` column marks these pairs: `node recalc-from-timings.mjs`.

### By segment

Each hour was collected in back-to-back segments of up to 15 minutes. A segment is shorter when PinnFeed closed the connection, or when it only had to complete the hour. The second hour was added later the same evening as a repeat of the first.

| Start (UTC) | Seconds | Games on both | Paired changes | pinnapi first | Median gap | Ping, PinnFeed (median / longest) | Ping, pinnapi (median / longest) | How it ended |
|---|---|---|---|---|---|---|---|---|
| 18:28:43 | 900 | 74 | 127,358 | 86.5% | 3.3 s | 3,949 / 13,812 ms | 71 / 158 ms | Full time |
| 18:43:48 | 900 | 59 | 69,309 | 88.2% | 1.4 s | 1,391 / 5,806 ms | 71 / 486 ms | Full time |
| 18:58:51 | 514 | 60 | 59,257 | 89.2% | 2.1 s | 231 / 14,225 ms | 72 / 232 ms | PinnFeed closed the connection |
| 19:07:45 | 74 | 53 | 10,320 | 84.9% | 1.0 s | 1,178 / 10,633 ms | 73 / 167 ms | PinnFeed closed the connection |
| 19:14:00 | 900 | 57 | 99,631 | 85.5% | 2.0 s | 1,035 / 9,197 ms | 70 / 128 ms | Full time |
| 19:29:03 | 312 | 65 | 39,323 | 88.4% | 2.8 s | 1,852 / 11,682 ms | 70 / 78 ms | Full time |
| 20:40:45 | 900 | 45 | 58,727 | 84.2% | 1.6 s | 718 / 10,683 ms | 75 / 144 ms | Full time |
| 20:55:48 | 900 | 43 | 62,007 | 88.9% | 1.3 s | 2,040 / 8,334 ms | 71 / 82 ms | Full time |
| 21:10:50 | 900 | 33 | 52,890 | 86.1% | 1.1 s | 76 / 4,718 ms | 73 / 1,315 ms | Full time |
| 21:25:53 | 900 | 20 | 34,454 | 89.2% | 1.0 s | 78 / 3,868 ms | 74 / 212 ms | Full time |

"Median gap" is how much later the second feed delivered the same price, at the median. "Ping" is the WebSocket ping round trip between the test machine and each service during the segment: the median, then the longest single one.

In the first hour three more attempts produced no data and are in `run-hour-part1.log`: one crashed as it started, and two were refused by PinnFeed with HTTP 429. After those two refusals the run script had used up its attempts and stopped, so the first hour has a break of about 5 minutes, from 19:09 to 19:14 UTC, until a second run was started by hand to complete the hour. On that evening the script retried a failed attempt at once; the copy in this folder now waits 60 seconds first. The second hour ran without interruption.

### How far apart

Gap between the two arrivals of the same price change, both hours:

| pinnapi ahead by | Share | | PinnFeed ahead by | Share |
|---|---|---|---|---|
| under 100 ms | 3.5% | | under 100 ms | 1.8% |
| 100 to 500 ms | 10.8% | | 100 to 500 ms | 7.9% |
| 0.5 to 2 s | 24.1% | | 0.5 to 2 s | 2.6% |
| 2 to 5 s | 17.5% | | 2 to 5 s | 0.3% |
| over 5 s | 31.1% | | over 5 s | 0.5% |

### Reading this measurement

- **PinnFeed's connection was often slow to answer, but not always.** In eight of the ten segments its WebSocket ping round trip was between 0.2 and 3.9 seconds at the median, against 0.07 seconds for pinnapi, and it closed the connection twice. In the last two segments its median ping was as quick as ours (76 and 78 ms, with single pings of up to 4.7 and 3.9 seconds), and the result was the same: pinnapi first in 86.1% and 89.2%. Those two segments together hold 87,344 paired changes, with pinnapi first in 87.3%. A plain HTTPS request from the same machine to pinnfeed.io, measured the same evening, connected in 0.07 to 0.14 seconds. That shows the route to their server was quick at that moment; it says nothing about the stream itself. We do not know why the stream was slow to answer in the other segments.
- **One machine, one place, one evening.** This measurement ran on a single machine in Europe on a Wednesday evening. Another location, hour or day can give other numbers. The GitHub runs are there to check this from other machines and at other times.
- **Mostly basketball.** 76% of the paired changes were basketball, where pinnapi was first on 85.5%. It was first on 90.1% in hockey (77,365 changes), 94.3% in soccer (59,625) and 92.7% in American football (7,340). Tennis and other sports had under 1,000 changes each.
- **Plans.** The PinnFeed key was on Pro, $179 a month. The pinnapi key was on Edge with the WebSocket add-on, $248 a month ($149 + $99). The cheapest plans with a WebSocket feed are PinnFeed Builder at $139 a month and pinnapi REST with the add-on at $198 a month. The pinnapi WebSocket feed is the same on every plan that offers it. PinnFeed lists both Builder and Pro as real time, and we found no faster plan on its pricing page; we tested only Pro. These are the monthly list prices on 31 December 2026.
- **Only what both feeds carry.** A change is counted when both feeds delivered the same new price for the same selection. Changes that only one feed delivered are not in the percentages: 58,866 on pinnapi and 23,865 on PinnFeed over the two hours.
- **Arrival, not origin.** Times are when each message reached the test machine. Neither feed's distance from Pinnacle is measured.

## How it works

1. `measure.mjs` opens one WebSocket to each service at the same moment, from the same process, and subscribes both to live games in the same 13 sports.
2. Every message is kept in memory with the time it arrived, on one clock. Messages are parsed only after the window ends, so reading one feed cannot hold up the other.
3. Both formats are turned into the same thing: a selection (Pinnacle event id, period, market, line, side) and its price.
4. A price change on one side is paired with the same selection reaching the same new price on the other side, nearest in time, within 60 seconds, each arrival used once.
5. For every pair the script records which side arrived first and by how much. `ws-analysis.mjs` holds the pairing and the summary.

Games are matched by Pinnacle's own event id, so no name matching is involved.

## Run it yourself

You need Node.js 20 or newer and a key with WebSocket access for each service.

```bash
npm install ws
```

Create a file named `.env` in the repository root (two folders above this one):

```
PINNAPI_KEY=your-pinnapi-key
PINNFEED_KEY=your-pinnfeed-key
```

Then, from this folder:

```bash
node measure.mjs --selftest                 # checks the pairing logic, no network
node measure.mjs --ws --seconds 240         # one four-minute comparison
node run-hour.cjs 3600 900                  # one hour in 15-minute segments
node agg-hour.cjs                           # adds up the segments of your own run
```

Each run writes a folder under `results/` with `summary.json` and `raw.jsonl`. `raw.jsonl` holds the price changes taken out of each feed's messages (selection, old price, new price, arrival time) and one line per message with its type and size. It does not hold the messages themselves. `node check-pairs.cjs results/<folder>` repeats the comparison on a stricter rule: only prices that occur exactly once on each side. `node export-timings.mjs` writes the arrival times of your own run to `results/timings.csv`.

To check the 30 December figures without running anything:

```bash
node pool-summaries.cjs        # from the result file of each segment
node recalc-from-timings.mjs   # the same figures, and the stricter check, from the arrival times alone
```

## Run it on GitHub

The same test can run on a GitHub machine, so the machine is not ours and the log is visible to anyone signed in to GitHub.

1. Fork this repository.
2. In your fork, open **Settings**, then **Secrets and variables**, then **Actions**, and add two repository secrets: `PINNAPI_KEY` and `PINNFEED_KEY`.
3. Open the **Actions** tab, choose **Benchmark (pinnapi and PinnFeed)**, and press **Run workflow**. The default is 5 minutes.

The result table appears on the page of the run, with the country and region of the GitHub machine next to both pings. Attached to it as a download are the summary file of each segment, the log, the arrival times of every matched price change (`timings.csv`) and the output of the stricter check. The recording itself is deleted at the end of the run.

Each run also publishes the same files as a release of this repository, named `benchmark-run-<number>` and listed under [Releases](https://github.com/pinnapi/pinnapi/releases). A release is a public download: it needs no GitHub account and does not expire, while the download on a run's page needs a signed-in account and is removed after 90 days. Releases start after run #3, whose files are on its run page only.

Every run on GitHub, ours included, is listed in the Actions tab, except run #1, which we deleted (see [Every run](#every-run)).

## Every run

Every run made with the scripts in this folder from the first test start up to 31 December 2026, 01:25 UTC, including the ones that failed. Runs on GitHub after that are in the Actions tab and are added to this table when the page is updated. Only the three runs marked "30 December measurement" are counted in the figures of that section. No run is deleted from now on, including failed ones.

| Start (UTC) | Where | Measured | Paired changes | pinnapi first | What it was |
|---|---|---|---|---|---|
| 30 Dec, 18:17:12 | Our machine, Europe | 15 s | 1,712 | 59.3% | Test start |
| 30 Dec, 18:24:09 | Our machine, Europe | 15 s | 1,420 | 64.0% | Test start |
| 30 Dec, 18:25:13 | Our machine, Europe | 15 s | 507 | 74.4% | Test start |
| 30 Dec, 18:27:43 | Our machine, Europe | 10 s | 1,131 | 60.7% | Test start |
| 30 Dec, 18:28:33 | Our machine, Europe | 2,388 s in 4 segments | 266,244 | 87.5% | **30 December measurement**, first part of hour 1. Three more attempts gave no data: one crash, two HTTP 429 refusals by PinnFeed. The script then stopped |
| 30 Dec, 19:13:58 | Our machine, Europe | 1,212 s in 2 segments | 138,954 | 86.3% | **30 December measurement**, rest of hour 1, started by hand after the break |
| 30 Dec, 20:40:37 | Our machine, Europe | 3,600 s in 4 segments | 208,078 | 86.9% | **30 December measurement**, hour 2 |
| 30 Dec, 23:40:54 | Our machine, Europe | 60 s | 1,067 | 84.3% | Rehearsal of the GitHub workflow on our machine. Its files were not kept |
| 30 Dec, about 23:59 | GitHub machine | nothing | | | GitHub run #1: a test start asking for 15 seconds. The workflow refused it, because the shortest run it accepts is 60 seconds. We deleted it from the list on GitHub |
| 31 Dec, 00:00:35 | GitHub machine, US (Azure westus2) | 60 s | 582 | 78.5% | GitHub run #2. Its download was removed because it held the raw recording |
| 31 Dec, 01:09:17 | GitHub machine, US (Azure westus2) | 900 s | 69,056 | 80.6% | GitHub run #3. Median gap 673 ms. Ping, median / longest: PinnFeed 156 / 6,203 ms, pinnapi 184 / 296 ms |

GitHub run #2 used a GitHub machine in the US, so both pings are higher than from Europe: 176 ms for pinnapi and 229 ms for PinnFeed. These are round trips to the test machine, not the delay inside either feed.

The short runs give lower figures than the two-hour measurement. Inside the long segments the same pattern shows: in the first 15 seconds after connecting pinnapi was first in 77.2% of the once-only pairs, and after that in 86% to 90% (`check-pairs.cjs` prints this split for each recording). The 15-second runs measure only that start. It does not fully explain the lowest short runs or the 60-second GitHub run, which are also small samples.

## Raw recordings

We do not publish the raw recordings because they contain PinnFeed's price data, and [PinnFeed's terms](https://pinnfeed.io/terms) require an Enterprise licence to redistribute raw data. Instead, we publish the arrival times of every matched price change, without the prices, so anyone can recalculate the timing figures. This does not show how the prices were matched: that code is in `ws-analysis.mjs`, and anyone with keys for both feeds can run the same test.

The arrival times of the 30 December measurement are in `timings.csv`: one row per matched price change, with its segment, its sport (pinnapi's sport id: 1 soccer, 2 tennis, 3 basketball, 4 hockey, 5 American football, 10 other sports), the moment each feed delivered it, and whether that price appeared only once on each side. It holds no prices, games or markets. We wrote this file on our own machine with `export-timings.mjs`, because the recordings of that evening exist only there. For a run on GitHub the same script runs on the GitHub machine and its `timings.csv` is attached to the run.

A raw recording (`raw.jsonl`) holds the price changes taken out of each feed's messages, with their arrival times, and one line per message with its type and size. It does not hold every message as it was sent.

## Files

| File | What it is |
|---|---|
| `summaries/` | The result file of each of the ten segments of 30 December |
| `run-hour-part1.log`, `run-hour.log` | The log of the two runs that make up the first hour of 30 December, including the failed attempts |
| `run-hour-hour2.log` | The log of its second hour |
| `run-hour-part1.json`, `run-hour.json`, `run-hour-hour2.json` | Which segments each run produced, and the addresses each side connected to |
| `measure.mjs`, `ws-analysis.mjs` | The measurement and the pairing |
| `run-hour.cjs`, `agg-hour.cjs`, `check-pairs.cjs` | Running in segments, adding up, and the stricter check |
| `pool-summaries.cjs` | Adds up the files in `summaries/` and prints the tables of the 30 December section |
| `timings.csv` | The arrival times of every matched price change of 30 December, without prices, games or markets |
| `export-timings.mjs` | Writes `timings.csv` from raw recordings |
| `recalc-from-timings.mjs` | Recalculates the 30 December figures from `timings.csv` |
| `ci-summary.cjs` | Prints the result of a run as a table (used by the GitHub workflow) |

Folder paths and other details of the test machine were removed from the published copies.

pinnapi is an independent service, not affiliated with Pinnacle or with PinnFeed.
