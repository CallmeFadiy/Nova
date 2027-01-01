package app.nova.mobile

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.tauri.plugin.JSObject
import java.io.File
import java.util.concurrent.Executor

class NovaAudioController(private val context: Context) {
    private var controller: MediaController? = null
    private val pending = mutableListOf<(MediaController) -> Unit>()
    private var items: List<AudioItemArg> = emptyList()
    private var decoratedIndex = -1
    private var volume = 0.78f
    private var muted = false
    private var repeatMode = "off"
    private val mainHandler = Handler(Looper.getMainLooper())
    private var sleepTimerRunnable: Runnable? = null

    private fun restoreVolume() {
        withController { player ->
            player.volume = if (muted) 0f else volume
        }
    }

    init {
        val token = SessionToken(
            context,
            ComponentName(context, NovaPlaybackService::class.java),
        )
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener(
            {
                try {
                    val connected = future.get()
                    controller = connected
                    connected.addListener(
                        object : Player.Listener {
                            override fun onMediaItemTransition(
                                mediaItem: MediaItem?,
                                reason: Int,
                            ) {
                                decorateCurrent(connected)
                            }
                        },
                    )
                    pending.forEach { it(connected) }
                    pending.clear()
                } catch (error: Exception) {
                    android.util.Log.e("NovaAudio", "MediaController failed", error)
                }
            },
            Executor { it.run() },
        )
    }

    private fun withController(action: (MediaController) -> Unit) {
        val current = controller
        if (current != null) {
            action(current)
        } else {
            pending.add(action)
        }
    }

    private fun metadata(
        item: AudioItemArg,
        artwork: ByteArray,
    ): MediaMetadata {
        return MediaMetadata.Builder()
            .setTitle(item.title)
            .setArtist(item.artist)
            .setAlbumTitle(item.album)
            .setArtworkData(artwork, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
            .build()
    }

    private fun mediaItem(
        item: AudioItemArg,
        artwork: ByteArray,
    ): MediaItem {
        return MediaItem.Builder()
            .setMediaId(item.id.toString())
            .setUri(Uri.fromFile(File(item.uri)))
            .setMediaMetadata(metadata(item, artwork))
            .build()
    }

    private fun decorateCurrent(player: MediaController) {
        val index = player.currentMediaItemIndex
        if (index < 0 || index > items.lastIndex || index == decoratedIndex) return
        val item = items[index]
        val currentItem = player.currentMediaItem ?: return
        decoratedIndex = index
        val artwork = MediaArtwork.forTrack(context, item.id, item.artworkPath)
        val updated = currentItem.buildUpon()
            .setMediaMetadata(metadata(item, artwork))
            .build()
        player.replaceMediaItem(index, updated)
    }

    fun setQueue(args: AudioQueueArgs) {
        items = args.items.toList()
        repeatMode = args.repeat
        if (items.isEmpty()) {
            decoratedIndex = -1
            withController {
                it.clearMediaItems()
                it.stop()
            }
            return
        }

        val startIndex = args.startIndex.coerceIn(0, items.lastIndex)
        val fallback = MediaArtwork.fallback(context)
        val currentArtwork = MediaArtwork.forTrack(
            context,
            items[startIndex].id,
            items[startIndex].artworkPath,
        )
        val mediaItems = items.mapIndexed { index, item ->
            // Only the current item pays for the full dark cover bitmap. Every
            // other item carries a tiny near-black image so a native next/prev
            // never shows system UI with an unreadable light background.
            mediaItem(
                item,
                if (index == startIndex) currentArtwork else fallback,
            )
        }

        withController { player ->
            decoratedIndex = startIndex
            player.setMediaItems(mediaItems, startIndex, args.positionMs.coerceAtLeast(0))
            player.repeatMode = repeatMode(args.repeat)
            player.prepare()
            player.playWhenReady = args.autoplay
        }
    }

    fun play() {
        withController { it.play() }
    }

    fun pause() {
        NovaPlaybackService.onUserPause()
        withController { it.pause() }
    }

    fun seek(positionMs: Long) {
        withController { it.seekTo(positionMs.coerceAtLeast(0)) }
    }

    fun setVolume(value: Double) {
        volume = value.coerceIn(0.0, 1.0).toFloat()
        if (!muted) {
            withController { it.volume = volume }
        }
    }

    fun setMuted(value: Boolean) {
        muted = value
        withController { it.volume = if (muted) 0f else volume }
    }

    fun setRepeat(mode: String) {
        repeatMode = mode
        withController { it.repeatMode = repeatMode(mode) }
    }

    fun setSpeed(value: Double) {
        val speed = value.coerceIn(0.5, 2.0).toFloat()
        withController { it.playbackParameters = PlaybackParameters(speed) }
    }

    fun setSleepTimer(remainingMs: Long, fadeMs: Long) {
        cancelSleepTimer()
        val total = remainingMs.coerceAtLeast(0L)
        val fade = fadeMs.coerceAtLeast(0L).coerceAtMost(total)
        val startedAt = SystemClock.elapsedRealtime()
        val runnable = object : Runnable {
            override fun run() {
                val player = controller
                if (player == null) {
                    sleepTimerRunnable = null
                    return
                }
                val elapsed = SystemClock.elapsedRealtime() - startedAt
                if (elapsed >= total) {
                    sleepTimerRunnable = null
                    NovaPlaybackService.onUserPause()
                    player.pause()
                    player.volume = if (muted) 0f else volume
                    return
                }
                if (fade > 0L && elapsed >= total - fade) {
                    val remaining = (total - elapsed).toFloat() / fade.toFloat()
                    val level = remaining.coerceIn(0f, 1f)
                    player.volume = (if (muted) 0f else volume) * level
                }
                mainHandler.postDelayed(this, 100L)
            }
        }
        sleepTimerRunnable = runnable
        if (total == 0L) {
            runnable.run()
        } else {
            mainHandler.postDelayed(runnable, 100L)
        }
    }

    fun cancelSleepTimer() {
        sleepTimerRunnable?.let { mainHandler.removeCallbacks(it) }
        sleepTimerRunnable = null
        restoreVolume()
    }

    fun state(): JSObject {
        val result = JSObject()
        val player = controller
        if (player == null) {
            result.put("currentIndex", -1)
            result.put("queueLength", 0)
            result.put("positionMs", 0L)
            result.put("durationMs", 0L)
            result.put("isPlaying", false)
            result.put("ended", false)
            return result
        }

        val index = if (player.mediaItemCount == 0) -1 else player.currentMediaItemIndex
        val itemDuration = items.getOrNull(index)?.durationMs ?: 0L
        val duration = if (player.duration > 0) player.duration else itemDuration
        result.put("currentIndex", index)
        result.put("queueLength", player.mediaItemCount)
        result.put("positionMs", player.currentPosition.coerceAtLeast(0))
        result.put("durationMs", duration)
        result.put("isPlaying", player.isPlaying)
        result.put("ended", player.playbackState == Player.STATE_ENDED)
        result.put("repeat", repeatMode)
        return result
    }

    private fun repeatMode(mode: String): Int = when (mode) {
        "one" -> Player.REPEAT_MODE_ONE
        "all" -> Player.REPEAT_MODE_ALL
        else -> Player.REPEAT_MODE_OFF
    }
}
