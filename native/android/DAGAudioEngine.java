package ru.dagstudio.player;

import android.content.Context;
import android.media.audiofx.Equalizer;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import okhttp3.OkHttpClient;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.datasource.cache.CacheSpan;
import androidx.media3.datasource.cache.ContentMetadata;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import com.getcapacitor.JSObject;
import org.json.JSONArray;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.SortedSet;

/**
 * Android-only audio engine. The website still uses HTML5 Audio.
 * Stream buffering and a bounded on-disk cache run outside the WebView.
 */
public final class DAGAudioEngine {
    private static final long DISK_CACHE_BYTES = 256L * 1024L * 1024L;
    // Fetch only a small playable head, not a second full MP3 on a slow link.
    private static final long NEXT_HEAD_BYTES = 256L * 1024L;
    private static JSObject lastStatus = new JSObject();
    private static volatile boolean streamNeedsBandwidth;
    private static volatile DAGAudioEngine activeEngine;
    private boolean trackBeganAtStart;
    private long heardMs;
    private long lastHeardPositionMs = -1;
    private boolean fullListenVerified;
    private final ExoPlayer player;
    private final SimpleCache cache;
    private final CacheDataSource.Factory nextHeadSource;
    private final ExecutorService nextHeadWorker = Executors.newSingleThreadExecutor();
    private volatile CacheWriter nextHeadWriter;
    private volatile int nextHeadEpoch;
    private volatile boolean released;
    private String nextHeadKey = "";
    private String playingCacheKey = "";
    private Equalizer equalizer;
    private JSONArray eqGains = new JSONArray();
    private boolean eqEnabled;
    private boolean hasSource;
    private boolean networkSource;
    private String lastError = "";
    private String playbackRequestId = "";
    private final Runnable statusListener;

