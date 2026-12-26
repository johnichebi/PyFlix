package com.pyflix.app.data

import android.content.Context
import android.os.Environment
import org.libtorrent4j.SessionManager
import org.libtorrent4j.Sha1Hash
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import java.io.File
import java.util.concurrent.ConcurrentHashMap

data class TorrentProgress(
    val id: String,
    val status: String,
    val progressPercent: Int,
    val downloadRateKb: Int,
    val peers: Int
)

/**
 * Native in-app BitTorrent engine powered by libtorrent4j 2.1.0-31.
 * Downloads magnet links straight into Downloads/PyFlix/ with zero external torrent app.
 */
object PyFlixTorrentEngine {
    private val session = SessionManager()
    private val hashes = ConcurrentHashMap<String, String>()
    private val pausedIds = ConcurrentHashMap.newKeySet<String>()

    @Synchronized
    fun ensureStarted() {
        if (!session.isRunning) {
            session.start()
        }
    }

    fun startMagnet(context: Context, id: String, magnetUrl: String): Boolean {
        return runCatching {
            ensureStarted()
            val saveDir = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                "PyFlix"
            ).apply { mkdirs() }

            val hashMatch = Regex("btih:([a-fA-F0-9]{40})")
                .find(magnetUrl)
                ?.groupValues
                ?.get(1)
                ?.lowercase()
            if (hashMatch != null) {
                hashes[id] = hashMatch
            }
            pausedIds.remove(id)
            session.download(magnetUrl, saveDir, TorrentFlags.AUTO_MANAGED)
            true
        }.getOrDefault(false)
    }

    private fun findHandle(id: String): TorrentHandle? {
        val hex = hashes[id] ?: return null
        return runCatching {
            val h = session.find(Sha1Hash.parseHex(hex))
            if (h != null && h.isValid) h else null
        }.getOrNull()
    }

    fun getProgress(id: String): TorrentProgress {
        val handle = findHandle(id) ?: return TorrentProgress(
            id = id,
            status = if (pausedIds.contains(id)) "Paused" else "Connecting",
            progressPercent = 0,
            downloadRateKb = 0,
            peers = 0
        )
        val st = handle.status()
        val pct = (st.progress() * 100f).toInt().coerceIn(0, 100)
        val rateKb = st.downloadRate() / 1024
        val label = when {
            st.isFinished || st.isSeeding -> "Completed"
            pausedIds.contains(id) -> "Paused"
            pct > 0 -> "Downloading"
            else -> "Connecting"
        }
        return TorrentProgress(
            id = id,
            status = label,
            progressPercent = pct,
            downloadRateKb = rateKb,
            peers = st.numPeers()
        )
    }

    fun pause(id: String) {
        pausedIds.add(id)
        findHandle(id)?.pause()
    }

    fun resume(id: String) {
        pausedIds.remove(id)
        findHandle(id)?.resume()
    }
}
