package com.pyflix.app.extensions

import android.util.Base64
import android.util.Log
import android.webkit.CookieManager
import app.cash.quickjs.QuickJs
import com.pyflix.app.data.ExtensionItem
import com.pyflix.app.ui.VerificationRequest
import com.pyflix.app.ui.VerificationResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

data class LoadedExtensionInfo(
    val id: String,
    val name: String,
    val version: String,
    val sha256: String,
    val sha256Verified: Boolean,
    val sourceIds: List<String>
)

data class JsAnimeMatch(
    val id: String,
    val title: String,
    val year: Int? = null,
    val rawJson: String
)

data class JsEpisodeItem(
    val number: Double,
    val id: String,
    val rawJson: String
)

data class JsStreamLink(
    val id: String,
    val url: String?,
    val fileName: String?,
    val resolution: Int?,
    val audio: String?,
    val sizeBytes: Long?,
    val headers: Map<String, String>,
    val rawJson: String
)

data class JsTorrentResult(
    val title: String,
    val torrentUrl: String,
    val magnet: String?,
    val sizeBytes: Long,
    val seeders: Int,
    val leechers: Int
)

/**
 * Host interface exposed to QuickJS scripts as `__pyflixHost`.
 * All methods run synchronously on the calling Dispatchers.IO coroutine thread.
 */
interface PyFlixJsHost {
    fun httpRequest(optionsJson: String): String
    fun htmlParse(html: String): Int
    fun htmlSelect(handle: Int, selector: String, fieldsJson: String, includeHtml: Boolean): String
    fun htmlSelectFirst(handle: Int, selector: String, fieldsJson: String, includeHtml: Boolean): String
    fun cryptoDigest(algorithm: String, text: String): String
    fun cryptoAesDecrypt(optionsJson: String): String
    fun base64Encode(text: String): String
    fun base64Decode(data: String): String
    fun sleepMs(ms: Int)
    fun log(level: String, message: String, metadataJson: String)
    fun onResult(json: String)
    fun onError(message: String)
}

/**
 * Embedded QuickJS runtime for validating and running Senpwai Extension API v1 JS modules
 * locally on Android — zero Node.js required.
 *
 * Implements full `ctx.http`, `ctx.html` (Jsoup), `ctx.crypto`, `ctx.media`, `ctx.sleep`,
 * `ctx.log`, and `atob`/`btoa` callbacks matching `Devil-May-Code/senpwai-extensions`.
 *
 * Does NOT bypass CAPTCHAs, Cloudflare Turnstile, or anti-bot gates. If a provider returns
 * a verification page, callers can surface a button opening the visible `BrowserScreen`.
 */
object SenpwaiQuickJsRuntime {
    private const val TAG = "SenpwaiQuickJs"
    private const val REPO_RAW = "https://raw.githubusercontent.com/Devil-May-Code/senpwai-extensions/main"

    /**
     * Global UI hook registered by `MainActivity` to pop up the visible
     * `BrowserVerificationModal` sheet when an extension requires user verification
     * or `browserMode: 'submitForm'`.
     */
    @Volatile
    var onVerificationRequest: ((VerificationRequest, (VerificationResult) -> Unit) -> Unit)? = null

    private fun awaitVerification(req: VerificationRequest): VerificationResult {
        val handler = onVerificationRequest
            ?: return VerificationResult(cancelled = true, finalUrl = req.url)
        val latch = CountDownLatch(1)
        val ref = AtomicReference(VerificationResult(cancelled = true, finalUrl = req.url))
        handler(req) { res ->
            ref.set(res)
            latch.countDown()
        }
        latch.await(180, TimeUnit.SECONDS)
        return ref.get()
    }

    private fun looksLikeChallenge(status: Int, body: String): Boolean {
        if (status == 403 || status == 503) return true
        val lower = body.lowercase()
        return lower.contains("cf-turnstile") ||
            lower.contains("just a moment...") ||
            lower.contains("challenge-platform") ||
            lower.contains("verify you are human")
    }

    private val scriptCache = ConcurrentHashMap<String, Pair<String, LoadedExtensionInfo>>()

