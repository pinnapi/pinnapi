# pinnapi and PinnFeed WebSocket feeds side by side: two hours on 30 December 2026

**Who ran this:** pinnapi. We operate one of the two feeds being compared, so this is not an independent test. Everything needed to check it or run it again is in this folder.

**What it shows:** in this test, over two hours of live games, both feeds delivered 613,276 identical price changes. pinnapi delivered 87.0% of them first.


## Result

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
| At most 30 seconds apart | 473,107 | 87.5% |
| At most 10 seconds apart | 434,057 | 86.6% |
| At most 5 seconds apart | 323,897 | 82.3% |

The result holds under the stricter rule. It needs the raw recordings, so it cannot be repeated from the files in this folder; `check-pairs.cjs` does it for a run of your own.

### By segment

Each hour was collected in back-to-back segments of up to 15 minutes. A segment is shorter when PinnFeed closed the connection, or when it only had to complete the hour. The second hour was added later the same evening as a repeat of the first.

| Start (UTC) | Seconds | Games on both | Paired changes | pinnapi first | Median gap | Ping, PinnFeed | Ping, pinnapi | How it ended |
|---|---|---|---|---|---|---|---|---|
| 18:28:43 | 900 | 74 | 127,358 | 86.5% | 3.3 s | 3,949 ms | 71 ms | Full time |
| 18:43:48 | 900 | 59 | 69,309 | 88.2% | 1.4 s | 1,391 ms | 71 ms | Full time |
| 18:58:51 | 514 | 60 | 59,257 | 89.2% | 2.1 s | 231 ms | 72 ms | PinnFeed closed the connection |
| 19:07:45 | 74 | 53 | 10,320 | 84.9% | 1.0 s | 1,178 ms | 73 ms | PinnFeed closed the connection |
| 19:14:00 | 900 | 57 | 99,631 | 85.5% | 2.0 s | 1,035 ms | 70 ms | Full time |
| 19:29:03 | 312 | 65 | 39,323 | 88.4% | 2.8 s | 1,852 ms | 70 ms | Full time |
| 20:40:45 | 900 | 45 | 58,727 | 84.2% | 1.6 s | 718 ms | 75 ms | Full time |
| 20:55:48 | 900 | 43 | 62,007 | 88.9% | 1.3 s | 2,040 ms | 71 ms | Full time |
| 21:10:50 | 900 | 33 | 52,890 | 86.1% | 1.1 s | 76 ms | 73 ms | Full time |
| 21:25:53 | 900 | 20 | 34,454 | 89.2% | 1.0 s | 78 ms | 74 ms | Full time |

"Median gap" is how much later the second feed delivered the same price, at the median. "Ping" is the median WebSocket ping round trip during the segment.

In the first hour two more attempts produced no data and are in `run-hour-part1.log`: one failed to start, and one was refused by PinnFeed with HTTP 429. The second hour ran without interruption.

### How far apart

Gap between the two arrivals of the same price change, both hours:

| pinnapi ahead by | Share | | PinnFeed ahead by | Share |
|---|---|---|---|---|
| under 100 ms | 3.5% | | under 100 ms | 1.8% |
| 100 to 500 ms | 10.8% | | 100 to 500 ms | 7.9% |
| 0.5 to 2 s | 24.1% | | 0.5 to 2 s | 2.6% |
| 2 to 5 s | 17.5% | | 2 to 5 s | 0.3% |
| over 5 s | 31.1% | | over 5 s | 0.5% |

## Reading the result

- **PinnFeed's connection was often slow to answer, but not always.** In eight of the ten segments its WebSocket ping round trip was between 0.2 and 3.9 seconds at the median, against 0.07 seconds for pinnapi, and it closed the connection twice. In the last two segments its ping was as quick as ours (76 and 78 ms), and the result was the same: pinnapi first in 86.1% and 89.2%. Those two segments together hold 87,344 paired changes, with pinnapi first in 87.3%. A plain HTTPS request from the same machine to pinnfeed.io, measured the same evening, connected in 0.07 to 0.14 seconds. That shows the route to their server was quick at that moment; it says nothing about the stream itself. We do not know why the stream was slow to answer in the other segments.
- **One machine, one place, one evening.** The test ran on a single machine in Europe on a Wednesday evening. Another location, hour or day can give other numbers.
- **Plans.** The PinnFeed key was on PinnFeed's Pro plan. The pinnapi key was on the Edge plan with the WebSocket add-on.
- **Only what both feeds carry.** A change is counted when both feeds delivered the same new price for the same selection. Changes that only one feed delivered are not in the percentages: 58,866 on pinnapi and 23,865 on PinnFeed over the two hours.
- **Arrival, not origin.** Times are when each message reached the test machine. Neither feed's distance from Pinnacle is measured.

## How it works

1. `measure.mjs` opens one WebSocket to each service at the same moment, from the same process, and subscribes both to live games in the same 13 sports.
2. Every message is stored with the time it arrived, on one clock. Messages are parsed only after the window ends, so reading one feed cannot hold up the other.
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

Each run writes a folder under `results/` with `summary.json` and `raw.jsonl` (every message with its arrival time). `node check-pairs.cjs results/<folder>` repeats the comparison on a stricter rule: only prices that occur exactly once on each side.

To check the numbers on this page without running anything:

```bash
node pool-summaries.cjs
```

## Run it on GitHub

The same test can run on a GitHub machine, so the machine is not ours and the log is public.

1. Fork this repository.
2. In your fork, open **Settings**, then **Secrets and variables**, then **Actions**, and add two repository secrets: `PINNAPI_KEY` and `PINNFEED_KEY`.
3. Open the **Actions** tab, choose **Benchmark (pinnapi and PinnFeed)**, and press **Run workflow**. The default is 5 minutes.

The result table appears on the page of the run, and the raw recordings are attached to it as a download. The runs we start ourselves are listed under the same workflow in this repository's Actions tab.

## Files

| File | What it is |
|---|---|
| `summaries/` | The result file of each of the ten segments |
| `run-hour-part1.log`, `run-hour.log` | The log of the two runs that make up the first hour, including the failed attempts |
| `run-hour-hour2.log` | The log of the second hour |
| `run-hour-part1.json`, `run-hour.json`, `run-hour-hour2.json` | Which segments each run produced, and the addresses each side connected to |
| `measure.mjs`, `ws-analysis.mjs` | The measurement and the pairing |
| `run-hour.cjs`, `agg-hour.cjs`, `check-pairs.cjs` | Running in segments, adding up, and the stricter check |
| `pool-summaries.cjs` | Adds up the files in `summaries/` and prints the tables above |
| `ci-summary.cjs` | Prints the result of a run as a table (used by the GitHub workflow) |

The raw message logs are several hundred megabytes and are not included. Folder paths and other details of the test machine were removed from the published copies.

pinnapi is an independent service, not affiliated with Pinnacle or with PinnFeed.
