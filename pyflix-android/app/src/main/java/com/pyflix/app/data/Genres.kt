package com.pyflix.app.data

data class GenreDef(
    val slug: String,
    val label: String,
    val kind: String,
    val movieGenre: String? = null,
    val movieSearch: String? = null,
    val anilistGenre: String? = null,
    val anilistTag: String? = null
)

object GenreCatalog {
    val movieGenres = listOf(
        GenreDef("nollywood", "Nollywood & Nigerian", "movie", movieSearch = "Nollywood"),
        GenreDef("action", "Action", "movie", movieGenre = "Action"),
        GenreDef("adventure", "Adventure", "movie", movieGenre = "Adventure"),
        GenreDef("animation", "Animation & Cartoons", "movie", movieGenre = "Animation"),
        GenreDef("comedy", "Comedy", "movie", movieGenre = "Comedy"),
        GenreDef("crime", "Crime", "movie", movieGenre = "Crime"),
        GenreDef("documentary", "Documentary", "movie", movieGenre = "Documentary"),
        GenreDef("drama", "Drama", "movie", movieGenre = "Drama"),
        GenreDef("family", "Family", "movie", movieGenre = "Family"),
        GenreDef("fantasy", "Fantasy", "movie", movieGenre = "Fantasy"),
        GenreDef("horror", "Horror", "movie", movieGenre = "Horror"),
        GenreDef("mystery", "Mystery", "movie", movieGenre = "Mystery"),
        GenreDef("romance", "Romance", "movie", movieGenre = "Romance"),
        GenreDef("sci-fi", "Sci-Fi", "movie", movieGenre = "Sci-Fi"),
        GenreDef("thriller", "Thriller", "movie", movieGenre = "Thriller"),
        GenreDef("war", "War", "movie", movieGenre = "War")
    )

    val animeGenres = listOf(
        GenreDef("action", "Action", "anime", anilistGenre = "Action"),
        GenreDef("adventure", "Adventure", "anime", anilistGenre = "Adventure"),
        GenreDef("comedy", "Comedy", "anime", anilistGenre = "Comedy"),
        GenreDef("drama", "Drama", "anime", anilistGenre = "Drama"),
        GenreDef("ecchi", "Ecchi", "anime", anilistGenre = "Ecchi"),
        GenreDef("fantasy", "Fantasy", "anime", anilistGenre = "Fantasy"),
        GenreDef("harem", "Harem", "anime", anilistTag = "Female Harem"),
        GenreDef("reverse-harem", "Reverse Harem", "anime", anilistTag = "Male Harem"),
        GenreDef("historical", "Historical", "anime", anilistTag = "Historical"),
        GenreDef("horror", "Horror", "anime", anilistGenre = "Horror"),
        GenreDef("isekai", "Isekai", "anime", anilistTag = "Isekai"),
        GenreDef("josei", "Josei", "anime", anilistTag = "Josei"),
        GenreDef("magic", "Magic", "anime", anilistTag = "Magic"),
        GenreDef("martial-arts", "Martial Arts", "anime", anilistTag = "Martial Arts"),
        GenreDef("mecha", "Mecha", "anime", anilistGenre = "Mecha"),
        GenreDef("military", "Military", "anime", anilistTag = "Military"),
        GenreDef("music", "Music", "anime", anilistGenre = "Music"),
        GenreDef("mystery", "Mystery", "anime", anilistGenre = "Mystery"),
        GenreDef("psychological", "Psychological", "anime", anilistGenre = "Psychological"),
        GenreDef("romance", "Romance", "anime", anilistGenre = "Romance"),
        GenreDef("samurai", "Samurai", "anime", anilistTag = "Samurai"),
        GenreDef("school", "School", "anime", anilistTag = "School"),
        GenreDef("sci-fi", "Sci-Fi", "anime", anilistGenre = "Sci-Fi"),
        GenreDef("seinen", "Seinen", "anime", anilistTag = "Seinen"),
        GenreDef("shoujo", "Shoujo", "anime", anilistTag = "Shoujo"),
        GenreDef("shounen", "Shounen", "anime", anilistTag = "Shounen"),
        GenreDef("slice-of-life", "Slice of Life", "anime", anilistGenre = "Slice of Life"),
        GenreDef("sports", "Sports", "anime", anilistGenre = "Sports"),
        GenreDef("super-power", "Super Power", "anime", anilistTag = "Super Power"),
        GenreDef("supernatural", "Supernatural", "anime", anilistGenre = "Supernatural"),
        GenreDef("thriller", "Thriller", "anime", anilistGenre = "Thriller"),
        GenreDef("vampire", "Vampire", "anime", anilistTag = "Vampire")
    )

    fun find(kind: String, slug: String): GenreDef? {
        val list = if (kind == "anime") animeGenres else movieGenres
        return list.find { it.slug.equals(slug, ignoreCase = true) }
    }

    fun slugify(label: String): String =
        label.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
}
