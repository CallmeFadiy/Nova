package app.nova.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Artwork for the system media player (notification shade / lock screen).
 *
 * MIUI builds the media card background from the artwork bitmap and always
 * paints its fixed grey text/controls on top. A bright cover therefore gives
 * an unreadable pale card. The media session receives an opaque near-black
 * wide canvas instead (the same aspect ratio as the system media card) with
 * only a small cover thumbnail in the top-right corner.
 */
object MediaArtwork {
    // Wide card aspect ratio: MIUI/Android crop square art to fill the media
    // card, so a matching canvas keeps the thumbnail fully visible.
    private const val WIDTH = 1024
    private const val HEIGHT = 576
    private const val FALLBACK_SIZE = 64
    private const val THUMB_SIZE = 120f
    private const val THUMB_RADIUS = 20f
    private const val PLATE_SIZE = 180f
    private const val PLATE_MARGIN = 26f
    private const val PLATE_TOP = 108f
    private const val PLATE_RADIUS = 32f
    private const val ART_VERSION = "v5"

    private val background = Color.parseColor("#050507")
    // Slightly cool light swatch (HSL L~0.88, S~0.5): accepted as a light
    // vibrant palette colour so MIUI picks it over the cover thumbnail and
    // paints primary text/icons in a near-white tone with >= 8:1 contrast.
    private val plateFill = Color.parseColor("#D2D8F0")
    private val thumbFill = Color.parseColor("#E4E8F2")
    private val thumbInk = Color.parseColor("#1B1B1F")

    private val fallbackLock = Any()
    private var fallbackBytes: ByteArray? = null

    /** Tiny solid near-black bitmap used for every non-current queue item. */
    fun fallback(context: Context): ByteArray {
        fallbackBytes?.let { return it }
        synchronized(fallbackLock) {
            fallbackBytes?.let { return it }
            val bitmap = Bitmap.createBitmap(
                FALLBACK_SIZE,
                FALLBACK_SIZE,
                Bitmap.Config.ARGB_8888,
            )
            bitmap.eraseColor(background)
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            bitmap.recycle()
            val bytes = out.toByteArray()
            fallbackBytes = bytes
            return bytes
        }
    }

    /** Opaque near-black media artwork with a small cover thumbnail top-right. */
    fun forTrack(
        context: Context,
        trackId: Long,
        coverPath: String?,
    ): ByteArray {
        val coverFile = coverPath
            ?.takeIf { it.isNotBlank() }
            ?.let { File(it) }
            ?.takeIf { it.isFile }
        val cacheDir = File(context.cacheDir, "nova-media-art").apply { mkdirs() }
        val cacheKey = buildString {
            append(ART_VERSION)
            append('-')
            append(trackId)
            append('-')
            if (coverFile != null) {
                append(coverFile.absolutePath.hashCode())
                append('-')
                append(coverFile.length())
                append('-')
                append(coverFile.lastModified())
            } else {
                append("no-cover")
            }
        }
        val cacheFile = File(cacheDir, "art-$cacheKey.jpg")
        if (cacheFile.isFile && cacheFile.length() > 0) {
            return runCatching { cacheFile.readBytes() }.getOrNull()
                ?: buildBytes(coverFile)
        }
        val bytes = buildBytes(coverFile)
        runCatching { cacheFile.writeBytes(bytes) }
        prune(cacheDir, cacheFile)
        return bytes
    }

    private fun buildBytes(coverFile: File?): ByteArray {
        val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(background)

        // Light backing plate around the thumbnail. It is part of the
        // artwork palette on purpose: MIUI derives the media text colour from
        // the right side of the artwork, and this light swatch forces bright
        // (near-white) text and controls on the near-black card.
        // Keep the tile inside the vertical band that centre-crop leaves
        // visible on both the taller shade card and the short lock-screen card.
        val plateLeft = WIDTH - PLATE_MARGIN - PLATE_SIZE
        val plateRect = RectF(
            plateLeft,
            PLATE_TOP,
            plateLeft + PLATE_SIZE,
            PLATE_TOP + PLATE_SIZE,
        )
        val plate = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = plateFill }
        canvas.drawRoundRect(plateRect, PLATE_RADIUS, PLATE_RADIUS, plate)

        val thumbInset = (PLATE_SIZE - THUMB_SIZE) / 2f
        val left = plateLeft + thumbInset
        val top = PLATE_TOP + thumbInset
        val rect = RectF(left, top, left + THUMB_SIZE, top + THUMB_SIZE)
        val cover = coverFile?.let { decodeCover(it) }
        if (cover != null) {
            val clip = Path().apply {
                addRoundRect(rect, THUMB_RADIUS, THUMB_RADIUS, Path.Direction.CW)
            }
            canvas.save()
            canvas.clipPath(clip)
            drawCenterCrop(canvas, cover, rect)
            canvas.restore()
            cover.recycle()
        } else {
            val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = thumbFill }
            canvas.drawRoundRect(rect, THUMB_RADIUS, THUMB_RADIUS, fill)
            val letter = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = thumbInk
                typeface = Typeface.create(Typeface.SERIF, Typeface.NORMAL)
                textSize = 48f
                textAlign = Paint.Align.CENTER
            }
            val baseline = rect.centerY() - (letter.ascent() + letter.descent()) / 2f
            canvas.drawText("N", rect.centerX(), baseline, letter)
        }

        val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1.5f
            color = Color.argb(36, 0, 0, 0)
        }
        canvas.drawRoundRect(rect, THUMB_RADIUS, THUMB_RADIUS, outline)

        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
        bitmap.recycle()
        return out.toByteArray()
    }

    private fun drawCenterCrop(canvas: Canvas, bitmap: Bitmap, target: RectF) {
        val bw = bitmap.width.toFloat()
        val bh = bitmap.height.toFloat()
        if (bw <= 0f || bh <= 0f) return
        val scale = maxOf(target.width() / bw, target.height() / bh)
        val cropW = target.width() / scale
        val cropH = target.height() / scale
        val src = Rect(
            ((bw - cropW) / 2f).toInt(),
            ((bh - cropH) / 2f).toInt(),
            ((bw + cropW) / 2f).toInt(),
            ((bh + cropH) / 2f).toInt(),
        )
        canvas.drawBitmap(
            bitmap,
            src,
            target,
            Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG),
        )
    }

    private fun decodeCover(file: File): Bitmap? {
        return runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            var width = bounds.outWidth
            var height = bounds.outHeight
            while (width / 2 >= 256 && height / 2 >= 256) {
                sample *= 2
                width /= 2
                height /= 2
            }
            val options = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            BitmapFactory.decodeFile(file.absolutePath, options)
        }.getOrNull()
    }

    private fun prune(dir: File, keep: File) {
        val files = dir.listFiles()?.filter { it.isFile } ?: return
        if (files.size <= 160) return
        files
            .sortedBy { it.lastModified() }
            .take(files.size - 160)
            .forEach { file -> if (file != keep) file.delete() }
    }
}