    private fun fetchText(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 12000
            setRequestProperty("User-Agent", "PyFlix-Android/2.0")
        }
        return try {
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun sha256Hex(text: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun encodeQuery(url: String, query: JSONObject?): String {
        if (query == null || query.length() == 0) return url
        val pairs = buildList {
            val keys = query.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = query.opt(k)?.toString() ?: continue
                add("${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}")
            }
        }
        if (pairs.isEmpty()) return url
        val sep = if (url.contains("?")) "&" else "?"
        return "$url$sep${pairs.joinToString("&")}"
    }

    private fun extractFieldSpec(el: Element, spec: String): String? {
        val atIdx = spec.lastIndexOf('@')
        if (atIdx == -1) {
            return el.selectFirst(spec)?.text()?.trim()?.takeIf { it.isNotEmpty() }
        }
        val sel = spec.substring(0, atIdx).trim()
        val attr = spec.substring(atIdx + 1).trim()
        val target = if (sel.isEmpty()) el else el.selectFirst(sel) ?: return null
        return when (attr) {
            "text" -> target.text().trim()
            "html" -> target.outerHtml()
            else -> target.attr(attr).takeIf { target.hasAttr(attr) }
        }
    }

    private fun buildPrelude(): String = """
        var __pyflixSources = {};
        var __pyflixRegisteredSources = [];
        function registerExtension(def) {
          if (def && def.sources) {
            __pyflixSources = def.sources;
            __pyflixRegisteredSources = Object.keys(def.sources);
          }
        }
        function atob(s) { return __pyflixHost.base64Decode(String(s || "")); }
        function btoa(s) { return __pyflixHost.base64Encode(String(s || "")); }

        function SourceError(message, metadata) {
          this.name = "SourceError";
          this.message = message || "Source error";
          this.metadata = metadata || {};
          this.stack = (new Error(this.message)).stack;
        }
        SourceError.prototype = Object.create(Error.prototype);
        SourceError.prototype.constructor = SourceError;

        function UserError(title, description) {
          this.name = "UserError";
          this.title = title || "Error";
          this.description = description || "";
          this.message = this.description ? (this.title + ": " + this.description) : this.title;
          this.stack = (new Error(this.message)).stack;
        }
        UserError.prototype = Object.create(Error.prototype);
        UserError.prototype.constructor = UserError;

        function __pyflixMakeNode(data) {
          var handle = data.__handle;
          return {
            text: data.text || "",
            attrs: data.attrs || {},
            html: data.html,
            fields: data.fields || {},
            attr: function(name) {
              return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
            },
            select: function(selector, opts) {
              var o = opts || {};
              var raw = __pyflixHost.htmlSelect(
                handle,
                String(selector),
                JSON.stringify(o.fields || {}),
                Boolean(o.html)
              );
              var arr = JSON.parse(raw);
              return Promise.resolve(arr.map(__pyflixMakeNode));
            },
            selectFirst: function(selector, opts) {
              var o = opts || {};
              var raw = __pyflixHost.htmlSelectFirst(
                handle,
                String(selector),
                JSON.stringify(o.fields || {}),
                Boolean(o.html)
              );
              if (!raw || raw === "null") return Promise.resolve(null);
              return Promise.resolve(__pyflixMakeNode(JSON.parse(raw)));
            }
          };
        }

        function __pyflixParseFileName(name) {
          var s = String(name || "");
          var resMatch = /\b(4320|2160|1440|1080|720|480|360|240|144)p\b/i.exec(s);
          var epMatch = /(?:^|[\s._\-\[\(])(?:ep?|episode)?\s*(\d{1,4})(?:v\d)?(?:[\s._\-\]\)]|$)/i.exec(s);
          var sMatch = /\bS(\d{1,2})\s*E(\d{1,4})\b/i.exec(s);
          var audio = /\b(dub|eng(?:lish)?)\b/i.test(s) ? "en" : (/\b(sub|ja|jpn)\b/i.test(s) ? "ja" : null);
          return {
            title: s.replace(/\[.*?\]|\(.*?\)/g, " ").trim() || null,
            season: sMatch ? Number(sMatch[1]) : null,
            episode: sMatch ? Number(sMatch[2]) : (epMatch ? Number(epMatch[1]) : null),
            resolution: resMatch ? Number(resMatch[1]) : null,
            audio: audio
          };
        }

        function __pyflixCreateCtx(settings) {
          function doRequest(opts) {
            var raw = __pyflixHost.httpRequest(JSON.stringify(opts));
            var res = JSON.parse(raw);
            if (res.__error) {
              var err = new Error(res.__error);
              err.name = "HostError";
              return Promise.reject(err);
            }
            if (!res.ok && !opts.allowErrorStatus) {
              var httpErr = new Error("HTTP " + res.status + " for " + (res.url || opts.url));
              httpErr.name = "HostError";
              return Promise.reject(httpErr);
            }
            if (opts.responseType === "json" && typeof res.body === "string") {
              try { res.body = JSON.parse(res.body); } catch (e) {}
            }
            return Promise.resolve(res);
          }

          return {
            settings: settings || { category: "english", trustedOnly: false, extraTerms: "" },
            cancelled: false,
            http: {
              request: function(opts) { return doRequest(opts); },
              get: function(url, opts) { return doRequest(Object.assign({}, opts || {}, { url: url, method: "GET" })); },
              post: function(url, opts) { return doRequest(Object.assign({}, opts || {}, { url: url, method: "POST" })); }
            },
            html: {
              parse: function(text) {
                var h = __pyflixHost.htmlParse(String(text || ""));
                return Promise.resolve(__pyflixMakeNode({ __handle: h, text: "", attrs: {}, fields: {} }));
              }
            },
            crypto: {
              digest: function(alg, text) {
                return Promise.resolve(__pyflixHost.cryptoDigest(String(alg), String(text || "")));
              },
              aesDecrypt: function(opts) {
                return Promise.resolve(__pyflixHost.cryptoAesDecrypt(JSON.stringify(opts || {})));
              }
            },
            media: {
              parseFileNames: function(names) {
                return Promise.resolve((names || []).map(__pyflixParseFileName));
              }
            },
            sleep: function(ms) {
              __pyflixHost.sleepMs(Number(ms) || 0);
              return Promise.resolve();
            },
            log: {
              fine: function(msg, meta) { __pyflixHost.log("fine", String(msg), JSON.stringify(meta || {})); },
              info: function(msg, meta) { __pyflixHost.log("info", String(msg), JSON.stringify(meta || {})); },
              warning: function(msg, meta) { __pyflixHost.log("warning", String(msg), JSON.stringify(meta || {})); }
            }
          };
        }
    """.trimIndent()

    private class HostImpl(
        private val resultHolder: (String) -> Unit,
        private val errorHolder: (String) -> Unit
    ) : PyFlixJsHost {
        private val nodes = HashMap<Int, Element>()
        private var nextHandle = 1

        private fun storeNode(el: Element): Int {
            val h = nextHandle++
            nodes[h] = el
            return h
        }

        private fun serializeNode(el: Element, fieldsObj: JSONObject?, includeHtml: Boolean): JSONObject {
            val handle = storeNode(el)
            val attrs = JSONObject()
            for (attr in el.attributes()) {
                attrs.put(attr.key, attr.value)
            }
            val fields = JSONObject()
            if (fieldsObj != null) {
                val keys = fieldsObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val spec = fieldsObj.optString(k)
                    val v = extractFieldSpec(el, spec)
                    fields.put(k, v ?: JSONObject.NULL)
                }
            }
            return JSONObject().apply {
                put("__handle", handle)
                put("text", el.text().trim())
                put("attrs", attrs)
                put("fields", fields)
                if (includeHtml) put("html", el.outerHtml())
            }
        }

        override fun httpRequest(optionsJson: String): String {
            return runCatching {
                val opts = JSONObject(optionsJson)
                val baseUrl = opts.getString("url")
                val method = opts.optString("method", "GET").uppercase()
                val finalUrl = encodeQuery(baseUrl, opts.optJSONObject("query"))
                val useCookies = !opts.has("cookies") || opts.optBoolean("cookies", true)
                val browserMode = opts.optString("browserMode", "")
                val captureNavigation = opts.optString("captureNavigation", "").ifBlank { null }

                // Senpwai `browserMode: 'submitForm'` runs inside the visible WebView so
                // session cookies and user-completed verification stay intact.
                if (browserMode == "submitForm" && captureNavigation != null) {
                    val formMap = buildMap<String, String> {
                        opts.optJSONObject("form")?.let { f ->
                            val fk = f.keys()
                            while (fk.hasNext()) {
                                val k = fk.next()
                                put(k, f.optString(k))
                            }
                        }
                    }
                    val ver = awaitVerification(
                        VerificationRequest(
                            url = finalUrl,
                            title = "Browser Verification",
                            captureNavigationRegex = captureNavigation,
                            postForm = formMap
                        )
                    )
                    if (ver.cancelled || ver.capturedLocation.isNullOrBlank()) {
                        return JSONObject().put("__error", "Browser verification cancelled").toString()
                    }
                    return JSONObject().apply {
                        put("status", 302)
                        put("ok", false)
                        put("url", ver.finalUrl)
                        put("headers", JSONObject().put("location", ver.capturedLocation))
                        put("body", "")
                    }.toString()
                }

                val conn = (URL(finalUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 12000
                    readTimeout = 18000
                    instanceFollowRedirects = true
                    setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
                    )
                }
                if (useCookies) {
                    runCatching { CookieManager.getInstance().getCookie(finalUrl) }
                        .getOrNull()
                        ?.takeIf { it.isNotBlank() }
                        ?.let { conn.setRequestProperty("Cookie", it) }
                }
                opts.optJSONObject("headers")?.let { hdrs ->
                    val keys = hdrs.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        conn.setRequestProperty(k, hdrs.optString(k))
                    }
                }
                val bodyStr: String? = when {
                    opts.has("json") && !opts.isNull("json") -> {
                        if (conn.getRequestProperty("Content-Type") == null) {
                            conn.setRequestProperty("Content-Type", "application/json")
                        }
                        opts.get("json").toString()
                    }
                    opts.has("form") && !opts.isNull("form") -> {
                        if (conn.getRequestProperty("Content-Type") == null) {
                            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                        }
                        val f = opts.getJSONObject("form")
                        val fk = f.keys()
                        buildList {
                            while (fk.hasNext()) {
                                val k = fk.next()
                                add("${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(f.optString(k), "UTF-8")}")
                            }
                        }.joinToString("&")
                    }
                    opts.has("body") && !opts.isNull("body") -> opts.optString("body")
                    else -> null
                }
                if (bodyStr != null && method != "GET" && method != "HEAD") {
                    conn.doOutput = true
                    conn.outputStream.use { it.write(bodyStr.toByteArray(Charsets.UTF_8)) }
                }

                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
                val resHeaders = JSONObject()
                for ((k, v) in conn.headerFields) {
                    if (k != null && v != null) {
                        if (useCookies && k.equals("Set-Cookie", ignoreCase = true)) {
                            v.forEach { cookie ->
                                runCatching { CookieManager.getInstance().setCookie(finalUrl, cookie) }
                            }
                        }
                        resHeaders.put(k.lowercase(), v.joinToString(", "))
                    }
                }
                val urlAfter = conn.url?.toString() ?: finalUrl
                conn.disconnect()

                // If the host shows a human-verification challenge, open the visible WebView
                // modal (Senpwai pattern) so the user completes the check themselves.
                if (method == "GET" && looksLikeChallenge(status, text) && onVerificationRequest != null) {
                    val ver = awaitVerification(
                        VerificationRequest(
                            url = urlAfter,
                            title = "Browser Verification"
                        )
                    )
                    if (!ver.cancelled && ver.html.isNotBlank()) {
                        return JSONObject().apply {
                            put("status", 200)
                            put("ok", true)
                            put("url", ver.finalUrl)
                            put("headers", resHeaders)
                            put("body", ver.html)
                        }.toString()
                    }
                }

                JSONObject().apply {
                    put("status", status)
                    put("ok", status in 200..299)
                    put("url", urlAfter)
                    put("headers", resHeaders)
                    put("body", text)
                }.toString()
            }.getOrElse { err ->
                JSONObject().put("__error", err.message ?: err.javaClass.simpleName).toString()
            }
        }

