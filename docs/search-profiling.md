# Search performance

See [measured results](search-performance.md) for the latest local comparison.

The desktop app uses `POST /api/search/stream` and receives newline-delimited JSON. It displays metadata and matching results as indexers finish. Existing clients can continue to use `POST /api/search` for a single JSON response.

Stream events have a `type` of `metadata`, `results`, `progress`, `complete`, or `error`. Metadata, results, and completion carry a search response in `data`. Progress includes the completed, total, and failed indexer counts. Results are cumulative snapshots.

## Search behavior

- Conventional titles, release-year queries, and episode queries are parsed locally. Plain titles are resolved against movie and TV metadata. Natural-language queries use Groq with a bounded timeout and fall back to local parsing if it is unavailable.
- Configured Jackett indexers run concurrently with per-request timeouts and an overall search window. Slow indexers can be omitted from the final results.
- Results are filtered before running GuessIt. Quality parsing and successful indexer responses are cached. Failed indexer searches are cached briefly.
- qBittorrent duplicate checks share a short-lived snapshot. A slow initial refresh does not hold up the search beyond the configured wait. The snapshot is invalidated after downloads and removals.
- Results are ranked locally by default. Optional Groq refinement can be enabled with `SEARCH_USE_GROQ_RANKING=true`. Local filtering is less selective for ambiguous releases.

Set these values in `app/.env` to tune the trade-offs.

| Setting | Default | Purpose |
| --- | --- | --- |
| `SEARCH_INDEXER_TIMEOUT` | 6 | Maximum seconds for one indexer request after it acquires a slot |
| `SEARCH_INDEXER_DEADLINE` | 8 | Maximum seconds for the indexer search window |
| `SEARCH_INDEXER_CONCURRENCY` | 6 | Maximum simultaneous indexers per search |
| `SEARCH_DOWNLOAD_CHECK_WAIT` | 0.25 | Maximum seconds to wait for a fresh duplicate snapshot |
| `SEARCH_PARSE_TIMEOUT` | 4 | Maximum seconds for Groq query parsing, including retries |
| `SEARCH_USE_GROQ_RANKING` | false | Enable optional Groq result refinement |
| `SEARCH_GROQ_TIMEOUT` | 3 | Maximum seconds for optional refinement |

The application also limits concurrent indexer requests across searches. Timeouts cover the network search window, and response preparation can add time afterward.

## Profile a search

Install `app/requirements.txt`, configure `app/.env`, and start the required services with `start.bat`. From the repository root, use the backend's Python environment.

```powershell
python -m app.tools.profile_search "Interstellar 2014" "Money Heist S01E06" "Arrival 2016" --repeat 2 --output profiles/search-optimized.json
```

The report measures the backend pipeline in the current process. It excludes desktop rendering, HTTP transport to FastAPI, and response serialization. The `search.first_results` event records elapsed time to the first nonempty result snapshot in its `elapsed_ms` field. The pipeline total includes time until completion.

Use `--indexers` to run a separate diagnostic pass against every configured indexer, or `--indexers-only --category movie` to run just that pass. These options generate additional upstream requests. `--concurrency 3` and `--indexer-timeout 20` control the diagnostic pass. Jackett and upstream caches can affect both kinds of measurement. Reports in `profiles/` are ignored by Git because they can contain search terms and indexer names.

## Log timings from the API

```powershell
$env:PYFLIX_SEARCH_TIMING = "1"
.\start.bat
```

Each search emits a `search_timing` JSON log entry. Remove the environment variable before restarting to disable logging. Nested stages overlap, so their durations should not be added together.

- `query.parse` includes local parsing or Groq attempts.
- `qbittorrent.existing` measures the duplicate check. Snapshot cache and pending events indicate whether a refresh was needed.
- `tmdb.candidates` and `tmdb.lookup` cover metadata handling. HTTP stages show individual attempts.
- `jackett.indexer` and `jackett.http` identify each indexer and its elapsed time.
- `results.prepare` and `jackett.normalize` cover filtering and quality extraction.
- `search.first_results` records the first result snapshot. `jackett.search` covers the full indexer search and preparation.

Compare result relevance and counts alongside latency. A faster search can return fewer results when an indexer times out.

## Tests

```powershell
python -m unittest discover -s tests -v
node --check pyflix_electron/renderer.js
```