    public DAGAudioEngine(Context context, Runnable statusListener) {
        this.statusListener = statusListener;
        cache = new SimpleCache(new File(context.getCacheDir(), "media3-audio-v1"),
            new LeastRecentlyUsedCacheEvictor(DISK_CACHE_BYTES),
            new StandaloneDatabaseProvider(context));
        // The native player must use the same verified DNS fallback as the
        // search API, otherwise music would still fail after search recovers.
        OkHttpClient streamClient = new OkHttpClient.Builder()
            .dns(new DAGServerDns())
            .connectTimeout(11, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build();
        OkHttpDataSource.Factory http = new OkHttpDataSource.Factory(streamClient)
            .setUserAgent("DAGSTUDIO-PLAYER/Media3");
        DefaultDataSource.Factory upstream = new DefaultDataSource.Factory(context, http);
        CacheDataSource.Factory source = new CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstream)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        // A short, cancellable request preloads the next song's first bytes
        // into the SAME SimpleCache and custom key used by actual Media3 play.
        // Keep tighter timeouts than playback, so a dead provider cannot block
        // later prefetch jobs or monopolize the car's radio connection.
        OkHttpClient headClient = streamClient.newBuilder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .build();
        nextHeadSource = new CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(new DefaultDataSource.Factory(context,
                new OkHttpDataSource.Factory(headClient)
                    .setUserAgent("DAGSTUDIO-PLAYER/Media3-Next")))
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        // The radio link is shared with navigation and background apps.
        // Prefer a deep streaming reservoir and refill it before it runs dry.
        // Local cache files should still start immediately.
        DefaultLoadControl control = new DefaultLoadControl.Builder()
            // A 1.2s initial buffer causes repeated stalls on variable car links.
            // Wait for a useful reserve; cached/local playback remains fast.
            .setBufferDurationsMsForStreaming(60000, 180000, 5000, 12000)
            .setBufferDurationsMsForLocalPlayback(1000, 50000, 500, 1000)
            .setPrioritizeTimeOverSizeThresholds(true)
            .setBackBuffer(15000, true)
            .build();
        player = new ExoPlayer.Builder(context)
            .setLoadControl(control)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(source)
                .setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy(8)))
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .build();
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int state) { publish(); }
            @Override public void onIsPlayingChanged(boolean playing) { publish(); }
            @Override public void onPlayWhenReadyChanged(boolean ready, int reason) { publish(); }
            @Override public void onAudioSessionIdChanged(int audioSessionId) {
                refreshEqualizer(audioSessionId);
            }
            @Override public void onPlayerError(PlaybackException error) {
                lastError = "Media3 " + error.errorCode;
                publish();
            }
        });
        activeEngine = this;
        publish();
    }

    public static boolean playbackNeedsBandwidth() { return streamNeedsBandwidth; }

    // Reuse the actual bytes Media3 already fetched. This method never accesses
    // the network; no competing HTTP download is started after a full listen.
    public static boolean copyFullyCachedAudio(String key, File destination) throws IOException {
        DAGAudioEngine engine = activeEngine;
        if (engine == null || key == null || key.isEmpty()) return false;
        long length = ContentMetadata.getContentLength(engine.cache.getContentMetadata(key));
        if (length < 4096 || length > 100L * 1024L * 1024L ||
            engine.cache.getCachedBytes(key, 0, length) < length) return false;
        SortedSet<CacheSpan> spans = engine.cache.getCachedSpans(key);
        if (spans == null || spans.isEmpty()) return false;
        long next = 0;
        for (CacheSpan span : spans) {
            if (span.position != next || span.file == null || span.length <= 0) return false;
            next += span.length;
            if (next >= length) break;
        }
        if (next < length) return false;
        long copied = 0;
        try (FileOutputStream output = new FileOutputStream(destination, false)) {
            byte[] buffer = new byte[32768];
            for (CacheSpan span : spans) {
                long remaining = Math.min(span.length, length - copied);
                if (remaining <= 0) break;
                try (FileInputStream input = new FileInputStream(span.file)) {
                    while (remaining > 0) {
                        int count = input.read(buffer, 0, (int)Math.min(buffer.length, remaining));
                        if (count < 0) throw new IOException("Media3 cache span is incomplete");
                        output.write(buffer, 0, count);
                        remaining -= count;
                        copied += count;
                    }
                }
            }
            output.getFD().sync();
        } catch (IOException error) {
            destination.delete();
            throw error;
        }
        if (copied != length) {
            destination.delete();
            throw new IOException("Media3 audio cache length mismatch");
        }
        return true;
    }

    public void load(String url, String cacheKey, long startMs, String requestId) {
        // Stop competing with the foreground decoder on every transition.
        // A finished prefetch remains in SimpleCache for this next song.
        cancelNextHead();
        playingCacheKey = cacheKey == null ? "" : cacheKey;
        trackBeganAtStart = startMs <= 2000;
        heardMs = 0;
        lastHeardPositionMs = -1;
        fullListenVerified = false;
        networkSource = url.startsWith("https://") || url.startsWith("http://");
        streamNeedsBandwidth = networkSource;
        if (streamNeedsBandwidth) DAGCarModePlugin.cancelBackgroundAudioTransfer();
        lastError = "";
        playbackRequestId = requestId == null ? "" : requestId;
        hasSource = true;
        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (url.startsWith("https://") && cacheKey != null && !cacheKey.isEmpty()) {
            item.setCustomCacheKey(cacheKey);
        }
        player.setMediaItem(item.build());
        if (startMs > 0) player.seekTo(startMs);
        player.prepare();
        player.play();
        publish();
    }

    // Called on the media service main thread; never starts a second player.
    // Media3 downloads the short head on a single background worker and
    // immediately reuses those bytes when setMediaItem() receives the song.
    private boolean hasCompleteBuffer() {
        long duration = player.getDuration();
        return duration != C.TIME_UNSET && duration > 0 &&
            player.getBufferedPosition() >= duration - 1000L;
    }

    public void preloadNextHead(String url, String cacheKey) {
        if (released || !hasSource || !player.getPlayWhenReady() ||
            player.getPlaybackState() != Player.STATE_READY ||
            (!hasCompleteBuffer() && player.getBufferedPosition() - player.getCurrentPosition() < 45000L) ||
            url == null || !url.startsWith("https://pl.khaib.ru/") ||
            cacheKey == null || cacheKey.isEmpty() ||
            cacheKey.equals(playingCacheKey)) return;
        if (cache.isCached(cacheKey, 0, NEXT_HEAD_BYTES) ||
            cacheKey.equals(nextHeadKey)) return;
        cancelNextHead();
        nextHeadKey = cacheKey;
        final int epoch = nextHeadEpoch;
        nextHeadWorker.execute(() -> {
            if (epoch != nextHeadEpoch) return;
            CacheWriter writer = null;
            try {
                // Source construction can also fail if an Android service is
                // shutting down while a background prefetch is queued.
                DataSpec spec = new DataSpec.Builder()
                    .setUri(Uri.parse(url))
                    .setKey(cacheKey)
                    .setPosition(0)
                    .setLength(NEXT_HEAD_BYTES)
                    .build();
                writer = new CacheWriter(nextHeadSource.createDataSource(), spec, null, null);
                synchronized (this) {
                    if (released || epoch != nextHeadEpoch) return;
                    nextHeadWriter = writer;
                }
                writer.cache();
            } catch (IOException | RuntimeException ignored) {
                // Provider, cache and service lifecycle failures must not crash
                // the app or permanently block a future prefetch for this track.
                synchronized (this) {
                    if (epoch == nextHeadEpoch && cacheKey.equals(nextHeadKey))
                        nextHeadKey = "";
                }
            } finally {
                synchronized (this) {
                    if (nextHeadWriter == writer) nextHeadWriter = null;
                }
            }
        });
    }

    private synchronized void cancelNextHead() {
        nextHeadEpoch++;
        CacheWriter writer = nextHeadWriter;
        if (writer != null) writer.cancel();
        nextHeadWriter = null;
        nextHeadKey = "";
    }

    public void play() {
        if (hasSource) player.play();
        publish();
    }

    public void pause() { player.pause(); publish(); }

    public void stop() {
        cancelNextHead();
        playingCacheKey = "";
        player.stop();
        player.clearMediaItems();
        hasSource = false;
        networkSource = false;
        heardMs = 0;
        fullListenVerified = false;
        lastHeardPositionMs = -1;
        lastError = "";
        playbackRequestId = "";
        publish();
    }

    public void seek(long ms) {
        lastHeardPositionMs = -1;
        if (hasSource) player.seekTo(Math.max(0L, ms));
        publish();
    }

    public boolean awaitingNextTrack() {
        return hasSource && player.getPlayWhenReady() &&
            player.getPlaybackState() == Player.STATE_ENDED;
    }

    public boolean isPlayingOrLoading() {
        return hasSource && player.getPlayWhenReady() &&
            player.getPlaybackState() != Player.STATE_ENDED;
    }

    public void setEqualizer(boolean enabled, String gainsJson) {
        eqEnabled = enabled;
        try { eqGains = new JSONArray(gainsJson == null ? "[]" : gainsJson); }
        catch (Exception ignored) { eqGains = new JSONArray(); }
        refreshEqualizer(player.getAudioSessionId());
    }

    private void refreshEqualizer(int sessionId) {
        if (equalizer != null) {
            try { equalizer.release(); } catch (Exception ignored) {}
            equalizer = null;
        }
        if (!eqEnabled || sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId == 0) return;
        try {
            equalizer = new Equalizer(0, sessionId);
            short[] range = equalizer.getBandLevelRange();
            int min = range[0], max = range[1];
            int[] frequencies = {60, 150, 400, 1000, 2400, 6000, 12000};
            for (short band = 0; band < equalizer.getNumberOfBands(); band++) {
                int centerHz = equalizer.getCenterFreq(band) / 1000;
                int closest = 0;
                for (int i = 1; i < frequencies.length; i++) {
                    if (Math.abs(frequencies[i] - centerHz) <
                        Math.abs(frequencies[closest] - centerHz)) closest = i;
                }
                double db = eqGains.optDouble(closest, 0.0);
                int level = (int)Math.round(db * 100.0);
                equalizer.setBandLevel(band, (short)Math.max(min, Math.min(max, level)));
            }
            equalizer.setEnabled(true);
        } catch (Exception unsupported) {
            if (equalizer != null) {
                try { equalizer.release(); } catch (Exception ignored) {}
                equalizer = null;
            }
        }
    }

    public JSObject status() {
        JSObject state = new JSObject();
        int mode = player.getPlaybackState();
        state.put("engine", "media3");
        state.put("snapshotAtMs", android.os.SystemClock.elapsedRealtime());
        state.put("hasSource", hasSource);
        state.put("requestId", playbackRequestId);
        state.put("playing", player.isPlaying());
        state.put("playWhenReady", player.getPlayWhenReady());
        state.put("suppressed", player.getPlaybackSuppressionReason() != Player.PLAYBACK_SUPPRESSION_REASON_NONE);
        state.put("state", mode == Player.STATE_BUFFERING ? "buffering" :
            mode == Player.STATE_READY ? "ready" :
            mode == Player.STATE_ENDED ? "ended" : "idle");
        state.put("positionMs", Math.max(0L, player.getCurrentPosition()));
        state.put("durationMs", Math.max(0L, player.getDuration()));
        state.put("bufferedPositionMs", Math.max(0L, player.getBufferedPosition()));
        state.put("fullyHeard", fullListenVerified);
        state.put("error", lastError);
        return state;
    }

    // Media3 does not dispatch onPlaybackStateChanged as the playhead advances.
    // Publish a lightweight position snapshot regularly while the service lives,
    // otherwise the WebView progress bar and seeking UI stay frozen.
    public void publishProgress() {
        long position = Math.max(0L, player.getCurrentPosition());
        long knownDuration = player.getDuration();
        if (hasSource && player.isPlaying() && lastHeardPositionMs >= 0) {
            long advance = position - lastHeardPositionMs;
            if (advance > 0 && advance <= 2500) heardMs += advance;
        }
        lastHeardPositionMs = position;
        if (trackBeganAtStart && knownDuration > 4000 &&
            position >= knownDuration - 3000 &&
            heardMs >= knownDuration * .90) fullListenVerified = true;
        JSObject status = status();
        long ahead = player.getBufferedPosition() - player.getCurrentPosition();
        boolean complete = hasCompleteBuffer();
        // Cancel even an already-running prefetch when reception deteriorates.
        // Do not compete with the foreground decoder during a rebuffer.
        if (!nextHeadKey.isEmpty() && (!player.getPlayWhenReady() ||
            player.getPlaybackState() != Player.STATE_READY || (!complete && ahead < 30000L))) {
            cancelNextHead();
        }
        streamNeedsBandwidth = hasSource && networkSource && player.getPlayWhenReady() &&
            player.getPlaybackState() != Player.STATE_ENDED && !complete &&
            (player.getPlaybackState() != Player.STATE_READY || ahead < 90000L);
        if (streamNeedsBandwidth) DAGCarModePlugin.cancelBackgroundAudioTransfer();
        synchronized (DAGAudioEngine.class) { lastStatus = status; }
        DAGCarModePlugin.notifyAudioStatus(status);
    }

    private void publish() {
        publishProgress();
        statusListener.run();
    }

    public static synchronized JSObject lastStatus() { return lastStatus; }

    public void release() {
        released = true;
        cancelNextHead();
        nextHeadWorker.shutdownNow();
        streamNeedsBandwidth = false;
        if (activeEngine == this) activeEngine = null;
        if (equalizer != null) {
            try { equalizer.release(); } catch (Exception ignored) {}
            equalizer = null;
        }
        player.release();
        cache.release();
    }
}
