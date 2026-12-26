import qbittorrentapi
from app.config import settings
import re
import time
import os
import shutil
from app.utils.search_timing import timed_stage

class QBittorrentUnavailable(Exception):
    pass

def get_client()-> qbittorrentapi.Client:
    client = qbittorrentapi.Client(
        host=settings.QB_HOST,
        username=settings.QB_USERNAME,
        password=settings.QB_PASSWORD,
        REQUESTS_ARGS={"timeout": 2.0},
    )
    try:
        with timed_stage("qbittorrent.login"):
            client.auth_log_in()
    except qbittorrentapi.exceptions.APIConnectionError as e:
        raise QBittorrentUnavailable(f"Can't reach qBittorrent at {settings.QB_HOST}") from e
    return client

def add_torrent(
    torrent_result: dict,
    save_path: str = None,
    sequential_download: bool = True,
    seed_after_completion: bool = False,
) -> dict:
    client = get_client()

    url = torrent_result.get('magnet') or torrent_result.get('link')
    if not url:
        client.auth_log_out()
        return {"success": False, "message": "No magnet or link available"}

    try:
        add_options = {
            "urls": url,
            "save_path": save_path,
            "is_sequential_download": sequential_download,
            "ratio_limit": -1 if seed_after_completion else 0,
            "seeding_time_limit": -1 if seed_after_completion else 0,
            "inactive_seeding_time_limit": -1 if seed_after_completion else 0,
            "share_limit_action": "Stop",
        }
        result = client.torrents_add(**add_options)
        if hasattr(result, 'pending_count'):
            success = (result.pending_count + result.success_count) > 0 and result.failure_count == 0
        else:
            success = result == "Ok."

        return {
            "success": success,
            "message": "Torrent added successfully" if success else "Failed to add torrent",
            "used_source": "magnet" if torrent_result.get('magnet') else "link"
        }
    except qbittorrentapi.exceptions.Conflict409Error:
        return {
            "success": True,
            "message": "Torrent is already in qBittorrent",
            "used_source": "magnet" if torrent_result.get('magnet') else "link"
        }
    finally:
        client.auth_log_out()

def find_existing_torrent(show_title: str, season: int = None, episode:int = None) -> dict | None:
    from app.services.jackett import normalize_episode_string

    client = get_client()
    try:
        all_torrents = client.torrents_info()
        title_key = show_title.lower().replace(" ", "")

        for t in all_torrents:
            name_key = t.name.lower().replace(" ", "")
            if title_key not in name_key:
                continue

            if season and episode:
                s, e = normalize_episode_string(t.name)
                if s != season or e != episode:
                    continue
            
            return {
                "name":t.name,
                "hash":t.hash,
                "progress": round(t.progress * 100, 1),
                "state": t.state,
                "dlspeed_kb": round(t.dlspeed / 1024, 1),
                "eta_seconds": t.eta,
                "size_gb": round(t.size / (1024 ** 3), 2)
            }
        return None
    finally:
        client.auth_log_out()


def get_torrent_by_name(name_contains: str) -> dict | None:
    client = get_client()
    try:
        all_torrents = client.torrents_info()
        for t in all_torrents:
            if name_contains.lower() in t.name.lower():
                return {
                    "name": t.name,
                    "hash": t.hash,
                    "progress": round(t.progress * 100, 1),
                    "state": t.state,
                    "dlspeed_kb": round(t.dlspeed / 1024, 1),
                    "eta_seconds": t.eta,
                    "size_gb": round(t.size / (1024 ** 3), 2)
                }
        return None
    finally:
        client.auth_log_out()

def get_torrent_hash_from_magnet(magnet:str)->str | None:
    match = re.search(r'btih:([a-fA-F0-9]{40})', magnet)
    return match.group(1).lower() if match else None

def get_torrent_main_file(torrent_hash: str) -> dict | None:
    client = get_client()
    try:
        torrents = client.torrents_info(torrent_hashes=torrent_hash)
        if not torrents:
            return None
        t = torrents[0]

        files = client.torrents_files(torrent_hash=torrent_hash)
        if not files:
            return None
        main_file = max(files, key=lambda f: f.get("size", 0))

        full_path = os.path.join(t.save_path, main_file["name"])
        return {
            "dest_dir": os.path.dirname(full_path),
            "base_filename": os.path.splitext(os.path.basename(full_path))[0],
            "full_path": full_path
        }
    finally:
        client.auth_log_out()

def get_default_save_path() -> str | None:
    client = get_client()
    try:
        prefs = client.app_preferences()
        return prefs.get("save_path")
    finally:
        client.auth_log_out()

