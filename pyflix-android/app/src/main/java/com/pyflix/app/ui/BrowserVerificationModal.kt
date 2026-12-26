package com.pyflix.app.ui

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView

data class VerificationRequest(
    val url: String,
    val host: String = runCatching { Uri.parse(url).host.orEmpty() }.getOrDefault(url),
    val title: String = "Browser Verification",
    val queueCount: Int = 1,
    val captureNavigationRegex: String? = null,
    val postForm: Map<String, String>? = null
)

data class VerificationResult(
    val cancelled: Boolean,
    val finalUrl: String,
    val html: String = "",
    val capturedLocation: String? = null
)

private val SheetBg = Color(0xFF0D0D0D)
private val SheetBorder = Color(0xFF282828)
private val AccentBlue = Color(0xFF3B82F6)
private val ErrorRed = Color(0xFFEF4444)
private val TextMain = Color(0xFFF2F2F2)
private val TextSub = Color(0xFF9CA3AF)

private fun looksLikeChallengePage(title: String?, html: String): Boolean {
    val t = title.orEmpty().lowercase()
    val h = html.lowercase()
    return t.contains("just a moment") ||
        t.contains("attention required") ||
        t.contains("checking your browser") ||
        h.contains("cf-turnstile") ||
        h.contains("challenge-platform") ||
        h.contains("verify you are human")
}