        override fun htmlParse(html: String): Int {
            val doc = Jsoup.parse(html)
            return storeNode(doc)
        }

        override fun htmlSelect(handle: Int, selector: String, fieldsJson: String, includeHtml: Boolean): String {
            val root = nodes[handle] ?: return "[]"
            val fieldsObj = runCatching { JSONObject(fieldsJson) }.getOrNull()
            val arr = JSONArray()
            for (el in root.select(selector)) {
                arr.put(serializeNode(el, fieldsObj, includeHtml))
            }
            return arr.toString()
        }

        override fun htmlSelectFirst(handle: Int, selector: String, fieldsJson: String, includeHtml: Boolean): String {
            val root = nodes[handle] ?: return "null"
            val fieldsObj = runCatching { JSONObject(fieldsJson) }.getOrNull()
            val el = root.selectFirst(selector) ?: return "null"
            return serializeNode(el, fieldsObj, includeHtml).toString()
        }

        override fun cryptoDigest(algorithm: String, text: String): String {
            val jcaAlg = when (algorithm.lowercase()) {
                "md5" -> "MD5"
                "sha1" -> "SHA-1"
                "sha256" -> "SHA-256"
                "sha512" -> "SHA-512"
                else -> "SHA-256"
            }
            val bytes = MessageDigest.getInstance(jcaAlg).digest(text.toByteArray(Charsets.UTF_8))
            return bytes.joinToString("") { "%02x".format(it) }
        }

