package com.pyflix.app.data

import android.content.Context
import android.os.Environment
import org.libtorrent4j.SessionManager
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
 * Native in-app BitTorrent engine powered by libtorrent4j.
 * Downloads magnet links straight into Downloads/PyFlix/ with zero external torrent app.
 */
object PyFlixTorrentEngine {
    private val session = SessionManager()
    private val handles = ConcurrentHashMap<String, TorrentHandle>()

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
            session.download(magnetUrl, saveDir)
            // Find handle matching info hash when available.
            val hashMatch = Regex("btih:([a-fA-F0-9]{40})").find(magnetUrl)?.groupValues?.get(1)?.lowercase()
            if (hashMatch != null) {
                session.swig().torrents?.forEach { h ->
                    val wrapped = TorrentHandle(h)
                    if (wrapped.infoHash().toHex().equals(hashMatch, ignoreCase = true)) {
                        handles[id] = wrapped
                    }
                }
            }
            true
        }.getOrDefault(false)
    }

    fun getProgress(id: String): TorrentProgress? {
        val handle = handles[id] ?: return null
        if (!handle.isValid) return null
        val st = handle.status()
        val pct = (st.progress() * 100f).toInt().coerceIn(0, 100)
        val rateKb = st.downloadRate() / 1024
        val label = when {
            st.isFinished || st.isSeeding -> "Completed"
            st.isPaused -> "Paused"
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
        handles[id]?.takeIf { it.isValid }?.pause()
    }

    fun resume(id: String) {
        handles[id]?.takeIf { it.isValid }?.resume()
    }
}
