package com.pyflix.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class MediaItem(
    val id: String,
    val kind: String,
    val title: String,
    val year: String?,
    val rating: String?,
    val posterUrl: String?,
    val overview: String,
    val format: String? = null,
    val episodes: Int? = null
)

data class EpisodeItem(
    val number: Int,
    val title: String,
    val thumbnail: String?
)

data class AnimeDetail(
    val item: MediaItem,
    val status: String?,
    val genres: List<String>,
    val episodeList: List<EpisodeItem>
)

data class MovieDetail(
    val item: MediaItem,
    val runtime: String?,
    val genres: List<String>,
    val cast: List<String>,
    val director: List<String>
)

data class ReleaseItem(
    val id: String,
    val title: String,
    val quality: String,
    val size: String,
    val seeders: Int,
    val leechers: Int,
    val tracker: String,
    val infoHash: String,
    val magnetUrl: String,
    val torrentUrl: String?
)

data class QueuedDownload(
    val id: String,
    val title: String,
    val source: String,
    val kind: String,
    val posterUrl: String?,
    val addedAt: Long,
    val status: String,
    val magnetUrl: String? = null,
    val torrentUrl: String? = null,
    val quality: String? = null,
    val size: String? = null
)

data class ExtensionItem(
    val id: String,
    val name: String,
    val version: String,
    val apiVersion: Int,
    val iconUrl: String
)

/**
 * Full client matching every route of `pyflix-web` (Next.js).
 */