def check_disk_space(save_path: str = None, required_gb: float = 0, buffer_ratio: float = 1.1) -> dict:
    path = save_path or get_default_save_path()
    if not path:
        return {"has_space": True, "free_gb": None, "required_gb": required_gb, "path": None}

    check_path = path
    while check_path and not os.path.exists(check_path):
        parent = os.path.dirname(check_path)
        if parent == check_path:
            break
        check_path = parent

    if not check_path or not os.path.exists(check_path):
        return {"has_space": True, "free_gb": None, "required_gb": required_gb, "path": path}

    free_gb = round(shutil.disk_usage(check_path).free / (1024 ** 3), 2)
    required_with_buffer = round(required_gb * buffer_ratio, 2)

    return {
        "has_space": required_gb <= 0 or free_gb >= required_with_buffer,
        "free_gb": free_gb,
        "required_gb": required_with_buffer,
        "path": path
    }

def get_torrent_hash_added_after(after_timestamp: float, buffer_seconds: int = 3) -> str | None:

    client = get_client()
    try:
        torrents = client.torrents_info(sort='added_on', reverse=True)
        if not torrents:
            return None
        newest = torrents[0]
        if newest.added_on >= after_timestamp - buffer_seconds:
            return newest.hash
        return None
    finally:
        client.auth_log_out()

def get_torrent_status(torrent_hash: str) -> dict | None:
    client = get_client()
    try:
        torrents = client.torrents_info(torrent_hashes=torrent_hash)
        if not torrents:
            return None
        t = torrents[0]
        return {
            "name": t.name,
            "hash": t.hash,
            "progress": round(t.progress * 100, 1),
            "state": t.state,
            "dlspeed_kb": round(t.dlspeed / 1024, 1),
            "eta_seconds": t.eta,
            "size_gb": round(t.size / (1024 ** 3), 2)
        }
    finally:
        client.auth_log_out()


def set_torrent_paused(torrent_hash: str, paused: bool) -> None:
    if not torrent_hash:
        raise ValueError('Torrent hash is required')
    client = get_client()
    try:
        # qBittorrent 5 renamed pause/resume to stop/start. Recent
        # qbittorrent-api releases select the right endpoint from the
        # detected Web API version; older releases only expose pause/resume.
        action_name = 'torrents_stop' if paused else 'torrents_start'
        fallback_name = 'torrents_pause' if paused else 'torrents_resume'
        action = getattr(client, action_name, None) or getattr(client, fallback_name, None)
        if action is None:
            raise QBittorrentUnavailable('This qbittorrent-api version does not support pausing or resuming torrents')
        action(torrent_hashes=torrent_hash)
    finally:
        client.auth_log_out()

def remove_torrent(torrent_hash: str, delete_files: bool = True) -> None:
    if not torrent_hash:
        return
    client = get_client()
    try:
        client.torrents_delete(torrent_hashes=torrent_hash, delete_files=delete_files)
    finally:
        client.auth_log_out()


def _is_torrent_alive(status: dict | None) -> bool:
    if not status:
        return False
    if status.get("progress", 0) > 0:
        return True
    if status.get("dlspeed_kb", 0) > 0:
        return True
    dead_states = {"stalledDL", "metaDL", "error", "missingFiles", "unknown", None}
    return status.get("state") not in dead_states

def is_qbittorrent_connected() -> bool:
    client = get_client()
    try:
        info = client.transfer_info()
        status = info.get("connection_status") if isinstance(info, dict) else getattr(info, "connection_status", None)
        return status != "disconnected"
    finally:
        client.auth_log_out()

def add_torrent_simple(
    candidate: dict,
    save_path: str = None,
    sequential_download: bool = True,
    seed_after_completion: bool = False,
) -> dict:
    magnet = candidate.get("magnet")
    link = candidate.get("link")
    title = candidate.get("title", "")
    size_gb = candidate.get("size_gb") or 0
 
    if not magnet and not link:
        return {"success": False, "message": "No magnet or link provided"}
 
    space = check_disk_space(save_path, required_gb=size_gb)
    if not space["has_space"]:
        return {
            "success": False,
            "message": (
                f'Not enough disk space for "{title}" — needs ~{space["required_gb"]}GB, '
                f'only {space["free_gb"]}GB free at {space["path"]}'
            )
        }
 
    before_add = time.time()
    add_result = add_torrent(
        {"magnet": magnet, "link": link},
        save_path=save_path,
        sequential_download=sequential_download,
        seed_after_completion=seed_after_completion,
    )
    if not add_result["success"]:
        return add_result
 
    torrent_hash = get_torrent_hash_from_magnet(magnet) if magnet else None
    if not torrent_hash:
        hash_deadline = time.time() + 5
        while time.time() < hash_deadline and not torrent_hash:
            time.sleep(1)
            torrent_hash = get_torrent_hash_added_after(before_add)
 
    return {
        "success": True,
        "message": add_result["message"],
        "used_source": add_result["used_source"],
        "torrent_hash": torrent_hash
    }

