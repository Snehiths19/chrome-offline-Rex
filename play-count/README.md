# The anonymous play count

The live game (https://snehiths19.github.io/chrome-offline-Rex/) counts how runs go, so each change can be judged by how people actually play. The owner approved it on 2026-12-27 in exactly this form.

## What is counted

When a run ends, the game sends one tick and the store adds one to a daily total. A tick holds:

| Field | Values                                     | Meaning                                                                    |
| ----- | ------------------------------------------ | -------------------------------------------------------------------------- |
| `m`   | `classic`, `updated`, `daily`              | Mode                                                                       |
| `s`   | 0, 50, 100 … 2000                          | How far the run got: the bottom of a 50-point range, capped at 2000        |
| `c`   | an obstacle type id, `gap`, or `other`     | What ended the run                                                         |
| `r`   | `1`, `2`, `3`, `4-5`, `6-10`, `11+`        | Which run of this visit (counted in memory, forgotten when the tab closes) |
| `d`   | `first`, `same`, `1`, `2-6`, `7-29`, `30+` | Days since this browser's last counted run                                 |
| `v`   | 7-character commit SHA                     | Game version                                                               |

The store adds the UTC day. One row is one combination of those values with a count `n`.

## What is never counted

No names, emails, accounts, player or device ids, IP addresses, country, browser or device details, exact scores or exact times. The Worker reads only the request body and the `Origin` header, stores neither the address nor any header, and has logging turned off. Two ticks cannot be linked to one player.

## Who is not counted

- Any copy that is not the live site on a deployed build: localhost, the preview address, forks.
- Runs with a `?qa…=1` flag.
- Browsers that send Do Not Track or Global Privacy Control.
- Players who tick "Don't count my plays" under "About the play count". That also deletes the last-played date.
- Offline runs, or runs where the request is blocked. A tick is never queued or retried.

## What is kept in the player's browser

`dino-count-last-day` (the UTC day of the last counted run) and `dino-count-off` (`1` when the player turned the count off). Neither leaves the device.

## The store

- Cloudflare Worker `rex-play-count` at `https://rex-play-count.snehiths19.workers.dev/`, on the owner's account, free plan. Code: `worker.js`.
- D1 database `rex-play-count`, bound as `DB`. Tables: `schema.sql`.
- It accepts a POST only from the live site's origin, checks every value against a fixed list, and stops at 20,000 ticks a day, well inside the free plan. Past a limit the tick is dropped; the game never notices.
- A monthly cron (`17 3 1 * *`) deletes totals older than 12 months.
- Only the owner's Cloudflare account can read the totals.

## Deploying a change to the store

Upload `worker.js` as an ES module to the script `rex-play-count` with the D1 binding `DB` and `observability.enabled = false` (Cloudflare API `PUT /accounts/{account}/workers/scripts/rex-play-count`, or `wrangler deploy`). The game needs no deploy for a store-only change.

## Reading the totals

```sql
-- How far runs get, last 7 days
SELECT score, SUM(n) AS runs FROM counts WHERE day >= date('now', '-7 days') GROUP BY score ORDER BY score;
-- Do people play again in the same visit
SELECT run, SUM(n) AS runs FROM counts WHERE day >= date('now', '-7 days') GROUP BY run;
-- Do people come back on later days
SELECT back, SUM(n) AS runs FROM counts WHERE day >= date('now', '-7 days') GROUP BY back;
```

Run numbers are ranges of runs, not visits: the count of `r = '1'` rows is the number of counted visits, and `r = '2'` over `r = '1'` is the share of visits with a second run.

## Turning it off

Set `PLAY_COUNT_HOST` in `src/02-config.js` to an empty string (nothing is sent anywhere), or delete the Worker. Deleting the D1 database deletes every total.
