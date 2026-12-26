package com.pyflix.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.pyflix.app.data.*
import com.pyflix.app.extensions.SenpwaiQuickJsRuntime
import com.pyflix.app.ui.BrowserScreen
import com.pyflix.app.ui.BrowserVerificationModal
import com.pyflix.app.ui.VerificationRequest
import com.pyflix.app.ui.VerificationResult
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private val ObsidianBg = Color(0xFF000000)
private val SurfaceDark = Color(0xFF0D0D0D)
private val SurfaceRaised = Color(0xFF161616)
private val BorderDark = Color(0xFF282828)
private val TextPrimary = Color(0xFFF2F2F2)
private val TextDim = Color(0xFF8E8E8E)

private enum class Tab(val label: String, val icon: ImageVector) {
    Home("Home", Icons.Rounded.Home),
    Genre("Genre", Icons.Rounded.GridView),
    Bookmarks("Saved", Icons.Rounded.Bookmark),
    Downloads("Downloads", Icons.Rounded.Download),
    Guide("Guide", Icons.AutoMirrored.Rounded.MenuBook),
    Settings("Settings", Icons.Rounded.Settings)
}

private sealed interface OverlayRoute {
    data class Movie(val id: String) : OverlayRoute
    data class Anime(val id: String) : OverlayRoute
    data class Genre(val def: GenreDef) : OverlayRoute
    data class Browser(val url: String, val title: String) : OverlayRoute
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    background = ObsidianBg,
                    surface = SurfaceDark,
                    surfaceVariant = SurfaceRaised,
                    primary = TextPrimary,
                    onPrimary = ObsidianBg,
                    onBackground = TextPrimary,
                    onSurface = TextPrimary,
                    outline = BorderDark
                )
            ) {
                PyFlixRoot()
            }
        }
    }
}

private fun openExternal(context: Context, url: String) {
    runCatching {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }.onFailure {
        Toast.makeText(context, "No app available to open this link", Toast.LENGTH_SHORT).show()
    }
}

private fun copyToClipboard(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText("PyFlix Magnet", text))
    Toast.makeText(context, "Magnet link copied", Toast.LENGTH_SHORT).show()
}