        override fun cryptoAesDecrypt(optionsJson: String): String {
            val opts = JSONObject(optionsJson)
            val mode = opts.optString("mode", "cbc").lowercase()
            val key = Base64.decode(opts.getString("key"), Base64.DEFAULT)
            val iv = Base64.decode(opts.getString("iv"), Base64.DEFAULT)
            val data = Base64.decode(opts.getString("data"), Base64.DEFAULT)
            val keySpec = SecretKeySpec(key, "AES")
            val cipher = when (mode) {
                "gcm" -> Cipher.getInstance("AES/GCM/NoPadding").apply {
                    init(Cipher.DECRYPT_MODE, keySpec, GCMParameterSpec(128, iv))
                }
                "ctr" -> Cipher.getInstance("AES/CTR/NoPadding").apply {
                    init(Cipher.DECRYPT_MODE, keySpec, IvParameterSpec(iv))
                }
                else -> Cipher.getInstance("AES/CBC/PKCS5Padding").apply {
                    init(Cipher.DECRYPT_MODE, keySpec, IvParameterSpec(iv))
                }
            }
            return String(cipher.doFinal(data), Charsets.UTF_8)
        }

        override fun base64Encode(text: String): String =
            Base64.encodeToString(text.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)

        override fun base64Decode(data: String): String =
            String(Base64.decode(data, Base64.DEFAULT), Charsets.UTF_8)

