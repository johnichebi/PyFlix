package com.pyflix.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Optional JNI bridge to the Rust `moviebox-tui` crate (`libpyflix_moviebox.so`).
 * Provides MovieBox, 4KHDHub, Dramachi, and Stremio addon providers natively on Android.
 *
 * Gracefully degrades if the `.so` library isn't packaged in the current APK build.
 */
object MovieBoxBridge {
    val isAvailable: Boolean = runCatching {
        System.loadLibrary("pyflix_moviebox")
        true
    }.getOrDefault(false)

    private external fun nativeSearch(provider: String, query: String, page: Int): String
    private external fun nativeDetails(provider: String, id: String): String
    private external fun nativeEpisodeStreams(provider: String, id: String, season: Int, episode: Int): String

    suspend fun searchJson(provider: String = "moviebox", query: String, page: Int = 1): String? =
        withContext(Dispatchers.IO) {
            if (!isAvailable) null else runCatching { nativeSearch(provider, query, page) }.getOrNull()
        }

    suspend fun detailsJson(provider: String = "moviebox", id: String): String? =
        withContext(Dispatchers.IO) {
            if (!isAvailable) null else runCatching { nativeDetails(provider, id) }.getOrNull()
        }

    suspend fun episodeStreamsJson(
        provider: String = "moviebox",
        id: String,
        season: Int = 1,
        episode: Int = 1
    ): String? = withContext(Dispatchers.IO) {
        if (!isAvailable) null else runCatching { nativeEpisodeStreams(provider, id, season, episode) }.getOrNull()
    }
}