@Composable
private fun PyFlixRoot() {
    val context = LocalContext.current
    val store = remember { PyFlixStore(context) }

    var apiBase by remember { mutableStateOf(store.loadApiBase(BuildConfig.API_BASE_URL)) }
    val api = remember(apiBase) { PyFlixApi(apiBase) }

    var tab by remember { mutableStateOf(Tab.Home) }
    val overlayStack = remember { mutableStateListOf<OverlayRoute>() }

    // Senpwai-style visible Browser Verification modal (user completes check directly; zero automated bypassing).
    var activeVerification by remember { mutableStateOf<Pair<VerificationRequest, (VerificationResult) -> Unit>?>(null) }
    DisposableEffect(Unit) {
        val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
        SenpwaiQuickJsRuntime.onVerificationRequest = { req, cb ->
            mainHandler.post { activeVerification = req to cb }
        }
        onDispose {
            SenpwaiQuickJsRuntime.onVerificationRequest = null
        }
    }

    val bookmarks = remember { mutableStateListOf<MediaItem>().apply { addAll(store.loadBookmarks()) } }
    val downloads = remember { mutableStateListOf<QueuedDownload>().apply { addAll(store.loadDownloads()) } }
    val enabledExts = remember { mutableStateListOf<String>().apply { addAll(store.loadEnabledExtensions()) } }

    fun pushOverlay(route: OverlayRoute) {
        overlayStack.add(route)
    }

    fun popOverlay() {
        if (overlayStack.isNotEmpty()) overlayStack.removeAt(overlayStack.lastIndex)
    }

    fun openMedia(item: MediaItem) {
        if (item.kind == "anime") pushOverlay(OverlayRoute.Anime(item.id))
        else pushOverlay(OverlayRoute.Movie(item.id))
    }

    fun toggleBookmark(item: MediaItem) {
        val idx = bookmarks.indexOfFirst { it.kind == item.kind && it.id == item.id }
        if (idx >= 0) bookmarks.removeAt(idx) else bookmarks.add(0, item)
        store.saveBookmarks(bookmarks)
    }

    fun isBookmarked(kind: String, id: String): Boolean =
        bookmarks.any { it.kind == kind && it.id == id }

    fun addDownloads(entries: List<QueuedDownload>) {
        val existingIds = downloads.mapTo(mutableSetOf()) { it.id }
        entries.forEach { entry ->
            if (existingIds.add(entry.id)) downloads.add(0, entry)
        }
        downloads.sortByDescending { it.addedAt }
        store.saveDownloads(downloads)
    }

    fun removeDownload(id: String) {
        downloads.removeAll { it.id == id }
        store.saveDownloads(downloads)
    }

    fun clearDownloads() {
        downloads.clear()
        store.saveDownloads(downloads)
    }

    fun clearBookmarks() {
        bookmarks.clear()
        store.saveBookmarks(bookmarks)
    }

    fun toggleExt(id: String) {
        if (enabledExts.contains(id)) enabledExts.remove(id) else enabledExts.add(id)
        store.saveEnabledExtensions(enabledExts.toSet())
    }

    BackHandler(enabled = overlayStack.isNotEmpty()) { popOverlay() }

    Scaffold(
        containerColor = ObsidianBg,
        bottomBar = {
            NavigationBar(containerColor = SurfaceDark, tonalElevation = 0.dp) {
                Tab.entries.forEach { t ->
                    val badgeCount = when (t) {
                        Tab.Bookmarks -> bookmarks.size
                        Tab.Downloads -> downloads.size
                        else -> 0
                    }
                    NavigationBarItem(
                        selected = overlayStack.isEmpty() && tab == t,
                        onClick = {
                            overlayStack.clear()
                            tab = t
                        },
                        icon = {
                            BadgedBox(
                                badge = {
                                    if (badgeCount > 0) {
                                        Badge(containerColor = TextPrimary, contentColor = ObsidianBg) {
                                            Text(badgeCount.toString())
                                        }
                                    }
                                }
                            ) {
                                Icon(t.icon, contentDescription = t.label)
                            }
                        },
                        label = { Text(t.label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    )
                }
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(ObsidianBg)
        ) {
            when (val top = overlayStack.lastOrNull()) {
                is OverlayRoute.Movie -> MovieDetailScreen(
                    api = api,
                    id = top.id,
                    bookmarked = isBookmarked("movie", top.id),
                    onBack = ::popOverlay,
                    onToggleBookmark = ::toggleBookmark,
                    onOpenGenre = { slug, label ->
                        val def = GenreCatalog.find("movie", slug) ?: GenreDef(slug, label, "movie", movieGenre = label)
                        pushOverlay(OverlayRoute.Genre(def))
                    },
                    onAddDownloads = { entries, goDownloads ->
                        addDownloads(entries)
                        if (goDownloads) {
                            overlayStack.clear()
                            tab = Tab.Downloads
                        }
                    }
                )

                is OverlayRoute.Anime -> AnimeDetailScreen(
                    api = api,
                    id = top.id,
                    enabledExtIds = enabledExts.toSet(),
                    bookmarked = isBookmarked("anime", top.id),
                    onBack = ::popOverlay,
                    onToggleBookmark = ::toggleBookmark,
                    onOpenGenre = { slug, label ->
                        val def = GenreCatalog.find("anime", slug) ?: GenreDef(slug, label, "anime", anilistGenre = label)
                        pushOverlay(OverlayRoute.Genre(def))
                    },
                    onManageExtensions = {
                        overlayStack.clear()
                        tab = Tab.Settings
                    },
                    onOpenBrowser = { url, title ->
                        pushOverlay(OverlayRoute.Browser(url, title))
                    },
                    onAddDownloads = { entries, goDownloads ->
                        addDownloads(entries)
                        if (goDownloads) {
                            overlayStack.clear()
                            tab = Tab.Downloads
                        }
                    }
                )

                is OverlayRoute.Genre -> GenreDetailScreen(
                    api = api,
                    genre = top.def,
                    onBack = ::popOverlay,
                    onOpenMedia = ::openMedia
                )

                is OverlayRoute.Browser -> BrowserScreen(
                    initialUrl = top.url,
                    title = top.title,
                    onClose = ::popOverlay
                )

                null -> when (tab) {
                    Tab.Home -> HomeScreen(
                        api = api,
                        onOpenMedia = ::openMedia,
                        onOpenGenreTab = { tab = Tab.Genre },
                        onOpenGenre = { def -> pushOverlay(OverlayRoute.Genre(def)) },
                        onOpenSettings = { tab = Tab.Settings }
                    )

                    Tab.Genre -> GenreHubScreen(
                        onOpenGenre = { def -> pushOverlay(OverlayRoute.Genre(def)) }
                    )

                    Tab.Bookmarks -> BookmarksScreen(
                        items = bookmarks,
                        onOpenMedia = ::openMedia,
                        onRemove = ::toggleBookmark,
                        onClearAll = ::clearBookmarks
                    )

                    Tab.Downloads -> DownloadsScreen(
                        items = downloads,
                        onRemove = ::removeDownload,
                        onClearAll = ::clearDownloads
                    )

                    Tab.Guide -> GuideScreen()

                    Tab.Settings -> SettingsScreen(
                        api = api,
                        apiBase = apiBase,
                        enabledIds = enabledExts.toSet(),
                        onToggleExt = ::toggleExt,
                        onOpenBrowser = { url, title -> pushOverlay(OverlayRoute.Browser(url, title)) },
                        onApiBaseChange = { next ->
                            apiBase = next
                            store.saveApiBase(next)
                            Toast.makeText(context, "Saved API URL", Toast.LENGTH_SHORT).show()
                        }
                    )
                }
            }

            activeVerification?.let { (req, callback) ->
                BrowserVerificationModal(
                    request = req,
                    onComplete = { res ->
                        activeVerification = null
                        callback(res)
                    }
                )
            }
        }
    }
}

@Composable
private fun HomeScreen(
    api: PyFlixApi,
    onOpenMedia: (MediaItem) -> Unit,
    onOpenGenreTab: () -> Unit,
    onOpenGenre: (GenreDef) -> Unit,
    onOpenSettings: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var activeQuery by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("all") }

    var trendingMovies by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var nollywood by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var cartoons by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var trendingAnime by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var popularAnime by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var animeMovies by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun loadHome() {
        scope.launch {
            loading = true
            error = null
            activeQuery = ""
            runCatching {
                coroutineScope {
                    val m = async { api.trendingMovies() }
                    val n = async { api.nollywoodMovies() }
                    val c = async { api.cartoons() }
                    val ta = async { api.trendingAnime() }
                    val pa = async { api.popularAnime() }
                    val am = async { api.animeMovies() }
                    trendingMovies = m.await().take(16)
                    nollywood = n.await().take(16)
                    cartoons = c.await().take(16)
                    trendingAnime = ta.await().take(16)
                    popularAnime = pa.await().take(16)
                    animeMovies = am.await().take(16)
                }
            }.onFailure {
                error = "Could not load catalog. Check Settings → API Base URL."
            }
            loading = false
        }
    }

    fun runSearch() {
        val q = query.trim()
        if (q.isEmpty()) {
            loadHome()
            return
        }
        scope.launch {
            loading = true
            error = null
            activeQuery = q
            runCatching {
                coroutineScope {
                    val m = async { api.searchMovies(q) }
                    val a = async { api.searchAnime(q) }
                    trendingMovies = m.await().take(18)
                    nollywood = emptyList()
                    cartoons = emptyList()
                    trendingAnime = a.await().take(18)
                    popularAnime = emptyList()
                    animeMovies = emptyList()
                }
            }.onFailure {
                error = "Search failed. Please try again."
            }
            loading = false
        }
    }

    LaunchedEffect(api) { loadHome() }

    val show = { key: String -> filter == "all" || filter == key }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(22.dp)
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.pyflix_logo),
                        contentDescription = "PyFlix logo",
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(9.dp))
                    )
                    Text(
                        "Find any movie.",
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.Bold
                    )
                }
                Text(
                    "Trending Nigerian movies, Hollywood, cartoons, and anime.",
                    color = TextDim,
                    style = MaterialTheme.typography.bodyMedium
                )
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Search movies, Nollywood, cartoons, or anime...") },
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    trailingIcon = {
                        if (query.isNotEmpty() || activeQuery.isNotEmpty()) {
                            IconButton(onClick = {
                                query = ""
                                loadHome()
                            }) {
                                Icon(Icons.Rounded.Close, contentDescription = "Clear")
                            }
                        }
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { runSearch() }),
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                if (activeQuery.isEmpty()) {
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf(
                            "all" to "All",
                            "movies" to "Movies",
                            "nollywood" to "Nollywood",
                            "cartoons" to "Cartoons",
                            "anime" to "Anime"
                        ).forEach { (key, label) ->
                            FilterChip(
                                selected = filter == key,
                                onClick = { filter = key },
                                label = { Text(label) }
                            )
                        }
                    }
                }
            }
        }

        error?.let { msg ->
            item { NoticeCard(msg) }
        }
        if (loading) {
            item { NoticeCard("Loading catalog...") }
        }

        if (!loading && (activeQuery.isNotEmpty() || show("movies")) && trendingMovies.isNotEmpty()) {
            item {
                PosterSection(
                    title = if (activeQuery.isNotEmpty()) "Movies for \"$activeQuery\"" else "Trending Movies",
                    items = trendingMovies,
                    actionLabel = if (activeQuery.isEmpty()) "All genres" else null,
                    onAction = onOpenGenreTab,
                    onOpen = onOpenMedia
                )
            }
        }

        if (!loading && activeQuery.isEmpty() && show("nollywood") && nollywood.isNotEmpty()) {
            item {
                PosterSection(
                    title = "Nollywood & Nigerian",
                    items = nollywood,
                    actionLabel = "See all",
                    onAction = { GenreCatalog.find("movie", "nollywood")?.let(onOpenGenre) },
                    onOpen = onOpenMedia
                )
            }
        }

        if (!loading && activeQuery.isEmpty() && show("cartoons") && cartoons.isNotEmpty()) {
            item {
                PosterSection(
                    title = "Cartoons & Animation",
                    items = cartoons,
                    actionLabel = "See all",
                    onAction = { GenreCatalog.find("movie", "animation")?.let(onOpenGenre) },
                    onOpen = onOpenMedia
                )
            }
        }

        if (!loading && (activeQuery.isNotEmpty() || show("anime")) && trendingAnime.isNotEmpty()) {
            item {
                PosterSection(
                    title = if (activeQuery.isNotEmpty()) "Anime for \"$activeQuery\"" else "Trending Anime",
                    items = trendingAnime,
                    actionLabel = if (activeQuery.isEmpty()) "Extensions" else null,
                    onAction = onOpenSettings,
                    onOpen = onOpenMedia
                )
            }
        }

        if (!loading && activeQuery.isEmpty() && show("anime") && popularAnime.isNotEmpty()) {
            item {
                PosterSection("Popular Anime", popularAnime, null, null, onOpenMedia)
            }
        }

        if (!loading && activeQuery.isEmpty() && show("anime") && animeMovies.isNotEmpty()) {
            item {
                PosterSection("Anime Movies", animeMovies, null, null, onOpenMedia)
            }
        }

        if (!loading && error == null && trendingMovies.isEmpty() && trendingAnime.isEmpty()) {
            item { NoticeCard("No matches found for \"$activeQuery\".") }
        }
    }
}

