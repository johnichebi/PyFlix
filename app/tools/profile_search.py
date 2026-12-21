"""Profile the real search pipeline and optionally each configured Jackett indexer."""

import argparse
import asyncio
import json
from pathlib import Path
from time import perf_counter

import httpx

from app.api.routes import search_media
from app.api.schemas import SearchRequest
from app.services.jackett import build_search_query, configured_indexers, fetch_indexer_results, normalize_results
from app.utils.http_client import close_client
from app.utils.search_timing import capture_search_timing


def error_summary(exc):
    """Avoid including request URLs, API keys or response bodies in reports."""
    result = {"type": type(exc).__name__}
    if isinstance(exc, httpx.HTTPStatusError):
        result["status"] = exc.response.status_code
    elif hasattr(exc, "status_code"):
        result["status"] = exc.status_code
    return result


async def profile_indexer(indexer, query, category, semaphore, timeout):
    queued = perf_counter()
    async with semaphore:
        queue_ms = round((perf_counter() - queued) * 1000, 2)
        row = {"id": indexer["id"], "name": indexer["name"], "queue_ms": queue_ms}
        raw_results = None
        with capture_search_timing() as timing:
            try:
                raw_results = await asyncio.wait_for(
                    fetch_indexer_results(query, category, indexer["id"], timeout=timeout), timeout=timeout
                )
                row["result_count"] = len(raw_results)
            except Exception as exc:
                row["error"] = error_summary(exc)
        row["timing"] = timing.as_dict()
        return row, raw_results


async def profile_indexers(indexers, query, category, concurrency, timeout):
    semaphore = asyncio.Semaphore(concurrency)
    samples = await asyncio.gather(*(
        profile_indexer(indexer, query, category, semaphore, timeout) for indexer in indexers
    ))
    rows = []
    # Normalize after all HTTP requests finish so CPU work cannot delay their timings.
    for row, raw_results in samples:
        if raw_results is not None:
            with capture_search_timing() as normalization:
                try:
                    normalize_results(raw_results)
                except Exception as exc:
                    row["normalization_error"] = error_summary(exc)
            row["normalization"] = normalization.as_dict()
        rows.append(row)
    return rows


async def profile_query(query, indexers, concurrency, timeout):
    report = {"query": query}
    response = None
    with capture_search_timing() as timing:
        try:
            response = await search_media(SearchRequest(query=query))
            report["result_count"] = len(response.results)
        except Exception as exc:
            report["error"] = error_summary(exc)
    report["pipeline"] = timing.as_dict()

    if indexers and response is not None:
        parsed = response.query
        title = response.show.title if response.show else parsed.title
        category = "movie" if parsed.type == "movie" and not (parsed.season or parsed.episode) else "tv"
        indexer_query = build_search_query(title, parsed.season, parsed.episode)
        report["indexer_query"] = indexer_query
        report["indexers"] = await profile_indexers(indexers, indexer_query, category, concurrency, timeout)
    return report


def print_report(report):
    print(f"\nQuery: {report['query']} (run {report.get('iteration', 1)})")
    if "pipeline" in report:
        print(f"Pipeline total: {report['pipeline']['total_ms']:.2f} ms")
        if "error" in report:
            print(f"Pipeline error: {report['error']}")
        else:
            print(f"Results: {report['result_count']}")
        for stage in report["pipeline"]["stages"]:
            details = {k: v for k, v in stage.items() if k not in {"name", "ms"}}
            print(f"  {stage['name']:<28} {stage['ms']:>9.2f} ms  {details or ''}")
    if "indexers" in report:
        print("Individual indexers (separate requests)")
        for row in sorted(report["indexers"], key=lambda item: item["timing"]["total_ms"]):
            outcome = f"error={row['error']}" if "error" in row else f"results={row['result_count']}"
            normalize_ms = row.get("normalization", {}).get("total_ms", 0)
            print(f"  {row['name']:<24} {row['timing']['total_ms']:>9.2f} ms  normalize={normalize_ms:.2f} ms  {outcome}")


async def run(args):
    try:
        indexers = []
        if args.indexers or args.indexers_only:
            try:
                indexers = await configured_indexers()
            except Exception as exc:
                print(f"Could not list configured indexers: {error_summary(exc)}")
        if (args.indexers or args.indexers_only) and not indexers:
            print("No configured Jackett indexers were returned.")
        reports = []
        for query in args.queries:
            if args.indexers_only:
                report = {"query": query, "category": args.category}
                report["indexers"] = await profile_indexers(indexers, query, args.category, args.concurrency, args.indexer_timeout)
                reports.append(report)
                print_report(report)
                continue
            for iteration in range(1, args.repeat + 1):
                report = await profile_query(query, indexers if iteration == 1 else [], args.concurrency, args.indexer_timeout)
                report["iteration"] = iteration
                reports.append(report)
                print_report(report)
        if args.output:
            path = Path(args.output)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(reports, indent=2), encoding="utf-8")
            print(f"\nReport saved to {path}")
    finally:
        await close_client()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("queries", nargs="+", help="Search queries to profile in order")
    parser.add_argument("--indexers", action="store_true", help="Also query each configured indexer separately")
    parser.add_argument("--indexers-only", action="store_true", help="Query indexers directly without running the pipeline")
    parser.add_argument("--category", choices=("movie", "tv"), help="Required category for --indexers-only")
    parser.add_argument("--concurrency", type=int, default=3, help="Maximum simultaneous individual indexer requests")
    parser.add_argument("--indexer-timeout", type=float, default=20, help="Deadline in seconds per individual indexer")
    parser.add_argument("--repeat", type=int, default=1, help="Repeat each pipeline search in the same process")
    parser.add_argument("--output", help="Optional path for the JSON report")
    args = parser.parse_args()
    if args.concurrency < 1 or args.indexer_timeout <= 0 or args.repeat < 1:
        parser.error("concurrency, indexer timeout and repeat must be positive")
    if args.indexers_only and (not args.category or args.repeat != 1):
        parser.error("--indexers-only requires --category and cannot be repeated")
    if args.category and not args.indexers_only:
        parser.error("--category is only used with --indexers-only")
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