def add_torrent_with_fallback(
    candidates: list[dict],
    save_path: str = None,
    timeout_seconds: int = 15,
    poll_interval: int = 2
) -> dict:
    if not is_qbittorrent_connected():
        return {
            "success": False,
            "message": "qBittorrent isn't connected to the internet. Check your connection and try again."
        }
    last_error = "No candidates provided"

    for candidate in candidates:
        magnet = candidate.get("magnet")
        link = candidate.get("link")
        title = candidate.get("title", "")
        size_gb = candidate.get("size_gb") or 0

        if not magnet and not link:
            continue
        space = check_disk_space(save_path, required_gb=size_gb)
        if not space["has_space"]:
            last_error(
                f"Not enough disk space for '{title}' - needs {space['required_gb']}GB"
                f"Only {space['free_gb']}GB free at {space['path']}"
            )
            continue

        before_add = time.time()
        add_result = add_torrent({"magnet": magnet, "link": link}, save_path=save_path)

        if not add_result["success"]:
            last_error = add_result["message"]
            continue

        torrent_hash = get_torrent_hash_from_magnet(magnet) if magnet else None
        if not torrent_hash:
            hash_deadline = time.time() + 5
            while time.time() < hash_deadline and not torrent_hash:
                time.sleep(1)
                torrent_hash = get_torrent_hash_added_after(before_add)

        deadline = time.time() + timeout_seconds
        alive = False
        while time.time() < deadline:
            time.sleep(poll_interval)
            status = get_torrent_status(torrent_hash) if torrent_hash else get_torrent_by_name(title)
            if _is_torrent_alive(status):
                alive = True
                break

        if alive:
            return {
                "success": True,
                "message": f'"{title}" is downloading',
                "used_source": "magnet" if magnet else "link",
                "torrent_hash": torrent_hash
            }

        if not is_qbittorrent_connected():
            return {
                "success": False,
                "message": (
                    f'Lost connection while checking "{title}" — your internet may '
                    "be unstable. It's still in qBittorrent in case it resumes; "
                    "check /status shortly or retry once your connection is stable."
                )
            }
        
        if torrent_hash:
            remove_torrent(torrent_hash)
        else:
            dead = get_torrent_by_name(title)
            if dead:
                remove_torrent(dead["hash"])

        last_error = f'"{title}" had no peers after {timeout_seconds}s'

    return {"success": False, "message": f"All candidates failed — {last_error}"}

def find_existing_download(show_title, season, episode):
    return match_existing_download(list_download_snapshots(), show_title, season, episode)


def list_download_snapshots():
    """Fetch only the fields needed for duplicate detection."""
    client = get_client()
    try:
        with timed_stage("qbittorrent.list"):
            torrents = client.torrents_info()
        return [
            {
                "name": t.name,
                "hash": t.hash,
                "progress": round(t.progress * 100, 1),
                "state": t.state,
                "dlspeed_kb": round(t.dlspeed / 1024, 1),
                "eta_seconds": t.eta,
                "size_gb": round(t.size / (1024 ** 3), 2)
            }
            for t in torrents
        ]
    finally:
        with timed_stage("qbittorrent.logout"):
            client.auth_log_out()


def match_existing_download(torrents, show_title, season, episode):
    from app.services.jackett import normalize_episode_string

    title_key = show_title.lower().replace(" ", "")
    for torrent in torrents:
        if title_key not in torrent["name"].lower().replace(" ", ""):
            continue
        if season and episode:
            s, e = normalize_episode_string(torrent["name"])
            if s != season or e != episode:
                continue
        return dict(torrent)
    return None
    
if __name__ == "__main__":
    import asyncio
    from app.services.jackett import full_pipeline_test

    async def test():
        results = await full_pipeline_test("Money Heist", 1, 6, origin_country="Spain")
        if not results:
            return

        chosen = results[0]
        result = add_torrent(chosen)
        print("Add result:", result)

        import time
        time.sleep(3)

        status = get_torrent_by_name("Money Heist")
        print("Status:", status)

    asyncio.run(test())