class PyFlixApi(private val baseUrl: String) {
    private fun getJson(path: String): JSONObject {
        val url = URL("${baseUrl.trimEnd('/')}$path")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 12000
        }
        return try {
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    private fun parseMediaObject(o: JSONObject, fallbackKind: String = "movie"): MediaItem =
        MediaItem(
            id = o.optString("id"),
            kind = o.optString("kind", fallbackKind),
            title = o.optString("title"),
            year = o.optString("year").ifBlank { null },
            rating = o.optString("rating").ifBlank { null },
            posterUrl = o.optString("posterUrl").ifBlank { null },
            overview = o.optString("overview"),
            format = o.optString("format").ifBlank { null },
            episodes = if (o.has("episodes") && !o.isNull("episodes")) o.optInt("episodes") else null
        )

    private fun parseItems(json: JSONObject, fallbackKind: String = "movie"): List<MediaItem> {
        val arr = json.optJSONArray("items") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(parseMediaObject(o, fallbackKind))
            }
        }
    }

    private fun parseStringArray(json: JSONObject, key: String): List<String> {
        val arr = json.optJSONArray(key) ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val s = arr.optString(i)
                if (s.isNotBlank()) add(s)
            }
        }
    }

    suspend fun trendingMovies(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/movies"), "movie")
    }

    suspend fun nollywoodMovies(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/movies?curated=nollywood"), "movie")
    }

    suspend fun cartoons(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/movies?genre=Animation"), "movie")
    }

    suspend fun moviesByGenre(genre: GenreDef): List<MediaItem> = withContext(Dispatchers.IO) {
        val path = when {
            genre.slug == "nollywood" -> "/api/movies?curated=nollywood"
            genre.movieSearch != null -> "/api/movies?q=${URLEncoder.encode(genre.movieSearch, "UTF-8")}"
            genre.movieGenre != null -> "/api/movies?genre=${URLEncoder.encode(genre.movieGenre, "UTF-8")}"
            else -> "/api/movies?genre=${URLEncoder.encode(genre.label, "UTF-8")}"
        }
        parseItems(getJson(path), "movie")
    }

    suspend fun searchMovies(query: String): List<MediaItem> = withContext(Dispatchers.IO) {
        val enc = URLEncoder.encode(query, "UTF-8")
        parseItems(getJson("/api/movies?q=$enc"), "movie")
    }

    suspend fun movieDetail(id: String): MovieDetail = withContext(Dispatchers.IO) {
        val obj = getJson("/api/movies?id=${URLEncoder.encode(id, "UTF-8")}&type=movie").getJSONObject("item")
        MovieDetail(
            item = parseMediaObject(obj, "movie"),
            runtime = obj.optString("runtime").ifBlank { null },
            genres = parseStringArray(obj, "genres"),
            cast = parseStringArray(obj, "cast"),
            director = parseStringArray(obj, "director")
        )
    }

    suspend fun trendingAnime(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/anime?sort=TRENDING_DESC"), "anime")
    }

    suspend fun popularAnime(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/anime?sort=POPULARITY_DESC"), "anime")
    }

    suspend fun animeMovies(): List<MediaItem> = withContext(Dispatchers.IO) {
        parseItems(getJson("/api/anime?format=MOVIE&sort=POPULARITY_DESC"), "anime")
    }

    suspend fun animeByGenre(genre: GenreDef, sort: String = "POPULARITY_DESC"): List<MediaItem> =
        withContext(Dispatchers.IO) {
            val param = if (genre.anilistTag != null) {
                "tag=${URLEncoder.encode(genre.anilistTag, "UTF-8")}"
            } else {
                "genre=${URLEncoder.encode(genre.anilistGenre ?: genre.label, "UTF-8")}"
            }
            parseItems(getJson("/api/anime?$param&sort=$sort&limit=40"), "anime")
        }

    suspend fun searchAnime(query: String): List<MediaItem> = withContext(Dispatchers.IO) {
        val enc = URLEncoder.encode(query, "UTF-8")
        parseItems(getJson("/api/anime?q=$enc"), "anime")
    }

    suspend fun animeDetail(id: String): AnimeDetail = withContext(Dispatchers.IO) {
        val obj = getJson("/api/anime?id=${URLEncoder.encode(id, "UTF-8")}").getJSONObject("item")
        val epArr = obj.optJSONArray("episodeList")
        val episodes = buildList {
            if (epArr != null) {
                for (i in 0 until epArr.length()) {
                    val e = epArr.optJSONObject(i) ?: continue
                    add(
                        EpisodeItem(
                            number = e.optInt("number"),
                            title = e.optString("title", "Episode ${e.optInt("number")}"),
                            thumbnail = e.optString("thumbnail").ifBlank { null }
                        )
                    )
                }
            }
        }
        AnimeDetail(
            item = parseMediaObject(obj, "anime"),
            status = obj.optString("status").ifBlank { null },
            genres = parseStringArray(obj, "genres"),
            episodeList = episodes
        )
    }

    suspend fun movieReleases(imdbId: String, query: String): Pair<String, List<ReleaseItem>> =
        withContext(Dispatchers.IO) {
            val json = getJson(
                "/api/releases?kind=movie&id=${URLEncoder.encode(imdbId, "UTF-8")}&q=${URLEncoder.encode(query, "UTF-8")}"
            )
            json.optString("source", "") to parseReleases(json)
        }

    suspend fun animeReleases(title: String, episode: Int? = null): List<ReleaseItem> =
        withContext(Dispatchers.IO) {
            val epPart = if (episode != null) "&episode=$episode" else ""
            parseReleases(getJson("/api/releases?kind=anime&q=${URLEncoder.encode(title, "UTF-8")}$epPart"))
        }

    private fun parseReleases(json: JSONObject): List<ReleaseItem> {
        val arr = json.optJSONArray("items") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    ReleaseItem(
                        id = o.optString("id"),
                        title = o.optString("title"),
                        quality = o.optString("quality", "Other"),
                        size = o.optString("size", "Unknown"),
                        seeders = o.optInt("seeders", 0),
                        leechers = o.optInt("leechers", 0),
                        tracker = o.optString("tracker"),
                        infoHash = o.optString("infoHash"),
                        magnetUrl = o.optString("magnetUrl"),
                        torrentUrl = o.optString("torrentUrl").ifBlank { null }
                    )
                )
            }
        }
    }

    suspend fun extensions(): List<ExtensionItem> = withContext(Dispatchers.IO) {
        val arr = getJson("/api/extensions").optJSONArray("extensions") ?: return@withContext emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    ExtensionItem(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        version = o.optString("version"),
                        apiVersion = o.optInt("apiVersion", 1),
                        iconUrl = o.optString("iconUrl")
                    )
                )
            }
        }
    }
}
