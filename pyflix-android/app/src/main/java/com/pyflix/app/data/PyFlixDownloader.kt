package com.pyflix.app.data

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.webkit.MimeTypeMap

data class DownloadSnapshot(
    val downloadId: Long,
    val status: String,
    val progressPercent: Int,
    val bytesDownloaded: Long,
    val bytesTotal: Long
)

/**
 * Real Android DownloadManager wrapper for direct HTTP / `.torrent` downloads.
 * Reports genuine OS download progress — never simulated.
 */
class PyFlixDownloader(private val context: Context) {
    private val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

    fun enqueue(url: String, title: String, fileName: String? = null): Long? {
        return runCatching {
            val uri = Uri.parse(url)
            val safeName = (fileName ?: guessFileName(url, title))
                .replace(Regex("[^a-zA-Z0-9._ -]"), "_")
                .take(120)
                .ifBlank { "pyflix_download" }

            val request = DownloadManager.Request(uri).apply {
                setTitle(title.take(80))
                setDescription("Downloading via PyFlix")
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setAllowedOverMetered(true)
                setAllowedOverRoaming(false)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "PyFlix/$safeName")
            }
            manager.enqueue(request)
        }.getOrNull()
    }

    fun query(downloadId: Long): DownloadSnapshot? {
        val q = DownloadManager.Query().setFilterById(downloadId)
        manager.query(q)?.use { cursor ->
            if (!cursor.moveToFirst()) return null
            val statusCode = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
            val total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            val pct = if (total > 0L) ((downloaded * 100L) / total).toInt().coerceIn(0, 100) else 0
            val statusLabel = when (statusCode) {
                DownloadManager.STATUS_PENDING -> "Pending"
                DownloadManager.STATUS_RUNNING -> "Downloading"
                DownloadManager.STATUS_PAUSED -> "Paused"
                DownloadManager.STATUS_SUCCESSFUL -> "Completed"
                DownloadManager.STATUS_FAILED -> "Failed"
                else -> "Queued"
            }
            return DownloadSnapshot(
                downloadId = downloadId,
                status = statusLabel,
                progressPercent = if (statusCode == DownloadManager.STATUS_SUCCESSFUL) 100 else pct,
                bytesDownloaded = downloaded,
                bytesTotal = total
            )
        }
        return null
    }

    private fun guessFileName(url: String, title: String): String {
        val ext = MimeTypeMap.getFileExtensionFromUrl(url)?.takeIf { it.isNotBlank() } ?: "torrent"
        val base = title.replace(Regex("\\s+"), "_").take(60).ifBlank { "pyflix_item" }
        return if (base.endsWith(".$ext", ignoreCase = true)) base else "$base.$ext"
    }
}