/**
 * Visible user-facing browser verification sheet modeled directly after
 * SenZmaKi/Senpwai's `BrowserVerificationShell` + `BrowserVerificationHeader`.
 *
 * Performs NO automated CAPTCHA or anti-bot bypassing — the user interacts
 * directly with the visible WebView and completes any check themselves.
 * Once verified, cookies persist in Android's shared `CookieManager` and
 * the sheet closes automatically to resume the QuickJS extension request.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun BrowserVerificationModal(
    request: VerificationRequest,
    onComplete: (VerificationResult) -> Unit
) {
    var progress by remember(request.url) { mutableIntStateOf(0) }
    var currentUrl by remember(request.url) { mutableStateOf(request.url) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var finished by remember(request.url) { mutableStateOf(false) }

    val captureRegex = remember(request.captureNavigationRegex) {
        request.captureNavigationRegex?.let { runCatching { Regex(it) }.getOrNull() }
    }

    fun finishOnce(result: VerificationResult) {
        if (finished) return
        finished = true
        runCatching { CookieManager.getInstance().flush() }
        onComplete(result)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.72f))
            .padding(top = 24.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
                .background(SheetBg)
                .border(1.dp, SheetBorder, RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
        ) {
            // Grab handle (matching Senpwai mobile sheet)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp, bottom = 4.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .width(38.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(TextMain.copy(alpha = 0.24f))
                )
            }

            // Header bar (Security badge, title, queue badge, host pill, reload, cancel)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(AccentBlue.copy(alpha = 0.14f))
                        .border(1.dp, AccentBlue.copy(alpha = 0.30f), RoundedCornerShape(10.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.VerifiedUser,
                        contentDescription = null,
                        tint = AccentBlue,
                        modifier = Modifier.size(20.dp)
                    )
                }

                Spacer(Modifier.width(12.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = request.title,
                            color = TextMain,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (request.queueCount > 1) {
                            Spacer(Modifier.width(8.dp))
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(AccentBlue.copy(alpha = 0.16f))
                                    .padding(horizontal = 7.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = "${request.queueCount} sites",
                                    color = AccentBlue,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Lock,
                            contentDescription = null,
                            tint = AccentBlue.copy(alpha = 0.85f),
                            modifier = Modifier.size(12.dp)
                        )
                        Text(
                            text = request.host.ifBlank { currentUrl },
                            color = TextSub,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                IconButton(onClick = { webViewRef?.reload() }) {
                    Icon(Icons.Rounded.Refresh, contentDescription = "Reload", tint = TextMain.copy(alpha = 0.85f))
                }
                IconButton(
                    onClick = {
                        finishOnce(VerificationResult(cancelled = true, finalUrl = currentUrl))
                    },
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(ErrorRed.copy(alpha = 0.12f))
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "Cancel", tint = ErrorRed, modifier = Modifier.size(18.dp))
                }
            }

            // Reassurance banner (matching Senpwai)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(AccentBlue.copy(alpha = 0.08f))
                    .padding(horizontal = 14.dp, vertical = 7.dp)
            ) {
                Text(
                    text = if (request.queueCount > 1) {
                        "Complete this challenge first. ${request.queueCount - 1} more site(s) are waiting next."
                    } else {
                        "Complete the challenge below. This window closes automatically when verified."
                    },
                    color = TextMain.copy(alpha = 0.82f),
                    fontSize = 11.5.sp,
                    modifier = Modifier.weight(1f)
                )
                TextButton(
                    onClick = {
                        val wv = webViewRef
                        if (wv == null) {
                            finishOnce(VerificationResult(cancelled = false, finalUrl = currentUrl))
                        } else {
                            wv.evaluateJavascript("document.documentElement.outerHTML") { raw ->
                                val decoded = decodeJsString(raw)
                                finishOnce(
                                    VerificationResult(
                                        cancelled = false,
                                        finalUrl = wv.url ?: currentUrl,
                                        html = decoded
                                    )
                                )
                            }
                        }
                    },
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                ) {
                    Text("Done", color = AccentBlue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }

            if (progress in 1..99) {
                LinearProgressIndicator(
                    progress = { progress / 100f },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp),
                    color = AccentBlue,
                    trackColor = SheetBorder
                )
            } else {
                HorizontalDivider(color = SheetBorder)
            }

            // Interactive WebView sharing CookieManager with QuickJS
            AndroidView(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                factory = { ctx ->
                    WebView(ctx).apply {
                        webViewRef = this
                        val cm = CookieManager.getInstance()
                        cm.setAcceptCookie(true)
                        cm.setAcceptThirdPartyCookies(this, true)

                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.loadsImagesAutomatically = true
                        settings.useWideViewPort = true
                        settings.loadWithOverviewMode = true

                        webChromeClient = object : WebChromeClient() {
                            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                progress = newProgress
                            }
                        }

                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                req: WebResourceRequest?
                            ): Boolean {
                                val nextUrl = req?.url?.toString() ?: return false
                                currentUrl = nextUrl
                                if (captureRegex != null && captureRegex.containsMatchIn(nextUrl)) {
                                    finishOnce(
                                        VerificationResult(
                                            cancelled = false,
                                            finalUrl = nextUrl,
                                            capturedLocation = nextUrl
                                        )
                                    )
                                    return true
                                }
                                return false
                            }

                            override fun onPageFinished(view: WebView?, url: String?) {
                                val finalUrl = url ?: currentUrl
                                currentUrl = finalUrl
                                if (captureRegex != null && captureRegex.containsMatchIn(finalUrl)) {
                                    finishOnce(
                                        VerificationResult(
                                            cancelled = false,
                                            finalUrl = finalUrl,
                                            capturedLocation = finalUrl
                                        )
                                    )
                                    return
                                }
                                // Only auto-close for non-form verification once the page is no longer a challenge.
                                if (captureRegex == null && view != null) {
                                    view.evaluateJavascript("document.documentElement.outerHTML") { raw ->
                                        val html = decodeJsString(raw)
                                        if (html.isNotBlank() && !looksLikeChallengePage(view.title, html)) {
                                            finishOnce(
                                                VerificationResult(
                                                    cancelled = false,
                                                    finalUrl = finalUrl,
                                                    html = html
                                                )
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        val form = request.postForm
                        if (!form.isNullOrEmpty()) {
                            val encoded = form.entries.joinToString("&") { (k, v) ->
                                "${Uri.encode(k)}=${Uri.encode(v)}"
                            }
                            postUrl(request.url, encoded.toByteArray(Charsets.UTF_8))
                        } else {
                            loadUrl(request.url)
                        }
                    }
                }
            )
        }
    }
}

private fun decodeJsString(raw: String?): String {
    if (raw.isNullOrBlank() || raw == "null") return ""
    return runCatching { org.json.JSONArray("[$raw]").getString(0) }.getOrDefault("")
}