@Composable
private fun PosterSection(
    title: String,
    items: List<MediaItem>,
    actionLabel: String?,
    onAction: (() -> Unit)?,
    onOpen: (MediaItem) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            if (actionLabel != null && onAction != null) {
                TextButton(onClick = onAction) { Text("$actionLabel →") }
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(items, key = { "${it.kind}-${it.id}" }) { item ->
                PosterCard(item = item, width = 132.dp, onOpen = onOpen)
            }
        }
    }
}

@Composable
private fun PosterCard(item: MediaItem, width: androidx.compose.ui.unit.Dp? = null, onOpen: (MediaItem) -> Unit) {
    val mod = (if (width != null) Modifier.width(width) else Modifier.fillMaxWidth())
        .clickable { onOpen(item) }
    Column(modifier = mod) {
        AsyncImage(
            model = item.posterUrl,
            contentDescription = item.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(12.dp))
                .background(SurfaceRaised)
                .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
        )
        Spacer(Modifier.height(6.dp))
        Text(item.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
        val meta = listOfNotNull(item.year, item.rating?.let { "★ $it" }).joinToString(" · ")
        if (meta.isNotBlank()) Text(meta, color = TextDim, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun GenreHubScreen(onOpenGenre: (GenreDef) -> Unit) {
    var tab by remember { mutableStateOf("all") }
    var filter by remember { mutableStateOf("") }
    val q = filter.trim().lowercase()

    val movies = GenreCatalog.movieGenres.filter { q.isEmpty() || it.label.lowercase().contains(q) }
    val anime = GenreCatalog.animeGenres.filter { q.isEmpty() || it.label.lowercase().contains(q) }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Text("Genre", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text(
                "${GenreCatalog.movieGenres.size} movie categories & ${GenreCatalog.animeGenres.size} anime genres and themes.",
                color = TextDim
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("all" to "All", "movies" to "Movies", "anime" to "Anime").forEach { (k, label) ->
                    FilterChip(selected = tab == k, onClick = { tab = k }, label = { Text(label) })
                }
            }
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = filter,
                onValueChange = { filter = it },
                placeholder = { Text("Filter genres (Isekai, Shounen, Ecchi, Harem...)") },
                singleLine = true,
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier.fillMaxWidth()
            )
        }

        if ((tab == "all" || tab == "movies") && movies.isNotEmpty()) {
            item { Text("Movies (${movies.size})", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) }
            items(movies.chunked(2)) { pair ->
                GenrePairRow(pair, onOpenGenre)
            }
        }

        if ((tab == "all" || tab == "anime") && anime.isNotEmpty()) {
            item { Text("Anime (${anime.size})", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) }
            items(anime.chunked(2)) { pair ->
                GenrePairRow(pair, onOpenGenre)
            }
        }
    }
}

@Composable
private fun GenrePairRow(pair: List<GenreDef>, onOpenGenre: (GenreDef) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
        pair.forEach { g ->
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .weight(1f)
                    .height(50.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(SurfaceDark)
                    .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
                    .clickable { onOpenGenre(g) }
                    .padding(horizontal = 14.dp)
            ) {
                Text(g.label, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
                Text("→", color = TextDim)
            }
        }
        if (pair.size == 1) Spacer(Modifier.weight(1f))
    }
}

@Composable
private fun GenreDetailScreen(
    api: PyFlixApi,
    genre: GenreDef,
    onBack: () -> Unit,
    onOpenMedia: (MediaItem) -> Unit
) {
    var items by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var search by remember { mutableStateOf("") }
    var sort by remember { mutableStateOf("POPULARITY_DESC") }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(genre, sort, api) {
        loading = true
        items = runCatching {
            if (genre.kind == "anime") api.animeByGenre(genre, sort)
            else api.moviesByGenre(genre)
        }.getOrDefault(emptyList())
        loading = false
    }

    val q = search.trim().lowercase()
    val visible = if (q.isEmpty()) items else items.filter { it.title.lowercase().contains(q) }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("All genres")
            }
            Text(genre.label, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text(
                "${if (genre.kind == "anime") "Anime" else "Movies"} · ${if (loading) "Loading..." else "${visible.size} titles"}",
                color = TextDim
            )
            if (genre.kind == "anime") {
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        "POPULARITY_DESC" to "Popular",
                        "TRENDING_DESC" to "Trending",
                        "SCORE_DESC" to "Top Rated"
                    ).forEach { (k, label) ->
                        FilterChip(selected = sort == k, onClick = { sort = k }, label = { Text(label) })
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                placeholder = { Text("Search inside ${genre.label}...") },
                singleLine = true,
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier.fillMaxWidth()
            )
        }

        if (loading) {
            item { NoticeCard("Loading ${genre.label}...") }
        } else if (visible.isEmpty()) {
            item { NoticeCard("No titles matched your filter.") }
        } else {
            items(visible.chunked(3)) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    row.forEach { item ->
                        Box(modifier = Modifier.weight(1f)) {
                            PosterCard(item = item, onOpen = onOpenMedia)
                        }
                    }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun MovieDetailScreen(
    api: PyFlixApi,
    id: String,
    bookmarked: Boolean,
    onBack: () -> Unit,
    onToggleBookmark: (MediaItem) -> Unit,
    onOpenGenre: (String, String) -> Unit,
    onAddDownloads: (List<QueuedDownload>, Boolean) -> Unit
) {
    val context = LocalContext.current
    var detail by remember { mutableStateOf<MovieDetail?>(null) }
    var releases by remember { mutableStateOf<List<ReleaseItem>>(emptyList()) }
    var relSource by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var relLoading by remember { mutableStateOf(true) }
    var qualityFilter by remember { mutableStateOf("All") }
    var movieBoxStatus by remember { mutableStateOf<String?>(null) }
    var movieBoxLoading by remember { mutableStateOf(false) }
    val movieScope = rememberCoroutineScope()

    LaunchedEffect(id, api) {
        loading = true
        relLoading = true
        runCatching { api.movieDetail(id) }
            .onSuccess { d ->
                detail = d
                val q = listOfNotNull(d.item.title, d.item.year).joinToString(" ")
                runCatching { api.movieReleases(d.item.id, q) }
                    .onSuccess { (src, list) ->
                        relSource = src
                        releases = list
                    }
            }
        loading = false
        relLoading = false
    }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("Back")
            }
        }

        if (loading) {
            item { NoticeCard("Loading movie...") }
            return@LazyColumn
        }
        val d = detail ?: run {
            item { NoticeCard("Could not load this movie.") }
            return@LazyColumn
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                AsyncImage(
                    model = d.item.posterUrl,
                    contentDescription = d.item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .width(120.dp)
                        .height(180.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceRaised)
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                    val meta = listOfNotNull(d.item.year, d.item.rating?.let { "★ $it" }, d.runtime).joinToString(" · ")
                    if (meta.isNotBlank()) Text(meta, color = TextDim, style = MaterialTheme.typography.bodySmall)
                    Text(d.item.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    if (d.item.overview.isNotBlank()) {
                        Text(d.item.overview, color = TextDim, style = MaterialTheme.typography.bodySmall, maxLines = 6, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }

        if (d.genres.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    d.genres.forEach { g ->
                        AssistChip(onClick = { onOpenGenre(GenreCatalog.slugify(g), g) }, label = { Text(g) })
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(onClick = {
                    val best = releases.firstOrNull()
                    onAddDownloads(
                        listOf(
                            QueuedDownload(
                                id = best?.id ?: "movie:${d.item.id}",
                                title = best?.title ?: d.item.title,
                                source = best?.tracker ?: "cinemeta",
                                kind = "movie",
                                posterUrl = d.item.posterUrl,
                                addedAt = System.currentTimeMillis(),
                                status = if (best != null) "ready" else "queued",
                                magnetUrl = best?.magnetUrl,
                                torrentUrl = best?.torrentUrl,
                                quality = best?.quality,
                                size = best?.size
                            )
                        ),
                        true
                    )
                }) {
                    val q = releases.firstOrNull()?.quality
                    Text(if (q != null) "Quick Download ($q)" else "Add to Downloads")
                }
                OutlinedButton(onClick = { onToggleBookmark(d.item) }) {
                    Text(if (bookmarked) "Bookmarked" else "Bookmark")
                }
                if (MovieBoxBridge.isAvailable) {
                    OutlinedButton(
                        enabled = !movieBoxLoading,
                        onClick = {
                            movieScope.launch {
                                movieBoxLoading = true
                                movieBoxStatus = "Querying MovieBox native bridge..."
                                val json = MovieBoxBridge.searchJson("moviebox", d.item.title, 1)
                                movieBoxStatus = if (json == null) {
                                    "MovieBox bridge returned no response."
                                } else {
                                    runCatching {
                                        val obj = org.json.JSONObject(json)
                                        if (obj.optBoolean("ok")) {
                                            val count = obj.optJSONArray("items")?.length() ?: 0
                                            "MovieBox native bridge found $count match(es)."
                                        } else {
                                            "MovieBox error: ${obj.optString("error")}"
                                        }
                                    }.getOrElse { "MovieBox response received." }
                                }
                                movieBoxLoading = false
                            }
                        }
                    ) {
                        Text(if (movieBoxLoading) "Searching..." else "MovieBox Native")
                    }
                }
            }
            if (!movieBoxStatus.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                NoticeCard(movieBoxStatus!!)
            }
        }

        item {
            Text(
                "Downloads${if (relSource.isNotBlank()) " ($relSource)" else ""}",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf("All", "4K", "1080p", "720p", "480p").forEach { q ->
                    val cnt = if (q == "All") releases.size else releases.count { it.quality == q }
                    if (q == "All" || cnt > 0) {
                        FilterChip(
                            selected = qualityFilter == q,
                            onClick = { qualityFilter = q },
                            label = { Text("$q ($cnt)") }
                        )
                    }
                }
            }
        }

        val visibleReleases = if (qualityFilter == "All") releases else releases.filter { it.quality == qualityFilter }
        if (relLoading) {
            item { NoticeCard("Finding downloadable releases...") }
        } else if (visibleReleases.isEmpty()) {
            item { NoticeCard("No public releases found for this title yet.") }
        } else {
            items(visibleReleases, key = { it.id }) { rel ->
                ReleaseRowCard(
                    rel = rel,
                    onTorrent = { url -> openExternal(context, url) },
                    onMagnet = { url -> openExternal(context, url) },
                    onCopy = { url -> copyToClipboard(context, url) },
                    onQueue = {
                        onAddDownloads(
                            listOf(
                                QueuedDownload(
                                    id = rel.id,
                                    title = rel.title,
                                    source = rel.tracker,
                                    kind = "movie",
                                    posterUrl = d.item.posterUrl,
                                    addedAt = System.currentTimeMillis(),
                                    status = "ready",
                                    magnetUrl = rel.magnetUrl,
                                    torrentUrl = rel.torrentUrl,
                                    quality = rel.quality,
                                    size = rel.size
                                )
                            ),
                            false
                        )
                        Toast.makeText(context, "Added to Downloads", Toast.LENGTH_SHORT).show()
                    }
                )
            }
        }

        if (d.cast.isNotEmpty()) {
            item {
                Text("Cast", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(6.dp))
                Text(d.cast.joinToString(" · "), color = TextDim, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun AnimeDetailScreen(
    api: PyFlixApi,
    id: String,
    enabledExtIds: Set<String>,
    bookmarked: Boolean,
    onBack: () -> Unit,
    onToggleBookmark: (MediaItem) -> Unit,
    onOpenGenre: (String, String) -> Unit,
    onManageExtensions: () -> Unit,
    onOpenBrowser: (String, String) -> Unit,
    onAddDownloads: (List<QueuedDownload>, Boolean) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var detail by remember { mutableStateOf<AnimeDetail?>(null) }
    var exts by remember { mutableStateOf<List<ExtensionItem>>(emptyList()) }
    var sourceId by remember { mutableStateOf("") }
    var releases by remember { mutableStateOf<List<ReleaseItem>>(emptyList()) }
    var activeEp by remember { mutableStateOf<Int?>(null) }
    val selectedEps = remember { mutableStateListOf<Int>() }
    var loading by remember { mutableStateOf(true) }
    var relLoading by remember { mutableStateOf(true) }
    var qjsLoading by remember { mutableStateOf(false) }
    var qjsStatus by remember { mutableStateOf<String?>(null) }
    var qjsBrowserUrl by remember { mutableStateOf<String?>(null) }
    val qjsDirectLinks = remember { mutableStateListOf<com.pyflix.app.extensions.JsStreamLink>() }
    val qjsTorrents = remember { mutableStateListOf<com.pyflix.app.extensions.JsTorrentResult>() }

    fun fetchReleasesFor(title: String, ep: Int?) {
        scope.launch {
            relLoading = true
            activeEp = ep
            releases = runCatching { api.animeReleases(title, ep) }.getOrDefault(emptyList())
            relLoading = false
        }
    }

    LaunchedEffect(id, api) {
        loading = true
        val d = runCatching { api.animeDetail(id) }.getOrNull()
        val extList = runCatching { api.extensions() }.getOrDefault(emptyList())
        detail = d
        exts = extList
        sourceId = (extList.find { enabledExtIds.contains(it.id) } ?: extList.firstOrNull())?.id ?: "nyaa"
        loading = false
        if (d != null) fetchReleasesFor(d.item.title, null)
        else relLoading = false
    }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("Back")
            }
        }

        if (loading) {
            item { NoticeCard("Loading anime...") }
            return@LazyColumn
        }
        val d = detail ?: run {
            item { NoticeCard("Could not load this anime.") }
            return@LazyColumn
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                AsyncImage(
                    model = d.item.posterUrl,
                    contentDescription = d.item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .width(120.dp)
                        .height(180.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceRaised)
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                    val meta = listOfNotNull(
                        d.item.format,
                        d.item.year,
                        d.item.rating?.let { "★ $it" },
                        d.item.episodes?.let { "$it eps" } ?: d.status
                    ).joinToString(" · ")
                    Text(meta, color = TextDim, style = MaterialTheme.typography.bodySmall)
                    Text(d.item.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    if (d.item.overview.isNotBlank()) {
                        Text(d.item.overview, color = TextDim, style = MaterialTheme.typography.bodySmall, maxLines = 6, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }

        if (d.genres.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    d.genres.forEach { g ->
                        AssistChip(onClick = { onOpenGenre(GenreCatalog.slugify(g), g) }, label = { Text(g) })
                    }
                }
            }
        }

        item {
            OutlinedButton(onClick = { onToggleBookmark(d.item) }) {
                Text(if (bookmarked) "Bookmarked" else "Bookmark")
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Source (Senpwai Extensions)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                TextButton(onClick = onManageExtensions) { Text("Manage") }
            }
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                exts.forEach { ext ->
                    FilterChip(
                        selected = sourceId == ext.id,
                        onClick = { sourceId = ext.id },
                        label = { Text(if (enabledExtIds.contains(ext.id)) ext.name else "${ext.name} (off)") }
                    )
                }
            }
            val selectedExt = exts.find { it.id == sourceId }
            if (selectedExt != null) {
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Button(
                        enabled = !qjsLoading,
                        onClick = {
                            scope.launch {
                                qjsLoading = true
                                qjsStatus = "Running ${selectedExt.name} in QuickJS..."
                                qjsBrowserUrl = null
                                qjsDirectLinks.clear()
                                qjsTorrents.clear()
                                val targetEp = activeEp ?: selectedEps.firstOrNull() ?: 1
                                if (selectedExt.id == "nyaa") {
                                    val res = SenpwaiQuickJsRuntime.searchTorrents(selectedExt, "${d.item.title} %02d".format(targetEp))
                                    res.fold(
                                        onSuccess = { list ->
                                            qjsTorrents.addAll(list.take(8))
                                            qjsStatus = if (list.isEmpty()) "${selectedExt.name} returned 0 torrents." else "${selectedExt.name} found ${list.size} torrent(s) locally."
                                        },
                                        onFailure = { err ->
                                            qjsStatus = "QuickJS (${selectedExt.name}): ${err.message}"
                                            qjsBrowserUrl = "https://nyaa.si/?q=${android.net.Uri.encode(d.item.title)}"
                                        }
                                    )
                                } else {
                                    val searchRes = SenpwaiQuickJsRuntime.search(selectedExt, d.item.title)
                                    searchRes.fold(
                                        onSuccess = { matches ->
                                            val best = matches.firstOrNull()
                                            if (best == null) {
                                                qjsStatus = "${selectedExt.name}: no matching anime found."
                                            } else {
                                                val epsRes = SenpwaiQuickJsRuntime.episodes(selectedExt, best.rawJson)
                                                epsRes.fold(
                                                    onSuccess = { eps ->
                                                        val epMatch = eps.find { it.number.toInt() == targetEp } ?: eps.firstOrNull()
                                                        if (epMatch == null) {
                                                            qjsStatus = "${selectedExt.name}: no episodes listed for ${best.title}."
                                                        } else {
                                                            val linkRes = SenpwaiQuickJsRuntime.links(selectedExt, best.rawJson, epMatch.rawJson)
                                                            linkRes.fold(
                                                                onSuccess = { list ->
                                                                    qjsDirectLinks.addAll(list)
                                                                    qjsStatus = "${selectedExt.name}: ${list.size} link(s) for Ep ${epMatch.number.toInt()}."
                                                                },
                                                                onFailure = { err ->
                                                                    qjsStatus = "QuickJS links error: ${err.message}"
                                                                }
                                                            )
                                                        }
                                                    },
                                                    onFailure = { err ->
                                                        qjsStatus = "QuickJS episodes error: ${err.message}"
                                                    }
                                                )
                                            }
                                        },
                                        onFailure = { err ->
                                            qjsStatus = "QuickJS (${selectedExt.name}): ${err.message}"
                                            if (selectedExt.id == "animeheaven") qjsBrowserUrl = "https://animeheaven.me"
                                            else if (selectedExt.id == "animepahe") qjsBrowserUrl = "https://animepahe.ru"
                                            else if (selectedExt.id == "tokyoinsider") qjsBrowserUrl = "https://www.tokyoinsider.com"
                                        }
                                    )
                                }
                                qjsLoading = false
                            }
                        }
                    ) {
                        Text(if (qjsLoading) "Running QuickJS..." else "Fetch via ${selectedExt.name}")
                    }
                    if (qjsBrowserUrl != null) {
                        OutlinedButton(onClick = { onOpenBrowser(qjsBrowserUrl!!, selectedExt.name) }) {
                            Text("Open in Browser")
                        }
                    }
                }
                if (!qjsStatus.isNullOrBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(qjsStatus!!, color = TextDim, style = MaterialTheme.typography.bodySmall)
                }
                if (qjsDirectLinks.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    qjsDirectLinks.forEach { link ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(SurfaceDark)
                                .border(1.dp, BorderDark, RoundedCornerShape(10.dp))
                                .padding(10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(link.fileName ?: "${selectedExt.name} (${link.id})", fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                val meta = listOfNotNull(link.resolution?.let { "${it}p" }, link.audio).joinToString(" · ")
                                if (meta.isNotBlank()) Text(meta, color = TextDim, style = MaterialTheme.typography.bodySmall)
                            }
                            if (link.url != null) {
                                Button(onClick = {
                                    val dl = PyFlixDownloader(context)
                                    val enq = dl.enqueue(link.url, link.fileName ?: d.item.title)
                                    if (enq != null) Toast.makeText(context, "Downloading to Downloads/PyFlix", Toast.LENGTH_SHORT).show()
                                    else openExternal(context, link.url)
                                }) { Text("Download") }
                            }
                        }
                    }
                }
                if (qjsTorrents.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    qjsTorrents.forEach { t ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(SurfaceDark)
                                .border(1.dp, BorderDark, RoundedCornerShape(10.dp))
                                .padding(10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(t.title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text("${t.seeders} seeders", color = TextDim, style = MaterialTheme.typography.bodySmall)
                            }
                            if (t.magnet != null) {
                                Button(onClick = {
                                    val ok = PyFlixTorrentEngine.startMagnet(context, "qjs:${t.title.hashCode()}", t.magnet)
                                    if (ok) Toast.makeText(context, "Downloading in-app to Downloads/PyFlix", Toast.LENGTH_SHORT).show()
                                    else openExternal(context, t.magnet)
                                }) { Text("In-App") }
                            } else {
                                OutlinedButton(onClick = { openExternal(context, t.torrentUrl) }) { Text(".torrent") }
                            }
                        }
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Downloads (Nyaa)${activeEp?.let { " · Ep %02d".format(it) } ?: ""}",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                if (activeEp != null) {
                    TextButton(onClick = { fetchReleasesFor(d.item.title, null) }) { Text("Show all") }
                }
            }
        }

        if (relLoading) {
            item { NoticeCard("Finding anime releases...") }
        } else if (releases.isEmpty()) {
            item { NoticeCard("No anime releases found on Nyaa for this title yet.") }
        } else {
            items(releases.take(12), key = { it.id }) { rel ->
                ReleaseRowCard(
                    rel = rel,
                    onTorrent = { url -> openExternal(context, url) },
                    onMagnet = { url -> openExternal(context, url) },
                    onCopy = { url -> copyToClipboard(context, url) },
                    onQueue = {
                        onAddDownloads(
                            listOf(
                                QueuedDownload(
                                    id = rel.id,
                                    title = rel.title,
                                    source = rel.tracker,
                                    kind = "anime",
                                    posterUrl = d.item.posterUrl,
                                    addedAt = System.currentTimeMillis(),
                                    status = "ready",
                                    magnetUrl = rel.magnetUrl,
                                    torrentUrl = rel.torrentUrl,
                                    quality = rel.quality,
                                    size = rel.size
                                )
                            ),
                            false
                        )
                        Toast.makeText(context, "Added to Downloads", Toast.LENGTH_SHORT).show()
                    }
                )
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Episodes (${d.episodeList.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        selectedEps.clear()
                        selectedEps.addAll(d.episodeList.map { it.number })
                    }) { Text("Select all") }
                    OutlinedButton(onClick = { selectedEps.clear() }) { Text("Clear") }
                    Button(
                        enabled = selectedEps.isNotEmpty(),
                        onClick = {
                            val now = System.currentTimeMillis()
                            val firstRel = releases.firstOrNull()
                            val entries = selectedEps.sorted().mapIndexed { idx, ep ->
                                QueuedDownload(
                                    id = "anime:$sourceId:${d.item.id}:ep$ep",
                                    title = "${d.item.title} Episode %02d".format(ep),
                                    source = sourceId.ifBlank { "nyaa" },
                                    kind = "anime",
                                    posterUrl = d.item.posterUrl,
                                    addedAt = now + idx,
                                    status = if (firstRel != null) "ready" else "queued",
                                    magnetUrl = firstRel?.magnetUrl,
                                    torrentUrl = firstRel?.torrentUrl,
                                    quality = firstRel?.quality,
                                    size = firstRel?.size
                                )
                            }
                            onAddDownloads(entries, true)
                        }
                    ) { Text("Download (${selectedEps.size})") }
                }
            }
        }

        items(d.episodeList, key = { it.number }) { ep ->
            val checked = selectedEps.contains(ep.number)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (checked) SurfaceRaised else SurfaceDark)
                    .border(1.dp, if (checked) TextPrimary.copy(alpha = 0.4f) else BorderDark, RoundedCornerShape(10.dp))
                    .clickable {
                        if (checked) selectedEps.remove(ep.number) else selectedEps.add(ep.number)
                    }
                    .padding(horizontal = 8.dp, vertical = 6.dp)
            ) {
                Checkbox(checked = checked, onCheckedChange = {
                    if (checked) selectedEps.remove(ep.number) else selectedEps.add(ep.number)
                })
                Text("E%02d".format(ep.number), color = TextDim, modifier = Modifier.width(38.dp))
                Text(ep.title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                TextButton(onClick = { fetchReleasesFor(d.item.title, ep.number) }) {
                    Text("Links")
                }
            }
        }
    }
}

@Composable
private fun ReleaseRowCard(
    rel: ReleaseItem,
    onTorrent: (String) -> Unit,
    onMagnet: (String) -> Unit,
    onCopy: (String) -> Unit,
    onQueue: () -> Unit
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(SurfaceDark)
            .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
            .padding(12.dp)
    ) {
        Text(rel.title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Text(
            "${rel.quality} · ${rel.size} · ${rel.seeders} seeders · ${rel.tracker}",
            color = TextDim,
            style = MaterialTheme.typography.bodySmall
        )
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (rel.torrentUrl != null) {
                Button(onClick = { onTorrent(rel.torrentUrl) }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                    Text(".torrent")
                }
                OutlinedButton(onClick = { onMagnet(rel.magnetUrl) }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                    Text("Magnet")
                }
            } else {
                Button(onClick = { onMagnet(rel.magnetUrl) }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                    Text("Magnet")
                }
            }
            OutlinedButton(onClick = { onCopy(rel.magnetUrl) }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                Text("Copy")
            }
            OutlinedButton(onClick = onQueue, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                Text("Queue")
            }
        }
    }
}

@Composable
private fun BookmarksScreen(
    items: List<MediaItem>,
    onOpenMedia: (MediaItem) -> Unit,
    onRemove: (MediaItem) -> Unit,
    onClearAll: () -> Unit
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Bookmarks", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    Text(if (items.isEmpty()) "Save movies and anime for later" else "${items.size} saved", color = TextDim)
                }
                if (items.isNotEmpty()) {
                    TextButton(onClick = onClearAll) { Text("Clear all", color = Color(0xFFEF4444)) }
                }
            }
        }
        if (items.isEmpty()) {
            item { NoticeCard("Tap Bookmark on any movie or anime detail page to save it here.") }
        } else {
            items(items.chunked(3)) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    row.forEach { item ->
                        Column(modifier = Modifier.weight(1f)) {
                            PosterCard(item = item, onOpen = onOpenMedia)
                            TextButton(onClick = { onRemove(item) }, contentPadding = PaddingValues(0.dp)) {
                                Text("Remove", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun DownloadsScreen(
    items: List<QueuedDownload>,
    onRemove: (String) -> Unit,
    onClearAll: () -> Unit
) {
    val context = LocalContext.current
    val downloader = remember { PyFlixDownloader(context) }
    val activeIds = remember { mutableStateMapOf<String, Long>() }
    val snapshots = remember { mutableStateMapOf<String, DownloadSnapshot>() }
    val torrentActiveIds = remember { mutableStateListOf<String>() }
    val torrentSnapshots = remember { mutableStateMapOf<String, TorrentProgress>() }

    // Poll real DownloadManager & libtorrent4j byte progress while active.
    LaunchedEffect(activeIds.size, torrentActiveIds.size) {
        while (activeIds.isNotEmpty() || torrentActiveIds.isNotEmpty()) {
            activeIds.entries.toList().forEach { (itemId, dlId) ->
                downloader.query(dlId)?.let { snap ->
                    snapshots[itemId] = snap
                    if (snap.status == "Completed" || snap.status == "Failed") {
                        activeIds.remove(itemId)
                    }
                }
            }
            torrentActiveIds.toList().forEach { itemId ->
                PyFlixTorrentEngine.getProgress(itemId)?.let { tp ->
                    torrentSnapshots[itemId] = tp
                    if (tp.status == "Completed") torrentActiveIds.remove(itemId)
                }
            }
            kotlinx.coroutines.delay(800)
        }
    }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Downloads", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    Text(if (items.isEmpty()) "Your queue is empty" else "${items.size} items", color = TextDim)
                }
                if (items.isNotEmpty()) {
                    TextButton(onClick = onClearAll) { Text("Clear all", color = Color(0xFFEF4444)) }
                }
            }
        }
        if (items.isEmpty()) {
            item { NoticeCard("Open any movie or anime from Home to download or queue items here.") }
        } else {
            items(items, key = { it.id }) { item ->
                Column(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceDark)
                        .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
                        .padding(12.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (item.posterUrl != null) {
                            AsyncImage(
                                model = item.posterUrl,
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .width(44.dp)
                                    .height(64.dp)
                                    .clip(RoundedCornerShape(8.dp))
                            )
                        }
                        val snap = snapshots[item.id]
                        val tp = torrentSnapshots[item.id]
                        val displayPct = tp?.progressPercent ?: snap?.progressPercent
                        val displayStatus = tp?.let { "${it.status} · ${it.downloadRateKb} KB/s · ${it.peers} peers" }
                            ?: snap?.status
                            ?: if (item.magnetUrl != null || item.torrentUrl != null) "Link ready" else "Needs link"
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            val meta = listOfNotNull(item.kind, item.source, item.quality, item.size, displayStatus).joinToString(" · ")
                            Text(meta, color = TextDim, style = MaterialTheme.typography.bodySmall)
                        }
                        if (displayPct != null) {
                            Text("$displayPct%", fontWeight = FontWeight.Bold)
                        }
                    }
                    val activePct = torrentSnapshots[item.id]?.progressPercent ?: snapshots[item.id]?.progressPercent
                    val activeStatus = torrentSnapshots[item.id]?.status ?: snapshots[item.id]?.status
                    if (activePct != null) {
                        val pctFloat = (activePct / 100f).coerceIn(0f, 1f)
                        LinearProgressIndicator(
                            progress = { pctFloat },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(999.dp)),
                            color = when (activeStatus) {
                                "Completed" -> Color(0xFF22C55E)
                                "Failed" -> Color(0xFFEF4444)
                                else -> Color(0xFFF59E0B)
                            },
                            trackColor = Color(0xFF1F1F1F)
                        )
                    }
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (item.magnetUrl != null) {
                            Button(onClick = {
                                val ok = PyFlixTorrentEngine.startMagnet(context, item.id, item.magnetUrl)
                                if (ok) {
                                    if (!torrentActiveIds.contains(item.id)) torrentActiveIds.add(item.id)
                                    Toast.makeText(context, "Downloading in-app to Downloads/PyFlix", Toast.LENGTH_SHORT).show()
                                } else {
                                    openExternal(context, item.magnetUrl)
                                }
                            }) { Text("Download In-App") }
                        }
                        if (item.torrentUrl != null) {
                            OutlinedButton(onClick = {
                                val id = downloader.enqueue(item.torrentUrl, item.title)
                                if (id != null) {
                                    activeIds[item.id] = id
                                    Toast.makeText(context, "Downloading to Downloads/PyFlix", Toast.LENGTH_SHORT).show()
                                } else {
                                    openExternal(context, item.torrentUrl)
                                }
                            }) { Text(".torrent") }
                        }
                        if (item.magnetUrl != null) {
                            OutlinedButton(onClick = { openExternal(context, item.magnetUrl) }) { Text("External App") }
                        }
                        OutlinedButton(onClick = {
                            activeIds.remove(item.id)
                            snapshots.remove(item.id)
                            torrentActiveIds.remove(item.id)
                            torrentSnapshots.remove(item.id)
                            onRemove(item.id)
                        }) { Text("Remove") }
                    }
                }
            }
        }
    }
}

