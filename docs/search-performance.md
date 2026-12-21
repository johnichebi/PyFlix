# Search performance measurements

Measured on 21 December 2026 using the local Windows setup and six configured Jackett indexers. The original and optimized runs used the backend profiler. Times are elapsed seconds.

| Query | Original total | Optimized total | First result | Optimized repeat | Results original → optimized |
| --- | ---: | ---: | ---: | ---: | ---: |
| Interstellar 2014 | 17.45 | 3.20 | 2.70 | 0.27 | 30 → 50 |
| Money Heist S01E06 | 10.21 | 1.13 | 0.76 | 0.009 | 24 → 33 |
| Arrival 2016 | 80.69 | 0.76 | 0.32 | 0.014 | 27 → 41 |

The original Arrival run spent 62.94s in the aggregate Jackett HTTP request, which retried after timeouts. Its original repeat took 7.50s. Upstream and Jackett caches were warm during later measurements, and indexer response times vary. These samples show observed timings, with no guarantee of the same improvement on a cold deployment. Result counts differ because the optimized pipeline filters and ranks locally and caps the final list at 50.

## Optimized stage timings

| Query | Parse | Duplicate check | TMDB | Result preparation | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Interstellar 2014 | 0.002 | 0.266 | 1.068 | 1.424 | 3.199 |
| Money Heist S01E06 | 0.000 | 0.259 | 0.235 | 0.506 | 1.127 |
| Arrival 2016 | 0.000 | 0.000 | 0.116 | 0.292 | 0.760 |

The duplicate check can continue in the background after its 0.25s wait. A cached snapshot makes subsequent checks immediate. Conventional queries bypass Groq. A separate natural-language query, `find the movie Arrival from 2016`, took 1.65s on its first run, including 1.63s for Groq parsing. Its repeat took 0.57s.

## Indexer timings

The table shows observed individual indexer durations in seconds during the optimized first runs. Requests run concurrently, and local processing can affect observed wall time.

| Indexer | Interstellar | Money Heist | Arrival |
| --- | ---: | ---: | ---: |
| LimeTorrents | 0.130 | 0.017 | 0.108 |
| NyaaSi | 0.380 | 0.056 | 0.202 |
| The Pirate Bay | 0.438 | 0.191 | 0.198 |
| Torrent Download | 1.055 | 0.627 | 0.633 |
| TorrentDownloads | 1.419 | 0.600 | 0.635 |
| TorrentGalaxyClone | 0.424 | 0.054 | 0.071 |

A separate earlier diagnostic for The Prestige recorded 28.57s for LimeTorrents and 0.59–2.04s for the other five indexers. The optimized search stops waiting for slow requests and displays completed batches as they arrive.

## Trade-offs

The default indexer timeout is 6s and the overall indexer window is 8s. Slow sources can be missing from a search. Local ranking is the default, so ambiguous releases can differ from Groq-filtered results. Enable `SEARCH_USE_GROQ_RANKING` for optional bounded refinement.

The profiler excludes desktop rendering and API transport. Raw local reports are in the Git-ignored `profiles/` directory. See [search profiling](search-profiling.md) for commands and configuration.
