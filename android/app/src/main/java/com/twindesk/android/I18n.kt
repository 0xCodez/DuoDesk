// DuoDesk — GPL-3.0, see LICENSE.
// The UI language: English (the strings in the code) or Hebrew (assets/i18n-he.json, English → Hebrew),
// as shared/i18n.js on the computers. Text here stands in for material3's across the package, so every
// text on screen goes through tr; notifications and toasts call tr themselves. Changing the language
// recreates the screen.
package com.twindesk.android

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import org.json.JSONObject
import java.util.Locale

object I18n {
    private val PH = Regex("""\{\w*\}""")
    private val LONG_EN = Regex("^[A-Za-z’'.,]+( [A-Za-z’'.,]+){3,}$")
    private class Pat(val re: Regex, val names: List<String>, val v: String, val longest: String, val size: Int)

    @Volatile private var ctx: Context? = null
    private var exact = emptyMap<String, String>()
    private var pats = emptyList<Pat>()
    private val cache = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** "auto" (the device's language), "en" or "he". */
    var lang = "auto"
        private set
    var he = false
        private set

    fun init(c: Context) {
        if (ctx != null) return
        synchronized(this) {
            if (ctx != null) return
            val app = c.applicationContext
            lang = app.getSharedPreferences("twindesk", Context.MODE_PRIVATE).getString("lang", "auto") ?: "auto"
            he = lang == "he" || (lang == "auto" && Locale.getDefault().language.let { it == "he" || it == "iw" })
            if (he) load(app)
            ctx = app
        }
    }

    fun set(c: Context, value: String) {
        c.applicationContext.getSharedPreferences("twindesk", Context.MODE_PRIVATE).edit().putString("lang", value).apply()
        ctx = null
        cache.clear()
        exact = emptyMap(); pats = emptyList()
        init(c)
    }

    private fun norm(s: String) = s.replace(Regex("\\s+"), " ").trim()

    private fun load(c: Context) {
        val json = JSONObject(c.assets.open("i18n-he.json").bufferedReader().use { it.readText() })
        val ex = HashMap<String, String>()
        val ps = ArrayList<Pat>()
        for (k in json.keys()) {
            val key = norm(k)
            val v = json.getString(k)
            ex[key] = v
            val names = PH.findAll(key).map { it.value }.toList()
            if (names.isEmpty()) continue
            val chunks = key.split(PH)
            val longest = chunks.map { it.trim() }.maxByOrNull { it.length } ?: ""
            if (longest.none { it.isLetter() }) continue
            // a space in the key needs a space; an empty placeholder only as a suffix on a word (file{} → files)
            val src = chunks.mapIndexed { i, c ->
                Regex.escape(c).replace(Regex(" +"), "\\\\E\\\\s+\\\\Q") + when {
                    i == chunks.size - 1 -> ""
                    c.lastOrNull()?.isLetter() == true -> "(.*?)"
                    else -> "(.+?)"
                }
            }.joinToString("")
            ps += Pat(Regex("^$src$", RegexOption.DOT_MATCHES_ALL), names, v, longest, chunks.joinToString("").length)
        }
        exact = ex; pats = ps.sortedByDescending { it.size } // the most specific template first
    }

    private fun core(s: String): String? {
        exact[s]?.let { return it }
        for (p in pats) {
            if (!s.contains(p.longest)) continue
            val m = p.re.matchEntire(s) ?: continue
            // an English value of four words or more is likely part of another sentence, not a name
            if (m.groupValues.drop(1).any { g -> LONG_EN.matches(g) && !exact.containsKey(norm(g)) }) continue
            val plain = ArrayList<String>()
            val byName = HashMap<String, String>()
            p.names.forEachIndexed { i, n ->
                val g = m.groupValues[i + 1]
                val v = if (g == "s" || g == "es") "" else exact[norm(g)] ?: g // an English plural "s" stays out of the Hebrew
                if (n == "{}") plain += v else byName[n] = v
            }
            var j = 0
            return PH.replace(p.v) { r -> if (r.value == "{}") plain.getOrElse(j++) { "" } else byName[r.value] ?: r.value }
        }
        return null
    }

    fun tr(s: String): String {
        // UI strings are short; long text is content (and keeps the regexes cheap)
        if (!he || s.length > 400 || s.none { it in 'A'..'Z' || it in 'a'..'z' }) return s
        cache[s]?.let { return it }
        val lead = s.takeWhile { it.isWhitespace() }
        val trail = s.takeLastWhile { it.isWhitespace() }
        val out = core(norm(s))
        val r = if (out == null) s else lead + out + trail
        if (cache.size > 5000) cache.clear()
        cache[s] = r
        return r
    }
}

fun tr(s: String) = I18n.tr(s)
fun tr(s: CharSequence?) = s?.let { I18n.tr(it.toString()) }

// Every Text(String) in the package comes here (the files no longer import material3.Text).
@Composable
fun Text(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    fontSize: TextUnit = TextUnit.Unspecified,
    fontStyle: FontStyle? = null,
    fontWeight: FontWeight? = null,
    fontFamily: FontFamily? = null,
    letterSpacing: TextUnit = TextUnit.Unspecified,
    textDecoration: TextDecoration? = null,
    textAlign: TextAlign? = null,
    lineHeight: TextUnit = TextUnit.Unspecified,
    overflow: TextOverflow = TextOverflow.Clip,
    softWrap: Boolean = true,
    maxLines: Int = Int.MAX_VALUE,
    minLines: Int = 1,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
    style: TextStyle = androidx.compose.material3.LocalTextStyle.current,
) = androidx.compose.material3.Text(
    text = I18n.tr(text), modifier = modifier, color = color, fontSize = fontSize, fontStyle = fontStyle,
    fontWeight = fontWeight, fontFamily = fontFamily, letterSpacing = letterSpacing, textDecoration = textDecoration,
    textAlign = textAlign, lineHeight = lineHeight, overflow = overflow, softWrap = softWrap, maxLines = maxLines,
    minLines = minLines, onTextLayout = onTextLayout, style = style,
)