        override fun sleepMs(ms: Int) {
            if (ms > 0) runCatching { Thread.sleep(ms.coerceAtMost(5000).toLong()) }
        }

        override fun log(level: String, message: String, metadataJson: String) {
            when (level) {
                "warning" -> Log.w(TAG, "$message $metadataJson")
                "info" -> Log.i(TAG, "$message $metadataJson")
                else -> Log.d(TAG, "$message $metadataJson")
            }
        }

        override fun onResult(json: String) = resultHolder(json)
        override fun onError(message: String) = errorHolder(message)
    }

    private fun fetchAndCacheScript(ext: ExtensionItem): Pair<String, LoadedExtensionInfo> {
        scriptCache[ext.id]?.let { return it }

        val indexJson = JSONObject(fetchText("$REPO_RAW/index.json"))
        val arr = indexJson.optJSONArray("extensions") ?: JSONArray()
        var expectedHash: String? = null
        var path = ext.id
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            if (obj.optString("id") == ext.id) {
                path = obj.optString("path", ext.id)
                expectedHash = obj.optJSONObject("files")?.optString("index.js")?.ifBlank { null }
                break
            }
        }

        val script = fetchText("$REPO_RAW/$path/index.js")
        val actualHash = sha256Hex(script)
        val verified = expectedHash != null && expectedHash.equals(actualHash, ignoreCase = true)

        val sourceIds = QuickJs.create().use { qjs ->
            val host = HostImpl({}, {})
            qjs.set("__pyflixHost", PyFlixJsHost::class.java, host)
            qjs.evaluate(buildPrelude())
            qjs.evaluate(script)
            val raw = qjs.evaluate("JSON.stringify(__pyflixRegisteredSources)") as? String ?: "[]"
            val jsonArr = JSONArray(raw)
            buildList {
                for (i in 0 until jsonArr.length()) add(jsonArr.optString(i))
            }
        }

        val info = LoadedExtensionInfo(
            id = ext.id,
            name = ext.name,
            version = ext.version,
            sha256 = actualHash,
            sha256Verified = verified,
            sourceIds = sourceIds
        )
        val pair = script to info
        scriptCache[ext.id] = pair
        return pair
    }

    private fun evalSourceCall(ext: ExtensionItem, callBodyJs: String): String {
        val (script, info) = fetchAndCacheScript(ext)
        val sourceId = info.sourceIds.firstOrNull() ?: error("No sources registered in ${ext.id}")
        var resolved: String? = null
        var errorMsg: String? = null

        QuickJs.create().use { qjs ->
            val host = HostImpl(
                resultHolder = { resolved = it },
                errorHolder = { errorMsg = it }
            )
            qjs.set("__pyflixHost", PyFlixJsHost::class.java, host)
            qjs.evaluate(buildPrelude())
            qjs.evaluate(script)
            val wrapped = """
                (function() {
                  var __src = __pyflixSources[${JSONObject.quote(sourceId)}];
                  var __ctx = __pyflixCreateCtx();
                  Promise.resolve().then(function() {
                    $callBodyJs
                  }).then(
                    function(val) { __pyflixHost.onResult(JSON.stringify(val === undefined ? null : val)); },
                    function(err) { __pyflixHost.onError((err && (err.message || String(err))) || "Unknown JS error"); }
                  );
                })();
            """.trimIndent()
            qjs.evaluate(wrapped)
        }

        errorMsg?.let { error(it) }
        return resolved ?: "null"
    }

    suspend fun loadAndInspect(ext: ExtensionItem): Result<LoadedExtensionInfo> = withContext(Dispatchers.IO) {
        runCatching {
            scriptCache.remove(ext.id)
            fetchAndCacheScript(ext).second
        }
    }

    suspend fun search(ext: ExtensionItem, query: String): Result<List<JsAnimeMatch>> = withContext(Dispatchers.IO) {
        runCatching {
            val raw = evalSourceCall(
                ext,
                "if (!__src.search) throw new SourceError('Source does not support search'); return __src.search(${JSONObject.quote(query)}, __ctx);"
            )
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(
                        JsAnimeMatch(
                            id = obj.optString("id"),
                            title = obj.optString("title"),
                            year = if (obj.has("year") && !obj.isNull("year")) obj.optInt("year") else null,
                            rawJson = obj.toString()
                        )
                    )
                }
            }
        }
    }

    suspend fun episodes(ext: ExtensionItem, animeRawJson: String, fromEp: Int = 1, toEp: Int = 2000): Result<List<JsEpisodeItem>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val raw = evalSourceCall(
                    ext,
                    "if (!__src.episodes) throw new SourceError('Source does not support episodes'); return __src.episodes($animeRawJson, { from: $fromEp, to: $toEp }, __ctx);"
                )
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        add(
                            JsEpisodeItem(
                                number = obj.optDouble("number", (i + 1).toDouble()),
                                id = obj.optString("id"),
                                rawJson = obj.toString()
                            )
                        )
                    }
                }
            }
        }

    suspend fun links(ext: ExtensionItem, animeRawJson: String, episodeRawJson: String): Result<List<JsStreamLink>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val raw = evalSourceCall(
                    ext,
                    """
                    if (!__src.links) throw new SourceError('Source does not support links');
                    return Promise.resolve(__src.links($animeRawJson, $episodeRawJson, __ctx)).then(function(list) {
                      if (!__src.resolveLink || !Array.isArray(list)) return list;
                      return Promise.all(list.map(function(link) {
                        if (link.url) return link;
                        return Promise.resolve(__src.resolveLink(link, __ctx)).then(function(res) {
                          return Object.assign({}, link, { url: res.url, headers: Object.assign({}, link.headers || {}, res.headers || {}) });
                        });
                      }));
                    });
                    """.trimIndent()
                )
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        val hdrs = buildMap {
                            obj.optJSONObject("headers")?.let { h ->
                                val keys = h.keys()
                                while (keys.hasNext()) {
                                    val k = keys.next()
                                    put(k, h.optString(k))
                                }
                            }
                        }
                        add(
                            JsStreamLink(
                                id = obj.optString("id"),
                                url = obj.optString("url").ifBlank { null },
                                fileName = obj.optString("fileName").ifBlank { null },
                                resolution = if (obj.has("resolution") && !obj.isNull("resolution")) obj.optInt("resolution") else null,
                                audio = obj.optString("audio").ifBlank { null },
                                sizeBytes = if (obj.has("sizeBytes") && !obj.isNull("sizeBytes")) obj.optLong("sizeBytes") else null,
                                headers = hdrs,
                                rawJson = obj.toString()
                            )
                        )
                    }
                }
            }
        }

    suspend fun searchTorrents(ext: ExtensionItem, query: String): Result<List<JsTorrentResult>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val raw = evalSourceCall(
                    ext,
                    "if (!__src.searchTorrents) throw new SourceError('Source does not support searchTorrents'); return __src.searchTorrents(${JSONObject.quote(query)}, __ctx);"
                )
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        add(
                            JsTorrentResult(
                                title = obj.optString("title"),
                                torrentUrl = obj.optString("torrentUrl"),
                                magnet = obj.optString("magnet").ifBlank { null },
                                sizeBytes = obj.optLong("sizeBytes", 0L),
                                seeders = obj.optInt("seeders", 0),
                                leechers = obj.optInt("leechers", 0)
                            )
                        )
                    }
                }
            }
        }
}