@Composable
private fun GuideScreen() {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text("Guide", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text("How PyFlix works across Web, Windows, and Android.", color = TextDim)
        }
        item {
            NoticeCard(
                "1. Instant discovery\nMovies, Nollywood, cartoons, and TV shows load live from Cinemeta. Anime and episode lists load live from AniList with Kitsu fallback."
            )
        }
        item {
            NoticeCard(
                "2. Real downloads\nMovies resolve via Torrentio and ApiBay. Anime resolves via Nyaa with direct .torrent and magnet links, plus Senpwai extension toggles in Settings."
            )
        }
        item {
            NoticeCard(
                "3. Shared API backend\nPyFlix Android uses the exact same Next.js /api/* routes as the web app. Set your deployed URL or PC IP (e.g. http://10.0.2.2:3000 for emulator) in Settings."
            )
        }
        item {
            NoticeCard(
                "4. Persistent library\nBookmarks, queued downloads, and extension settings are saved locally on your device."
            )
        }
    }
}

@Composable
private fun SettingsScreen(
    api: PyFlixApi,
    apiBase: String,
    enabledIds: Set<String>,
    onToggleExt: (String) -> Unit,
    onOpenBrowser: (String, String) -> Unit,
    onApiBaseChange: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var input by remember(apiBase) { mutableStateOf(apiBase) }
    var exts by remember { mutableStateOf<List<ExtensionItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    val verifyStatus = remember { mutableStateMapOf<String, String>() }
    var verifyingId by remember { mutableStateOf<String?>(null) }

    fun refresh() {
        scope.launch {
            loading = true
            exts = runCatching { api.extensions() }.getOrDefault(emptyList())
            loading = false
        }
    }

    LaunchedEffect(api) { refresh() }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Text("Settings", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text("Manage extensions and preferences for PyFlix.", color = TextDim)
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                label = { Text("PyFlix API Base URL") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            Button(onClick = { onApiBaseChange(input.trim()) }) {
                Text("Save URL")
            }
            Spacer(Modifier.height(8.dp))
            OutlinedButton(onClick = { onOpenBrowser(apiBase, "PyFlix Web") }) {
                Text("Open WebView Browser")
            }
        }
        item {
            NoticeCard(
                if (MovieBoxBridge.isAvailable) {
                    "MovieBox-TUI Rust Bridge: Active (MovieBox, 4KHDHub, Dramachi, Addons ready)."
                } else {
                    "MovieBox-TUI Rust Bridge: Not bundled yet. Run the 'Build MovieBox Rust Android Bridge (.so)' GitHub workflow to package arm64-v8a & x86_64 libs."
                }
            )
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Extensions (Senpwai · QuickJS)", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("${exts.size} available · ${enabledIds.size} enabled", color = TextDim, style = MaterialTheme.typography.bodySmall)
                }
                OutlinedButton(onClick = ::refresh, enabled = !loading) {
                    Text(if (loading) "Loading..." else "Refresh")
                }
            }
        }
        items(exts, key = { it.id }) { ext ->
            val on = enabledIds.contains(ext.id)
            val statusText = verifyStatus[ext.id]
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(SurfaceDark)
                    .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
                    .padding(12.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    AsyncImage(
                        model = ext.iconUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(38.dp)
                            .clip(RoundedCornerShape(9.dp))
                            .background(SurfaceRaised)
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${ext.name} v${ext.version}", fontWeight = FontWeight.SemiBold)
                        Text("API v${ext.apiVersion} · id: ${ext.id}", color = TextDim, style = MaterialTheme.typography.bodySmall)
                    }
                    Switch(checked = on, onCheckedChange = { onToggleExt(ext.id) })
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        enabled = verifyingId != ext.id,
                        onClick = {
                            scope.launch {
                                verifyingId = ext.id
                                verifyStatus[ext.id] = "Running in QuickJS..."
                                val res = SenpwaiQuickJsRuntime.loadAndInspect(ext)
                                verifyStatus[ext.id] = res.fold(
                                    onSuccess = { info ->
                                        val hashTag = if (info.sha256Verified) "SHA-256 OK" else "Hash mismatch"
                                        "$hashTag · sources: ${info.sourceIds.ifEmpty { listOf("none") }.joinToString()}"
                                    },
                                    onFailure = { err -> "QuickJS error: ${err.message}" }
                                )
                                verifyingId = null
                            }
                        }
                    ) {
                        Text(if (verifyingId == ext.id) "Checking..." else "Verify JS")
                    }
                    if (!statusText.isNullOrBlank()) {
                        Text(statusText, color = TextDim, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun NoticeCard(text: String) {
    Text(
        text = text,
        color = TextDim,
        style = MaterialTheme.typography.bodyMedium,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(SurfaceDark)
            .border(1.dp, BorderDark, RoundedCornerShape(12.dp))
            .padding(14.dp)
    )
}
