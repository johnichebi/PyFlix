package com.pyflix.app.extensions

import app.cash.quickjs.QuickJs
import com.pyflix.app.data.ExtensionItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class LoadedExtensionInfo(
    val id: String,
    val name: String,
    val version: String,
    val sha256: String,
    val sha256Verified: Boolean,
    val sourceIds: List<String>
)

/**
 * Embedded QuickJS runtime for validating and running Senpwai Extension API v1 JS modules
 * locally on Android — zero Node.js required.
 *
 * Matches the SHA-256 verification and `registerExtension` contract from SenZmaKi/Senpwai.
 */
object SenpwaiQuickJsRuntime {
    private const val REPO_RAW = "https://raw.githubusercontent.com/Devil-May-Code/senpwai-extensions/main"

    private fun fetchText(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 12000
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

    suspend fun loadAndInspect(ext: ExtensionItem): Result<LoadedExtensionInfo> = withContext(Dispatchers.IO) {
        runCatching {
            // 1. Fetch index.json to read expected SHA-256 checksum for this extension's index.js.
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

            // 2. Fetch extension script & verify SHA-256 integrity.
            val script = fetchText("$REPO_RAW/$path/index.js")
            val actualHash = sha256Hex(script)
            val verified = expectedHash != null && expectedHash.equals(actualHash, ignoreCase = true)

            // 3. Evaluate inside a sandboxed QuickJS instance with a minimal Senpwai prelude.
            val prelude = """
                var __pyflixRegisteredSources = [];
                function registerExtension(def) {
                  if (def && def.sources) {
                    __pyflixRegisteredSources = Object.keys(def.sources);
                  }
                }
                function atob(s) { return s; }
                function btoa(s) { return s; }
                var SourceError = Error;
                var UserError = Error;
            """.trimIndent()

            val sourceIds = QuickJs.create().use { qjs ->
                qjs.evaluate(prelude)
                qjs.evaluate(script)
                val raw = qjs.evaluate("JSON.stringify(__pyflixRegisteredSources)") as? String ?: "[]"
                val jsonArr = JSONArray(raw)
                buildList {
                    for (i in 0 until jsonArr.length()) add(jsonArr.optString(i))
                }
            }

            LoadedExtensionInfo(
                id = ext.id,
                name = ext.name,
                version = ext.version,
                sha256 = actualHash,
                sha256Verified = verified,
                sourceIds = sourceIds
            )
        }
    }
}
