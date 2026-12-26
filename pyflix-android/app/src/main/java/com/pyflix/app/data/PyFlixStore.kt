package com.pyflix.app.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

class PyFlixStore(context: Context) {
    private val prefs = context.getSharedPreferences("pyflix_store_v1", Context.MODE_PRIVATE)

    fun loadApiBase(defaultUrl: String): String =
        prefs.getString("api_base", null)?.takeIf { it.isNotBlank() } ?: defaultUrl

    fun saveApiBase(url: String) {
        prefs.edit().putString("api_base", url.trim()).apply()
    }

    fun loadBookmarks(): List<MediaItem> {
        val raw = prefs.getString("bookmarks", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    MediaItem(
                        id = o.optString("id"),
                        kind = o.optString("kind", "movie"),
                        title = o.optString("title"),
                        year = o.optString("year").ifBlank { null },
                        rating = o.optString("rating").ifBlank { null },
                        posterUrl = o.optString("posterUrl").ifBlank { null },
                        overview = o.optString("overview"),
                        format = o.optString("format").ifBlank { null },
                        episodes = if (o.has("episodes") && !o.isNull("episodes")) o.optInt("episodes") else null
                    )
                )
            }
        }
    }

    fun saveBookmarks(items: List<MediaItem>) {
        val arr = JSONArray()
        items.forEach { item ->
            arr.put(
                JSONObject().apply {
                    put("id", item.id)
                    put("kind", item.kind)
                    put("title", item.title)
                    put("year", item.year ?: "")
                    put("rating", item.rating ?: "")
                    put("posterUrl", item.posterUrl ?: "")
                    put("overview", item.overview)
                    put("format", item.format ?: "")
                    if (item.episodes != null) put("episodes", item.episodes)
                }
            )
        }
        prefs.edit().putString("bookmarks", arr.toString()).apply()
    }

    fun loadDownloads(): List<QueuedDownload> {
        val raw = prefs.getString("downloads", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    QueuedDownload(
                        id = o.optString("id"),
                        title = o.optString("title"),
                        source = o.optString("source"),
                        kind = o.optString("kind", "movie"),
                        posterUrl = o.optString("posterUrl").ifBlank { null },
                        addedAt = o.optLong("addedAt", 0L),
                        status = o.optString("status", "queued"),
                        magnetUrl = o.optString("magnetUrl").ifBlank { null },
                        torrentUrl = o.optString("torrentUrl").ifBlank { null },
                        quality = o.optString("quality").ifBlank { null },
                        size = o.optString("size").ifBlank { null }
                    )
                )
            }
        }
    }

    fun saveDownloads(items: List<QueuedDownload>) {
        val arr = JSONArray()
        items.forEach { item ->
            arr.put(
                JSONObject().apply {
                    put("id", item.id)
                    put("title", item.title)
                    put("source", item.source)
                    put("kind", item.kind)
                    put("posterUrl", item.posterUrl ?: "")
                    put("addedAt", item.addedAt)
                    put("status", item.status)
                    put("magnetUrl", item.magnetUrl ?: "")
                    put("torrentUrl", item.torrentUrl ?: "")
                    put("quality", item.quality ?: "")
                    put("size", item.size ?: "")
                }
            )
        }
        prefs.edit().putString("downloads", arr.toString()).apply()
    }

    fun loadEnabledExtensions(): Set<String> {
        return prefs.getStringSet("enabled_extensions", emptySet())?.toSet() ?: emptySet()
    }

    fun saveEnabledExtensions(ids: Set<String>) {
        prefs.edit().putStringSet("enabled_extensions", ids).apply()
    }
}
