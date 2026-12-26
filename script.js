// script.js - V2232 (web + Capacitor native shell)

const DAG_SERVER_ORIGIN = 'https://pl.khaib.ru';
const NATIVE_SESSION_KEY = 'dag_native_session';
const IS_NATIVE_APP = window.DAG_NATIVE_APP === true ||
    (!!window.Capacitor && typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() !== 'web');
const NATIVE_PLATFORM = IS_NATIVE_APP && typeof window.Capacitor?.getPlatform === 'function'
    ? window.Capacitor.getPlatform() : 'web';

function appServerUrl(path) {
    const value = String(path || '');
    if (/^https?:\/\//i.test(value)) return value;
    if (!IS_NATIVE_APP) return value;
    return DAG_SERVER_ORIGIN + (value.startsWith('/') ? value : '/' + value);
}

function resolveMediaUrl(url) {
    if (url && typeof url === 'object') {
        url = url.url || url.file || '';
    }
    const value = String(url || '').trim();
    if (!value) return '';
    if (/^(https?:|blob:|data:)/i.test(value)) return value;
    // Uploaded playlist entries arrive as "uploads/track_…". Treat them
    // as server media until this device actually has a complete copy.
    if (/^\/?uploads\/[^/]+$/i.test(value)) return DAG_SERVER_ORIGIN + '/' + value.replace(/^\//,'');
    if (IS_NATIVE_APP) return DAG_SERVER_ORIGIN + '/' + value.replace(/^\/+/, '');
    return value;
}

function isRemoteMediaUrl(url) {
    return /^https?:\/\//i.test(resolveMediaUrl(url));
}

function isDagServerMedia(url) {
    const value = resolveMediaUrl(url);
    return value.startsWith(DAG_SERVER_ORIGIN + '/uploads/');
}

// The PHP relay enforces a strict upstream-host allowlist. Routing every
// arbitrary saved-playlist URL through it deterministically returns HTTP 403,
// even when the Android Media3 player could play that audio URL directly.
// Respect the relay allowlist: other HTTPS sources are attempted directly,
// without weakening the server's SSRF protection.
function shouldProxyMedia(trackOrUrl) {
    const value = resolveMediaUrl(trackOrUrl);
    if (!/^https?:\/\//i.test(value) || isDagServerMedia(value)) return false;
    try {
        const host = new URL(value).hostname.toLowerCase();
        const domains = [
            'api.audius.co', 'discoveryprovider.audius.co',
            'storage.jamendo.com', 'slider.kz', 'ru.hitmoz.org',
            'hitmoz.org', 'muzofond.fm', 'zvooq.net',
            'muzvox.org', 'storage.muzvox.org',
            'static.muzvox.org', 'muzca.net'
        ];
        return domains.some(domain => host === domain || host.endsWith('.' + domain)) ||
            host === 's.muzrecord.com' || host === 'cdn.muzpace.net' ||
            /^plc[0-9]{1,3}\.hitmos\.fm$/.test(host);
    } catch (_) { return false; }
}

function nativeSessionToken() {
    return IS_NATIVE_APP ? (localStorage.getItem(NATIVE_SESSION_KEY) || '') : '';
}

function getCapacitorPlugin(name) {
    if (!IS_NATIVE_APP || !window.Capacitor || !window.Capacitor.Plugins) return null;
    return window.Capacitor.Plugins[name] || null;
}

async function nativeHttpRequest(options) {
    if (window.DAG_NATIVE_BRIDGE && typeof window.DAG_NATIVE_BRIDGE.httpRequest === 'function') {
        return window.DAG_NATIVE_BRIDGE.httpRequest(options);
    }

    const http = getCapacitorPlugin('CapacitorHttp');
    if (http && typeof http.request === 'function') {
        return http.request(options);
    }

    // Если CapacitorHttp.enabled=true, обычный fetch уже патчится нативной реализацией.
    const response = await fetch(options.url, {
        method: options.method || 'GET',
        headers: options.headers || {},
        body: options.data ? JSON.stringify(options.data) : undefined,
        cache: 'no-store'
    });

    let data;
    const text = await response.text();
    try { data = JSON.parse(text); } catch (e) { data = text; }
    return {
        status: response.status,
        data: data,
        headers: {}
    };
}

const NATIVE_UPDATE_META_URL =
    'https://pl.khaib.ru/ota-bridge.php';
const NATIVE_UPDATE_BACKUP_META_URL =
    'https://github.com/dagxam/player_dagstudio/releases/download/android-web/DAGSTUDIO-PLAYER-web-version.json';
// The first-party APK mirror can lag behind if FTP deployment fails.
// The signed Preview release is published and SHA-verified independently.
const ANDROID_APK_DOWNLOAD_URL = 'https://pl.khaib.ru/apk-download.php';
const ANDROID_APK_FALLBACK_URL = 'https://github.com/dagxam/player_dagstudio/releases/download/android-preview/DAGSTUDIO-PLAYER-Preview.apk';
// Release 2320: low-bandwidth radio and compact mobile library.
const WEB_BUILD_LABEL = '2406';

let nativeUpdateCheckInFlight = false;
let nativeLastUpdateCheckAt = 0;

function nativeUpdaterBridge() {
    return (window.DAG_NATIVE_BRIDGE && window.DAG_NATIVE_BRIDGE.updater)
        ? window.DAG_NATIVE_BRIDGE.updater
        : getCapacitorPlugin('CapacitorUpdater');
}

// Confirm a newly activated OTA bundle only after the real player interface
// renders. CapacitorUpdater can roll back a bundle without notifyAppReady().
let nativeBundleReadyAcknowledged = false;
function notifyNativeBundleReady() {
    if (!IS_NATIVE_APP || nativeBundleReadyAcknowledged ||
        !document.querySelector('.main-container.vision-ui .vision-topbar') ||
        !document.getElementById('vision-home-hero')) return;
    const updater = nativeUpdaterBridge();
    if (typeof updater?.notifyAppReady !== 'function') return;
    nativeBundleReadyAcknowledged = true;
    Promise.resolve(updater.notifyAppReady()).catch(error => {
        nativeBundleReadyAcknowledged = false;
        console.warn('Cannot confirm native OTA readiness:', error);
    });
}
if (IS_NATIVE_APP) {
    window.addEventListener('dag-vision-ready', notifyNativeBundleReady, {once:true});
    document.addEventListener('DOMContentLoaded', notifyNativeBundleReady, {once:true});
    setTimeout(notifyNativeBundleReady, 1800);
    setTimeout(notifyNativeBundleReady, 6500);
}

async function fetchUpdateJson(url) {
    if (IS_NATIVE_APP) {
        const response = await nativeHttpRequest({
            url: url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(),
            method: 'GET',
            headers: {
                'Accept': 'application/json',
                'Cache-Control': 'no-cache'
            },
            connectTimeout: 20000,
            readTimeout: 35000
        });

        if (!response || response.status < 200 || response.status >= 300) {
            throw new Error('HTTP ' + (response ? response.status : 0));
        }
        return typeof response.data === 'string'
            ? JSON.parse(response.data)
            : response.data;
    }

    const response = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Accept': 'application/json' }
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
}

// Only trusted release endpoints can supply executable web bundles.
function trustedOtaDownloadUrl(url) {
    const value = String(url || '');
    return /^https:\/\/pl\.khaib\.ru\/ota\/DAGSTUDIO-PLAYER-web-\d+\.\d+\.\d+\.zip$/.test(value) ||
        value === 'https://github.com/dagxam/player_dagstudio/releases/download/android-web/DAGSTUDIO-PLAYER-web.zip';
}
function validOtaManifest(meta) {
    return !!meta && /^\d+\.\d+\.\d+$/.test(String(meta.version || '')) &&
        trustedOtaDownloadUrl(meta.url) &&
        /^[a-f0-9]{64}$/i.test(String(meta.checksum || '')) &&
        (!meta.fallback_url || trustedOtaDownloadUrl(meta.fallback_url));
}
// A Wi-Fi icon or navigator.onLine=true does not prove DNS resolution.
// Keep raw exceptions in the diagnostics, but display a short Russian message.
let lastConnectivityFailure = '';
function isDnsResolutionFailure(error) {
    return /unable to resolve host|no address associated with hostname|unknownhostexception|err_name_not_resolved|name or service not known|temporary failure in name resolution|dns_probe_finished|enotfound|dns lookup failed|failed to resolve|could not resolve host|ошибка dns|dns недоступ|не определяет адреса|серверы обновления недоступны/i
        .test(String(error?.message || error || ''));
}
function explainConnectionFailure(error) {
    if (navigator.onLine === false) return 'Нет подключения к сети. Проверьте Wi-Fi или мобильный интернет.';
    if (isDnsResolutionFailure(error)) return 'Устройство не определяет интернет-адреса (ошибка DNS). Проверьте подключение, настройки DNS и попробуйте другую сеть.';
    const message = String(error?.message || error || '');
    if (/abort|timed?\s*out|timeout|sockettimeout/i.test(message)) return 'Сервер отвечает слишком долго. Проверьте интернет и повторите запрос.';
    if (/\bhttp\s*5\d\d\b/i.test(message)) return 'Сервер временно недоступен. Повторите попытку позже.';
    if (/network|failed to fetch|connectexception|unreachable|connection refused/i.test(message)) return 'Не удаётся связаться с сервером. Проверьте интернет и повторите.';
    return 'Запрос не выполнен. Проверьте интернет и повторите.';
}
function recordConnectivityFailure(error) {
    lastConnectivityFailure = isDnsResolutionFailure(error)
        ? 'DNS: адреса серверов не определяются'
        : String(error?.message || error || 'Ошибка сети').slice(0,130);
}

async function fetchOtaManifest() {
    const attempts = [];
    let dnsFailures = 0;
    for (const endpoint of [NATIVE_UPDATE_META_URL, NATIVE_UPDATE_BACKUP_META_URL]) {
        try {
            const meta = await fetchUpdateJson(endpoint);
            if (!validOtaManifest(meta)) throw new Error('Некорректный манифест обновления');
            return meta;
        } catch (error) {
            recordConnectivityFailure(error);
            if (isDnsResolutionFailure(error)) dnsFailures++;
            attempts.push((endpoint === NATIVE_UPDATE_META_URL ? 'сайт' : 'GitHub') +
                ': ' + String(error?.message || error || 'нет ответа').slice(0,110));
        }
    }
    if (dnsFailures === 2 || navigator.onLine === false) {
        throw new Error('Ошибка DNS: магнитола не определяет адреса серверов. Проверьте интернет и настройки DNS.');
    }
    throw new Error('Серверы обновлений не ответили: ' + attempts.join('; '));
}
async function downloadOtaBundle(updater, meta) {
    const urls = [meta.url];
    if (meta.fallback_url && meta.fallback_url !== meta.url) urls.push(meta.fallback_url);
    const problems = [];
    for (let i = 0; i < urls.length; i++) {
        if (i) setManualUpdateButtonState('is-checking', 'Пробуем запасной сервер…');
        try {
            const bundle = await updater.download({
                url: String(urls[i]),
                version: String(meta.version),
                checksum: String(meta.checksum)
            });
            if (!bundle?.id) throw new Error('Нет идентификатора обновления');
            return bundle;
        } catch (error) {
            recordConnectivityFailure(error);
            problems.push((i ? 'резервный' : 'основной') + ': ' +
                String(error?.message || error || 'загрузка прервана').slice(0,110));
        }
    }
    if (problems.every(line => isDnsResolutionFailure(line))) {
        throw new Error('Ошибка DNS: устройство не определяет адреса серверов обновлений.');
    }
    throw new Error('Не удалось скачать пакет. ' + problems.join('; '));
}

async function getNativeAppInfoSafe() {
    if (!IS_NATIVE_APP) {
        return {
            version: 'WEB ' + WEB_BUILD_LABEL,
            build: WEB_BUILD_LABEL,
            native: false
        };
    }

    try {
        if (window.DAG_NATIVE_BRIDGE && typeof window.DAG_NATIVE_BRIDGE.appInfo === 'function') {
            const info = await window.DAG_NATIVE_BRIDGE.appInfo();
            return {
                version: String(info?.version || window.DAG_NATIVE_BUILD_VERSION || 'Preview'),
                build: String(info?.build || ''),
                id: String(info?.id || ''),
                native: true
            };
        }
    } catch (error) {
        console.warn('Cannot read native app info:', error);
    }

    return {
        version: String(window.DAG_NATIVE_BUILD_VERSION || 'Preview'),
        build: '',
        id: '',
        native: true
    };
}

async function getInstalledBundleVersion() {
    if (!IS_NATIVE_APP) return '';

    const updater = nativeUpdaterBridge();
    if (!updater || typeof updater.current !== 'function') return '';

    try {
        const currentInfo = await updater.current();
        if (currentInfo && currentInfo.bundle && currentInfo.bundle.version) {
            const version = String(currentInfo.bundle.version);
            if (version && version !== 'builtin') return version;
        }
    } catch (error) {
        console.warn('Cannot read current OTA bundle:', error);
    }
    return '';
}

// Не устанавливаем более старую OTA-версию поверх новой.
// Для стандартных номеров X.Y.Z достаточно сравнения чисел по компонентам.
function compareOtaVersions(installed, available) {
    const pattern = /^(\d+)\.(\d+)\.(\d+)$/;
    const current = String(installed || '').match(pattern);
    const next = String(available || '').match(pattern);
    if (!current || !next) return null;
    for (let i = 1; i <= 3; i++) {
        const a = Number(current[i]);
        const b = Number(next[i]);
        if (a !== b) return a > b ? 1 : -1;
    }
    return 0;
}

function configureAndroidDownloadLink() {
    const link = document.getElementById('android-apk-download-btn');
    if (!link) return;
    // A normal same-origin attachment is not a new document or a popup.
    link.href = ANDROID_APK_DOWNLOAD_URL;
    link.removeAttribute('target');
    link.setAttribute('download', 'Khaib-Player.apk');
    link.onclick = function(event) {
        if (!IS_NATIVE_APP) return;
        event.preventDefault();
        if (NATIVE_PLATFORM === 'android') downloadLatestAndroidApk();
        else showNotification('APK предназначен для Android.');
    };
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', configureAndroidDownloadLink);
} else {
    configureAndroidDownloadLink();
}

function setManualUpdateButtonState(state, text) {
    const btn = document.getElementById('app-update-btn');
    if (!btn) return;

    btn.classList.remove('is-checking', 'is-ready', 'is-current', 'is-error');
    if (state) btn.classList.add(state);

    const icon = btn.querySelector('i');
    const label = btn.querySelector('span');
    if (label && text) label.textContent = text;

    if (icon) {
        icon.className = state === 'is-current'
            ? 'fas fa-circle-check'
            : state === 'is-error'
                ? 'fas fa-triangle-exclamation'
                : 'fas fa-rotate';
    }
    btn.disabled = state === 'is-checking';
}

async function refreshAppVersionInfo() {
    const main = document.getElementById('app-version-text');
    const extra = document.getElementById('app-version-extra');
    if (!main) return;

    const info = await getNativeAppInfoSafe();
    const bundleVersion = await getInstalledBundleVersion();

    if (IS_NATIVE_APP) {
        main.textContent = 'Версия: ' + (info.version || 'Preview');
        const details = [];
        if (info.build) details.push('сборка ' + info.build);
        if (info.id) details.push('пакет ' + info.id);
        if (bundleVersion) details.push('OTA ' + bundleVersion);
        extra.textContent = details.join(' · ');
    } else {
        main.textContent = 'Версия сайта: ' + WEB_BUILD_LABEL;
        extra.textContent = 'Android-приложение обновляется отдельно';
    }
}

async function checkNativeLiveUpdate(force = false, manual = false) {
    if (!IS_NATIVE_APP) return { status: 'web' };
    // This release channel is built for Android only. Never apply its bundle
    // to a future signed iOS container.
    if (NATIVE_PLATFORM === 'ios') return { status: 'ios-release-required' };
    // TEYES CC3 / Android WebView: автоматический updater.set() немедленно
    // перезапускает WebView. Обновление допускаем ТОЛЬКО по нажатию пользователя.
    if (!manual) return { status: 'manual-only' };
    if (nativeUpdateCheckInFlight) return { status: 'busy' };

    const now = Date.now();
    // На слабом интернете автоматическая OTA-загрузка не должна отбирать
    // скорость у музыки. Ручное обновление пользователь запускает сам.
    if (!force && getNetworkProfile().weak && mainAudio && !mainAudio.paused) {
        return { status: 'deferred' };
    }
    if (!force && nativeLastUpdateCheckAt && (now - nativeLastUpdateCheckAt) < 5 * 60 * 1000) {
        return { status: 'throttled' };
    }

    const updater = nativeUpdaterBridge();
    if (!updater) {
        return { status: 'unavailable', error: 'Модуль обновлений недоступен.' };
    }

    nativeUpdateCheckInFlight = true;
    nativeLastUpdateCheckAt = now;

    try {
        if (typeof updater.notifyAppReady === 'function') {
            await updater.notifyAppReady();
        }

        const meta = await fetchOtaManifest();
        const installedBundleVersion = await getInstalledBundleVersion();
        const installedVersion = installedBundleVersion || String(window.DAG_NATIVE_BUILD_VERSION || 'builtin');
        const latestVersion = String(meta.version);
        const builtInCommit = String(window.DAG_NATIVE_BUILD_COMMIT || '');

        // Свежесобранный APK уже содержит этот же интерфейс; повторный ZIP не нужен.
        const sameBuiltInFiles = !installedBundleVersion && /^[a-f0-9]{40}$/i.test(builtInCommit) &&
            builtInCommit === String(meta.commit || '');
        const order = compareOtaVersions(installedBundleVersion, latestVersion);
        if (sameBuiltInFiles || installedVersion === latestVersion || (order !== null && order >= 0)) {
            return {
                status: 'current',
                installedVersion,
                latestVersion
            };
        }

        if (manual) {
            setManualUpdateButtonState('is-checking', 'Скачиваем обновление…');
        }

        const bundle = await downloadOtaBundle(updater, meta);

        if (manual) {
            setManualUpdateButtonState('is-checking', 'Устанавливаем обновление…');
        }

        // По документации CapacitorUpdater.set() сразу переключает bundle
        // и перезапускает WebView. Код после этой строки может уже не выполниться.
        await updater.set({ id: bundle.id });

        return {
            status: 'updated',
            installedVersion,
            latestVersion: String(meta.version)
        };
    } catch (error) {
        // При временной ошибке разрешаем повторную автоматическую попытку.
        nativeLastUpdateCheckAt = 0;
        console.warn('Native live update skipped:', error);
        return {
            status: 'error',
            error: String(error?.message || error || 'Ошибка обновления')
        };
    } finally {
        nativeUpdateCheckInFlight = false;
    }
}

window.manualUpdateApplication = async function() {
    // Во время музыки ручное обновление тоже не должно внезапно прерывать звук.
    if (IS_NATIVE_APP && mainAudio && !mainAudio.paused && !mainAudio.ended) {
        showNotification('Для обновления сначала нажмите паузу. Музыка не будет прервана без вашего согласия.');
        return;
    }
    setManualUpdateButtonState('is-checking', 'Проверяем обновления…');

    try {
        if (NATIVE_PLATFORM === 'ios') {
            setManualUpdateButtonState('', 'Обновить приложение');
            showNotification('Для нативной версии iPhone требуется отдельная подписанная iOS-сборка. Android OTA к ней не применяется.');
            return;
        }
        // В веб/PWA ничего не скачиваем как APK: обновляем Service Worker
        // и перезагружаем приложение с актуальными файлами сайта.
        if (!IS_NATIVE_APP) {
            // Сначала убеждаемся, что сервер доступен. При отсутствии сети
            // офлайн-оболочку не трогаем и не ломаем проигрывание музыки.
            // Bound network checks so Windows PWA never spins indefinitely
            // while a CDN, captive portal or DNS resolver is unavailable.
            const probe = new AbortController();
            const probeTimeout = setTimeout(() => probe.abort(), 7500);
            let response;
            try {
                response = await fetch('/index.php?ota-check=' + Date.now(), {
                    cache: 'no-store',
                    headers: { 'Cache-Control': 'no-cache' },
                    signal: probe.signal
                });
            } finally {
                clearTimeout(probeTimeout);
            }
            if (!response.ok) throw new Error('Сервер обновлений недоступен: HTTP ' + response.status);

            // SW check can continue, but must not block a manual PWA refresh.
            const registration = await Promise.race([
                serviceWorkerRegistrationPromise,
                new Promise(resolve => setTimeout(() => resolve(null), 1400))
            ]);
            if (registration && typeof registration.update === 'function') {
                try {
                    await Promise.race([
                        registration.update(),
                        new Promise(resolve => setTimeout(resolve, 1500))
                    ]);
                } catch (error) {
                    console.warn('Service Worker update failed; refreshing site assets directly:', error);
                }
            }

            setManualUpdateButtonState('is-checking', 'Применяем обновление…');
            // Do NOT delete old PWA shell caches before reloading. If DNS or
            // a partial FTP deployment fails, the existing working shell must
            // stay available. Service Worker installs/activates a verified
            // replacement and retires obsolete shell versions itself.
            // Audio cache and user data are never modified here.
            const url = new URL(window.location.href);
            url.searchParams.set('update', Date.now().toString());
            window.location.replace(url.toString());
            return;
        }

        const result = await checkNativeLiveUpdate(true, true);
        if (result.status === 'updated') return;
        if (result.status === 'current' || result.status === 'throttled') {
            await refreshAppVersionInfo();
            setManualUpdateButtonState('is-current', 'Файлы уже обновлены');
            showNotification('В приложении уже установлены актуальные файлы плеера.');
            setTimeout(() => setManualUpdateButtonState('', 'Обновить приложение'), 2600);
            return;
        }
        if (result.status === 'busy') {
            setManualUpdateButtonState('is-ready', 'Обновление уже выполняется');
            return;
        }
        if (result.status === 'unavailable') {
            setManualUpdateButtonState('is-error', 'Повторить обновление');
            showNotification('Встроенное обновление файлов недоступно в этой сборке. Новая сборка доступна по кнопке «Скачать APK».');
            return;
        }
        throw new Error(result.error || 'Не удалось проверить обновление');
    } catch (error) {
        console.error('Manual OTA update failed:', error);
        setManualUpdateButtonState('is-error', 'Повторить обновление');
        recordConnectivityFailure(error);
        showNotification('Онлайн-обновление не выполнено. ' + explainConnectionFailure(error));
    }
};

// Use the device's browser to download the verified first-party APK
// attachment. Never pass APK bytes into the WebView as a navigation.
let androidApkSigningConflict = false;
function isAndroidApkSigningMismatch(error) {
    const message = String(error?.message || error || '');
    return /(?:подпис[^.\n]{0,80}не совпад|signature[^.\n]{0,80}(?:mismatch|does not match|different)|signing.certificat[^.\n]{0,80}different|INSTALL_FAILED_UPDATE_INCOMPATIBLE)/i.test(message);
}

async function recoverAndroidSigningMismatch() {
    androidApkSigningConflict = true;
    setManualUpdateButtonState('is-checking', 'Проверяем веб-обновление…');
    const update = await checkNativeLiveUpdate(true, true);
    if (update.status === 'updated') return;
    setManualUpdateButtonState('is-error', 'Требуется совместимый APK');
    const status = update.status === 'current'
        ? 'Интерфейс уже обновлён.'
        : 'Веб-обновление недоступно: ' + String(update.error || update.status || '').slice(0,100) + '.';
    showNotification('Подпись APK отличается от установленной. ' + status +
        ' Не удаляйте приложение до сохранения локальных данных. Для замены APK нужна исходная подпись.');
}

let explicitApkDownloadBusy = false;
function setApkDownloadLabel(label, busy) {
    const link = document.getElementById('android-apk-download-btn');
    if (!link) return;
    link.setAttribute('aria-disabled', String(busy));
    const icon = document.createElement('i');
    icon.className = 'fab fa-android';
    link.replaceChildren(icon, document.createTextNode(' ' + label));
}
// The explicit download is distinct from installing an update: it works
// even when the same APK version is already installed.
async function downloadLatestAndroidApk() {
    if (explicitApkDownloadBusy) return;
    explicitApkDownloadBusy = true;
    setApkDownloadLabel('Проверяем последнюю версию…', true);
    try {
        const bridge = window.DAG_NATIVE_BRIDGE;
        const download = bridge?.apkInstaller?.download;
        if (typeof download === 'function') {
            try {
                const result = await download();
                if (result?.status === 'saved') {
                    showNotification('APK ' + (result.version || '') + ' сохранён: ' +
                        (result.location || 'Загрузки') + '.');
                    return;
                }
                if (result?.status === 'cancelled') return;
                throw new Error('Загрузчик не подтвердил сохранение файла');
            } catch (error) {
                // An older native APK can receive OTA JS before its new
                // Android plugin is installed. Keep a compatible fallback.
                if (!/not implemented|unimplemented|not available|not found|does not exist|not a function/i.test(String(error?.message || error))) {
                    showConfirm('Не удалось сохранить APK: ' +
                        String(error?.message || error).slice(0,180) +
                        '. Открыть резервную загрузку в браузере?', () => openApkBrowserFallback());
                    return;
                }
            }
        }
        await openApkBrowserFallback();
    } catch (error) {
        showNotification('Не удалось открыть загрузку APK. Адрес: ' + ANDROID_APK_DOWNLOAD_URL);
    } finally {
        explicitApkDownloadBusy = false;
        setApkDownloadLabel('Скачать APK', false);
    }
}
async function openApkBrowserFallback() {
    const open = window.DAG_NATIVE_BRIDGE?.openExternal;
    if (typeof open !== 'function') {
        showNotification('Откройте ' + ANDROID_APK_DOWNLOAD_URL + ' в браузере Android.');
        return;
    }
    try { await open({url: ANDROID_APK_DOWNLOAD_URL}); }
    catch (error) {
        try { await open({url: ANDROID_APK_FALLBACK_URL}); }
        catch (_) { showNotification('Не удалось открыть браузер. Адрес APK: ' + ANDROID_APK_DOWNLOAD_URL); }
    }
}

async function openAndroidApkDownload() {
    if (androidApkSigningConflict) {
        showNotification('Этот APK не обновит установленную версию: подписи различаются. Сначала сохраните локальные данные.');
        return;
    }
    if (IS_NATIVE_APP && NATIVE_PLATFORM !== 'android') return;
    if (IS_NATIVE_APP) {
        const info = await getNativeAppInfoSafe();
        if (info.id && info.id !== 'ru.dagstudio.player.preview') {
            showNotification('Preview APK не заменяет основное приложение с другой подписью. Нужен APK вашего выпуска.');
            return;
        }
        const open = window.DAG_NATIVE_BRIDGE?.openExternal;
        if (typeof open !== 'function') {
            showNotification('Откройте ' + ANDROID_APK_DOWNLOAD_URL + ' в браузере Android.');
            return;
        }
        try {
            await open({url: ANDROID_APK_DOWNLOAD_URL});
        } catch (error) {
            try { await open({url: ANDROID_APK_FALLBACK_URL}); }
            catch (fallbackError) {
                showNotification('Не удалось открыть браузер. Адрес APK: ' + ANDROID_APK_DOWNLOAD_URL);
            }
        }
    } else {
        window.location.assign(ANDROID_APK_DOWNLOAD_URL);
    }
}


// --- Unified update notifications: web/PWA, Android APK and signed OTA. ---
// Detection is read-only. It must never pause audio, download an APK or apply
// an OTA bundle until the listener explicitly presses "Обновить".
const DAG_UPDATE_POLL_MS = 4 * 60 * 1000;

const DAG_UPDATE_DISMISS_KEY = 'dag_update_dismissed_session_v1';
let offeredUpdate = null;
let updateProbePromise = null;
let updateProbeAt = 0;
let updateActionInProgress = false;

function webCommitChanged(installed, latest) {
    return /^[a-f0-9]{40}$/i.test(String(installed || '')) &&
        /^[a-f0-9]{40}$/i.test(String(latest || '')) &&
        installed.toLowerCase() !== latest.toLowerCase();
}

function nativeOtaChanged(installedBundle, builtInCommit, meta) {
    if (!validOtaManifest(meta)) return false;
    if (installedBundle) {
        const order = compareOtaVersions(installedBundle, meta.version);
        return order !== null && order < 0;
    }
    const current = String(builtInCommit || '');
    const remote = String(meta.commit || '');
    // Never overwrite an APK whose source files already match the OTA release.
    return /^[a-f0-9]{40}$/i.test(current) && /^[a-f0-9]{40}$/i.test(remote)
        && current.toLowerCase() !== remote.toLowerCase();
}

async function findAvailableAppUpdate() {
    if (!IS_NATIVE_APP) {
        const loaded = document.querySelector('meta[name="dag-build-commit"]')?.getAttribute('content') || '';
        if (!/^[a-f0-9]{40}$/i.test(loaded)) return null;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
            const result = await fetch('/deploy-version.txt?t=' + Date.now(), {
                cache: 'no-store',
                headers: { 'Cache-Control': 'no-cache' },
                signal: controller.signal
            });
            if (!result.ok) return null;
            const latest = (await result.text()).trim();
            if (!webCommitChanged(loaded, latest)) return null;
            return {
                kind: 'web',
                key: 'web:' + latest,
                version: 'Сборка ' + latest.slice(0, 7),
                message: 'Новая версия сайта готова. При обновлении загрузятся изменённые файлы; сохранённая музыка и настройки останутся.'
            };
        } finally {
            clearTimeout(timeout);
        }
    }
    if (NATIVE_PLATFORM !== 'android') return null;

    const updater = nativeUpdaterBridge();
    if (updater && typeof updater.current === 'function') {
        try {
            const meta = await fetchOtaManifest();
            const installed = await getInstalledBundleVersion();
            if (nativeOtaChanged(installed, window.DAG_NATIVE_BUILD_COMMIT, meta)) {
                return {
                    kind: 'ota',
                    key: 'ota:' + meta.version,
                    version: 'OTA ' + meta.version,
                    message: 'Обновление веб-части Android без скачивания полного APK. Музыка, плейлисты и настройки останутся.'
                };
            }
        } catch (error) {
            console.warn('OTA check unavailable:', error);
        }
        return null;
    }

    // Older builds without a file updater may still install a compatible APK.
    // Native Java compares versionCode, checks the trusted HTTPS origin, and
    // does not download APK bytes during this availability probe.
    const installer = window.DAG_NATIVE_BRIDGE?.apkInstaller;
    const appInfo = await getNativeAppInfoSafe();
    // Preview and production are different Android package IDs. The signed
    // Preview APK cannot replace ru.dagstudio.player and should never be
    // advertised as an in-place update to the production package.
    const apkPackageMatches = !appInfo.id || appInfo.id === 'ru.dagstudio.player.preview';
    if (apkPackageMatches && installer && typeof installer.check === 'function') {
        try {
            const apk = await installer.check();
            if (apk?.channel === 'signature-mismatch') {
                androidApkSigningConflict = true;
            }
            if (apk?.available) return {
                kind: 'apk',
                key: 'apk:' + String(apk.version || ''),
                version: String(apk.version || 'Android'),
                message: 'Новая версия Android требует полного APK и подтверждения установки. Установлена: ' + String(apk.installedVersion || appInfo.version || 'Android') +
                    '. Доступна: ' + String(apk.version || 'Android') +
                    '. После загрузки подтвердите замену приложения в системном установщике.'
            };
        } catch (error) {
            console.warn('Android update availability unavailable:', error);
        }
    }

    return null;
}

function presentAvailableAppUpdate(update) {
    if (!update?.key) return;
    const modal = document.getElementById('app-update-modal');
    if (!modal || updateActionInProgress) return;
    try {
        if (sessionStorage.getItem(DAG_UPDATE_DISMISS_KEY) === update.key) return;
    } catch (error) {}
    if (modal.classList.contains('show') && offeredUpdate?.key === update.key) return;
    offeredUpdate = update;
    const version = document.getElementById('app-update-available-version');
    const message = document.getElementById('app-update-available-message');
    if (version) version.textContent = update.version;
    if (message) message.textContent = update.message;
    const button = document.getElementById('app-update-apply-btn');
    if (button) { button.disabled = false; button.textContent = 'Обновить'; }
    modal.classList.add('show');
    button?.focus();
    setManualUpdateButtonState('is-ready', 'Доступно обновление');
}

window.dismissAvailableAppUpdate = function() {
    const modal = document.getElementById('app-update-modal');
    if (offeredUpdate?.key) {
        try { sessionStorage.setItem(DAG_UPDATE_DISMISS_KEY, offeredUpdate.key); } catch (error) {}
    }
    modal?.classList.remove('show');
};

window.applyAvailableAppUpdate = async function() {
    if (!offeredUpdate || updateActionInProgress) return;
    if (playbackWanted || (mainAudio && !mainAudio.paused && !mainAudio.ended)) {
        showNotification('Для обновления сначала поставьте музыку на паузу. Воспроизведение не прервётся автоматически.');
        return;
    }
    updateActionInProgress = true;
    const button = document.getElementById('app-update-apply-btn');
    if (button) { button.disabled = true; button.textContent = 'Обновляем…'; }
    try {
        if (offeredUpdate.kind === 'web') {
            document.getElementById('app-update-modal')?.classList.remove('show');
            await window.manualUpdateApplication();
            return;
        }
        if (offeredUpdate.kind === 'apk') {
            const installer = window.DAG_NATIVE_BRIDGE?.apkInstaller;
            if (!installer || typeof installer.install !== 'function') throw new Error('Модуль установки APK недоступен');
            const outcome = await installer.install();
            if (outcome?.status === 'current') {
                document.getElementById('app-update-modal')?.classList.remove('show');
                showNotification('Последняя версия Android уже установлена.');
            } else if (outcome?.status === 'installer-opened') {
                // Installer confirmation takes place outside the WebView. Do
                // not show the same prompt again until the next app session;
                // a restarted app will compare Android versionCode afresh.
                try { sessionStorage.setItem(DAG_UPDATE_DISMISS_KEY, offeredUpdate.key); } catch (error) {}
                document.getElementById('app-update-modal')?.classList.remove('show');
                showNotification('Подтвердите установку в системном окне Android. Если Android предложит создать второе приложение, отмените установку.');
            } else {
                throw new Error('Не удалось запустить установку APK');
            }
            return;
        }
        if (offeredUpdate.kind === 'ota') {
            const result = await checkNativeLiveUpdate(true, true);
            if (result.status === 'updated') return; // updater.set() reloads WebView
            if (result.status === 'current') {
                document.getElementById('app-update-modal')?.classList.remove('show');
                showNotification('Обновление уже установлено.');
                return;
            }
            throw new Error(result.error || 'Не удалось применить OTA');
        }
    } catch (error) {
        if (offeredUpdate?.kind === 'apk' && isAndroidApkSigningMismatch(error)) {
            document.getElementById('app-update-modal')?.classList.remove('show');
            await recoverAndroidSigningMismatch();
            return;
        }
        recordConnectivityFailure(error);
        const reason = String(error?.message || error || 'Ошибка обновления').slice(0,180);
        if (offeredUpdate?.kind === 'apk') {
            showConfirm('Встроенная установка APK не выполнена: ' + reason +
                '. Открыть последнюю подписанную Preview APK из GitHub в браузере?',
                function() { openAndroidApkDownload(); });
        } else showNotification('Обновление не выполнено. ' + explainConnectionFailure(error));
    } finally {
        updateActionInProgress = false;
        if (button) { button.disabled = false; button.textContent = 'Обновить'; }
    }
};

async function offerNativeUpdateOnLaunch(force = false) {
    // Availability is a small metadata request, not a download or reload.
    // Keep checking even during continuous Wave playback; only applying the
    // update is blocked while audio is playing.
    if (document.hidden || navigator.onLine === false || updateActionInProgress) return;
    if (updateProbePromise) return updateProbePromise;
    if (!force && Date.now() - updateProbeAt < DAG_UPDATE_POLL_MS) return;
    updateProbeAt = Date.now();
    updateProbePromise = (async () => {
        try {
            const update = await findAvailableAppUpdate();
            if (update) presentAvailableAppUpdate(update);
        } catch (error) {
            // Weak networks must not lock the interface or interrupt playback.
            console.warn('Automatic update check unavailable:', error);
        }
    })();
    try { await updateProbePromise; }
    finally { updateProbePromise = null; }
}

let serviceWorkerRegistrationPromise = Promise.resolve(null);
if (!IS_NATIVE_APP && 'serviceWorker' in navigator) {
    serviceWorkerRegistrationPromise = navigator.serviceWorker
            .register('/sw.js?v=2426', { scope: '/', updateViaCache: 'none' })
        .then(function(registration) {
            registration.update().catch(function() {});
            return registration;
        })
        .catch(function(error) {
            console.warn('Service Worker registration failed:', error);
            return null;
        });

    navigator.serviceWorker.addEventListener('controllerchange', function() {
        // Never reload playing music without user consent. The deployment
        // version probe will offer the new shell in the update dialog.
        offerNativeUpdateOnLaunch(true).catch(() => {});
    });
}

// --- GLOBAL VARIABLES ---
let currentUser = null;
let nativeApiReachable = true;
let isRegMode = false; 
let playlists = [];
const favoriteToggleInFlight = new Set(); 
let playlist = []; 
let searchPlaylistCache = []; 
let currentIndex = -1;
// Browsing UI lists must not change the current playback context.
let playbackPlaylist = [];
let playbackTab = 'search';
let playbackWanted = false;
const PLAYBACK_QUEUE_KEY = 'dag_playback_queue_v1';
let playbackQueue = [];
try { const data = JSON.parse(localStorage.getItem(PLAYBACK_QUEUE_KEY) || '[]');
    if (Array.isArray(data)) playbackQueue = data.filter(t => t?.url).slice(0, 50);
} catch (e) {}
let lastManualPauseAt = 0;
let currentTab = 'search';
let searchTimeout; 
let selectedTrackForSave = null;
let activePlIdForUpload = null;
let wakeLock = null;
let editingPlaylistId = null;
const PLAYLIST_ICON_OPTIONS = Object.freeze([
    ['music','Музыка'],['heart','Любимые'],['star','Избранное'],
    ['headphones','Наушники'],['car-side','В дорогу'],['mountain','Кавказ'],
    ['fire','Энергия'],['moon','Вечер'],['sun','Лето'],
    ['bolt','Хиты'],['compact-disc','Ретро'],['radio','Радио'],
    ['leaf','Спокойствие'],['guitar','Гитара'],['globe','Мир'],
    ['drum','Ритм'],['microphone','Вокал'],['list','Список']
]);
function playlistIconName(value) {
    return PLAYLIST_ICON_OPTIONS.some(([name])=>name===value)?value:'music';
}
function playlistCoverUrl(value){
    const path=String(value||'').replace(/^\//,'');
    if(!/^images\/playlist-covers\/[a-f0-9]{32}\.(?:jpg|png|webp)$/i.test(path))return '';
    return IS_NATIVE_APP?appServerUrl('/'+path):'/'+path;
}
function renderPlaylistIconPicker(id) {
    const container=document.getElementById('tm-playlist-icons');
    if(!container)return;
    const selected=playlistIconName(playlists.find(p=>String(p.id)===String(id))?.icon);
    container.replaceChildren();
    for(const [icon,label] of PLAYLIST_ICON_OPTIONS){
        const button=document.createElement('button');
        button.type='button';
        button.className='playlist-icon-choice';
        button.title=label;
        button.setAttribute('aria-label',label);
        button.setAttribute('aria-pressed',String(icon===selected));
        button.dataset.icon=icon;
        const image=document.createElement('i');
        image.className='fas fa-'+icon;
        image.setAttribute('aria-hidden','true');
        button.appendChild(image);
        button.addEventListener('click',()=>savePlaylistIcon(id,icon));
        container.appendChild(button);
    }
    const preview=document.getElementById('tm-playlist-icon-preview');
    if(preview)preview.className='fas fa-'+selected;
}
async function savePlaylistIcon(id,icon) {
    const choice=playlistIconName(icon);
    if(!currentUser||!playlists.some(p=>String(p.id)===String(id)))return false;
    const picker=document.getElementById('tm-playlist-icons');
    picker?.querySelectorAll('button').forEach(button=>button.disabled=true);
    try {
        const response=await api('update_playlist_icon',{id,icon:choice});
        if(!response?.success){
            showNotification(response?.error||'Иконка не сохранена');
            return false;
        }
        const pl=playlists.find(p=>String(p.id)===String(id));
        if(pl)pl.icon=choice;
        saveOfflinePlaylistsSnapshot(playlists);
        renderPlaylistIconPicker(id);
        window.dispatchEvent(new Event('dag-playlists-updated'));
        return true;
    } catch(error){
        showNotification('Не удалось сохранить иконку');
        return false;
    } finally {
        picker?.querySelectorAll('button').forEach(button=>button.disabled=false);
    }
}


let currentSearchQuery = '';
let currentSearchPage = 1;
let isSearchLoading = false;
let hasMoreSearchResults = true;

let isShuffle = false;
let isRepeat = false;

// Optional continuous radio after a saved playlist finishes.
// Stored on-device so OTA updates and APK restarts preserve the choice.
const SMART_RADIO_KEY = 'dag_smart_radio_v1';
let smartRadioEnabled = localStorage.getItem(SMART_RADIO_KEY) !== 'off';
let smartRadioBusy = false;
let smartRadioRequestSerial = 0;
let smartRadioSearchCursor = 0;
let smartRadioPrefetch = null;
const smartShufflePlayed = new Set();


// ПРЕДОТВРАЩЕНИЕ УТЕЧЕК ПАМЯТИ
let currentBlobUrl = null; 
let playWatchdog = null; 
window.skipCounter = 0; // Для предотвращения бесконечного скипа

const SEARCH_HISTORY_KEY = 'dag_search_history';

const colorThemes = {
    khaib: {main:'#B77380',dark:'#673E49',rgb:'183, 115, 128',img:'images/cover.png',logo:'images/khaib-mark.svg'},
    rainbow: {main:'#B77380',dark:'#673E49',rgb:'183, 115, 128',img:'images/cover.png',logo:'images/khaib-mark.svg'},
    brown: {main:'#B77380',dark:'#673E49',rgb:'183, 115, 128',img:'images/cover.png',logo:'images/khaib-mark.svg'},
    red: {main:'#B96371',dark:'#7A3E4D',rgb:'185, 99, 113',img:'images/r.png',logo:'images/khaib-mark-red.svg'},
    green: {main:'#729C83',dark:'#466854',rgb:'114, 156, 131',img:'images/z.png',logo:'images/khaib-mark-green.svg'},
    blue: {main:'#7394B8',dark:'#45617E',rgb:'115, 148, 184',img:'images/s.png',logo:'images/khaib-mark-blue.svg'},
    purple: {main:'#9D85B5',dark:'#675179',rgb:'157, 133, 181',img:'images/f.png',logo:'images/khaib-mark-purple.svg'},
};

// Android APK with Media3 uses a native decoder; browsers and older APKs keep HTML5 audio.
const NATIVE_MEDIA3_ACTIVE = IS_NATIVE_APP && window.DAG_MEDIA3_ENABLED === true &&
    typeof window.DAGNativeAudioAdapter === 'function';
const mainAudio = NATIVE_MEDIA3_ACTIVE
    ? new window.DAGNativeAudioAdapter()
    : document.getElementById('main-audio');
if (mainAudio) {
    mainAudio.preload = 'auto';
    // Для обычного HTML5-воспроизведения crossOrigin не нужен: весь внешний
    // звук и так идёт через наш proxy.php. На старых Android/WebView этот флаг
    // способен ломать локальные file/content URL и добавлять лишнюю CORS-проверку.
    mainAudio.removeAttribute('crossorigin');
}

const AUDIO_COMPAT_PROFILE = (function() {
    const ua = navigator.userAgent || '';
    const androidMatch = ua.match(/Android\s+(\d+)(?:\.(\d+))?/i);
    const androidMajor = androidMatch ? Number(androidMatch[1]) : 0;
    const android = /Android/i.test(ua);
    const webView = android && (/\bwv\b/i.test(ua) || /;\s*wv\)/i.test(ua) ||
        (/Version\/4\.0/i.test(ua) && /Chrome\//i.test(ua)));
    // Большая часть автомагнитол работает либо на старом Android, либо на
    // системном WebView. Здесь приоритет — надёжный HTML5 Audio без WebAudio.
    // Old Android WebViews need an immediate full (200) stream and shorter retry.
    // Modern CC3 WebViews should keep HTTP byte ranges: full 200 on every start
    // blocks efficient seeking and forces whole-file refetch on reconnect.
    const chromeMatch = ua.match(/(?:Chrome|Chromium)\/(\d+)/i);
    const chromeMajor = chromeMatch ? Number(chromeMatch[1]) : 0;
    const fullFileFallback = !NATIVE_MEDIA3_ACTIVE && android && ((androidMajor > 0 && androidMajor <= 9) ||
        (webView && chromeMajor > 0 && chromeMajor < 92));
    // Keep the EQ guard on all WebViews: WebAudio can break their media element.
    const legacyAndroid = android && (webView || (androidMajor > 0 && androidMajor <= 10));
    return { android, androidMajor, webView, legacyAndroid, fullFileFallback };
})();

// One tap starts Wave discovery AND primes the existing HTML5 audio element
// before the asynchronous music-source search. Browsers may reject an
// unmuted .play() invoked only after the network request has completed.
// A very small, genuinely silent PCM clip is played inside the user's click;
// the actual song replaces its source when discovery finishes. Native Media3
// is unchanged. No additional audio element or second music engine is created.
let waveGestureSilentUrl='';
function waveGestureSilence(){
    if(waveGestureSilentUrl)return waveGestureSilentUrl;
    const samples=8000*18,bytes=new Uint8Array(44+samples),view=new DataView(bytes.buffer);
    const put=(at,value)=>{for(let i=0;i<value.length;i++)bytes[at+i]=value.charCodeAt(i);};
    put(0,'RIFF');view.setUint32(4,36+samples,true);put(8,'WAVE');
    put(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);
    view.setUint16(22,1,true);view.setUint32(24,8000,true);
    view.setUint32(28,8000,true);view.setUint16(32,1,true);
    view.setUint16(34,8,true);put(36,'data');view.setUint32(40,samples,true);
    bytes.fill(128,44);
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)
        binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    waveGestureSilentUrl='data:audio/wav;base64,'+btoa(binary);
    return waveGestureSilentUrl;
}
function primeWaveAudioFromClick(forCollection=false){
    // Called synchronously by openStudioWave(), which is invoked by a real tap.
    if(NATIVE_MEDIA3_ACTIVE||navigator.onLine===false||playbackWanted||
        (!forCollection&&playbackPlaylist[currentIndex])||!mainAudio?.paused)return;
    try{
        mainAudio.src=waveGestureSilence();
        mainAudio.loop=true;
        mainAudio.preload='auto';
        playbackWanted=true;
        const attempt=mainAudio.play();
        if(attempt&&typeof attempt.catch==='function')attempt.catch(()=>{
            // The normal first-song path will still attempt playback.
            recordPlayerEvent('wave-gesture-prime-unavailable');
        });
    }catch(error){
        recordPlayerEvent('wave-gesture-prime-unavailable');
    }
}
function requestAudioPlay() {
    try {
        const result = mainAudio.play();
        // Старые WebView (особенно магнитолы) возвращают undefined вместо Promise.
        if (result && typeof result.then === 'function') return result;
        return Promise.resolve();
    } catch (error) {
        return Promise.reject(error);
    }
}

function clearPlaybackWatchdog() {
    if (playWatchdog) {
        clearTimeout(playWatchdog);
        playWatchdog = null;
    }
}

function armPlaybackWatchdog(token, reason) {
    clearPlaybackWatchdog();
    // Leave ongoing Media3 buffering to the decoder and progress supervisor.
    if (!playbackWanted) return;
    const net = getNetworkProfile();
    const track = playbackPlaylist[currentIndex];
    if (track?._awaitingNextStart && !track._playingFromCache &&
        isRemoteMediaUrl(track.url) && !pendingResumeTime) {
        // Only a completely empty handoff gets a short deadline. A decoder
        // building its initial reserve stays under the normal stall policy.
        playWatchdog = setTimeout(() => {
            if (token !== currentPlaybackToken || !playbackWanted || mainAudio.ended ||
                playbackPlaylist[currentIndex] !== track || !track._awaitingNextStart) return;
            if (!document.hidden && navigator.onLine !== false &&
                !mainAudio._suppressed && mainAudio.currentTime === 0 &&
                mainAudio.readyState < 3 && !mainAudio.buffered.length &&
                (!NATIVE_MEDIA3_ACTIVE || mainAudio._state === 'buffering')) {
                recoverCurrentStream('empty-next-start');
            }
        }, net.veryWeak ? 20000 : (net.weak ? 14000 : 10000));
        return;
    }
    if (NATIVE_MEDIA3_ACTIVE) return;
    // Do not wait 25 seconds to detect a dead first-byte response on a
    // healthy link; weak networks keep a generous, non-destructive budget.
    let timeout = net.veryWeak ? 55000 : (net.weak ? 39000 : 18000);

    if (AUDIO_COMPAT_PROFILE.fullFileFallback) {
        // На действительно старой магнитоле не крутим загрузку десятки секунд:
        // быстро переходим на совместимый no-Range поток.
        timeout = net.veryWeak ? 55000 : (net.weak ? 39000 : 17000);
    }

    playWatchdog = setTimeout(function() {
        if (token !== currentPlaybackToken || mainAudio.ended || !playbackWanted) return;
        if (mainAudio.readyState < 3 || mainAudio.currentTime <= 0) {
            // Если playbackWanted=true, пользователь не нажимал паузу.
            // Зависший WebView иногда выставляет paused=true самостоятельно.
            // A slowly growing buffer is useful data, not a dead stream.
            if (!playbackIsFrozen()) {
                armPlaybackWatchdog(token, reason);
                return;
            }
            recoverCurrentStream(reason || 'startup-timeout');
        }
    }, timeout);
}

const connectionInfo = navigator.connection || navigator.mozConnection || navigator.webkitConnection;

// --- DAGSTUDIO SOUND / ЭКВАЛАЙЗЕР ---
const EQ_STORAGE_KEY = 'dag_equalizer_v1';
const EQ_LIMITER_KEY = 'dag_eq_soft_level_v1';
const EQ_BANDS = [
    { f: 60, label: '60 Гц', type: 'lowshelf' },
    { f: 150, label: '150 Гц', type: 'peaking' },
    { f: 400, label: '400 Гц', type: 'peaking' },
    { f: 1000, label: '1 кГц', type: 'peaking' },
    { f: 2400, label: '2.4 кГц', type: 'peaking' },
    { f: 6000, label: '6 кГц', type: 'peaking' },
    { f: 12000, label: '12 кГц', type: 'highshelf' }
];
const EQ_PRESETS = {
    flat:    { label: 'Ровный', gains: [0, 0, 0, 0, 0, 0, 0] },
    bass:    { label: 'Бас', gains: [7, 5, 2, 0, -1, -2, -2] },
    vocal:   { label: 'Вокал', gains: [-2, -1, 0, 3, 5, 3, 1] },
    rock:    { label: 'Рок', gains: [4, 2, -1, 1, 3, 4, 3] },
    car:     { label: 'В автомобиле', gains: [4, 3, 0, 1, 2, 1, -1] },
    electro: { label: 'Электро', gains: [6, 4, 0, -1, 2, 5, 6] }
};

let eqState = {
    enabled: true,
    preset: 'flat',
    gains: [...EQ_PRESETS.flat.gains]
};
let eqAudioContext = null;
let eqSourceNode = null;
let eqFilters = [];
let eqMasterGain = null;
let eqDynamicsCompressor = null;
let eqGraphReady = false;
let eqGraphFailed = false;
let nativeEqualizerRestored = false;

function loadEqualizerState() {
    try {
        const saved = JSON.parse(localStorage.getItem(EQ_STORAGE_KEY) || 'null');
        if (saved && Array.isArray(saved.gains) && saved.gains.length === EQ_BANDS.length) {
            eqState.enabled = saved.enabled !== false;
            eqState.preset = saved.preset || 'custom';
            eqState.gains = saved.gains.map(value => Math.max(-12, Math.min(12, Number(value) || 0)));
        }
    } catch (error) {}
}
loadEqualizerState();

function saveEqualizerState() {
    try { localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(eqState)); } catch (error) {}
    window.DAG_PROFILE_SYNC?.change('equalizer',eqState);
}

function applyEqualizerState() {
    if (NATIVE_MEDIA3_ACTIVE) {
        window.DAG_NATIVE_BRIDGE.audioPlayer.equalizer({
            enabled: !!eqState.enabled, gains: eqState.gains
        }).catch(error => console.warn('Native equalizer unavailable:', error));
        return;
    }
    if (!eqGraphReady || !eqFilters.length) return;
    eqFilters.forEach((filter, index) => {
        const gain = eqState.enabled ? Number(eqState.gains[index] || 0) : 0;
        try {
            filter.gain.setTargetAtTime(gain, eqAudioContext.currentTime, 0.025);
        } catch (error) {
            filter.gain.value = gain;
        }
    });
    if(eqDynamicsCompressor){
        const enabled=localStorage.getItem(EQ_LIMITER_KEY)==='on';
        eqDynamicsCompressor.threshold.setTargetAtTime(enabled?-18:0,eqAudioContext.currentTime,.03);
        eqDynamicsCompressor.ratio.setTargetAtTime(enabled?3:1,eqAudioContext.currentTime,.03);
    }
    if (eqMasterGain) {
        const activeBoost = eqState.enabled ? Math.max(...eqState.gains, 0) : 0;
        const compensation = activeBoost >= 6 ? 0.72 : (activeBoost >= 3 ? 0.84 : 0.96);
        try {
            eqMasterGain.gain.setTargetAtTime(compensation, eqAudioContext.currentTime, 0.025);
        } catch (error) {
            eqMasterGain.gain.value = compensation;
        }
    }
}

function restoreNativeEqualizerAfterPlaybackStart() {
    // Android creates the Media3 audio session on first playback. Restoring
    // the saved preset before that point would start its media service while idle.
    if (!NATIVE_MEDIA3_ACTIVE || nativeEqualizerRestored) return;
    nativeEqualizerRestored = true;
    applyEqualizerState();
}

async function ensureEqualizerGraph() {
    if (NATIVE_MEDIA3_ACTIVE) { applyEqualizerState(); return true; }
    if (!mainAudio || eqGraphFailed) return false;

    // Не подключаем MediaElementSource на старых Android/WebView. Если создание
    // WebAudio-графа там завершится наполовину, <audio> может стать полностью
    // беззвучным до перезагрузки страницы.
    if (AUDIO_COMPAT_PROFILE.legacyAndroid) {
        eqGraphFailed = true;
        return false;
    }
    if (eqGraphReady && eqAudioContext) {
        if (eqAudioContext.state === 'suspended') {
            try { await eqAudioContext.resume(); } catch (error) {}
        }
        return true;
    }

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
        eqGraphFailed = true;
        return false;
    }

    try {
        eqAudioContext = new AudioContextCtor();
        eqSourceNode = eqAudioContext.createMediaElementSource(mainAudio);
        eqFilters = EQ_BANDS.map((band) => {
            const filter = eqAudioContext.createBiquadFilter();
            filter.type = band.type;
            filter.frequency.value = band.f;
            if (band.type === 'peaking') filter.Q.value = 1.05;
            filter.gain.value = 0;
            return filter;
        });
        eqMasterGain = eqAudioContext.createGain();
        eqMasterGain.gain.value = 0.96;

        let node = eqSourceNode;
        eqFilters.forEach((filter) => {
            node.connect(filter);
            node = filter;
        });
        eqDynamicsCompressor=eqAudioContext.createDynamicsCompressor();
        eqDynamicsCompressor.threshold.value=0;
        eqDynamicsCompressor.knee.value=14;
        eqDynamicsCompressor.ratio.value=1;
        eqDynamicsCompressor.attack.value=.012;
        eqDynamicsCompressor.release.value=.25;
        node.connect(eqDynamicsCompressor);
        eqDynamicsCompressor.connect(eqMasterGain);
        eqMasterGain.connect(eqAudioContext.destination);

        eqGraphReady = true;
        applyEqualizerState();

        if (eqAudioContext.state === 'suspended') {
            try { await eqAudioContext.resume(); } catch (error) {}
        }
        return true;
    } catch (error) {
        console.warn('Equalizer unavailable:', error);
        eqGraphFailed = true;
        return false;
    }
}

function renderEqualizer() {
    const bands = document.getElementById('eq-bands');
    const power = document.getElementById('eq-power-btn');
    const level=document.getElementById('eq-level-switch');
    const note=document.getElementById('eq-level-note');
    if(level){level.checked=localStorage.getItem(EQ_LIMITER_KEY)==='on';
       level.disabled=NATIVE_MEDIA3_ACTIVE;}
    if(note)note.textContent=NATIVE_MEDIA3_ACTIVE?
       'Встроенный Media3 на Android пока не поддерживает этот режим.':
       'Ограничивает пики. Не является полной LUFS-нормализацией.';
    if (!bands || !power) return;

    power.classList.toggle('active', !!eqState.enabled);
    power.setAttribute('aria-pressed', eqState.enabled ? 'true' : 'false');

    bands.innerHTML = '';
    EQ_BANDS.forEach((band, index) => {
        const row = document.createElement('div');
        row.className = 'eq-band';

        const label = document.createElement('div');
        label.className = 'eq-band-label';
        label.textContent = band.label;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '-12';
        slider.max = '12';
        slider.step = '1';
        slider.value = String(eqState.gains[index] || 0);
        slider.className = 'eq-slider';
        slider.dataset.eqIndex = String(index);

        const value = document.createElement('div');
        value.className = 'eq-band-value';
        const renderValue = () => {
            const num = Number(slider.value || 0);
            value.textContent = (num > 0 ? '+' : '') + num + ' дБ';
        };
        renderValue();

        slider.addEventListener('input', async () => {
            eqState.gains[index] = Number(slider.value || 0);
            eqState.preset = 'custom';
            renderValue();
            saveEqualizerState();
            updateEqualizerPresetButtons();
            await ensureEqualizerGraph();
            applyEqualizerState();
        });

        row.appendChild(label);
        row.appendChild(slider);
        row.appendChild(value);
        bands.appendChild(row);
    });

    updateEqualizerPresetButtons();
}

function updateEqualizerPresetButtons() {
    document.querySelectorAll('[data-eq-preset]').forEach((button) => {
        button.classList.toggle('active', button.dataset.eqPreset === eqState.preset);
    });
}

window.openEqualizer = async function() {
    closeModal('menu-modal');
    renderEqualizer();
    document.getElementById('equalizer-modal').classList.add('show');
    const ok = await ensureEqualizerGraph();
    if (!ok) {
        showNotification('Эквалайзер не поддерживается этим браузером или устройством.');
    }
};

window.toggleSoftLeveling = async function(enabled) {
    if(NATIVE_MEDIA3_ACTIVE)return;
    localStorage.setItem(EQ_LIMITER_KEY,enabled?'on':'off');
    window.DAG_PROFILE_SYNC?.change('soft_leveling',!!enabled);
    await ensureEqualizerGraph();
    applyEqualizerState();
};
window.toggleEqualizerPower = async function() {
    eqState.enabled = !eqState.enabled;
    saveEqualizerState();
    renderEqualizer();
    await ensureEqualizerGraph();
    applyEqualizerState();
};

window.resetEqualizer = async function() {
    eqState = { enabled: true, preset: 'flat', gains: [...EQ_PRESETS.flat.gains] };
    saveEqualizerState();
    renderEqualizer();
    await ensureEqualizerGraph();
    applyEqualizerState();
};

document.addEventListener('click', async function(event) {
    const button = event.target.closest('[data-eq-preset]');
    if (!button) return;
    const preset = EQ_PRESETS[button.dataset.eqPreset];
    if (!preset) return;
    eqState.enabled = true;
    eqState.preset = button.dataset.eqPreset;
    eqState.gains = [...preset.gains];
    saveEqualizerState();
    renderEqualizer();
    await ensureEqualizerGraph();
    applyEqualizerState();
});


// В старых Android WebView Network Information API может отсутствовать.
// После реального зависания временно используем профиль слабой сети.
let inferredWeakNetworkUntil = 0;
function getNetworkProfile() {
    const info = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const effectiveType = info && info.effectiveType ? String(info.effectiveType) : '';
    const downlink = info && Number(info.downlink) > 0 ? Number(info.downlink) : 0;
    const rtt = info && Number(info.rtt) > 0 ? Number(info.rtt) : 0;
    const saveData = !!(info && info.saveData) || trafficSaverEnabled();
    const offline = navigator.onLine === false;
    const inferredWeak = Date.now() < inferredWeakNetworkUntil;
    const weak = inferredWeak || offline || saveData || effectiveType === 'slow-2g' || effectiveType === '2g' ||
        (downlink > 0 && downlink < 1.5) || (rtt > 0 && rtt >= 700);
    const veryWeak = offline || effectiveType === 'slow-2g' ||
        (downlink > 0 && downlink < 0.55) || (rtt > 0 && rtt >= 1400);
    return { effectiveType, downlink, rtt, saveData, offline, weak, veryWeak, inferredWeak };
}

function isWeakConnection() {
    return getNetworkProfile().weak;
}

function buildProxyUrl(trackOrUrl, options = {}) {
    const track = typeof trackOrUrl === 'string' ? { url: trackOrUrl } : (trackOrUrl || {});
    const resolvedUrl = resolveMediaUrl(track.url);
    if (!resolvedUrl) return '';

    // Файлы, загруженные самим пользователем на pl.khaib.ru,
    // в нативном приложении можно воспроизводить напрямую.
    if (isDagServerMedia(resolvedUrl)) return resolvedUrl;

    const params = new URLSearchParams();
    params.set('url', resolvedUrl);
    if (track.source) {
        const normalizedSource = String(track.source).replace(/[^A-Za-z0-9_]/g, '');
        if (normalizedSource) params.set('source', normalizedSource);
    }
    if (options.weak ?? isWeakConnection()) params.set('weak', '1');
    if (options.norange) params.set('norange', '1');
    if (options.retry) params.set('retry', String(options.retry));
    return appServerUrl('/proxy.php?' + params.toString());
}
const titleEl = document.getElementById('track-title'); 
const artistEl = document.getElementById('track-artist'); 
const listEl = document.getElementById('playlist-container');
const progCurrent = document.getElementById('prog-current'); 
const progBuffer = document.getElementById('prog-buffer'); 
const currTimeEl = document.getElementById('curr-time'); 
const durTimeEl = document.getElementById('dur-time');

// --- УМНОЕ ЦЕЛЕВОЕ КЭШИРОВАНИЕ ---
const OFFLINE_LIMIT_KEY='dag_offline_cache_limit_mb_v1';
const STREAM_ECONOMY_KEY='dag_stream_economy_v1';
function offlineLimitMb(){
    const value=Number(localStorage.getItem(OFFLINE_LIMIT_KEY)||512);
    return [256,512,1024].includes(value)?value:512;
}
function changeOfflineLimit(value){
    if(![256,512,1024].includes(Number(value)))return;
    localStorage.setItem(OFFLINE_LIMIT_KEY,String(value));
    showDeviceCacheStatus();
    openCacheDashboard().catch(()=>{});
}
function nativeCacheUsedBytes(){
    return Object.values(readNativeAudioIndex()).reduce((sum,e)=>sum+
        (e?.path?Math.max(0,Number(e.size)||0):0),0);
}
function offlineStorageAtLimit(){
    // Leave headroom for the next compressed audio file (32 MB worst-case).
    return nativeCacheUsedBytes()+32*1048576>=offlineLimitMb()*1048576;
}
let offlineBatch=null;
const OFFLINE_BATCH_QUEUE_LIMIT=35;
function renderOfflineBatchProgress(extra='') {
    if (!offlineBatch) return;
    const completed=offlineBatch.finished+offlineBatch.failed;
    const message='Офлайн: '+completed+' из '+offlineBatch.total+
        (offlineBatch.failed?' · ошибок: '+offlineBatch.failed:'')+
        (extra?' · '+extra:(completed===offlineBatch.total?' · завершено':''));
    const label=document.getElementById('playlist-download-state');
    if(label)label.textContent=message;
    const bottom=document.getElementById('showcase-download-progress');
    if(bottom)bottom.textContent=message;
    const cache=document.getElementById('cache-progress-info');
    if(cache)cache.textContent=message;
}
function fillOfflineBatchQueue() {
    if (!offlineBatch || offlineBatch.stopped || navigator.onLine === false) return;
    const queue=IS_NATIVE_APP?nativeCacheQueue:webCacheQueue;
    const queued=IS_NATIVE_APP?nativeCacheQueuedUrls:webCacheQueuedUrls;
    while(queue.length<OFFLINE_BATCH_QUEUE_LIMIT && offlineBatch.cursor<offlineBatch.tracks.length) {
        const track=offlineBatch.tracks[offlineBatch.cursor++];
        const url=canonicalTrackUrl(track);
        // An already active/queued download is accounted for by its completion.
        if(queued.has(url))continue;
        if(IS_NATIVE_APP)enqueueNativeTrackCache(track,'playlist');
        else enqueueWebTrackCache(track,'playlist');
        if(!queued.has(url))offlineBatchProgress(url,true);
    }
}
function stopOfflineBatchAtStorageLimit() {
    if(!offlineBatch || offlineBatch.stopped)return;
    offlineBatch.stopped=true;
    const queue=IS_NATIVE_APP?nativeCacheQueue:webCacheQueue;
    const queued=IS_NATIVE_APP?nativeCacheQueuedUrls:webCacheQueuedUrls;
    for(let i=queue.length-1;i>=0;i--) {
        if(queue[i].reason==='playlist'&&offlineBatch.pending.has(queue[i].resolved)) {
            queued.delete(queue[i].resolved);
            queue.splice(i,1);
        }
    }
    offlineBatch.failed+=offlineBatch.pending.size;
    offlineBatch.pending.clear();
    renderOfflineBatchProgress('достигнут лимит '+offlineLimitMb()+' МБ');
}
function offlineBatchProgress(url,failed=false){
    if(!offlineBatch||!offlineBatch.pending.has(url)){
        fillOfflineBatchQueue();
        return;
    }
    offlineBatch.pending.delete(url);
    if(failed)offlineBatch.failed++;
    else offlineBatch.finished++;
    renderOfflineBatchProgress();
    fillOfflineBatchQueue();
}
function toggleTrafficSaver(value){
    localStorage.setItem(STREAM_ECONOMY_KEY,value?'on':'off');
    window.DAG_PROFILE_SYNC?.change('traffic_saver',!!value);
    const input=document.getElementById('traffic-saver-switch');
    if(input)input.checked=!!value;
}
function trafficSaverEnabled(){return localStorage.getItem(STREAM_ECONOMY_KEY)==='on';}
function preparePlaylistDownload(){
    downloadCurrentPlaylistOffline();
}

const NATIVE_AUDIO_INDEX_KEY = 'dag_native_audio_index_v1';
const LOCAL_PLAYLISTS_PREFIX = 'dag_offline_playlists_v2:';
const LEGACY_LOCAL_PLAYLISTS_PREFIX = 'dag_offline_playlists_v1:';
const LAST_NATIVE_USER_KEY = 'dag_last_native_user';
const LAST_DEVICE_USER_KEY = 'dag_last_device_user';

function showDeviceCacheStatus() {
    const label = document.getElementById('device-cache-status');
    if (!label) return;
    if (!currentUser) {
        label.textContent = 'Кэш создаётся отдельно на каждом устройстве после входа в аккаунт.';
        return;
    }
    const all = playlists.reduce((count, pl) => count + (Array.isArray(pl.tracks) ? pl.tracks.length : 0), 0);
    if (IS_NATIVE_APP) {
        const owner = currentCacheOwner();
        const files = Object.values(readNativeAudioIndex()).filter(item =>
            item && item.path && Array.isArray(item.owners) && item.owners.includes(owner));
        label.textContent = 'На этом устройстве: ' + files.length + ' сохранённых файлов · ' +
            offlineProfileTracks().length + ' треков выбрано в профиле. На другом устройстве нажмите «Скачать из профиля».';
    } else {
        label.textContent = 'Библиотека: ' + all + ' треков · ' +
            offlineProfileTracks().length + ' выбрано в профиле. Аудиофайлы хранятся только на этом устройстве.';
    }
}

const nativeCacheQueue = [];
const nativeCacheQueuedUrls = new Set();
let nativeCacheWorkerRunning = false;
let nativeCacheRetryTimer = null;

const webCacheQueue = [];
const webCacheQueuedUrls = new Set();
let webCacheWorkerRunning = false;
let webCacheRetryTimer = null;

// Один сетевой запрос плейлистов за раз. Повтор при ошибке с увеличением интервала.
let playlistSyncPromise = null;
let playlistSyncTimer = null;
let playlistSyncErrors = 0;
let playlistSnapshotOwner = '';

function updatePlaylistSyncStatus(state, text) {
    const el = document.getElementById('playlist-sync-status');
    if (!el) return;
    el.dataset.state = state;
    el.textContent = text;
}
function retryPlaylistSyncLater() {
    if (!currentUser || playlistSyncTimer || navigator.onLine === false) return;
    const delay = Math.min(120000, 8000 * Math.pow(2, Math.min(4, playlistSyncErrors++)));
    playlistSyncTimer = setTimeout(function() {
        playlistSyncTimer = null;
        if (currentUser && navigator.onLine !== false) loadUserData(true).catch(console.warn);
    }, delay);
}

function normalizeCacheTrack(trackOrUrl) {
    if (typeof trackOrUrl === 'string') {
        return { url: trackOrUrl, title: '', artist: '', thumb: '', source: '' };
    }
    const track = trackOrUrl || {};
    return {
        url: track.url || track.file || '',
        title: track.title || '',
        artist: track.artist || '',
        thumb: track.thumb || '',
        source: track.source || ''
    };
}

function canonicalTrackUrl(trackOrUrl) {
    const track = normalizeCacheTrack(trackOrUrl);
    return resolveMediaUrl(track.url);
}

function nativeAudioCacheBridge() {
    return IS_NATIVE_APP && window.DAG_NATIVE_BRIDGE && window.DAG_NATIVE_BRIDGE.audioCache
        ? window.DAG_NATIVE_BRIDGE.audioCache
        : null;
}

function readNativeAudioIndex() {
    try {
        const parsed = JSON.parse(localStorage.getItem(NATIVE_AUDIO_INDEX_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
        return {};
    }
}

function writeNativeAudioIndex(index) {
    try {
        localStorage.setItem(NATIVE_AUDIO_INDEX_KEY, JSON.stringify(index || {}));
    } catch (error) {}
}

function currentCacheOwner() {
    return String(
        currentUser ||
        localStorage.getItem(LAST_DEVICE_USER_KEY) ||
        localStorage.getItem(LAST_NATIVE_USER_KEY) ||
        'guest'
    );
}

function playlistSnapshotKey(username = currentUser) {
    return LOCAL_PLAYLISTS_PREFIX + String(username || 'guest');
}

function saveOfflinePlaylistsSnapshot(data) {
    if (!currentUser || !Array.isArray(data)) return;
    try {
        localStorage.setItem(playlistSnapshotKey(), JSON.stringify(data));
        localStorage.setItem(LAST_DEVICE_USER_KEY, String(currentUser));
    } catch (error) {}
}

function loadOfflinePlaylistsSnapshot(username = currentUser) {
    if (!username) return [];
    try {
        const currentKey = playlistSnapshotKey(username);
        let raw = localStorage.getItem(currentKey);

        // Перенос старого локального снимка нативного приложения без потери данных.
        if (raw === null) {
            raw = localStorage.getItem(LEGACY_LOCAL_PLAYLISTS_PREFIX + String(username));
            if (raw !== null) {
                try { localStorage.setItem(currentKey, raw); } catch (error) {}
            }
        }

        const parsed = JSON.parse(raw || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
}

async function cacheKeyForUrl(url) {
    const value = String(url || '');
    try {
        const data = new TextEncoder().encode(value);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest))
            .map(byte => byte.toString(16).padStart(2, '0'))
            .join('');
    } catch (error) {
        let hash = 2166136261;
        for (let i = 0; i < value.length; i++) {
            hash ^= value.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16).padStart(8, '0');
    }
}

function guessAudioExtension(url) {
    try {
        const pathname = new URL(String(url || ''), DAG_SERVER_ORIGIN).pathname.toLowerCase();
        const match = pathname.match(/\.([a-z0-9]{2,5})$/);
        const ext = match ? match[1] : '';
        return ['mp3','m4a','aac','ogg','opus','wav','flac','mp4','webm'].includes(ext) ? ext : 'mp3';
    } catch (error) {
        return 'mp3';
    }
}

function offlineDownloadUrl(trackOrUrl) {
    const track = normalizeCacheTrack(trackOrUrl);
    const resolved = resolveMediaUrl(track.url);
    if (!resolved) return '';
    if (isDagServerMedia(resolved)) return resolved;
    return buildProxyUrl(track, { norange: true, retry: 0 });
}

function findNativeOfflineEntry(trackOrUrl) {
    const track = normalizeCacheTrack(trackOrUrl);
    const resolved = canonicalTrackUrl(track);
    if (!resolved) return null;
    const index = readNativeAudioIndex(),owner = currentCacheOwner();
    const allowed = entry => entry?.path && Array.isArray(entry.owners) &&
        entry.owners.includes(owner);
    if (allowed(index[resolved])) return {key:resolved,entry:index[resolved]};
    if (isDagServerMedia(resolved)) return null;
    // Search, playlist and radio can resolve the same recording to a different
    // URL. Match a unique exact artist/title, never only a title or another account.
    const artist = normalizeTrackIdentity(track.artist);
    const title = normalizeTrackIdentity(track.title);
    if (!artist || !title) return null;
    const matches = Object.entries(index).filter(([key,entry])=>allowed(entry) && !isDagServerMedia(entry.url||key) &&
        normalizeTrackIdentity(entry.artist) === artist &&
        normalizeTrackIdentity(entry.title) === title);
    return matches.length === 1 ? {key:matches[0][0],entry:matches[0][1]} : null;
}

async function getNativeCachedAudio(trackOrUrl) {
    const bridge = nativeAudioCacheBridge();
    const candidate = findNativeOfflineEntry(trackOrUrl);
    if (!bridge || !candidate) return null;

    const {key,entry} = candidate;
    const index = readNativeAudioIndex();

    try {
        const file = await bridge.get({ path: entry.path });
        if (file && file.exists && file.webUrl) {
            // Older APKs could expose an unfinished download as a cache hit.
            // Reject files smaller than the indexed complete file size.
            const size = Number(file.size || 0);
            const expected = Number(entry.size || 0);
            if (size <= 0 || (expected > 0 ? size !== expected : size < 4096)) {
                console.warn('Incomplete native cache entry ignored');
                throw new Error('Native audio cache size mismatch');
            }
            entry.lastAccessAt = Date.now();
            index[key] = entry;
            writeNativeAudioIndex(index);
            return {
                url: file.webUrl,
                nativeUrl: file.uri,
                isBlob: false,
                inCache: true,
                isNativeFile: true,
                cachedKey: key,
                path: entry.path,
                size: Number(file.size || entry.size || 0)
            };
        }
    } catch (error) {}

    delete index[key];
    writeNativeAudioIndex(index);
    return null;
}

async function storeNativeTrackNow(trackOrUrl, reason = 'played') {
    const bridge = nativeAudioCacheBridge();
    const track = normalizeCacheTrack(trackOrUrl);
    const resolved = canonicalTrackUrl(track);
    if (!bridge || !resolved || !canSaveTrackOffline(track)) return false;

    const owner = currentCacheOwner();
    const existing = await getNativeCachedAudio(track);
    if(owner!==currentCacheOwner())return false;
    const index = readNativeAudioIndex();

    if (existing) {
        // Another search result may refer to the same saved recording using
        // another URL. Refresh the original entry; never invent a second
        // index entry without a file path or double-count its disk usage.
        const storedKey = existing.cachedKey || resolved;
        const old = index[storedKey] || {};
        const owners = Array.isArray(old.owners) ? old.owners : [];
        if (!owners.includes(owner)) owners.push(owner);
        index[storedKey] = {
            ...old,
            path: existing.path,
            size: existing.size,
            url: old.url || resolved,
            title: track.title || old.title || '',
            artist: track.artist || old.artist || '',
            thumb: track.thumb || old.thumb || '',
            source: track.source || old.source || '',
            owners,
            reason: offlineCacheReason(old.reason, reason),
            lastPlayedAt: (reason === 'played' || reason === 'completed') ? Date.now() : Number(old.lastPlayedAt || 0),
            lastAccessAt: Date.now()
        };
        writeNativeAudioIndex(index);
        return true;
    }

    const downloadUrl = offlineDownloadUrl(track);
    if (!downloadUrl) return false;

    const key = await cacheKeyForUrl(resolved);
    const stored = await bridge.download({
        url: downloadUrl,
        key,
        extension: guessAudioExtension(resolved),
        forceRedownload: true,
        cacheIdentity: resolved,
        preferMedia3Cache: reason === 'completed' || reason === 'playlist',
        deferNetwork: deferPlaylistCache(reason) || (reason === 'completed' && playbackWanted) || playbackNeedsNetworkPriority(),
        // Native FileTransfer receives no browser Network Information API on
        // many head units. Use the inferred weak-network state as well.
        weak: getNetworkProfile().weak
    });

    if (!stored || !stored.exists || !stored.path || owner!==currentCacheOwner()) return false;

    const latestIndex = readNativeAudioIndex();
    const old = latestIndex[resolved] || {};
    const owners = Array.isArray(old.owners) ? old.owners : [];
    if (!owners.includes(owner)) owners.push(owner);

    latestIndex[resolved] = {
        ...old,
        url: resolved,
        path: stored.path,
        size: Number(stored.size || 0),
        title: track.title || old.title || '',
        artist: track.artist || old.artist || '',
        thumb: track.thumb || old.thumb || '',
        source: track.source || old.source || '',
        owners,
        reason: offlineCacheReason(old.reason, reason),
        cachedAt: Date.now(),
        lastPlayedAt: (reason === 'played' || reason === 'completed') ? Date.now() : Number(old.lastPlayedAt || 0),
        lastAccessAt: Date.now()
    };
    writeNativeAudioIndex(latestIndex);
    showDeviceCacheStatus();
    return true;
}

// Загружать следующий трек можно только с большим запасом буфера
// текущего: фоновая загрузка не должна лишать Media3 пропускной способности.
let nextTrackPrefetchKey = '';
let lastNativeHeadCheckAt = 0;
function isCurrentTrackFullyReady() {
    const active = playbackPlaylist[currentIndex];
    if (!active || mainAudio.paused || mainAudio.ended || mainAudio.readyState < 3) return false;
    // A cached URL is not ready until the decoder can actually read it.
    if (active._playingFromCache) return true;
    const duration = Number(mainAudio.duration);
    if (!Number.isFinite(duration) || duration <= 0) return false;
    try {
        const buffered = mainAudio.buffered;
        for (let i = 0; i < buffered.length; i++) {
            // A minute of buffer is NOT a complete track. Concurrent full
            // downloads steal scarce bandwidth from the actual decoder.
            if (buffered.start(i) <= 1 && buffered.end(i) >= duration - 1.5) return true;
        }
    } catch (error) {}
    return false;
}

function maybePrecacheNextTrack() {
    if (!playbackWanted || mainAudio.paused || navigator.onLine === false ||
        !Array.isArray(playbackPlaylist) || !playbackPlaylist.length || currentIndex < 0 ||
        isRepeat) return;
    const queued=playbackQueue.length ? playbackQueue[0] : null;
    const nextTrack=queued || (!isShuffle
        ? playbackPlaylist[(currentIndex+1)%playbackPlaylist.length] : null);
    if (!nextTrack || nextTrack === playbackPlaylist[currentIndex] ||
        !isRemoteMediaUrl(nextTrack.url)) return;
    const key=String(currentPlaybackToken)+':'+canonicalTrackUrl(nextTrack);
    if (key===nextTrackPrefetchKey) return;
    const net=getNetworkProfile();
    // Never compete with a weak stream. Once all audio is local, the
    // connection can safely prime the next item, even on a metered radio.
    if (net.saveData || trafficSaverEnabled()) return;
    if (net.weak && !isCurrentTrackFullyReady()) return;

    if (NATIVE_MEDIA3_ACTIVE) {
        // Source metadata is selected first; only 256 KiB of its beginning is
        // fetched into Media3's shared disk cache. On 2G this must never steal
        // the last seconds of the song being heard.
        if (Date.now()-lastNativeHeadCheckAt < 2500) return;
        lastNativeHeadCheckAt=Date.now();
        const position=Number(mainAudio.currentTime);
        const safe = isCurrentTrackFullyReady() || bufferedSecondsAhead() >= 45;
        if (!safe || !Number.isFinite(position) || position < 4) return;
        const url=shouldProxyMedia(nextTrack)
            ? buildProxyUrl(nextTrack,{weak:net.weak})
            : resolveMediaUrl(nextTrack.url);
        const bridge=window.DAG_NATIVE_BRIDGE?.audioPlayer;
        if (!url.startsWith('https://pl.khaib.ru/') ||
            typeof bridge?.preload!=='function') return;
        nextTrackPrefetchKey=key;
        bridge.preload({url,cacheKey:canonicalTrackUrl(nextTrack)})
            .catch(()=>{recordPlayerEvent('next-head-prefetch-failed');});
        return;
    }
    // HTML5 and old WebViews do not share Media3's partial byte cache.
    // A full secondary download could interrupt the foreground decoder.
    if (!isCurrentTrackFullyReady() || isShuffle) return;
    nextTrackPrefetchKey=key;
    cacheTrackSilently(nextTrack,{reason:'next',priority:true});
}

// Playback owns the network even during the gap before the new song starts.
let webCacheAbortController = null;
function playbackNeedsNetworkPriority() {
    if (!playbackWanted || isCurrentTrackFullyReady()) return false;
    return mainAudio.paused || mainAudio.readyState < 3 ||
        getNetworkProfile().weak || bufferedSecondsAhead() < 90;
}
function deferPlaylistCache(reason) {
    return reason === 'playlist' && playbackWanted && !isCurrentTrackFullyReady();
}
function prioritizePlaybackNetwork() {
    if (webCacheAbortController) webCacheAbortController.abort();
    if (IS_NATIVE_APP && nativeCacheWorkerRunning) {
        const cancel = nativeAudioCacheBridge()?.cancel;
        if (typeof cancel === 'function') Promise.resolve(cancel()).catch(()=>{});
    }
}
function offlineDownloadDeferred(error) {
    return error?.name === 'AbortError' ||
        /DAG_PLAYBACK_PRIORITY|canceled by playback/i.test(String(error?.message || error));
}

function scheduleNativeCacheWorker(delay = 0) {
    if (IS_NATIVE_APP && window.DAG_CAR_APP_ACTIVE === false) return;
    clearTimeout(nativeCacheRetryTimer);
    nativeCacheRetryTimer = setTimeout(function() {
        processNativeCacheQueue();
    }, Math.max(0, delay));
}

function enqueueNativeTrackCache(trackOrUrl, reason = 'played', priority = false) {
    if (!IS_NATIVE_APP || !nativeAudioCacheBridge()) return;

    const track = normalizeCacheTrack(trackOrUrl);
    if (!canSaveTrackOffline(track)) return;
    const resolved = canonicalTrackUrl(track);
    if (!resolved) return;
    if (nativeCacheQueuedUrls.has(resolved)) {
        if (['next','paused-current','completed','manual','playlist'].includes(reason)) {
            const index = nativeCacheQueue.findIndex(job => job.resolved === resolved);
            if (index >= 0) {
                const job = nativeCacheQueue.splice(index, 1)[0];
                job.reason = offlineCacheReason(job.reason, reason);
                nativeCacheQueue.unshift(job);
                scheduleNativeCacheWorker(0);
            }
        }
        return;
    }

    // Ограничиваем число задач в RAM на TEYES; текущий/следующий трек не блокируем.
    if (IS_NATIVE_APP && reason === 'playlist' && nativeCacheQueue.length >= 35) return;
    nativeCacheQueuedUrls.add(resolved);
    const job = { track, reason, attempts: 0, resolved, owner: currentCacheOwner() };
    if (priority) nativeCacheQueue.unshift(job);
    else nativeCacheQueue.push(job);
    scheduleNativeCacheWorker(0);
}

async function processNativeCacheQueue() {
    if (!IS_NATIVE_APP || nativeCacheWorkerRunning || !nativeAudioCacheBridge() ||
        window.DAG_CAR_APP_ACTIVE === false) return;
    if (navigator.onLine === false) return;

    if (!playbackWanted && Date.now() - lastManualPauseAt < 90000 &&
        !['paused-current','manual','playlist','completed'].includes(nativeCacheQueue[0]?.reason)) {
        scheduleNativeCacheWorker(90000 - (Date.now() - lastManualPauseAt));
        return;
    }
    if (deferPlaylistCache(nativeCacheQueue[0]?.reason) ||
        (playbackNeedsNetworkPriority() && nativeCacheQueue[0]?.reason !== 'completed')) {
        scheduleNativeCacheWorker(15000);
        return;
    }

    nativeCacheWorkerRunning = true;
    try {
        while (nativeCacheQueue.length > 0 && navigator.onLine !== false &&
            window.DAG_CAR_APP_ACTIVE !== false) {
            if (deferPlaylistCache(nativeCacheQueue[0]?.reason) ||
                (playbackNeedsNetworkPriority() && nativeCacheQueue[0]?.reason !== 'completed')) {
                scheduleNativeCacheWorker(15000);
                break;
            }

            const job = nativeCacheQueue.shift();
            if (!job) break;
            if (job.owner !== currentCacheOwner()) {
                nativeCacheQueuedUrls.delete(job.resolved);
                continue;
            }
            if (deferPlaylistCache(job.reason) || (playbackNeedsNetworkPriority() && job.reason !== 'completed')) {
                nativeCacheQueue.unshift(job);
                scheduleNativeCacheWorker(15000);
                break;
            }

            if(offlineStorageAtLimit()){
                nativeCacheQueuedUrls.delete(job.resolved);
                stopOfflineBatchAtStorageLimit();
                offlineBatchProgress(job.resolved,true);
                const el=document.getElementById('cache-verify-info');
                if(el)el.textContent='Достигнут лимит кэша '+offlineLimitMb()+' МБ. Освободите место или измените лимит.';
                break;
            }
            try {
                if (!await storeNativeTrackNow(job.track, job.reason)) throw new Error('Файл не сохранён');
                if(job.owner!==currentCacheOwner())continue;
                if(['manual','completed','playlist'].includes(job.reason)||offlinePending().has(job.resolved))
                    rememberOfflineStoredTrack(job.track);
                nativeCacheQueuedUrls.delete(job.resolved);
                offlineBatchProgress(job.resolved);
                if (job.reason === 'paused-current') notifyPausedCacheReady(job.track);
            } catch (error) {
                if(job.owner!==currentCacheOwner())continue;
                if (offlineDownloadDeferred(error)) {
                    nativeCacheQueue.unshift(job);
                    scheduleNativeCacheWorker(15000);
                    break;
                }
                job.attempts += 1;
                if (job.attempts < 5) {
                    nativeCacheQueue.push(job);
                    scheduleNativeCacheWorker(Math.min(90000, 6000 * Math.pow(2, job.attempts)));
                    break;
                }
                nativeCacheQueuedUrls.delete(job.resolved);
                offlineBatchProgress(job.resolved,true);
                console.warn('Audio cache download failed:', job.resolved, error);
            }
        }
    } finally {
        nativeCacheWorkerRunning = false;
    }
}

function scheduleWebCacheWorker(delay = 0) {
    clearTimeout(webCacheRetryTimer);
    webCacheRetryTimer = setTimeout(function() {
        processWebCacheQueue();
    }, Math.max(0, delay));
}

function enqueueWebTrackCache(trackOrUrl, reason = 'playlist', priority = false) {
    if (IS_NATIVE_APP || !('caches' in window)) return;

    const track = normalizeCacheTrack(trackOrUrl);
    if (!canSaveTrackOffline(track)) return;
    const resolved = canonicalTrackUrl(track);
    if (!resolved || !/^https?:\/\//i.test(resolved)) return;
    if (webCacheQueuedUrls.has(resolved)) {
        if (['next','paused-current','completed','manual','playlist'].includes(reason)) {
            const index = webCacheQueue.findIndex(job => job.resolved === resolved);
            if (index >= 0) {
                const job = webCacheQueue.splice(index, 1)[0];
                job.reason = offlineCacheReason(job.reason, reason);
                webCacheQueue.unshift(job);
                scheduleWebCacheWorker(0);
            }
        }
        return;
    }

    webCacheQueuedUrls.add(resolved);
    const job = { track, reason, attempts: 0, resolved, owner: currentCacheOwner() };
    if (priority) webCacheQueue.unshift(job);
    else webCacheQueue.push(job);
    scheduleWebCacheWorker(priority ? 0 : 400);
}

// A network change must not change the identity of a saved recording.
function offlineWebKeys(track){
    const url=canonicalTrackUrl(track);
    if(isDagServerMedia(url))return [url];
    // get_data only returns the media URL. The source tag and network
    // profile belong to the transport and can differ after the next login.
    const keys=new Set([buildProxyUrl(url,{norange:true,weak:false})]);
    for(const weak of [false,true]){
        keys.add(buildProxyUrl(track,{norange:true,weak}));
        keys.add(buildProxyUrl(track,{weak}));
    }
    return [...keys];
}
function completeOfflineAudio(response, blob) {
    if (!response || response.status !== 200 || response.headers.get('content-range')) return false;
    const mime=(response.headers.get('content-type')||'').toLowerCase();
    const expected=Number(response.headers.get('content-length')||0);
    return blob.size > 0 && (mime.startsWith('audio/') || /^(application\/octet-stream|video\/(?:mp4|webm))(?:;|$)/.test(mime)) &&
        (expected === 0 || (Number.isFinite(expected) && blob.size === expected));
}
async function webTrackAlreadyCached(trackOrUrl) {
    if (!('caches' in window)) return false;
    const track = normalizeCacheTrack(trackOrUrl);
    const resolved = canonicalTrackUrl(track);
    if (!resolved) return false;

    try {
        const cache = await caches.open('dag-audio-cache');
        const candidates = offlineWebKeys(track);
        for (const key of candidates) {
            if (!key) continue;
            const entry = await cache.match(key);
            if (!entry) continue;
            if (completeOfflineAudio(entry, await entry.blob())) return true;
            // Do not count an incomplete/HTML response as an offline song.
            await cache.delete(key);
        }
    } catch (error) {}
    return false;
}

async function processWebCacheQueue() {
    if (IS_NATIVE_APP || webCacheWorkerRunning || !('caches' in window)) return;
    if (navigator.onLine === false) return;

    // Кэширование плейлистов никогда не должно мешать текущему воспроизведению.
    if (!playbackWanted && Date.now() - lastManualPauseAt < 90000 &&
        !['paused-current','manual','playlist','completed'].includes(webCacheQueue[0]?.reason)) {
        scheduleWebCacheWorker(90000 - (Date.now() - lastManualPauseAt));
        return;
    }
    if (deferPlaylistCache(webCacheQueue[0]?.reason) || playbackNeedsNetworkPriority()) {
        scheduleWebCacheWorker(12000);
        return;
    }

    webCacheWorkerRunning = true;
    try {
        while (webCacheQueue.length > 0 && navigator.onLine !== false) {
            if (deferPlaylistCache(webCacheQueue[0]?.reason) || playbackNeedsNetworkPriority()) {
                scheduleWebCacheWorker(12000);
                break;
            }

            const job = webCacheQueue.shift();
            if (!job) break;
            if (job.owner !== currentCacheOwner()) {
                webCacheQueuedUrls.delete(job.resolved);
                continue;
            }
            if (deferPlaylistCache(job.reason) || playbackNeedsNetworkPriority()) {
                webCacheQueue.unshift(job);
                scheduleWebCacheWorker(12000);
                break;
            }

            try {
                if (!await webTrackAlreadyCached(job.track)) {
                    const resolved = canonicalTrackUrl(job.track);
                    const cacheUrl = offlineWebKeys(job.track)[0];
                    const downloadUrl = isDagServerMedia(resolved)
                        ? resolved
                        : buildProxyUrl(job.track, { norange: true });

                    if (playbackNeedsNetworkPriority()) throw new Error('DAG_PLAYBACK_PRIORITY');
                    webCacheAbortController = new AbortController();
                    const response = await fetch(downloadUrl, {
                        cache: 'no-store',
                        credentials: 'same-origin',
                        signal: webCacheAbortController.signal
                    });

                    // Кэшируем только целый аудиофайл, а не частичный Range или HTML-ошибку.
                    const mime = (response.headers.get('content-type') || '').toLowerCase();
                    if (!response.ok || response.status !== 200 ||
                        /text\/html|application\/json|text\/plain/.test(mime)) {
                        throw new Error('Некорректный аудиопоток: HTTP ' + response.status);
                    }

                    // Read the complete body first. CacheStorage must never see
                    // a truncated response after a radio handover.
                    const blob = await response.blob();
                    if (!completeOfflineAudio(response, blob)) {
                        throw new Error('Незавершённая загрузка аудио');
                    }
                    if(job.owner!==currentCacheOwner())continue;
                    const cache = await caches.open('dag-audio-cache');
                    await cache.put(cacheUrl, new Response(blob, {
                        status: 200, headers: response.headers
                    }));
                }

                if(job.owner!==currentCacheOwner())continue;
                if(['manual','completed','playlist'].includes(job.reason)||offlinePending().has(job.resolved))
                    rememberOfflineStoredTrack(job.track);
                webCacheQueuedUrls.delete(job.resolved);
                offlineBatchProgress(job.resolved);
                if (job.reason === 'paused-current') notifyPausedCacheReady(job.track);

                // На слабой сети качаем строго по одному треку и даём каналу передышку.
                if (getNetworkProfile().weak) {
                    scheduleWebCacheWorker(2500);
                    break;
                }
            } catch (error) {
                if(job.owner!==currentCacheOwner())continue;
                if (offlineDownloadDeferred(error)) {
                    webCacheQueue.unshift(job);
                    scheduleWebCacheWorker(12000);
                    break;
                }
                job.attempts += 1;
                if (job.attempts < 5) {
                    webCacheQueue.push(job);
                    scheduleWebCacheWorker(Math.min(90000, 5000 * Math.pow(2, job.attempts)));
                    break;
                }
                webCacheQueuedUrls.delete(job.resolved);
                offlineBatchProgress(job.resolved,true);
                console.warn('PWA audio cache download failed:', job.resolved, error);
            } finally {
                webCacheAbortController = null;
            }
        }
    } finally {
        webCacheAbortController = null;
        webCacheWorkerRunning = false;
    }
}

async function cacheTrackSilently(trackOrUrl, options = {}) {
    // Browsers can reuse a COMPLETE next song via CacheStorage. Only do this
    // after the currently playing audio is fully buffered, so slow radio
    // links never share their last available bandwidth with a whole MP3.
    // Android uses the separate, bounded 256 KiB native Media3 head instead.
    if (options.reason !== 'completed' && options.reason !== 'next') return;
    if (options.reason === 'next' &&
        (IS_NATIVE_APP || !playbackWanted || !isCurrentTrackFullyReady())) return;
    // A fully heard recording from a permitted source can be stored offline.
    const track = normalizeCacheTrack(trackOrUrl);
    const resolvedUrl = canonicalTrackUrl(track);
    if (!resolvedUrl || !canSaveTrackOffline(track)) return;
    if (options.reason === 'completed') {
        // Persist the completed job before starting the next song; a handover,
        // app restart or temporarily missing network must not lose the save.
        offlineCatalogRemember(track);
        markOfflinePending(resolvedUrl,true);
    } else if (navigator.onLine === false) return;

    if (IS_NATIVE_APP) {
        enqueueNativeTrackCache(track, options.reason || 'played', !!options.priority);
        return;
    }

    if (!('caches' in window)) return;

    // В PWA всегда используем одну последовательную очередь: так фоновая
    // синхронизация не забивает слабый интернет магнитолы параллельными загрузками.
    enqueueWebTrackCache(track, options.reason || 'played', !!options.priority);
}

async function getDeviceCachedAudio(trackOrUrl) {
    const track = normalizeCacheTrack(trackOrUrl);
    const resolvedUrl = canonicalTrackUrl(track);
    if (!resolvedUrl) return { url: resolvedUrl, isBlob: false, inCache: false };

    if (IS_NATIVE_APP) {
        const nativeCached = await getNativeCachedAudio(track);
        if (nativeCached) return nativeCached;

        return {
            url: shouldProxyMedia(track)
                ? buildProxyUrl(track, { weak: isWeakConnection() })
                : resolvedUrl,
            isBlob: false,
            inCache: false
        };
    }

    if (!/^https?:\/\//i.test(resolvedUrl)) {
        return { url: resolvedUrl, isBlob: false, inCache: false };
    }

    if ('caches' in window) {
        try {
            const cache = await caches.open('dag-audio-cache');
            for(const key of offlineWebKeys(track)){
                const res=await cache.match(key);
                if(!res)continue;
                const blob=await res.blob();
                if (completeOfflineAudio(res, blob)) {
                    return { url: URL.createObjectURL(blob), isBlob: true, inCache: true };
                }
                // A bad historical alias must not mask another valid local copy.
                await cache.delete(key).catch(()=>{});
                console.warn('Incomplete PWA audio cache entry ignored');
            }
        } catch(e) {}
    }

    return {
        url: shouldProxyMedia(track)
            ? buildProxyUrl(track, { weak: isWeakConnection() })
            : resolvedUrl,
        isBlob: false,
        inCache: false
    };
}

/**
 * A slow browser CacheStorage/IndexedDB read must not block a user-initiated
 * Play gesture. Late successful blob lookups are released to avoid leaking URLs.
 * Fully offline users retain the original cache lookup (no deadline).
 */
function hasKnownOfflineCopy(track) {
    if (IS_NATIVE_APP) return !!findNativeOfflineEntry(track)?.entry?.path;
    return offlineKeptUrls().includes(canonicalTrackUrl(track));
}
async function getStartupCachedAudio(track, timeoutMs = 280) {
    // Media3 owns its streaming cache; a slow Android filesystem/Capacitor IPC
    // query must not delay play. Offline still receives the full cache lookup.
    const nativeIndexed = IS_NATIVE_APP && !!findNativeOfflineEntry(track)?.entry?.path;
    if (timeoutMs >= 180 && (nativeIndexed || (!IS_NATIVE_APP && hasKnownOfflineCopy(track)))) timeoutMs=1800;
    if (navigator.onLine === false ||
        (!IS_NATIVE_APP && !('caches' in window))) {
        return getDeviceCachedAudio(track);
    }
    if (IS_NATIVE_APP && NATIVE_MEDIA3_ACTIVE && !nativeIndexed) {
        // Without a verified offline file there is nothing to await: the
        // Media3 streaming cache is checked by ExoPlayer during load().
        // Skip an IPC/filesystem lookup that can cost ~220 ms per tap.
        const url = resolveMediaUrl(track.url);
        return {url: shouldProxyMedia(track)
            ? buildProxyUrl(track, {weak: isWeakConnection()}) : url,
            isBlob: false, inCache: false};
    }
    let expired = false;
    let timeoutId;
    const pending = getDeviceCachedAudio(track).catch(() => null).then(result => {
        if (expired && result?.isBlob && result.url) URL.revokeObjectURL(result.url);
        return result;
    });
    const timedOut = new Promise(resolve => {
        timeoutId = setTimeout(() => {
            expired = true;
            resolve(null);
        }, timeoutMs);
    });
    try {
        const result = await Promise.race([pending, timedOut]);
        if (result) return result;
        const url = resolveMediaUrl(track.url);
        return { url: shouldProxyMedia(track)
            ? buildProxyUrl(track, { weak: isWeakConnection() }) : url,
            isBlob: false, inCache: false };
    } finally {
        clearTimeout(timeoutId);
    }
}

function isUrlStillInAnyPlaylist(trackOrUrl) {
    const resolved = canonicalTrackUrl(trackOrUrl);
    if (!resolved) return false;
    return playlists.some(pl => Array.isArray(pl.tracks) &&
        pl.tracks.some(track => canonicalTrackUrl(track) === resolved));
}

async function deleteDeviceCachedTrack(trackOrUrl, force = false, ownerOnly = false) {
    const track = normalizeCacheTrack(trackOrUrl);
    const resolved = canonicalTrackUrl(track);
    if (!resolved) return false;

    if (!force && (isUrlStillInAnyPlaylist(track) || offlineKeptUrls().includes(resolved))) return false;

    if (IS_NATIVE_APP) {
        const bridge = nativeAudioCacheBridge();
        const index = readNativeAudioIndex();
        const entry = index[resolved];
        if(!force && (entry?.reason==='manual'||entry?.reason==='completed'))return false;

        if (entry) {
            const owner = currentCacheOwner();
            const owners = Array.isArray(entry.owners) ? entry.owners : [];
            const remainingOwners = owners.filter(item => item !== owner);

            if (remainingOwners.length > 0 && (ownerOnly || !force)) {
                entry.owners = remainingOwners;
                index[resolved] = entry;
                writeNativeAudioIndex(index);
                return ownerOnly; // Other accounts keep their saved file.
            }

            if (bridge && entry.path) {
                try {
                    const result=await bridge.delete({path:entry.path});
                    if(result?.deleted!==true){
                        const check=await bridge.get({path:entry.path});
                        if(check?.exists)return false;
                    }
                } catch (error) { return false; }
            }
        }

        delete index[resolved];
        writeNativeAudioIndex(index);
        return true;
    }

    if ('caches' in window) {
        try {
            const cache = await caches.open('dag-audio-cache');
            for(const key of new Set([resolved,...offlineWebKeys(track)]))await cache.delete(key);
        } catch (error) {}
    }
    return true;
}


const OFFLINE_KEEP_PREFIX='dag_offline_keep_v1:';
function offlineKeepKey(){return OFFLINE_KEEP_PREFIX+currentCacheOwner().toLowerCase();}
function offlineKeptUrls(){
    try{
        const urls=JSON.parse(localStorage.getItem(offlineKeepKey())||'[]');
        return Array.isArray(urls)?urls.filter(s=>typeof s==='string'):[];
    }catch(e){return [];}
}
function offlineCacheReason(oldReason, newReason){
    if(newReason==='manual'||oldReason==='manual')return 'manual';
    if(newReason==='completed'||oldReason==='completed')return 'completed';
    if(newReason==='playlist'||oldReason==='playlist')return 'playlist';
    return oldReason||newReason;
}
// Account-synced OFFLINE SELECTIONS, not remote copies of audio files.
// Audio bytes and cache ownership never leave the device.
const OFFLINE_PROFILE_PREFIX='dag_offline_profile_selections_v1:';
function offlineProfileKey(username=currentUser){
    return OFFLINE_PROFILE_PREFIX+String(username||'guest').toLowerCase();
}
function offlineProfileTracks(){
    if(!currentUser)return [];
    try{
        const data=JSON.parse(localStorage.getItem(offlineProfileKey())||'[]');
        return Array.isArray(data)?data.filter(t=>t&&typeof t.url==='string'):[]; 
    }catch(_){return [];}
}
function sanitizeOfflineProfileTrack(track){
    const t=normalizeCacheTrack(track);
    const url=canonicalTrackUrl(t);
    if(!t.title||!url||!/^https:\/\//i.test(url)||!canSaveTrackOffline(t))
        return null;
    return {url:url.slice(0,1400),title:String(t.title).slice(0,130),
        artist:String(t.artist||'').slice(0,110),
        source:String(t.source||'').slice(0,45)};
}
function offlineProfileWrite(tracks,notify=false){
    if(!currentUser)return false;
    const results=[],seen=new Set();
    for(const item of tracks||[]){
        const t=sanitizeOfflineProfileTrack(item);
        if(!t||seen.has(t.url))continue;
        seen.add(t.url);results.push(t);
        if(results.length>=32)break;
    }
    // Keep profile metadata small; unlike full audio this can synchronize
    // without consuming many megabytes of mobile bandwidth.
    while(results.length&&JSON.stringify({tracks:results}).length>14000)
        results.pop();
    try{localStorage.setItem(offlineProfileKey(),JSON.stringify(results));}catch(_){return false;}
    if(notify)window.DAG_PROFILE_SYNC?.change('offline_library',{tracks:results});
    showDeviceCacheStatus();
    return true;
}
function rememberOfflineProfileSelection(tracks){
    if(!currentUser||!Array.isArray(tracks)||!tracks.length)return;
    const before=offlineProfileTracks();
    const added=tracks.map(sanitizeOfflineProfileTrack).filter(Boolean);
    if(!added.some(t=>!before.some(saved=>saved.url===t.url)))return;
    offlineProfileWrite([...added,...before],true);
}
function downloadOfflineProfileSelection(){
    if(!currentUser)return showNotification('Войдите в профиль для синхронизации офлайна.');
    if(navigator.onLine===false)return showNotification('Для загрузки музыки на это устройство нужна сеть.');
    const selected=offlineProfileTracks();
    if(!selected.length)return showNotification('В профиле пока нет выбранных для офлайна песен.');
    startOfflineBatch(selected);
}
window.downloadOfflineProfileSelection=downloadOfflineProfileSelection;

function rememberOfflineStoredTrack(track){
    if(!track?.url)return;
    const url=canonicalTrackUrl(track);
    if(!url)return;
    markOfflinePending(url,false);
    const previous=offlineKeptUrls().filter(item=>item!==url);
    previous.unshift(url);
    try{localStorage.setItem(offlineKeepKey(),JSON.stringify(previous));}
    catch(e){}
    offlineCatalogRemember(track);
    notifyOfflineReady(track);
}

function queuePlaylistTrackOnDevice(track) {
    if (!canSaveTrackOffline(track)) return;
    if (IS_NATIVE_APP) enqueueNativeTrackCache(track, 'playlist');
    else enqueueWebTrackCache(track, 'playlist');
}
// Each device owns its downloads. Resume only playlist items added or
// started here, never a bulk download of another device's entire account.
function playlistPendingKey(){return 'dag_playlist_pending_v1:'+String(currentUser||'guest').toLowerCase();}
function offlinePending(){
    try{return new Set(JSON.parse(localStorage.getItem(playlistPendingKey())||'[]'));}
    catch(_){return new Set();}
}
function markOfflinePending(url,pending){
    if(!currentUser||!url)return;
    const items=offlinePending();
    if(items.has(url)===pending)return;
    if(pending)items.add(url);else items.delete(url);
    try{localStorage.setItem(playlistPendingKey(),JSON.stringify([...items]));}catch(_){}
}
function syncPlaylistOfflineCache(started=null){
    if(!currentUser)return;
    if(started){
        if(!canSaveTrackOffline(started)||started._playingFromCache)return;
        const url=canonicalTrackUrl(started);
        if(!isUrlStillInAnyPlaylist(started)&&!started._pendingSaveSource)return;
        markOfflinePending(url,true);
        queuePlaylistTrackOnDevice(started);
        return;
    }
    const pending=offlinePending();
    if(!pending.size)return;
    const seen=new Set();
    for(const track of [...playlists.flatMap(pl=>pl.tracks||[]), ...offlineCatalogRead()]){
        const url=canonicalTrackUrl(track);
        if(pending.has(url)&&!seen.has(url)){seen.add(url);queuePlaylistTrackOnDevice(track);}
    }
}
function notifyOfflineReady(track){
    if(canonicalTrackUrl(playbackPlaylist[currentIndex])===canonicalTrackUrl(track))
        updatePlayingHeart();
    if(currentTab==='offline' && !multiTracks.active &&
       !playlist.some(t=>canonicalTrackUrl(t)===canonicalTrackUrl(track))){
        playlist.push(track);
        renderPlaylist();
    }
}
let downloadsLoading=false;
window.openDownloadedTracks=async function(){
    quickMixRequestId++;
    const owner=currentCacheOwner();
    currentTab='offline';playlist=[];downloadsLoading=true;
    const label=document.getElementById('active-tab-name');
    if(label)label.style.display='none';
    renderPlaylist();
    try{
        const ready=await offlineTrackList();
        if(currentTab!=='offline'||currentCacheOwner()!==owner)return;
        const tracks=new Map([...ready,...playlist].map(t=>[canonicalTrackUrl(t),t]));
        playlist=[...tracks.values()];
    }catch(_){showNotification('Не удалось проверить сохранённые треки.');}
    finally{
        downloadsLoading=false;
        if(currentTab==='offline'&&currentCacheOwner()===owner)renderPlaylist();
    }
};
function renderDownloadsHeader(){
    const head=document.createElement('section');head.className='device-library-head';
    head.innerHTML='<i class="fas fa-circle-down" aria-hidden="true"></i><div><h2>Скачано</h2><p role="status"></p></div>';
    head.querySelector('p').textContent=downloadsLoading?'Проверяем файлы…':
        'На этом устройстве · '+playlist.length;
    const items=playlists.flatMap(pl=>pl.tracks||[]).filter(canSaveTrackOffline);
    if(currentUser&&items.length&&navigator.onLine!==false){
        const download=document.createElement('button');download.type='button';
        download.innerHTML='<i class="fas fa-download" aria-hidden="true"></i> Все плейлисты';
        download.onclick=()=>showConfirm('Скачать все доступные песни из плейлистов на это устройство? Будет использован интернет-трафик.',()=>startOfflineBatch(items));
        head.appendChild(download);
    }
    const status=document.createElement('small');status.id='showcase-download-progress';
    status.setAttribute('role','status');head.appendChild(status);
    listEl.appendChild(head);
    if(offlineBatch?.pending.size)renderOfflineBatchProgress();
}

function getOfflineCachedTracks() {
    if (!IS_NATIVE_APP) return [];
    const owner = currentCacheOwner();
    const index = readNativeAudioIndex();

    return Object.values(index)
        .filter(entry => {
            if (!entry || !entry.url || !entry.path) return false;
            const owners = Array.isArray(entry.owners) ? entry.owners : [];
            return owners.includes(owner);
        })
        .sort((a, b) =>
            Number(b.lastPlayedAt || b.lastAccessAt || b.cachedAt || 0) -
            Number(a.lastPlayedAt || a.lastAccessAt || a.cachedAt || 0)
        )
        .map(entry => ({
            title: entry.title || 'Сохранённый трек',
            artist: entry.artist || 'Khaib Player',
            url: entry.url,
            thumb: entry.thumb || '',
            source: entry.source || 'OFFLINE',
            type: 'audio',
            _offlineCached: true
        }));
}

// Delete one downloaded song on this device, leaving every playlist intact.
window.removeOfflineSavedTrack=function(index){
    if(currentTab!=='offline')return;
    const track=playlist[index],url=canonicalTrackUrl(track);
    if(!track||!url)return;
    if(nativeCacheWorkerRunning||webCacheWorkerRunning)
        return showNotification('Дождитесь завершения скачивания перед удалением.');
    const playing=playbackPlaylist[currentIndex];
    if(playbackWanted&&canonicalTrackUrl(playing)===url)
        return showNotification('Сначала поставьте эту песню на паузу.');
    showConfirm('Удалить «'+String(track.title||'трек')+'» с этого устройства? В плейлистах песня останется.',async ()=>{
        const removed=await deleteDeviceCachedTrack(track,true,true);
        if(!removed)return showNotification('Не удалось удалить аудиофайл. Проверьте хранилище.');
        try {
            localStorage.setItem(offlineKeepKey(),JSON.stringify(
                offlineKeptUrls().filter(item=>item!==url)));
            localStorage.setItem(offlineCatalogKey(),JSON.stringify(
                offlineCatalogRead().filter(item=>canonicalTrackUrl(item)!==url)));
        }catch(e){}
        markOfflinePending(url,false);
        if(playing&&canonicalTrackUrl(playing)===url)playing._playingFromCache=false;
        if(playbackTab==='offline'){
            const previous=playbackPlaylist[currentIndex];
            playbackPlaylist=playbackPlaylist.filter(item=>canonicalTrackUrl(item)!==url);
            currentIndex=previous?playbackPlaylist.findIndex(item=>
                canonicalTrackUrl(item)===canonicalTrackUrl(previous)):-1;
            if(currentIndex<0){
                playbackWanted=false;
                try{mainAudio.pause();mainAudio.removeAttribute('src');mainAudio.load();}catch(e){}
                updateState(false);
            }
        }
        if(currentTab==='offline'){
            playlist=await offlineTrackList();
            renderPlaylist();
        }
        updatePlayingHeart();
        showNotification('Песня удалена из офлайна.');
    });
};
// --- ПОЛНОЭКРАННЫЙ РЕЖИМ (ПО КНОПКЕ) ---
window.toggleFullScreen = function() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            showNotification(`Функция заблокирована устройством`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
};

document.addEventListener('fullscreenchange', () => {
    const btnIcon = document.querySelector('button[onclick="toggleFullScreen()"] i');
    if (btnIcon) {
        if (document.fullscreenElement) {
            btnIcon.classList.remove('fa-expand');
            btnIcon.classList.add('fa-compress');
        } else {
            btnIcon.classList.remove('fa-compress');
            btnIcon.classList.add('fa-expand');
        }
    }
});

function isJamendoStreamUrl(url) {
    try {
        const parsed=new URL(resolveMediaUrl(url),window.location.href);
        return parsed.protocol==='https:' &&
            (parsed.hostname==='storage.jamendo.com' ||
             parsed.hostname.endsWith('.storage.jamendo.com'));
    } catch(e) { return false; }
}
window.downloadTrackFile = function(index) {
    const track = playlist[index];
    if (!track || !track.url) return;
    if(['[JAMENDO]','[OPENVERSE]','[COMMONS]','[ARCHIVE]','[PARTNER]'].includes(track.source) ||
        isJamendoStreamUrl(track.url)){
        showNotification('Запись доступна для прослушивания. Скачивание из этого источника отключено.');
        return;
    }
    const safeTitle = `${track.artist} - ${track.title}`;
    showNotification(`Начинаем скачивание: ${safeTitle}`);
    const downloadUrl = appServerUrl(`/download.php?url=${encodeURIComponent(resolveMediaUrl(track.url))}&title=${encodeURIComponent(safeTitle)}`);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.setAttribute('download', safeTitle + '.mp3'); 
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
};

// The visible download action stores a verified local file for Offline.
// External MP3 export remains available as downloadTrackFile.
function canSaveTrackOffline(track) {
    // Offline copying is distinct from streaming. A search result or direct
    // CDN link does not establish a right to retain its audio. Current search
    // providers expose no verified offline grant; own uploaded files do.
    if (!track?.url) return false;
    try {
        const url = new URL(resolveMediaUrl(track.url));
        return track.source !== '[JAMENDO]' && url.origin === DAG_SERVER_ORIGIN && !url.search && !url.hash &&
            /^\/uploads\/track_[a-zA-Z0-9_.-]+\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(url.pathname);
    } catch (_) { return false; }
}
// The list and fullscreen player deliberately share the same verified
// offline queue: a "download" never silently exports/plays an unverified URL.
function saveTrackOffline(track) {
    if(!track?.url)return false;
    if(!canSaveTrackOffline(track)){
        showNotification('Этот источник не разрешает сохранение для офлайна.');return false;
    }
    if(navigator.onLine===false){
        showNotification('Для скачивания песни нужна сеть.');return false;
    }
    if(IS_NATIVE_APP){
        if(!nativeAudioCacheBridge()){
            showNotification('Локальное хранилище Android недоступно.');return false;
        }
        enqueueNativeTrackCache(track,'manual',true);
    }else{
        if(!('caches' in window)){
            showNotification('Браузер не поддерживает локальное аудиохранилище.');return false;
        }
        enqueueWebTrackCache(track,'manual',true);
    }
    offlineCatalogRemember(track);
    rememberOfflineProfileSelection([track]);
    showNotification('Трек выбран в профиле и добавлен в очередь локального скачивания.');
    return true;
}
window.downloadTrack = function(index) {
    return saveTrackOffline(playlist[index]);
};
function downloadPlayingTrackOffline() {
    return saveTrackOffline(playbackPlaylist[currentIndex]);
}

// --- УСТАНОВКА ПРИЛОЖЕНИЯ (PWA) ---
// Надёжная схема: используем только фактически поддерживаемый браузером
// beforeinstallprompt. Экспериментальные install API намеренно не используем.
let defPrompt = null;
let appInstalledThisSession = false;
let installBusy = false;

const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
              (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(navigator.userAgent);

function isAppStandalone() {
    return IS_NATIVE_APP || appInstalledThisSession ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.navigator.standalone === true ||
        document.referrer.indexOf('android-app://') === 0;
}

function getBrowserInfo() {
    const ua = navigator.userAgent || '';
    return {
        androidWebView: isAndroid && (/\bwv\b/i.test(ua) || /; wv\)/i.test(ua) ||
            (/Version\/4\.0/i.test(ua) && /Chrome\//i.test(ua))),
        samsung: /SamsungBrowser/i.test(ua),
        yandex: /YaBrowser/i.test(ua),
        edge: /EdgA|EdgiOS|Edg\//i.test(ua),
        firefox: /Firefox|FxiOS/i.test(ua),
        chrome: /Chrome|CriOS/i.test(ua) && !/EdgA|EdgiOS|Edg\/|OPR|Opera|YaBrowser|SamsungBrowser/i.test(ua),
        safari: /Safari/i.test(ua) && !/Chrome|CriOS|Edg|OPR|Opera|YaBrowser|SamsungBrowser|Firefox|FxiOS/i.test(ua),
        mac: /Macintosh|Mac OS X/i.test(ua) && !isIOS,
        windows: /Windows/i.test(ua),
        linux: /Linux/i.test(ua) && !isAndroid
    };
}

function getInstallButton() {
    return document.getElementById('pwa-install-btn');
}

function setInstallButtonState() {
    const btn = getInstallButton();
    if (!btn) return;

    if (isAppStandalone()) {
        btn.style.display = 'none';
        btn.disabled = true;
        return;
    }

    btn.style.display = '';
    btn.disabled = installBusy;
    btn.style.opacity = installBusy ? '0.7' : '1';
    btn.innerHTML = installBusy
        ? '<i class="fas fa-spinner fa-spin"></i> Открываем установку...'
        : '<i class="fas fa-mobile-screen-button"></i> Установить приложение';
}

function showInstallHelpForCurrentBrowser() {
    const info = getBrowserInfo();

    if (isIOS) {
        const iosModal = document.getElementById('ios-modal');
        if (iosModal) iosModal.classList.add('show');
        return;
    }

    const help = document.getElementById('install-help-text');
    const modal = document.getElementById('android-modal');
    if (!help || !modal) {
        showNotification('Используйте команду установки в меню браузера.');
        return;
    }

    if (info.yandex && isAndroid) {
        help.innerHTML =
            '<b>Яндекс Браузер не передал странице системный install prompt.</b><br><br>' +
            'Нажмите меню браузера <b>⋮</b> → <b>«Добавить ярлык»</b> / <b>«Добавить на домашний экран»</b> → <b>«Добавить»</b>.';
    } else if (info.yandex && (info.windows || info.mac || info.linux)) {
        help.innerHTML =
            '<b>Установка в Яндекс Браузере выполняется через Умную строку.</b><br><br>' +
            'Справа в Умной строке выберите <b>«Установить как приложение»</b> и подтвердите установку.';
    } else if (info.androidWebView) {
        help.innerHTML =
            '<b>Встроенный браузер Android / WebView не даёт сайту системный install prompt.</b><br><br>' +
            'Откройте pl.khaib.ru в Chrome, Edge, Яндекс Браузере или Samsung Internet.';
    } else if (info.safari && info.mac) {
        help.innerHTML = 'В Safari выберите <b>Файл → Добавить в Dock</b>.';
    } else if (info.firefox && (info.windows || info.mac || info.linux)) {
        help.innerHTML =
            'Firefox на компьютере не предоставляет системный PWA install prompt. ' +
            'Используйте Chrome, Edge или функцию установки сайта в самом браузере.';
    } else if (isAndroid) {
        help.innerHTML =
            'Откройте меню браузера <b>⋮</b> и выберите <b>«Установить приложение»</b> или <b>«Добавить на главный экран»</b>.';
    } else {
        help.innerHTML =
            'Браузер не передал странице системный install prompt. Используйте встроенную команду браузера ' +
            '<b>«Установить приложение»</b> / <b>«Добавить сайт как приложение»</b>.';
    }

    modal.classList.add('show');
}

window.addEventListener('beforeinstallprompt', function(event) {
    event.preventDefault();
    defPrompt = event;
    setInstallButtonState();
});

window.addEventListener('appinstalled', function() {
    appInstalledThisSession = true;
    defPrompt = null;
    installBusy = false;
    setInstallButtonState();
});

const standaloneMedia = window.matchMedia('(display-mode: standalone)');
if (standaloneMedia && typeof standaloneMedia.addEventListener === 'function') {
    standaloneMedia.addEventListener('change', setInstallButtonState);
}

window.triggerInstall = async function() {
    if (installBusy || isAppStandalone()) {
        setInstallButtonState();
        return;
    }

    if (isIOS) {
        closeModal('menu-modal');
        showInstallHelpForCurrentBrowser();
        return;
    }

    if (!defPrompt) {
        closeModal('menu-modal');
        showInstallHelpForCurrentBrowser();
        return;
    }

    installBusy = true;
    setInstallButtonState();

    const promptEvent = defPrompt;
    defPrompt = null;

    // prompt() вызывается непосредственно из пользовательского клика.
    closeModal('menu-modal');

    try {
        const result = await promptEvent.prompt();
        let choice = result && result.outcome ? result : null;

        if (!choice && promptEvent.userChoice) {
            choice = await promptEvent.userChoice;
        }

        if (choice && choice.outcome === 'accepted') {
            // appinstalled скроет кнопку после фактической установки.
        }
    } catch (error) {
        console.warn('PWA install prompt failed:', error);
        showInstallHelpForCurrentBrowser();
    } finally {
        installBusy = false;
        setInstallButtonState();
    }
};

// On iOS a Home Screen web app is installed through the system Share menu,
// not via a downloaded IPA or the Android beforeinstallprompt.
const IOS_BANNER_HIDDEN_KEY='dag_ios_banner_dismissed_1';
function showIOSInstallGuide() {
    if(IS_NATIVE_APP)return;
    closeModal('menu-modal');
    const modal=document.getElementById('ios-install-modal');
    if(!modal)return;
    const other=document.getElementById('ios-install-other-browser');
    if(other)other.hidden=!(isIOS&&!getBrowserInfo().safari);
    modal.classList.add('show');
}
function dismissIOSInstallBanner() {
    try {localStorage.setItem(IOS_BANNER_HIDDEN_KEY,'1');}catch(e){}
    document.getElementById('ios-install-banner').hidden=true;
}
function refreshIOSInstallControls() {
    const visible=isIOS&&!IS_NATIVE_APP&&!isAppStandalone();
    const menu=document.getElementById('ios-install-guide-btn');
    const banner=document.getElementById('ios-install-banner');
    if(menu)menu.hidden=!visible;
    if(banner)banner.hidden=!(visible&&localStorage.getItem(IOS_BANNER_HIDDEN_KEY)!=='1');
    const androidApk=document.getElementById('android-apk-download-btn');
    // Never invite iPhone users to download an Android-only APK.
    if(androidApk)androidApk.hidden=isIOS;
}
refreshIOSInstallControls();
window.addEventListener('appinstalled',refreshIOSInstallControls);
if(standaloneMedia?.addEventListener)standaloneMedia.addEventListener('change',refreshIOSInstallControls);


// --- API & AUTH ---
async function api(action, data = {}, options = {}) {
    const payload = Object.assign({}, data, { action: action });
    // Broken-stream failover must not wait on the full search UI timeout.
    // Normal interactive search requests retain their existing budgets.
    const shortSourceRecovery = ['search_global', 'search_playable_catalog'].includes(action) &&
        options?.shortSourceRecovery === true;
    // Radio discovery is latency sensitive: normal interactive searches keep
    // their existing larger budget; each Wave request has a bounded wait.
    const waveDiscovery = ['search_global','search_playable_catalog'].includes(action) &&
        options?.waveDiscovery === true;
    const waveFast = waveDiscovery && data.mode === 'fast';
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
    };

    const sessionToken = nativeSessionToken();
    if (sessionToken) headers['X-DAG-Session'] = sessionToken;

    try {
        let parsed;

        if (IS_NATIVE_APP) {
            const response = await nativeHttpRequest({
                url: appServerUrl('/api.php?t=' + Date.now()),
                method: 'POST',
                headers: headers,
                data: payload,
                // Android primary HTTPS bridge uses verified-IP DNS and avoids
                // the old 3 x sequential timeout chain for search/profile.
                connectTimeout: shortSourceRecovery ? 4000 : (waveDiscovery ? 4000 : 8000),
                readTimeout: shortSourceRecovery ? 7000 : waveDiscovery ? (waveFast ? 7000 : 14000) :
                    (['search_global','search_playable_catalog'].includes(action) ? 35000 : (isWeakConnection() ? 25000 : 16000))
            });

            if (!response || response.status < 200 || response.status >= 300) {
                throw new Error('HTTP ' + (response ? response.status : 0));
            }

            parsed = typeof response.data === 'string'
                ? JSON.parse(response.data)
                : response.data;
        } else {
            const controller = new AbortController();
            const timeout = setTimeout(function() {
                controller.abort();
            }, shortSourceRecovery ? 7000 : waveDiscovery ? (waveFast ? 7000 : 15000) :
                (['search_global','search_playable_catalog'].includes(action) ? 45000 : (isWeakConnection() ? 30000 : 15000)));

            try {
                const res = await fetch(appServerUrl('/api.php?t=' + Date.now()), {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: headers,
                    body: JSON.stringify(payload),
                    signal: controller.signal
                });

                const text = await res.text();
                if (!res.ok) {
                    throw new Error('HTTP ' + res.status + ': ' + text.slice(0, 180));
                }
                parsed = JSON.parse(text);
            } finally {
                clearTimeout(timeout);
            }
        }

        if (IS_NATIVE_APP) {
            nativeApiReachable = true;
        }

        if (IS_NATIVE_APP && (action === 'login' || action === 'register') && parsed && parsed.session_token) {
            localStorage.setItem(NATIVE_SESSION_KEY, String(parsed.session_token));
        }
        if (IS_NATIVE_APP && action === 'logout') {
            localStorage.removeItem(NATIVE_SESSION_KEY);
        }

        return parsed || {};
    } catch (e) {
        console.error('API request failed:', action, e);
        if (IS_NATIVE_APP) {
            nativeApiReachable = false;
        }

        const detail = String(
            (e && (e.message || e.error || (e.data && e.data.message))) || e || ''
        );

        recordConnectivityFailure(e);
        if (e && e.name === 'AbortError') {
            return { error: 'Сервер отвечает слишком долго. Проверьте интернет и повторите.',
                error_code: 'timeout' };
        }
        if (isDnsResolutionFailure(e)) {
            return { error: 'Ошибка DNS: магнитола не может определить адрес pl.khaib.ru.',
                error_code: 'dns' };
        }
        if (/SSL|certificate|CERT_/i.test(detail)) {
            return { error: 'Ошибка защищённого соединения с pl.khaib.ru.',
                error_code: 'tls' };
        }
        if (/timeout|timed out/i.test(detail)) {
            return { error: 'Сервер pl.khaib.ru не ответил вовремя.', error_code: 'timeout' };
        }
        return { error: explainConnectionFailure(e), error_code: 'network' };
    }
}


function renderCurrentPlaylistFromAccountData() {
    // Update the sidebar only when playlist data actually changed (including
    // the last offline snapshot or a fresh server sync).
    window.dispatchEvent(new Event('dag-playlists-updated'));

    // Account sync must never interrupt an active Wave, charts, or offline
    // station by unexpectedly switching tabs back to Search.
    if (currentTab === 'search') {
        playlist = searchPlaylistCache;
        renderPlaylist();
    } else if (currentTab === 'studio-likes') {
        playlist = likedPlaylistTracks();
        renderPlaylist();
    } else if (currentTab === 'offline' || String(currentTab).startsWith('mix:')) {
        // Continuous radio owns its playback/list state; leave it untouched.
    } else {
        const pl = playlists.find(p => String(p.id) === String(currentTab));
        if (pl) {
            playlist = [...(pl.tracks || [])];
            renderPlaylist();
        } else {
            switchTab('search');
        }
    }
    window.dispatchEvent(new CustomEvent('dag-library-changed'));
}

// Account preferences sync on PC / PWA / Android with the same signed-in user.
// Offline files, last play position and device storage limits remain local.
window.DAG_PROFILE_SYNC?.configure({
    api,
    getUser: () => currentUser,
    canSendLarge: () => !playbackWanted || isCurrentTrackFullyReady() ||
        bufferedSecondsAhead() >= (getNetworkProfile().weak ? 100 : 60),
    status: message => {
        const el=document.getElementById('profile-sync-status');
        if(el)el.textContent=message;
    },
    read: key => {
        const raw = item => localStorage.getItem(item);
        const parsed = item => {
            try { const value=raw(item); return value===null?undefined:JSON.parse(value); }
            catch(_) { return undefined; }
        };
        if(key==='equalizer')return parsed(EQ_STORAGE_KEY);
        if(key==='visualizer')return parsed('dag_visualizer_settings_v1');
        if(key==='taste')return parsed(TASTE_STORAGE_PREFIX+tasteOwnerKey());
        if(key==='likes_exclusions')return parsed(LIKES_EXCLUSIONS_PREFIX+tasteOwnerKey());
        if(key==='search_history')return parsed(SEARCH_HISTORY_KEY);
        if(key==='soft_leveling')return raw(EQ_LIMITER_KEY)===null?undefined:raw(EQ_LIMITER_KEY)==='on';
        if(key==='smart_radio')return raw(SMART_RADIO_KEY)===null?undefined:raw(SMART_RADIO_KEY)!=='off';
        if(key==='traffic_saver')return raw(STREAM_ECONOMY_KEY)===null?undefined:raw(STREAM_ECONOMY_KEY)==='on';
        if(key==='rainbow_speed')return raw(RAINBOW_SPEED_KEY)===null?undefined:rainbowSpeedSeconds();
        if(key==='offline_library')return localStorage.getItem(offlineProfileKey())===null
            ?undefined:{tracks:offlineProfileTracks()};
        return undefined;
    },
    apply: (key,value) => {
        if(key==='equalizer'){
            const defaults={enabled:true,preset:'flat',gains:[0,0,0,0,0,0,0]};
            const source=value&&typeof value==='object'?value:defaults;
            eqState={
                enabled:source.enabled!==false,
                preset:EQ_PRESETS[source.preset]?source.preset:'custom',
                gains:Array.isArray(source.gains)&&source.gains.length===7
                    ?source.gains.map(v=>Math.max(-12,Math.min(12,Number(v)||0)))
                    :[...defaults.gains]
            };
            localStorage.setItem(EQ_STORAGE_KEY,JSON.stringify(eqState));
            renderEqualizer();
            if(!NATIVE_MEDIA3_ACTIVE||nativeEqualizerRestored)applyEqualizerState();
        }else if(key==='visualizer'){
            if(value===undefined)localStorage.removeItem('dag_visualizer_settings_v1');
            else localStorage.setItem('dag_visualizer_settings_v1',JSON.stringify(value));
            window.dispatchEvent(new CustomEvent('dag-profile-visualizer',{detail:{value}}));
        }else if(key==='smart_radio'){
            smartRadioEnabled=value!==false;
            localStorage.setItem(SMART_RADIO_KEY,smartRadioEnabled?'on':'off');
            smartRadioRequestSerial++;smartRadioPrefetch=null;
            renderSmartRadioState();
        }else if(key==='traffic_saver'){
            const enabled=value===true;
            localStorage.setItem(STREAM_ECONOMY_KEY,enabled?'on':'off');
            const input=document.getElementById('traffic-saver-switch');
            if(input)input.checked=enabled;
        }else if(key==='soft_leveling'){
            localStorage.setItem(EQ_LIMITER_KEY,value===true?'on':'off');
            renderEqualizer();
            if(!NATIVE_MEDIA3_ACTIVE&&eqGraphReady)applyEqualizerState();
        }else if(key==='rainbow_speed'){
            localStorage.setItem(RAINBOW_SPEED_KEY,String(Number.isInteger(value)?value:16));
            syncRainbowSpeedControl();
            if(localStorage.getItem('dag_theme')==='rainbow')startRainbowCycle();
        }else if(key==='taste'){
            if(value===undefined)localStorage.removeItem(TASTE_STORAGE_PREFIX+tasteOwnerKey());
            else localStorage.setItem(TASTE_STORAGE_PREFIX+tasteOwnerKey(),JSON.stringify(value));
            scheduleWaveWarmup();
        }else if(key==='likes_exclusions'){
            localStorage.setItem(LIKES_EXCLUSIONS_PREFIX+tasteOwnerKey(),JSON.stringify(value||{}));
            window.dispatchEvent(new Event('dag-library-changed'));
        }else if(key==='search_history'){
            localStorage.setItem(SEARCH_HISTORY_KEY,JSON.stringify(Array.isArray(value)?value:[]));
            closeSearchHistory();
        }else if(key==='offline_library'){
            // Sync selection metadata only, never claim a missing audio file
            // is present in the local cache after signing in on another device.
            offlineProfileWrite(Array.isArray(value?.tracks)?value.tracks:[],false);
        }
    }
});

function hydrateCachedAccount(username) {
    if (!username) return false;
    const cached = loadOfflinePlaylistsSnapshot(username);
    if (!Array.isArray(cached)) return false;

    currentUser = username;
    playlists = [...cached];
    playlistSnapshotOwner = username;
    updatePlayingHeart();
    renderCurrentPlaylistFromAccountData();
    return cached.length > 0;
}

async function checkAuth() {
    const lastKnownUser = String(
        localStorage.getItem(LAST_DEVICE_USER_KEY) ||
        localStorage.getItem(LAST_NATIVE_USER_KEY) ||
        ''
    );

    // Сразу показываем последнюю локальную копию аккаунта. Проверка сервера идёт
    // следом и обновит её, но медленный интернет больше не оставляет пустой экран.
    if (lastKnownUser) {
        hydrateCachedAccount(lastKnownUser);
        restoreNativePlaybackSnapshot();
        scheduleWaveWarmup();
    }

    if (navigator.onLine === false && lastKnownUser) {
        currentUser = lastKnownUser;
        window.DAG_PROFILE_SYNC?.start(currentUser).catch(()=>{});
        return;
    }

    const res = await api('check_auth');

    if (res && res.logged_in) {
        currentUser = res.username;
        localStorage.setItem(LAST_DEVICE_USER_KEY, currentUser);
        if (IS_NATIVE_APP) {
            localStorage.setItem(LAST_NATIVE_USER_KEY, currentUser);
        }
        if (res.theme) setTheme(res.theme, false);
        window.DAG_PROFILE_SYNC?.start(currentUser).catch(()=>{});
        await loadUserData();
        restoreNativePlaybackSnapshot();
        return;
    }

    // Сетевой сбой не уничтожает локальный профиль/плейлисты.
    if (res && res.error && lastKnownUser) {
        currentUser = lastKnownUser;
        hydrateCachedAccount(lastKnownUser);
        return;
    }

    currentUser = null;
    window.DAG_PROFILE_SYNC?.signOut();
    resetDeviceDownloadQueue();
    localStorage.removeItem(LAST_DEVICE_USER_KEY);
    if (IS_NATIVE_APP) {
        localStorage.removeItem(NATIVE_SESSION_KEY);
        localStorage.removeItem(LAST_NATIVE_USER_KEY);
    }
    playlists = [];
    renderCurrentPlaylistFromAccountData();
}

async function loadUserData(force = false) {
    const username = currentUser;
    if (!username) return false;
    // При смене учётной записи сначала показываем снимок с устройства.
    if (playlistSnapshotOwner !== username) {
        const local = loadOfflinePlaylistsSnapshot(username);
        playlists = Array.isArray(local) ? [...local] : [];
        playlistSnapshotOwner = username;
        renderCurrentPlaylistFromAccountData();
    }
    if (navigator.onLine === false) {
        updatePlaylistSyncStatus('error', 'Нет сети · используем локальные плейлисты');
        return false;
    }
    // Старый ответ не может перезаписать более поздний — запросы сериализованы.
    if (playlistSyncPromise) {
        const previous = await playlistSyncPromise;
        if (!force || currentUser !== username) return previous;
    }
    updatePlaylistSyncStatus('', 'Синхронизация плейлистов…');
    const promise = (async function() {
        const data = await api('get_data');
        if (username !== currentUser) return false;
        if (!Array.isArray(data)) {
            updatePlaylistSyncStatus('error', 'Сбой синхронизации · локальная копия сохранена');
            if (data?.error !== 'Auth required') retryPlaylistSyncLater();
            return false;
        }
        // Локальную копию заменяем только полным успешным ответом сервера.
        playlists = [...data];
        playlistSnapshotOwner = username;
        updatePlayingHeart();
        saveOfflinePlaylistsSnapshot(data);
        renderCurrentPlaylistFromAccountData();
        playlistSyncErrors = 0;
        if (playlistSyncTimer) { clearTimeout(playlistSyncTimer); playlistSyncTimer = null; }
        updatePlaylistSyncStatus('ok', 'Плейлисты синхронизированы · есть локальная копия');
        syncPlaylistOfflineCache();
        showDeviceCacheStatus();
        scheduleWaveWarmup();
        return true;
    })();
    playlistSyncPromise = promise;
    try { return await promise; }
    finally { if (playlistSyncPromise === promise) playlistSyncPromise = null; }
}

window.manualSyncPlaylists = async function() {
    if (!currentUser) return showNotification('Войдите для синхронизации плейлистов');
    const button = document.getElementById('playlist-sync-btn');
    if (button) button.disabled = true;
    try {
        const [ok, profileOk] = await Promise.all([
            loadUserData(true),
            window.DAG_PROFILE_SYNC?.refresh(true) ?? Promise.resolve(false)
        ]);
        if ((!ok || !profileOk) && navigator.onLine !== false) {
            showNotification('Не все данные удалось синхронизировать. Локальные копии сохранены.');
        }
    } finally { if (button) button.disabled = false; }
};

// --- TEYES CC3: native screen wake + лёгкая фиксация позиции трека ---
const DAG_PLAYBACK_SNAPSHOT_KEY = 'dag_car_last_play_v1';
let dagLastPlaybackSnapshotAt = 0;
let dagRestorePosition = null;
function saveNativePlaybackSnapshot(force = false) {
    if (!IS_NATIVE_APP || currentIndex < 0 || !playbackPlaylist[currentIndex]) return;
    if (!force && Date.now() - dagLastPlaybackSnapshotAt < 10000) return;
    dagLastPlaybackSnapshotAt = Date.now();
    const track = playbackPlaylist[currentIndex];
    try {
        localStorage.setItem(DAG_PLAYBACK_SNAPSHOT_KEY, JSON.stringify({
            playlistId: String(playbackTab), url: String(track.url || ''),
            position: Number.isFinite(mainAudio.currentTime) ? Math.max(0, mainAudio.currentTime) : 0,
            wasPlaying: !!playbackWanted,
            tracks: playbackPlaylist.slice(0, 100).map(t => ({
                id:t.id, title:t.title, artist:t.artist, url:t.url,
                thumb:t.thumb, source:t.source, type:t.type || 'audio',
                _smartRadio:!!t._smartRadio
            })),
            savedAt: Date.now()
        }));
    } catch (error) {}
}
function restoreNativePlaybackSnapshot() {
    if (!IS_NATIVE_APP || currentIndex >= 0) return;
    try {
        const saved = JSON.parse(localStorage.getItem(DAG_PLAYBACK_SNAPSHOT_KEY) || 'null');
        if (!saved || !saved.url || !saved.savedAt || Date.now() - saved.savedAt > 3 * 86400000) return;
        const pl = playlists.find(item => String(item.id) === String(saved.playlistId));
        if (pl) switchTab(pl.id);
        const tracks = Array.isArray(saved.tracks) ? saved.tracks.filter(t => t?.url).slice(0, 100) :
            (pl?.tracks || []).filter(t => t?.url);
        if (!tracks.length) return;
        const index = tracks.findIndex(t => t.url === saved.url);
        if (index < 0) return;
        playbackPlaylist = tracks;
        playbackTab = String(saved.playlistId || 'search');
        currentIndex = index;
        // Process recreation never autoplays: explicit Play continues at snapshot position.
        playbackWanted = false;
        dagRestorePosition = { url:saved.url, position:Math.max(0,Number(saved.position)||0) };
        playbackPlaylist[index]._resumeTime = dagRestorePosition.position;
        titleEl.textContent = tracks[index].title || 'Сохранённый трек';
        artistEl.textContent = (tracks[index].artist || '') + ' · нажмите ▶ для продолжения';
        updateActiveTrackInList(index);
        updatePlaybackQueueBadge();
    } catch (error) { console.warn('Playback snapshot restore unavailable'); }
}

function setNativeCarKeepAwake(enabled) {
    const screen = window.DAG_NATIVE_BRIDGE && window.DAG_NATIVE_BRIDGE.screen;
    if (IS_NATIVE_APP && screen && typeof screen.setKeepScreenOn === 'function') {
        screen.setKeepScreenOn({ enabled: !!enabled }).catch(function() {});
    }
}
let nativeResumeCheck = null;
window.addEventListener('dag-native-state', function(event) {
    const active = !!event.detail?.isActive;
    clearTimeout(nativeResumeCheck);
    nativeResumeCheck = null;
    if (!active) {
        saveNativePlaybackSnapshot(true);
        clearTimeout(nativeCacheRetryTimer);
        nativeCacheRetryTimer = null;
    } else {
        updateProgress();
        scheduleNativeCacheWorker(2500);
        if (!mainAudio.paused) requestWakeLock();
        const token = currentPlaybackToken;
        nativeResumeCheck = setTimeout(function() {
            if (token !== currentPlaybackToken || !playbackWanted ||
                !playbackPlaylist[currentIndex] || streamRecoveryInFlight) return;
            // Audio-focus pause belongs to Media3 (navigation / phone call).
            // Reloading simply because paused cuts off a healthy local buffer.
            if (mainAudio.error || playbackIsFrozen()) {
                recoverCurrentStream('android-resume');
            }
        }, 2300);
    }
});
window.addEventListener('pagehide', function() { saveNativePlaybackSnapshot(true); });

// --- WAKE LOCK ---
async function requestWakeLock() {
    setNativeCarKeepAwake(true);
    try {
        if ('wakeLock' in navigator && !mainAudio.paused && !mainAudio.ended) {
            wakeLock = await navigator.wakeLock.request('screen');
        }
    } catch (err) {}
}
function releaseWakeLock() {
    setNativeCarKeepAwake(false);
    if (wakeLock !== null) {
        wakeLock.release().then(function() { wakeLock = null; }).catch(function() { wakeLock = null; });
    }
}
document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible' && !mainAudio.paused && !mainAudio.ended) {
        // JS timers may have been suspended while Media3 kept playing in
        // Maps/Android Auto. Refresh the clock before the stall supervisor runs.
        if (playbackWanted) resetMediaAdvanceClock(mainAudio.currentTime);
        requestWakeLock();
    }
});

if (mainAudio) {
    mainAudio.addEventListener('pause', function() {
        // Не начинаем новый сетевой запрос из-за кнопки «Пауза».
        if (playbackWanted || Date.now() - lastManualPauseAt < 90000) return;
        if (IS_NATIVE_APP) scheduleNativeCacheWorker(500);
        else scheduleWebCacheWorker(500);
    });
    mainAudio.addEventListener('ended', function() {
        if (IS_NATIVE_APP) scheduleNativeCacheWorker(500);
        else scheduleWebCacheWorker(500);
    });
}

window.addEventListener('online', function() {
    if (currentUser) {
        loadUserData(true).catch(function() {});
    }
    if (IS_NATIVE_APP) scheduleNativeCacheWorker(500);
    else scheduleWebCacheWorker(500);
});

updatePlaybackQueueBadge();
renderSmartRadioState();
// --- ДИАГНОСТИКА / ТАЙМЕР / СОСТОЯНИЕ КЭША ---
let sleepTimerAt = 0;
let sleepAfterCurrent = false;
function updateSleepTimerLabel() {
    const el=document.getElementById('sleep-timer-state');
    if(!el)return;
    el.textContent=sleepAfterCurrent?'После текущего трека':
        sleepTimerAt?'Осталось '+Math.max(0,Math.ceil((sleepTimerAt-Date.now())/60000))+' мин':'Выключен';
}
function setSleepTimer(value) {
    sleepAfterCurrent=value==='end';
    sleepTimerAt=typeof value==='number'&&value>0?Date.now()+value*60000:0;
    updateSleepTimerLabel();
}
function openSleepTimer() {
    updateSleepTimerLabel();document.getElementById('sleep-modal').classList.add('show');
}
setInterval(function(){
    if(sleepTimerAt && Date.now()>=sleepTimerAt) {
        setSleepTimer(0);
        if(playbackWanted)pausePlayback();
        showNotification('Таймер сна завершил воспроизведение.');
    } else if(sleepTimerAt)updateSleepTimerLabel();
},12000);
const playerEventLog = [];
function recordPlayerEvent(reason, code = 0) {
    playerEventLog.push({at:new Date().toLocaleTimeString('ru-RU'),
        reason:String(reason || 'unknown').slice(0,50), code:Number(code)||0});
    if (playerEventLog.length > 16) playerEventLog.shift();
}
function openPlayerDiagnostics() {
    refreshPlayerDiagnostics();document.getElementById('diagnostics-modal').classList.add('show');
}
let lastAppNetworkDiagnostics = '';
async function checkPlayerEndpoint(url) {
    const started = Date.now();
    try {
        if (IS_NATIVE_APP) {
            const response = await nativeHttpRequest({
                url: url + (url.includes('?') ? '&' : '?') + 'probe=' + Date.now(),
                method: 'GET',
                headers: { 'Accept':'text/plain,application/json', 'Cache-Control':'no-cache' },
                connectTimeout: 12000, readTimeout: 15000
            });
            const status = Number(response?.status || 0);
            if (status < 200 || status >= 400) return {ok:false,detail:'HTTP ' + status};
        } else {
            const controller = new AbortController();
            const timer = setTimeout(()=>controller.abort(), 18000);
            try {
                const response = await fetch(url + (url.includes('?') ? '&' : '?') + 'probe=' + Date.now(), {
                    signal:controller.signal, cache:'no-store'
                });
                if (!response.ok) return {ok:false,detail:'HTTP ' + response.status};
            } finally { clearTimeout(timer); }
        }
        return {ok:true,detail:'доступен (' + (Date.now()-started) + ' мс)'};
    } catch(error) {
        recordConnectivityFailure(error);
        return {ok:false,dns:isDnsResolutionFailure(error),
            detail: isDnsResolutionFailure(error) ? 'ошибка DNS'
                : explainConnectionFailure(error)};
    }
}
async function testPlayerConnectivity() {
    const out = document.getElementById('connectivity-check-info');
    const button = document.getElementById('connectivity-check-btn');
    if (!out) return;
    if (button) button.disabled = true;
    out.textContent = 'Проверяем соединение с API и сервером обновлений…';
    try {
        const endpoints = [
            ['Сайт и API', DAG_SERVER_ORIGIN + '/deploy-version.txt'],
            ['OTA', NATIVE_UPDATE_META_URL],
            ['GitHub', NATIVE_UPDATE_BACKUP_META_URL]
        ];
        const results = await Promise.all(endpoints.map(async ([label,url])=>
            ({label,...await checkPlayerEndpoint(url)})));
        const dnsCount = results.filter(item=>item.dns).length;
        const reachable = results.filter(item=>item.ok).length;
        lastAppNetworkDiagnostics = 'доступно ' + reachable + '/3';
        const lines = results.map(item=>item.label+': '+(item.ok?'✓ ':'✕ ')+item.detail);
        if (dnsCount >= 2) lines.push('Адреса не определяются на устройстве. Проверьте интернет и DNS; это не ошибка поиска музыкального каталога.');
        else if (!reachable) lines.push('С устройства не удалось связаться с серверами. Попробуйте другую точку доступа.');
        else if (!results[0].ok) lines.push('Нет соединения с API сайта — поиск музыки работать не сможет.');
        else if (!results[1].ok && !results[2].ok) lines.push('Источники OTA недоступны на этом соединении.');
        else lines.push('Соединение с доступными адресами установлено.');
        out.textContent=lines.join('\n');
        refreshPlayerDiagnostics();
    } finally {
        if(button) button.disabled = false;
    }
}

async function probeSourceAudio(track) {
    // Use the actual playback route. A successful HEAD only proves headers,
    // not that audio bytes reach this device at a usable speed.
    const url = shouldProxyMedia(track) ?
        buildProxyUrl(track, {weak:isWeakConnection()}) : resolveMediaUrl(track?.url);
    if (!url) return {ok:false,code:0,bytes:0,kbps:0};
    const started = Date.now(), target = 65536;
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),12000);
    let reader, status=0, bytes=0, firstMs=0;
    try {
        const response=await fetch(url,{method:'GET',headers:{Range:'bytes=0-65535'},
            signal:controller.signal,cache:'no-store'});
        status=response.status;
        const type=(response.headers.get('content-type')||'').toLowerCase();
        const range=response.headers.get('content-range')||'';
        if (![200,206].includes(status)||!type.startsWith('audio/')||
            (status===206&&!/^bytes\s+0-/i.test(range))||!response.body?.getReader)
            return {ok:false,code:status,bytes:0,kbps:0,ms:Date.now()-started};
        reader=response.body.getReader();
        while(bytes<target){
            if(playbackWanted) throw new Error('playback-priority');
            const chunk=await reader.read();
            if(chunk.done)break;
            if(!bytes)firstMs=Date.now()-started;
            bytes+=Math.min(chunk.value.byteLength,target-bytes);
        }
        const ms=Math.max(1,Date.now()-started);
        return {ok:bytes>=target,code:status,bytes,kbps:Math.round(bytes*8/ms),
            firstMs,ms};
    } catch(e) {
        const ms=Math.max(1,Date.now()-started);
        return {ok:false,code:status,bytes,kbps:Math.round(bytes*8/ms),firstMs,ms,
            interrupted:playbackWanted||String(e?.message)==='playback-priority'};
    } finally {
        clearTimeout(timer);
        controller.abort();
        if(reader)Promise.resolve(reader.cancel()).catch(()=>{});
    }
}
async function testMusicSourceHealth() {
    const result=document.getElementById('source-health-info');
    const button=document.getElementById('source-health-test');
    if (!result) return;
    if (playbackWanted) {
        result.textContent='Поставьте музыку на паузу: проверка не должна занимать канал воспроизведения.';
        return;
    }
    if (button) button.disabled=true;
    result.textContent='Проверяем музыкальные источники…';
    const started=Date.now();
    try {
        const query='Miyagi';
        const searches=await Promise.allSettled([
            api('search_global',{query,page:1,mode:'full',network:getNetworkProfile().weak?'weak':'normal'}),
            api('search_playable_catalog',{query})
        ]);
        const base=searches[0].status==='fulfilled'?searches[0].value:null;
        const extra=searches[1].status==='fulfilled'?searches[1].value:null;
        const sources=[
            {key:'muzo',label:'Muzofond',source:'[MUZOFOND]',response:base},
            {key:'hitmoz',label:'Hitmoz',source:'[HITMOZ]',response:base},
            {key:'hitmos',label:'Hitmos.fm',source:'[HITMOS]',response:extra},
            {key:'muzrecord',label:'MuzRecord',source:'[MUZRECORD]',response:extra},
            {key:'muzpace',label:'MuzPace',source:'[MUZPACE]',response:extra}
        ];
        const lines=sources.map(({key,label,source,response})=>{
            if(response?.error) return label+': ошибка API — '+String(response.error);
            const info=response?.sources?.[key];
            const count=Array.isArray(response?.data)?response.data.filter(t=>t?.source===source).length:0;
            return label+': '+(!info?'нет данных API':count+' тр. (HTTP '+(Number(info.http)||0)+')');
        });
        const render=()=>{
            result.textContent=['Проверка '+sources.length+' источников · '+((Date.now()-started)/1000).toFixed(1)+' с',
                ...lines,
                'Поиск — с сервера, аудио — по маршруту воспроизведения с этого устройства.',
                'Скорость включает время подключения; 64 КиБ — короткая проба, не гарантия стабильности всей песни.',
                'Для проверки без VPN запустите тест в России с выключенным VPN и остановленной музыкой.'
            ].join('\n');
        };
        render();
        // Sequential probes avoid competing with each other for mobile bandwidth.
        for(let index=0;index<sources.length;index++){
            if(playbackWanted){lines.push('Проверка остановлена: началось воспроизведение.');break;}
            const {source,response}=sources[index];
            const item=Array.isArray(response?.data)?response.data.find(t=>t?.url&&t.source===source):null;
            if(!item){lines[index]+=' · аудио: нет образца';continue;}
            const probe=await probeSourceAudio(item);
            if(probe.interrupted){lines.push('Проверка остановлена: началось воспроизведение.');break;}
            lines[index]+=' · аудио: '+(probe.ok?(probe.kbps>=400?'достаточная скорость':'медленная проба'):'не удалось получить 64 КиБ')+
                ' (HTTP '+probe.code+', '+Math.round((probe.bytes||0)/1024)+' КиБ, '+probe.kbps+' кбит/с'+
                (probe.firstMs?', первый байт '+probe.firstMs+' мс':'')+')';
            render();
        }
        render();
        recordPlayerEvent('provider-diagnostics');
    } catch(error) {
        result.textContent='Проверка источников: '+explainConnectionFailure(error);
    } finally { if(button) button.disabled=false; }
}
function copyPlayerDiagnostics() {
    const content=['Khaib Player diagnostics',
        document.getElementById('diagnostics-info')?.textContent || '',
        document.getElementById('source-health-info')?.textContent || '',
        document.getElementById('connectivity-check-info')?.textContent || '',
        'Последняя ошибка соединения: '+(lastConnectivityFailure || 'нет')].join('\n');
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(content).then(
            ()=>showNotification('Диагностика скопирована без ссылок на треки и токенов.'),
            ()=>showNotification('Не удалось скопировать отчёт.'));
    } else showNotification('Буфер обмена недоступен на этом устройстве.');
}
function refreshPlayerDiagnostics() {
    const el=document.getElementById('diagnostics-info');
    if(!el)return;
    const net=getNetworkProfile(),track=playbackPlaylist[currentIndex];
    el.textContent=[
        'Платформа: '+(NATIVE_PLATFORM==='ios'?'iPhone / iPad (Capacitor)':IS_NATIVE_APP?'Android APK':'Браузер / PWA'),
        'Сетевой интерфейс: '+(navigator.onLine?(net.effectiveType||'подключён, доступ в интернет не подтверждён'):'отключён'),
        'Последняя ошибка сети: '+(lastConnectivityFailure || 'нет'),
        'HTTP Android: '+(window.DAG_NATIVE_BRIDGE?.networkTransport?.() || 'нет данных'),
        'Проверка сети: '+(lastAppNetworkDiagnostics || 'ещё не проводилась'),
        'Воспроизведение: '+(playbackWanted?(mainAudio.paused?'загрузка':'играет'):'пауза'),
        'Готовность: '+mainAudio.readyState+' из 4',
        'Буфер впереди: '+bufferedSecondsAhead().toFixed(1)+' с',
        'Офлайн: '+(track?._playingFromCache?'да':'нет'),
        'Источник: '+(track?.source||'не выбран'),
        'Повторные подключения: '+(track?._streamRetries||0),
        'Зависания потока: '+playbackHealth.stalls,
        'Восстановления: '+playbackHealth.recoveries,
        'Последняя причина: '+(playbackHealth.lastReason||'нет'),
        'Прогресс звука: '+(lastMediaAdvanceAt ? Math.round((Date.now()-lastMediaAdvanceAt)/1000)+' с назад' : 'нет данных'),
        'Ошибка аудио: '+(mainAudio.error?.code||'нет'),
        'Очередь: '+playbackQueue.length,
        'Активный список: '+playbackPlaylist.length+' треков',
        'Последние события: '+(playerEventLog.length ? playerEventLog.map(x=>x.at+' '+x.reason+
            (x.code?' ('+x.code+')':'')).join(' | ') : 'нет')
    ].join('\\n');
}
function retryCurrentTrackManually() {
    if(currentIndex<0)return;
    closeModal('diagnostics-modal');
    const pos=Number(mainAudio.currentTime||playbackPlaylist[currentIndex]._resumeTime||0);
    playTrack(currentIndex,{fromPlayback:true,resumeAt:pos});
}
const cacheDownloadProgress = { bytes:0, total:0, downloading:false };
window.addEventListener('dag-cache-progress', event => {
    const state = event.detail || {};
    cacheDownloadProgress.bytes = Math.max(0, Number(state.bytes) || 0);
    cacheDownloadProgress.total = Math.max(0, Number(state.total) || 0);
    cacheDownloadProgress.downloading = !!state.downloading;
    const label = document.getElementById('cache-progress-info');
    if (label) {
        label.textContent = state.downloading ?
            'Скачивание: ' + (cacheDownloadProgress.bytes / 1048576).toFixed(1) + ' МБ' +
            (cacheDownloadProgress.total ? ' из ' + (cacheDownloadProgress.total / 1048576).toFixed(1) + ' МБ' : '') :
            'Фоновое скачивание не выполняется';
    }
});
function startOfflineBatch(tracks){
    if(navigator.onLine===false)return showNotification('Для скачивания нужна сеть.');
    if(offlineBatch?.pending.size)return showNotification('Загрузка уже идёт. Можно слушать текущую песню.');
    const unique=[],seen=new Set();
    for(const track of (tracks||[])){
        if(!canSaveTrackOffline(track))continue;
        const url=canonicalTrackUrl(track);
        if(!url||seen.has(url))continue;
        seen.add(url);unique.push(track);
        // The worker limits concurrent jobs, not the size of the library.
    }
    if(!unique.length)return showNotification('В списке нет доступных для загрузки записей.');
    offlineBatch={total:unique.length,finished:0,failed:0,pending:seen,
        tracks:unique,cursor:0,stopped:false};
    const label=document.getElementById('playlist-download-state');
    if(label)label.textContent='Офлайн: 0 из '+unique.length+' · скачиваем по очереди';
    const bottom=document.getElementById('showcase-download-progress');
    if(bottom)bottom.textContent='Офлайн: 0 из '+unique.length+' · скачиваем по очереди';
    const cache=document.getElementById('cache-progress-info');
    if(cache)cache.textContent=label?.textContent||'';
    fillOfflineBatchQueue();
    renderOfflineBatchProgress();
}
function downloadCurrentPlaylistOffline() {
    if(!playlist.length)return showNotification('В этом списке нет треков.');
    const selections=playlist.filter(track=>canSaveTrackOffline(track));
    rememberOfflineProfileSelection(selections);
    startOfflineBatch(selections);
}
async function verifyOfflineCache() {
    const result = document.getElementById('cache-verify-info');
    if (!result) return;
    result.textContent = 'Проверяем сохранённые файлы…';
    let checked=0, removed=0;
    if (IS_NATIVE_APP) {
        const bridge=nativeAudioCacheBridge(),index=readNativeAudioIndex();
        for (const [url,entry] of Object.entries(index)) {
            checked++;
            try {
                const file = entry?.path && bridge ? await bridge.get({path:entry.path}) : null;
                if (!file?.exists || Number(file.size || 0) < 4096 ||
                    Number(file.size || 0) + 1024 < Number(entry.size || 0)) {
                    if (file?.exists && bridge && entry?.path) {
                        await bridge.delete({path:entry.path}).catch(()=>{});
                    }
                    delete index[url]; removed++;
                }
            } catch(e) { delete index[url]; removed++; }
        }
        writeNativeAudioIndex(index);
    } else if ('caches' in window) {
        try {
            const store=await caches.open('dag-audio-cache');
            for (const key of await store.keys()) {
                checked++;
                const res=await store.match(key);
                const size=(await res?.blob())?.size || 0;
                const expected=Number(res?.headers.get('content-length') || 0);
                const mime=(res?.headers.get('content-type')||'').toLowerCase();
                if (size<4096 || (expected && size+1024<expected) ||
                    /text\/html|application\/json|text\/plain/.test(mime)) {
                    await store.delete(key); removed++;
                }
            }
        } catch(e) { result.textContent='Кэш браузера недоступен';return; }
    }
    result.textContent='Проверено: '+checked+' · повреждённых записей удалено: '+removed;
    showDeviceCacheStatus();
}
function clearOfflineAudioCache() {
    if (playbackWanted) return showNotification('Поставьте музыку на паузу перед очисткой.');
    if (nativeCacheWorkerRunning || webCacheWorkerRunning) {
        return showNotification('Дождитесь завершения текущего скачивания перед очисткой.');
    }
    showConfirm('Удалить все скачанные аудиофайлы с этого устройства? Плейлисты и настройки останутся.', async function() {
        if (IS_NATIVE_APP) {
            const bridge=nativeAudioCacheBridge();
            const index=readNativeAudioIndex();
            nativeCacheQueue.length=0; nativeCacheQueuedUrls.clear();
            for (const path of new Set(Object.values(index).map(e=>e?.path).filter(Boolean))) {
                if (bridge) await bridge.delete({path}).catch(()=>{});
            }
            writeNativeAudioIndex({});
            try{localStorage.removeItem(offlineKeepKey());}catch(e){}
            const active = playbackPlaylist[currentIndex];
            if (active) active._playingFromCache = false;
            if (mainAudio?.getAttribute('src')) {
                const current = playbackPlaylist[currentIndex];
                if (current && /^capacitor:|^file:|^https:\/\/localhost\/_capacitor_file_/i.test(mainAudio.src)) {
                    current._resumeTime = Number(mainAudio.currentTime)||Number(current._resumeTime)||0;
                    mainAudio.removeAttribute('src');
                    mainAudio.load();
                }
            }
        } else if ('caches' in window) {
            webCacheQueue.length=0; webCacheQueuedUrls.clear();
            await caches.delete('dag-audio-cache');
            try{localStorage.removeItem(offlineKeepKey());}catch(e){}
        }
        offlineBatch=null;
        try{localStorage.removeItem(playlistPendingKey());localStorage.removeItem(offlineCatalogKey());}catch(_){}
        if(playbackPlaylist[currentIndex])playbackPlaylist[currentIndex]._playingFromCache=false;
        updatePlayingHeart();
        if(currentTab==='offline')await window.openDownloadedTracks();
        await openCacheDashboard();
        const info=document.getElementById('cache-verify-info');
        if(info)info.textContent='Кэш очищен. Плейлисты сохранены.';
    });
}
async function openCacheDashboard() {
    const out=document.getElementById('cache-dashboard-info');
    if(!out)return;
    const saver=document.getElementById('traffic-saver-switch');
    if(saver)saver.checked=trafficSaverEnabled();
    document.getElementById('cache-dashboard-modal').classList.add('show');
    out.textContent='Подсчёт кэша…';
    const urls=new Set();
    playlists.forEach(pl=>(pl.tracks||[]).forEach(t=>{if(t.url)urls.add(canonicalTrackUrl(t));}));
    if(IS_NATIVE_APP) {
        const owner=currentCacheOwner();
        const entries=Object.values(readNativeAudioIndex()).filter(x=>
            x?.path&&Array.isArray(x.owners)&&x.owners.includes(owner));
        const size=entries.reduce((n,x)=>n+(Number(x.size)||0),0);
        const cap=document.getElementById('cache-limit-select');
        if(cap)cap.value=String(offlineLimitMb());
        out.textContent='На этом устройстве: '+entries.length+' из '+urls.size+
            ' треков в плейлистах. Размер: '+(size/1048576).toFixed(1)+
            ' МБ. На новой магнитоле или телефоне кэш создаётся отдельно.';
    } else {
        try {
            const store=await caches.open('dag-audio-cache');
            const keys=await store.keys();
            out.textContent='В этом браузере: '+keys.length+
                ' файлов; '+urls.size+' треков в плейлистах. Кэш хранится локально.';
        } catch(e){out.textContent='Нет доступа к кэшу браузера.';}
    }
}
// --- UI HELPERS ---
function showNotification(msg) { 
    const el = document.getElementById('alert-msg');
    if(el) el.innerText = msg; 
    document.getElementById('alert-modal').classList.add('show'); 
}
function showConfirm(msg, callback) { 
    document.getElementById('confirm-msg').innerText = msg; 
    const yesBtn = document.getElementById('confirm-btn-yes'); 
    const newBtn = yesBtn.cloneNode(true); 
    yesBtn.parentNode.replaceChild(newBtn, yesBtn); 
    newBtn.addEventListener('click', () => { closeModal('confirm-modal'); callback(); }); 
    document.getElementById('confirm-modal').classList.add('show'); 
}
function closeModal(id) {
    const element=document.getElementById(id);
    element?.classList.remove('show');
    if(id==='track-manager-modal'){
        if(element)element.hidden=true;
        document.body.classList.remove('playlist-editor-open');
        window.studioCenterRender?.('playlists');
    }
    if(id==='quick-mixes-modal') document.getElementById('header-mixes-btn')?.setAttribute('aria-expanded','false');
}
function showLoader(show) { 
    const loader = document.getElementById('loader-overlay');
    if(show) loader.classList.add('active'); 
    else loader.classList.remove('active'); 
}

// --- ПЛЕЙЛИСТЫ ---
function openNewPlModal() { 
    document.getElementById('new-tab-name').value = ''; 
    closeModal('manage-pl-modal'); 
    document.getElementById('input-modal').classList.add('show'); 
}

async function submitCreateTab() { 
    const name = document.getElementById('new-tab-name').value.trim(); 
    if(!name) return; 
    if(!currentUser) return showNotification("Авторизуйтесь для создания плейлистов"); 
    const res = await api('create_playlist', { name: name, type: 'standard' }); 
    if (res.success) {
        const synced = await loadUserData(true);
        showNotification(synced ? 'Плейлист создан' : 'Плейлист создан на сервере. Список обновится при синхронизации.');
        closeModal('input-modal'); 
        const pl = playlists.find(p => p.id == res.id);
        if(pl) openTrackManager(pl.id, pl.name, pl.type);
    } else { showNotification(res.error || "Ошибка"); }
}

function openManagePlaylists() { 
    const list = document.getElementById('manage-pl-list'); 
    list.innerHTML = ''; 
    playlists.forEach(pl => {
        if(pl.type==='favorites'){
            if(!pl.tracks?.length)return;
            pl={...pl,name:'Избранное',icon:'star'};
        }
        const div = document.createElement('div');
        div.className = 'pl-manage-item'; 
        const nameWrap = document.createElement('span');
        nameWrap.className = 'pl-manage-name';
        nameWrap.textContent = pl.name || '';
        if(playlistExcludedFromLikes(pl.id))nameWrap.title='Не участвует в Моей волне';
        const icon=document.createElement('span');
        icon.className='pl-manage-icon';
        const iconImg=document.createElement('i');
        iconImg.className='fas fa-'+playlistIconName(pl.icon);
        iconImg.setAttribute('aria-hidden','true');
        icon.appendChild(iconImg);
        div.appendChild(icon);
        const actions = document.createElement('div');
        actions.className = 'pl-manage-actions';
        const editBtn = document.createElement('button');
        editBtn.type='button';
        editBtn.title='Редактировать '+String(pl.name||'плейлист');
        editBtn.setAttribute('aria-label',editBtn.title);
        editBtn.innerHTML = '<i class="fas fa-pen" aria-hidden="true"></i>';
        editBtn.addEventListener('click', () => openTrackManager(pl.id, pl.name, pl.type));
        const delBtn = document.createElement('button');
        delBtn.type='button';
        delBtn.title='Удалить '+String(pl.name||'плейлист');
        delBtn.setAttribute('aria-label',delBtn.title);
        delBtn.innerHTML = '<i class="fas fa-trash" aria-hidden="true"></i>';
        delBtn.addEventListener('click', () => deletePlaylistFromManager(pl.id));
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        div.appendChild(nameWrap);
        div.appendChild(actions);
        list.appendChild(div); 
    }); 
    closeModal('menu-modal'); 
    document.getElementById('manage-pl-modal').classList.add('show'); 
}

async function deletePlaylistFromManager(id) {
    showConfirm("Удалить плейлист?", async () => {
        const deleting = playlists.find(p => p.id == id);
        const deletingTracks = deleting && Array.isArray(deleting.tracks)
            ? deleting.tracks.map(track => normalizeCacheTrack(track))
            : [];

        const response = await api('delete_playlist', { id: id });
        if (!response.success) {
            showNotification(response.error || 'Не удалось удалить плейлист. Изменения не сохранены.');
            return;
        }
        playlists = playlists.filter(p => String(p.id) !== String(id));
        saveOfflinePlaylistsSnapshot(playlists);
        renderCurrentPlaylistFromAccountData();
        await loadUserData(true);

        for (const track of deletingTracks) {
            await deleteDeviceCachedTrack(track, false);
        }

        openManagePlaylists();
        showNotification("Плейлист удален");
        if (currentTab == id) switchTab('search');
    });
}

function openTrackManager(plId, plName, plType) { 
    const pl = playlists.find(p => p.id == plId); 
    if(!pl)return;
    editingPlaylistId = plId;
    document.getElementById('tm-rename-input').value = plName;
    renderPlaylistIconPicker(plId);
    const linkArea=document.getElementById('tm-add-link-area');
    linkArea.hidden=true;linkArea.style.display='none';
    renderTrackManagerList(pl);
    refreshPlaylistCoverEditor(pl);
    const checkbox=document.getElementById('tm-exclude-likes');
    if(checkbox)checkbox.checked=playlistExcludedFromLikes(plId);
    closeModal('manage-pl-modal'); 
    closeModal('menu-modal');
    const page=document.getElementById('track-manager-modal');
    page.hidden=false;
    page.classList.add('show');
    document.body.classList.add('playlist-editor-open');
    page.querySelector('.playlist-editor-back')?.focus({preventScroll:true});
}

function refreshPlaylistCoverEditor(pl){
    const img=document.getElementById('tm-cover-image');
    const placeholder=document.getElementById('tm-cover-placeholder');
    const removal=document.getElementById('tm-cover-remove');
    const cover=playlistCoverUrl(pl?.cover);
    if(img){img.hidden=!cover;if(cover)img.src=cover;else img.removeAttribute('src');}
    if(placeholder)placeholder.hidden=Boolean(cover);
    if(removal)removal.disabled=!cover;
    const status=document.getElementById('tm-cover-status');
    if(status)status.textContent=cover?'Обложка сохранена · используется при воспроизведении':'JPG, PNG или WebP · до 5 МБ';
}
function preparePlaylistCoverData(file){
    return new Promise((resolve,reject)=>{
        const url=URL.createObjectURL(file),img=new Image();
        img.onload=()=>{
            URL.revokeObjectURL(url);
            try{
                const ratio=Math.min(1,720/Math.max(img.naturalWidth,img.naturalHeight));
                const canvas=document.createElement('canvas');
                canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
                canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
                const context=canvas.getContext('2d');
                if(!context)throw new Error('Canvas unavailable');
                context.drawImage(img,0,0,canvas.width,canvas.height);
                let result=canvas.toDataURL('image/jpeg',.82);
                if(result.length>1850000)result=canvas.toDataURL('image/jpeg',.60);
                if(result.length>1850000)throw new Error('Image too large');
                resolve(result);
            }catch(error){reject(error);}
        };
        img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Invalid image'));};
        img.src=url;
    });
}
async function uploadPlaylistCover(input){
    const file=input.files?.[0];
    if(!file||!editingPlaylistId)return;
    input.value='';
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1048576){
        showNotification('Выберите JPG, PNG или WebP размером до 5 МБ.');return;
    }
    const owner=editingPlaylistId;
    const button=document.getElementById('tm-cover-select');
    const status=document.getElementById('tm-cover-status');
    if(button)button.disabled=true;
    if(status)status.textContent='Подготавливаем фотографию…';
    try{
        const image=await preparePlaylistCoverData(file);
        if(status)status.textContent='Сохраняем обложку…';
        const result=await api('update_playlist_cover',{id:owner,image});
        if(!result?.success)throw new Error(result?.error||'Ошибка сервера');
        const pl=playlists.find(item=>String(item.id)===String(owner));
        if(pl)pl.cover=result.cover;
        saveOfflinePlaylistsSnapshot(playlists);
        if(String(editingPlaylistId)===String(owner))refreshPlaylistCoverEditor(pl);
        window.dispatchEvent(new Event('dag-playlists-updated'));
        window.dispatchEvent(new Event('dag-artwork-updated'));
    }catch(error){
        if(status)status.textContent='Не удалось загрузить изображение';
        showNotification(error?.message||'Не удалось сохранить обложку');
    }finally{if(button)button.disabled=false;}
}
async function removePlaylistCover(){
    const owner=editingPlaylistId;
    if(!owner)return;
    const button=document.getElementById('tm-cover-remove');
    if(button)button.disabled=true;
    try{
        const result=await api('update_playlist_cover',{id:owner,remove:true});
        if(!result?.success)throw new Error(result?.error||'Не удалось сбросить обложку');
        const pl=playlists.find(item=>String(item.id)===String(owner));
        if(pl)pl.cover='';
        saveOfflinePlaylistsSnapshot(playlists);
        refreshPlaylistCoverEditor(pl);
        window.dispatchEvent(new Event('dag-playlists-updated'));
        window.dispatchEvent(new Event('dag-artwork-updated'));
    }catch(error){showNotification(error?.message||'Не удалось сбросить обложку');}
    finally{if(button)button.disabled=false;}
}

async function savePlaylistName() {
    if(!editingPlaylistId) return;
    const newName = document.getElementById('tm-rename-input').value.trim();
    if(!newName) return;
    const pl = playlists.find(p => p.id == editingPlaylistId);
    if(pl && pl.name !== newName) {
        const response = await api('rename_playlist', { id: editingPlaylistId, name: newName });
        if (!response.success) {
            document.getElementById('tm-rename-input').value = pl.name;
            showNotification(response.error || 'Не удалось переименовать плейлист.');
            return;
        }
        pl.name = newName;
        saveOfflinePlaylistsSnapshot(playlists);
        window.dispatchEvent(new Event('dag-playlists-updated'));
        await loadUserData(true);
        if(currentTab == editingPlaylistId) {
             const label = document.getElementById('active-tab-name');
             if(label) label.innerText = newName.toUpperCase();
        }
    }
}

function showAddLinkUI(type) {
    const area = document.getElementById('tm-add-link-area');
    const input = document.getElementById('tm-link-input');
    const btn = document.getElementById('tm-add-confirm-btn');
    area.hidden=false;
    area.style.display = 'block';
    document.getElementById('tm-link-name').value = '';
    input.value = '';
    input.placeholder = "Ссылка на аудио/MP3...";
    btn.onclick = () => addLinkToPlaylist(editingPlaylistId);
    input.focus();
}

function triggerLocalUploadManager() {
    activePlIdForUpload = editingPlaylistId;
    document.getElementById('local-file-input').click();
}

function renderTrackManagerList(pl) { 
    const list = document.getElementById('track-manage-list'); 
    list.innerHTML = ''; 
    const count=document.getElementById('tm-track-count');
    if(count)count.textContent='· '+(pl?.tracks?.length||0);
    if(!pl || pl.tracks.length === 0) { 
        const empty = document.createElement('div');
        empty.className = 'tm-empty-state';
        const symbol = document.createElement('span');
        symbol.className = 'tm-empty-icon';
        symbol.innerHTML = '<i class="fas fa-music" aria-hidden="true"></i>';
        const title = document.createElement('strong');
        title.textContent = 'Плейлист пуст';
        const hint = document.createElement('small');
        hint.textContent = 'Добавьте аудиофайл или песню по ссылке, чтобы наполнить плейлист.';
        empty.append(symbol, title, hint);
        list.appendChild(empty); return;
    } 
    pl.tracks.forEach(t => { 
        const div = document.createElement('div'); 
        div.className = 'tm-row'; 
        const info = document.createElement('div');
        info.className = 'tm-info';
        const icon = document.createElement('div');
        icon.className = 'tm-icon';
        icon.innerHTML = `<i class="fas fa-music"></i>`;
        const title = document.createElement('span');
        title.className = 'tm-title'; title.textContent = t.title || '';
        const copy = document.createElement('span');
        copy.className='tm-track-copy';
        copy.appendChild(title);
        if(t.artist){
            const artist=document.createElement('small');
            artist.className='tm-track-artist';
            artist.textContent=String(t.artist);
            copy.appendChild(artist);
        }
        info.appendChild(icon); info.appendChild(copy);
        const del = document.createElement('button');
        del.type='button';del.className = 'tm-del';
        del.title='Удалить '+String(t.title||'песню');
        del.setAttribute('aria-label',del.title);
        del.innerHTML = '<i class="fas fa-trash" aria-hidden="true"></i>';
        del.addEventListener('click', () => deleteTrackFromPlaylist(pl.id, t.id));
        div.appendChild(info); div.appendChild(del);
        list.appendChild(div); 
    }); 
}

async function addLinkToPlaylist(plId) { 
    if(!plId) plId = editingPlaylistId;
    const url = document.getElementById('tm-link-input').value.trim();
    const nameVal = document.getElementById('tm-link-name').value.trim() || 'Сетевой трек';
    if(!url) return;
    const trackData = { title: nameVal, artist: 'Web Link', url: url, thumb: '', type: 'audio' };
    const response = await api('add_track', { playlist_id: plId, track: trackData });
    if (!response.success) return showNotification(response.error || 'Не удалось добавить трек.');
    queuePlaylistTrackOnDevice(trackData);
    const synced = await loadUserData(true);
    document.getElementById('tm-add-link-area').style.display = 'none';
    if (synced) renderTrackManagerList(playlists.find(p => p.id == plId));
    else showNotification('Трек добавлен на сервер, список обновится при следующей синхронизации.');
}

async function handleLocalFileSelect(input) { 
    if(input.files.length > 0 && activePlIdForUpload) { 
        showLoader(true); let successCount = 0;
        for (let i = 0; i < input.files.length; i++) {
            const formData = new FormData();
            formData.append('action', 'upload_track');
            formData.append('playlist_id', activePlIdForUpload);
            formData.append('file', input.files[i]);
            try {
                const uploadHeaders = {};
                const sessionToken = nativeSessionToken();
                if (sessionToken) uploadHeaders['X-DAG-Session'] = sessionToken;

                const res = await fetch(appServerUrl('/api.php'), {
                    method: 'POST',
                    credentials: IS_NATIVE_APP ? 'omit' : 'same-origin',
                    cache: 'no-store',
                    headers: uploadHeaders,
                    body: formData
                });
                const data = await res.json();
                if(data.success) {
                    successCount++;
                    if(data.track)queuePlaylistTrackOnDevice(data.track);
                }
            } catch(e) {}
        }
        await loadUserData(true);
        const updatedPl = playlists.find(p => p.id == activePlIdForUpload);
        if (updatedPl) renderTrackManagerList(updatedPl);
        showLoader(false);
        showNotification(`Загружено файлов: ${successCount} из ${input.files.length}`);
    } 
}

async function deleteTrackFromPlaylist(plId, trackId) {
    const plBefore = playlists.find(p => p.id == plId);
    const deletedTrack = plBefore && Array.isArray(plBefore.tracks)
        ? plBefore.tracks.find(track => String(track.id) === String(trackId))
        : null;

    const response = await api('delete_track', {track_id: trackId});
    if (!response.success) return showNotification(response.error || 'Не удалось удалить трек.');
    if (plBefore) plBefore.tracks = (plBefore.tracks || []).filter(t => String(t.id) !== String(trackId));
    saveOfflinePlaylistsSnapshot(playlists);
    renderCurrentPlaylistFromAccountData();
    await loadUserData(true);

    if (deletedTrack) await deleteDeviceCachedTrack(deletedTrack, false);
    renderTrackManagerList(playlists.find(p => p.id == plId));
}

window.deleteTrackGeneral = async function(trackId, plId) {
    const plBefore = playlists.find(p => p.id == plId);
    const deletedTrack = plBefore && Array.isArray(plBefore.tracks)
        ? plBefore.tracks.find(track => String(track.id) === String(trackId))
        : null;

    const response = await api('delete_track', {track_id: trackId});
    if (!response.success) return showNotification(response.error || 'Не удалось удалить трек.');
    if (plBefore) plBefore.tracks = (plBefore.tracks || []).filter(t => String(t.id) !== String(trackId));
    saveOfflinePlaylistsSnapshot(playlists);
    renderCurrentPlaylistFromAccountData();
    await loadUserData(true);

    if (deletedTrack) await deleteDeviceCachedTrack(deletedTrack, false);
}

// --- УСТОЙЧИВЫЙ PLAYBACK ДЛЯ СЛАБОЙ СЕТИ ---
let streamRecoveryTimer = null;
// Точное измерение продвижения времени звука, а не только состояния буфера.
let lastMediaAdvanceAt = 0;
let lastMediaPosition = 0;
const playbackHealth = { stalls: 0, recoveries: 0, lastReason: '', lastRecoveryAt: 0 };
function resetMediaAdvanceClock(position = 0) {
    lastMediaAdvanceAt = Date.now();
    lastMediaPosition = Math.max(0, Number(position) || 0);
}
function recordMediaAdvance() {
    const position = Number(mainAudio.currentTime);
    if (!Number.isFinite(position)) return;
    if (Math.abs(position - lastMediaPosition) >= .18) resetMediaAdvanceClock(position);
}
function playbackIsFrozen() {
    if (!playbackWanted || mainAudio.ended || currentIndex < 0) return false;
    // Android/TEYES continues playback in Media3 while navigation owns the
    // screen. A background WebView can delay JS for minutes: never infer a
    // frozen stream from throttled foreground callbacks.
    if (document.hidden) return false;
    const net = getNetworkProfile();
    // Distinguish a stalled connection from a decoder that is still receiving
    // audio. Preserve bytes during startup/rebuffering instead of reopening the
    // same URL every time the playhead has not moved yet.
    const bufferingNow = NATIVE_MEDIA3_ACTIVE
        ? mainAudio._state === 'buffering' : mainAudio.readyState < 3;
    if (bufferingNow) {
        const now = Date.now();
        const source = String(mainAudio.currentSrc || mainAudio.src || '');
        let end = 0;
        try {
            const ranges = mainAudio.buffered;
            const position = Number(mainAudio.currentTime) || 0;
            for (let i = 0; i < ranges.length; i++) {
                if (ranges.start(i) <= position + .25 && ranges.end(i) >= position)
                    end = Math.max(end, ranges.end(i));
            }
        } catch (_) {}
        let watch = mainAudio._dagBufferWatch;
        if (!watch || watch.source !== source || watch.playheadAt !== lastMediaAdvanceAt || end < watch.end - .5) {
            watch = mainAudio._dagBufferWatch = {source, playheadAt:lastMediaAdvanceAt, end, grewAt:0};
        } else if (end > watch.end + .5) {
            watch.end = end;
            watch.grewAt = now;
        }
        // Never allow an endless slow-drip stream to prevent failover.
        if (watch.grewAt > 0 && now - watch.grewAt < 18000 &&
            now - lastMediaAdvanceAt < 120000) return false;
    } else {
        mainAudio._dagBufferWatch = null;
    }
    if (NATIVE_MEDIA3_ACTIVE) {
        // Media3 can remain in BUFFERING/IDLE after mobile data returns,
        // without reporting an error or emitting a further waiting event.
        // Recover ONLY after real position stagnation, and never during an
        // audio-focus pause (READY but not currently playing).
        const state = String(mainAudio._state || '');
        // Distinguish audio-focus/telephone-call suppression from a dead
        // stream. Only reconnect Media3 while it still wants to play.
        if (mainAudio._suppressed === true) return false;
        const buffering = state === 'buffering' || state === 'idle';
        const runningWithoutPosition = state === 'ready' &&
            (mainAudio._playing === true || mainAudio._playWhenReady === true);
        if (!buffering && !runningWithoutPosition) return false;
        const wait = net.veryWeak ? 60000 : (net.weak ? 38000 : 22000);
        return lastMediaAdvanceAt > 0 && Date.now() - lastMediaAdvanceAt > wait;
    }
    const wait = net.veryWeak ? 44000 : (net.weak ? 30000 : 18000);
    return lastMediaAdvanceAt > 0 && Date.now() - lastMediaAdvanceAt > wait;
}
let pendingResumeTime = 0;
let currentPlaybackToken = 0;
let networkRetryPending = false;
// A single dead provider must not silence an entire Wave/collection/playlist.
// Bound consecutive skips so an offline or broken catalogue cannot spin forever.
let consecutiveUnplayableTracks = 0;
const MAX_CONSECUTIVE_UNPLAYABLE_TRACKS = 3;

function normalizeTrackIdentity(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/\[[^\]]+\]/g, ' ')
        .replace(/[^a-zа-яё0-9]+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}


const SOURCE_HEALTH_KEY='dag_music_source_health_v1';
function sourceHealthLoad(){
    try{return JSON.parse(localStorage.getItem(SOURCE_HEALTH_KEY)||'{}')||{};}
    catch(e){return {};}
}
function sourceHealthUpdate(track,kind){
    const source=String(track?.source||'UNKNOWN').toUpperCase().slice(0,40),
        all=sourceHealthLoad(),record=all[source]||{success:0,error:0,at:0};
    if(kind==='success')record.success=Math.min(200,(record.success||0)+1);
    else record.error=Math.min(200,(record.error||0)+1);
    record.at=Date.now();all[source]=record;
    try{localStorage.setItem(SOURCE_HEALTH_KEY,JSON.stringify(Object.fromEntries(
        Object.entries(all).sort((a,b)=>(b[1].at||0)-(a[1].at||0)).slice(0,20))));}catch(e){}
}
function sourceHealthScore(source) {
    const r=sourceHealthLoad()[String(source||'UNKNOWN').toUpperCase().slice(0,40)];
    return r?Math.max(-15,Math.min(15,(r.success||0)*2-(r.error||0)*4)):0;
}
function scoreReplacementTrack(saved, candidate) {
    const savedTitle = normalizeTrackIdentity(saved.title);
    const savedArtist = normalizeTrackIdentity(saved.artist);
    const title = normalizeTrackIdentity(candidate.title);
    const artist = normalizeTrackIdentity(candidate.artist);

    // Never substitute a remix or a similarly named recording.
    if (!savedTitle || title !== savedTitle ||
        (savedArtist && artist !== savedArtist)) return -1;

    let score = 0;
    if (title === savedTitle) score += 100;
    else if (title.includes(savedTitle) || savedTitle.includes(title)) score += 55;

    if (savedArtist && artist) {
        if (artist === savedArtist) score += 70;
        else if (artist.includes(savedArtist) || savedArtist.includes(artist)) score += 35;
    }

    // Audius хранит стабильный ID трека и лучше подходит для долгоживущего плейлиста.
    if (String(candidate.source || '').toUpperCase().includes('AUDIUS')) score += 8;

    return score;
}

async function refreshSavedTrackSource(track) {
    if (!track || navigator.onLine === false || (track._sourceSwitches || 0) >= 3) return false;
    const generation=track._sourceLookupGeneration;
    const stillCurrent=()=>track._sourceLookupGeneration===generation;
    if (isDagServerMedia(track.url)) return false; // Own uploads must never become another recording.
    const persisted=!!track.id&&playlists.some(pl=>Array.isArray(pl.tracks)&&
        pl.tracks.some(t=>String(t.id)===String(track.id)));
    const savedArtist = normalizeTrackIdentity(track.artist);
    const query = [track.artist, track.title].filter(Boolean).join(' ').trim();
    if (!query) return false;

    artistEl.textContent = 'Обновляем источник трека…';
    // Search only once per playback selection. If the first replacement has
    // expired too, reuse the remaining exact matches instead of refusing all
    // further recovery attempts. An audio URL is never considered working
    // until actual playback has advanced for 12 seconds.
    if (!Array.isArray(track._sourceCandidates)) {
        if (track._sourceLookupDone) return false;
        let candidates = [];
        const lookup = async search => {
            const result = await api('search_global', {
                query: search, page: 1,
                network: isWeakConnection() ? 'weak' : 'normal'
            }, {shortSourceRecovery:true});
            // api() returns structured errors rather than throwing. Do not
            // permanently mark this source as searched after a transient 7s
            // timeout, DNS problem or HTTP 502.
            if (result?.error_code) throw new Error(result.error || result.error_code);
            return result && Array.isArray(result.data) ? result.data : [];
        };
        try {
            candidates = await lookup(query);
            const alreadyTried = new Set([String(track.url || ''),
                ...(track._failedAlternateUrls || [])]);
            const valid = candidates.filter(c => scoreReplacementTrack(track,c) >= 0 &&
                /^https?:\/\//i.test(String(c.url || '').trim()) &&
                !alreadyTried.has(String(c.url || '').trim()));
            // Some providers index a song by title but do not support artist
            // + title queries. Do a title-only discovery only when necessary;
            // exact artist/title matching is STILL required before switching.
            if (!valid.length && savedArtist && String(track.title || '').trim())
                candidates = [...candidates, ...(await lookup(String(track.title).trim()))];
        } catch (error) {
            // A temporary provider timeout must not permanently mark this
            // track as searched; future manual/recovery attempts may retry.
            console.warn('Saved track source search unavailable:', error);
            return false;
        }
        if(!stillCurrent()) return false;
        const seen = new Set();
        track._sourceCandidates = candidates
            .map(candidate => ({candidate, score: scoreReplacementTrack(track,candidate) +
                sourceHealthScore(candidate.source)}))
            .filter(item => item.score >= (savedArtist ? 155 : 85) &&
                /^https?:\/\//i.test(String(item.candidate?.url || '').trim()))
            .sort((a,b) => b.score - a.score)
            .filter(item => {
                const url = String(item.candidate.url).trim();
                if (seen.has(url)) return false;
                seen.add(url); return true;
            }).slice(0,20);
        track._sourceLookupDone = true;
    }

    const excluded = new Set([String(track.url || ''), ...(track._failedAlternateUrls || [])]);
    let next = track._sourceCandidates.find(item =>
        !excluded.has(String(item.candidate.url || '').trim()));
    // The verified catalogue has independent servers. A dead saved link can
    // exhaust normal search results even while a matching verified stream exists.
    if (!next && !track._verifiedSourceLookupDone) {
        try {
            const result = await api('search_playable_catalog', {query}, {shortSourceRecovery:true});
            if(!stillCurrent()) return false;
            if (result?.success && result.audio_verified === true && Array.isArray(result.data)) {
                track._verifiedSourceLookupDone = true;
                const seen = new Set([...excluded, ...track._sourceCandidates.map(item => item.candidate.url)]);
                const verified = result.data
                    .map(candidate => ({candidate, score:scoreReplacementTrack(track, candidate)}))
                    .filter(({candidate, score}) => {
                        const url = String(candidate?.url || '').trim();
                        if (score < 0 || !/^https:\/\//i.test(url) || seen.has(url)) return false;
                        seen.add(url);
                        return true;
                    })
                    .sort((a,b) => b.score - a.score);
                track._sourceCandidates.push(...verified);
                next = verified[0];
            }
        } catch (error) {
            console.warn('Verified source lookup unavailable:', error);
        }
    }
    if (!next || !stillCurrent()) return false;
    const replacement = next.candidate;
    const newUrl = String(replacement.url || '').trim();
    if (!newUrl || newUrl === String(track.url || '').trim()) return false;

    track._sourceSwitches = (track._sourceSwitches || 0) + 1;
    track._failedAlternateUrls = [...(track._failedAlternateUrls || []),
        String(track.url || '')].slice(-8);
    // Never persist the mere search result. The timeupdate handler saves only
    // after the replacement actually plays on this device.
    track._pendingSaveSource = persisted
        ? {url:newUrl,thumb:replacement.thumb || track.thumb || '',
           source:replacement.source || '',at:Date.now()} : null;
    track.url = newUrl;
    if (replacement.thumb) track.thumb = replacement.thumb;
    track.source = replacement.source || track.source || '';
    track._streamRetries = 0;
    track._playingFromCache = false;
    return true;
}

function clearStreamRecoveryTimer() {
    if (streamRecoveryTimer) {
        clearTimeout(streamRecoveryTimer);
        streamRecoveryTimer = null;
    }
}

function restorePendingPosition() {
    if (pendingResumeTime > 1 && isFinite(mainAudio.duration) && mainAudio.duration > 0) {
        const target = Math.min(pendingResumeTime, Math.max(0, mainAudio.duration - 1));
        try { mainAudio.currentTime = target; } catch(e) {}
        pendingResumeTime = 0;
    }
}

// Pass resume position into Media3's initial load rather than opening the
// stream at byte zero and immediately reopening it for a seek.
function prepareNativeResumePosition() {
    if (!NATIVE_MEDIA3_ACTIVE || pendingResumeTime <= 0) return;
    mainAudio.currentTime = pendingResumeTime;
    pendingResumeTime = 0;
}

let streamRecoveryInFlight = false;
let unexpectedPauseTimer = null;

function clearUnexpectedPauseTimer() {
    if (unexpectedPauseTimer !== null) {
        clearTimeout(unexpectedPauseTimer);
        unexpectedPauseTimer = null;
    }
}

function advancePastUnplayableTrack(reason) {
    const track = playbackPlaylist[currentIndex];
    if (!playbackWanted || !track || !track.url ||
        (!isContinuousRadio() && playbackPlaylist.length < 2 && !playbackQueue.length)) return false;
    // Three expired sources must not stop an otherwise healthy long playlist.
    const skipBudget = isContinuousRadio() ? MAX_CONSECUTIVE_UNPLAYABLE_TRACKS :
        Math.max(MAX_CONSECUTIVE_UNPLAYABLE_TRACKS, Math.min(12, playbackPlaylist.length - 1));
    if (consecutiveUnplayableTracks >= skipBudget) {
        if (isContinuousRadio()) {
            // Use the existing paced discovery retry instead of permanently
            // stopping an online radio station or entering a hot skip loop.
            recordPlayerEvent('radio-source-limit');
            showLoader(false);
            artistEl.textContent = 'Источник недоступен — ищем новую песню…';
            scheduleContinuousRadioRetry();
            return true;
        }
        return false;
    }
    ++consecutiveUnplayableTracks;
    const token = currentPlaybackToken;
    recordPlayerEvent('unplayable-next:' + String(reason || 'unknown'));
    artistEl.textContent = 'Источник недоступен — продолжаем другие песни…';
    clearStreamRecoveryTimer();
    clearPlaybackWatchdog();
    // Delay is only for a clear UX message; do not launch another discovery
    // while the failed source is still being opened by the decoder.
    setTimeout(function() {
        if (token !== currentPlaybackToken || !playbackWanted ||
            playbackPlaylist[currentIndex] !== track) return;
        playNext();
    }, 350);
    return true;
}

function bufferedSecondsAhead() {
    try {
        const time = mainAudio.currentTime || 0;
        const ranges = mainAudio.buffered;
        for (let i = 0; i < ranges.length; i++) {
            if (ranges.start(i) <= time + 0.25 && ranges.end(i) >= time) {
                return Math.max(0, ranges.end(i) - time);
            }
        }
    } catch (error) {}
    return 0;
}

function scheduleStreamRecovery(reason, delay) {
    if (NATIVE_MEDIA3_ACTIVE && (reason === 'waiting' || reason === 'stalled')) return;
    const track = playbackPlaylist[currentIndex];
    if (!track || !track.url || mainAudio.ended || !playbackWanted) return;
    // Repeated waiting events must not indefinitely postpone the retry.
    if (streamRecoveryTimer) {
        if (reason === 'waiting' || reason === 'stalled') return;
        clearStreamRecoveryTimer();
    }

    const token = currentPlaybackToken;
    const net = getNetworkProfile();
    let wait = typeof delay === 'number' ? delay : (net.veryWeak ? 26000 : (net.weak ? 16000 : 8000));

    if (reason === 'waiting' || reason === 'stalled') {
        // Slow networks can pause delivery for tens of seconds without losing
        // the connection. Give already-open streams time to refill their buffer.
        wait = net.veryWeak ? 30000 : (net.weak ? 23000 : 10500);
    } else if (typeof delay !== 'number' && AUDIO_COMPAT_PROFILE.legacyAndroid) {
        wait = net.weak ? 12000 : 8000;
    }

    streamRecoveryTimer = setTimeout(function() {
        streamRecoveryTimer = null;
        if (token !== currentPlaybackToken || mainAudio.ended || !playbackWanted) return;
        if (reason === 'waiting' || reason === 'stalled') {
            // Even on a healthy link, a slow third-party CDN can pause
            // delivery briefly. Do not discard partially downloaded audio
            // merely because a waiting/stalled event fired. Only restart if
            // the playhead has demonstrably stopped advancing for too long.
            if (!playbackIsFrozen()) {
                if (bufferedSecondsAhead() > 1) showLoader(false);
                scheduleStreamRecovery(reason);
                return;
            }
        }
        recoverCurrentStream(reason);
    }, wait);
}

async function recoverCurrentStream(reason) {
    const track = playbackPlaylist[currentIndex];
    if (!track || !track.url || streamRecoveryInFlight || !playbackWanted) return;
    if ((reason === 'waiting' || reason === 'stalled') &&
        bufferedSecondsAhead() > 1 && !playbackIsFrozen()) return;
    const recoveryAttempt = {};
    streamRecoveryInFlight = recoveryAttempt;
    // A provider can fail even on fast Wi-Fi. Previously EVERY stream retry
    // classified the connection as weak for three minutes, disabled useful
    // prefetching and forced slow relay timeouts. Only a genuine network
    // transition earns a short conservative fallback profile.
    if (reason === 'network-offline' || reason === 'connection-change')
        inferredWeakNetworkUntil = Date.now() + 45000;
    playbackHealth.recoveries += 1;
    playbackHealth.lastReason = String(reason || 'unknown');
    playbackHealth.lastRecoveryAt = Date.now();
    recordPlayerEvent('recovery:'+String(reason||'unknown'));

    try {
    await recoverCurrentStreamInternal(reason, track);
    } finally {
        if(streamRecoveryInFlight===recoveryAttempt)streamRecoveryInFlight = false;
    }
}

async function recoverCurrentStreamInternal(reason, track) {
    clearStreamRecoveryTimer();
    if (!playbackWanted || playbackPlaylist[currentIndex] !== track) return;
    let token = currentPlaybackToken;
    resetMediaAdvanceClock(mainAudio.currentTime);

    // Respect the actual playhead after a user seeks backwards. The last
    // timeupdate snapshot may still point to a later position.
    const currentPosition = Number(mainAudio.currentTime);
    const resumeAt = Number.isFinite(currentPosition) && currentPosition > 0
        ? currentPosition : Math.max(0, Number(track._resumeTime || 0));
    pendingResumeTime = resumeAt > 1 ? resumeAt : 0;

    // При пропадании сети или ошибке потока сначала пробуем локальную копию.
    if (isRemoteMediaUrl(track.url)) {
        // Bound browser CacheStorage reads during a live stall. Media3 already
        // owns its streaming cache, so skip native filesystem IPC unless an
        // actual completed offline copy is indexed for this exact song.
        // A stalled local copy must not be reopened repeatedly when the
        // original server recording is reachable. Keep offline files intact.
        const cached = (track._playingFromCache || track._cachedRecoveryAttempts >= 2) && navigator.onLine !== false
            ? null : await getStartupCachedAudio(track);
        if (!playbackWanted || token !== currentPlaybackToken ||
            playbackPlaylist[currentIndex] !== track) {
            if(cached?.isBlob && cached.url) URL.revokeObjectURL(cached.url);
            return;
        }
        if (cached && cached.inCache) {
            track._cachedRecoveryAttempts = (track._cachedRecoveryAttempts || 0) + 1;
            networkRetryPending = false;
            track._playingFromCache = true;

            showLoader(true);
            token = ++currentPlaybackToken;
            // Native bridge.pause() can execute AFTER the next bridge.load()
            // on a slow Android IPC queue and silence the newly loaded song.
            // Replacing the MediaItem is sufficient; only HTML5 needs pause().
            if (!NATIVE_MEDIA3_ACTIVE) mainAudio.pause();
            mainAudio.src = NATIVE_MEDIA3_ACTIVE ? (cached.nativeUrl || cached.url) : cached.url;
            if (currentBlobUrl && currentBlobUrl !== cached.url) URL.revokeObjectURL(currentBlobUrl);
            currentBlobUrl = cached.isBlob ? cached.url : null;
            mainAudio.load();
            prepareNativeResumePosition();

            // Even a validated local file can hang inside an old WebView or
            // Media3. Never hold the recovery lock while play() is pending;
            // otherwise the watchdog cannot switch back to the original file.
            armPlaybackWatchdog(token, 'cache-recovery-timeout');
            requestAudioPlay().then(() => {
                if (!playbackWanted || token !== currentPlaybackToken || playbackPlaylist[currentIndex] !== track) return;
                restorePendingPosition();
                artistEl.textContent = track.artist || 'Офлайн';
            }).catch(error => {
                if (!playbackWanted || token !== currentPlaybackToken || playbackPlaylist[currentIndex] !== track) return;
                clearPlaybackWatchdog();
                if (error?.name === 'NotAllowedError') {
                    playbackWanted = false;
                    showLoader(false);
                    updateState(false);
                    artistEl.textContent = 'Нажмите ▶ для продолжения';
                    return;
                }
                console.warn('Local cached playback recovery failed:', error);
                scheduleStreamRecovery('cache-recovery-failed', 1000);
            });
            return;
        }
    }

    if (!navigator.onLine && isRemoteMediaUrl(track.url)) {
        networkRetryPending = true;
        showLoader(false);
        titleEl.textContent = track.title;
        artistEl.textContent = 'Нет сети — проверяем другие сохранённые треки';
        updateState(false);
        if (playbackTab !== 'offline') {
            startOfflineListening({auto:true,autoplay:true}).catch(()=>{});
        }
        return;
    }

    networkRetryPending = false;
    track._playingFromCache = false;
    track._streamRetries = (track._streamRetries || 0) + 1;

    // One reconnect for a next item which yielded no audio at all.
    // Interrupted songs retain their full retry budget and exact position.
    const MAX_STREAM_RETRIES = track._awaitingNextStart && !resumeAt &&
        !bufferedSecondsAhead() ? 1 : 4;
    if (track._streamRetries > MAX_STREAM_RETRIES) {
        // An unheard automatic radio suggestion is expendable. Do not spend
        // another long discovery cycle repairing it before trying the next
        // suggestion; saved/partially heard songs keep normal recovery.
        if (track._waveRadio && playbackTab==='mix:wave' &&
            track._awaitingNextStart && !resumeAt && !bufferedSecondsAhead() &&
            advancePastUnplayableTrack('silent-wave-source')) return;
        // Для сохранённого трека сначала восстанавливаем устаревшую ссылку.
        // Только если найти новый источник не удалось, оставляем трек остановленным.
        const refreshed = (track._sourceSwitches||0)<3 ? await refreshSavedTrackSource(track) : false;
        if (!playbackWanted || token !== currentPlaybackToken ||
            playbackPlaylist[currentIndex] !== track) return;
        if (refreshed && playbackPlaylist[currentIndex] === track) {
            artistEl.textContent = 'Источник обновлён — запускаем…';
            track._streamRetries = 0;
            pendingResumeTime = 0;
            setTimeout(function() {
                if (token === currentPlaybackToken && playbackWanted && playbackPlaylist[currentIndex] === track)
                    playTrack(currentIndex, {fromPlayback:true,recovery:true,resumeAt:resumeAt});
            }, 150);
            return;
        }

        // A terminally expired URL should not hold the entire radio station
        // or multi-track playlist hostage after its alternate lookup fails.
        if (advancePastUnplayableTrack('retry-limit')) return;
        playbackWanted = false;
        clearPlaybackWatchdog();
        showLoader(false);
        updateState(false);
        releaseWakeLock();
        syncCarNativeMedia(false);
        titleEl.textContent = track.title;
        artistEl.textContent = 'Источник временно недоступен';
        return;
    }

    // Do NOT await search_global at retry #2. It can take 35 seconds even
    // while internet access itself is fine. Try reconnecting the SAME source
    // immediately; bounded exact-title/artist failover happens at exhaustion.
    const retry = track._streamRetries;
    // Range requests are essential for resuming mid-track without fetching
    // the whole song again. The PHP relay already retries without Range when
    // a particular upstream ignores/rejects a byte range.
    const useNoRange = !NATIVE_MEDIA3_ACTIVE && AUDIO_COMPAT_PROFILE.fullFileFallback;
    let retryUrl = resolveMediaUrl(track.url);

    if (shouldProxyMedia(track)) {
        retryUrl = buildProxyUrl(track, {
            weak: getNetworkProfile().weak,
            norange: useNoRange,
            retry: retry
        });
    }

    // Only invalidate the old play promise when actually replacing the source.
    // A user action during the asynchronous cache lookup must always win.
    token = ++currentPlaybackToken;
    showLoader(true);
    if (!NATIVE_MEDIA3_ACTIVE) mainAudio.pause();
    prioritizePlaybackNetwork();
    mainAudio.src = retryUrl;
    if (currentBlobUrl) {
        URL.revokeObjectURL(currentBlobUrl);
        currentBlobUrl = null;
    }
    mainAudio.load();
    prepareNativeResumePosition();

    // Do not keep streamRecoveryInFlight locked until play() resolves:
    // a silent HTTP response can leave the browser promise pending forever.
    armPlaybackWatchdog(token, 'retry-timeout');
    requestAudioPlay().then(() => {
        if (!playbackWanted || token !== currentPlaybackToken) return;
        // Состояние "играет" ставит только реальное событие playing.
        // Это важно для старых WebView, где play() возвращает undefined.
        restorePendingPosition();
    }).catch(error => {
        if (!playbackWanted || token !== currentPlaybackToken) return;
        clearPlaybackWatchdog();
        if (error && error.name === 'NotAllowedError') {
            playbackWanted = false;
            showLoader(false);
            updateState(false);
            artistEl.textContent = 'Нажмите ▶ для продолжения';
            return;
        }
        scheduleStreamRecovery('retry-failed', getNetworkProfile().weak ? 5000 : 2500);
    });
}

mainAudio.addEventListener('playing', function() {
    if (!playbackWanted) { mainAudio.pause(); showLoader(false); return; }
    clearUnexpectedPauseTimer();
    resetMediaAdvanceClock(mainAudio.currentTime);
    if (playbackPlaylist[currentIndex]) playbackPlaylist[currentIndex]._awaitingNextStart = false;
    clearStreamRecoveryTimer();
    clearPlaybackWatchdog();
    showLoader(false);
    networkRetryPending = false;
    window.skipCounter = 0;
    updateState(true);
    requestWakeLock();
    syncCarNativeMedia(true);
    maybePrecacheNextTrack();
    maybePrefetchSmartRadio();

    const token = currentPlaybackToken;
    const track = playbackPlaylist[currentIndex];
    if(track && playbackTab!=='offline')syncPlaylistOfflineCache(track);
    const playingStartedAt = Number(mainAudio.currentTime) || 0;
    setTimeout(function() {
        // Событие playing без продвижения позиции не должно сбрасывать
        // лимит повторных подключений при последовательных зависаниях.
        if (token === currentPlaybackToken && track === playbackPlaylist[currentIndex] &&
            !mainAudio.paused && (Number(mainAudio.currentTime) || 0) - playingStartedAt >= 8) {
            track._streamRetries = 0;
        }
    }, 12000);

    // Songs outside playlists still require a full listen before auto-saving.
});

mainAudio.addEventListener('pause', function() {
    if (!mainAudio.ended) {
        updateState(false);
        releaseWakeLock();
        syncCarNativeMedia(false);
        saveNativePlaybackSnapshot(true);
    }
    // Browser/WebView can fire an unsolicited pause despite playbackWanted.
    if (!playbackWanted) offerNativeUpdateOnLaunch(true).catch(() => {});
    // A user-initiated pause clears playbackWanted, and native Media3 has its
    // own audio-focus rules; neither case should be auto-resumed here.
    if (NATIVE_MEDIA3_ACTIVE || !playbackWanted || mainAudio.ended ||
        document.hidden || !playbackPlaylist[currentIndex] ||
        !Number.isFinite(Number(mainAudio.currentTime)) ||
        Number(mainAudio.currentTime) < 1 || mainAudio.error ||
        unexpectedPauseTimer !== null) return;
    const token = currentPlaybackToken, track = playbackPlaylist[currentIndex];
    unexpectedPauseTimer = setTimeout(function() {
        unexpectedPauseTimer = null;
        if (token !== currentPlaybackToken || !playbackWanted ||
            playbackPlaylist[currentIndex] !== track || document.hidden ||
            mainAudio.ended || !mainAudio.paused || mainAudio.error ||
            mainAudio.readyState < 3) return;
        recordPlayerEvent('unexpected-browser-pause');
        requestAudioPlay().catch(function(error) {
            if (token === currentPlaybackToken && playbackWanted &&
                error?.name !== 'NotAllowedError')
                scheduleStreamRecovery('unexpected-pause-failed', 1200);
        });
    }, 1400);
});

// Track actual uninterrupted media progression, not just a seek near the
// end. Playback gaps/restarts do not count as listened seconds.
function countTrackListening(track, currentTime) {
    if (!track || !Number.isFinite(currentTime)) return;
    if (currentTime <= 2) track._listenedWasAtStart = true;
    const previous = Number(track._listenedLastPosition);
    if (track._listenedLastPosition !== null && Number.isFinite(previous)) {
        const delta = currentTime - previous;
        if (delta > 0 && delta <= 5 && playbackWanted && !mainAudio.paused) {
            const intervals=[...(track._listenedIntervals||[]),[previous,currentTime]].sort((a,b)=>a[0]-b[0]);
            const merged=[];
            for(const pair of intervals){const last=merged[merged.length-1];if(last&&pair[0]<=last[1])last[1]=Math.max(last[1],pair[1]);else merged.push(pair.slice());}
            track._listenedIntervals=merged;
            track._listenedSeconds=merged.reduce((seconds,pair)=>seconds+pair[1]-pair[0],0);
        }
    }
    track._listenedLastPosition = currentTime;
}

function wasTrackFullyHeard(track) {
    if (!track) return false;
    if (NATIVE_MEDIA3_ACTIVE) return mainAudio.fullyHeard === true;
    if (!track._listenedWasAtStart) return false;
    const duration = Number(mainAudio.duration);
    const heard = Number(track._listenedSeconds) || 0;
    const end = Number(mainAudio.currentTime) || 0;
    // Without a finite duration completion cannot be proven safely.
    return Number.isFinite(duration) && duration > 4 &&
        end >= duration - 3 &&
        heard >= duration * 0.93;
}

function isPrematureTrackEnd(position,duration) {
    const elapsed=Number(position);
    const total=Number(duration);
    if (!Number.isFinite(elapsed) || elapsed <= 0) return true;
    // A truncated stream with an unknown duration is not a completed song.
    if (!Number.isFinite(total) || total <= 0) return true;
    if(total<12)return elapsed<Math.max(total*0.95,total-0.35);
    return elapsed<12 || elapsed + 4 < total;
}
function handlePrematureTrackEnd(force=false) {
    const track=playbackPlaylist[currentIndex];
    if (!track || !playbackWanted || !mainAudio.getAttribute('src')) return false;
    const elapsed=Number(mainAudio.currentTime);
    const duration=Number(mainAudio.duration);
    if (!force && !isPrematureTrackEnd(elapsed,duration)) return false;
    recordPlayerEvent('premature-end');
    if (navigator.onLine===false) {
        networkRetryPending=true;
        artistEl.textContent='Нет сети — ждём восстановления этой песни';
        showLoader(false);
    } else if ((track._earlyEndRetries || 0)<5) {
        track._earlyEndRetries=(track._earlyEndRetries||0)+1;
        artistEl.textContent='Поток прервался — продолжаем эту же песню…';
        const token=currentPlaybackToken;
        setTimeout(()=>{
            if (currentPlaybackToken===token && playbackWanted && playbackPlaylist[currentIndex]===track)
                recoverCurrentStream('premature-end').catch(()=>{});
        },Math.min(12000,1200*track._earlyEndRetries));
    } else {
        recordPlayerEvent('premature-end-limit');
        if (advancePastUnplayableTrack('premature-end')) return true;
        playbackWanted=false;
        clearStreamRecoveryTimer();
        clearPlaybackWatchdog();
        showLoader(false);
        updateState(false);
        artistEl.textContent='Источник временно недоступен. Нажмите ▶ для повтора.';
    }
    return true;
}
mainAudio.addEventListener('prematureend',()=>handlePrematureTrackEnd(true));
mainAudio.addEventListener('ended', function() {
    if (handlePrematureTrackEnd()) return;
    const finishedTrack = playbackPlaylist[currentIndex];
    if(finishedTrack)tasteRecord('finish',finishedTrack);
    if (finishedTrack &&
        isRemoteMediaUrl(finishedTrack.url) && wasTrackFullyHeard(finishedTrack) &&
        canSaveTrackOffline(finishedTrack)) {
        cacheTrackSilently(finishedTrack, { reason: 'completed', priority: true });
    }


    if (sleepAfterCurrent || (sleepTimerAt && Date.now() >= sleepTimerAt)) {
        sleepAfterCurrent = false;sleepTimerAt = 0;
        // Останавливаем и нативный Android-сервис, иначе он держит CPU awake.
        pausePlayback();
        updateSleepTimerLabel();
        showNotification('Воспроизведение остановлено по таймеру сна.');
        return;
    }
    clearStreamRecoveryTimer();
    releaseWakeLock();
    syncCarNativeMedia(false);
    saveNativePlaybackSnapshot(true);

    // Wave and Charts are endless discovery; Repeat must not trap the station.
    if (isRepeat && !isContinuousRadio()) playTrack(currentIndex, {fromPlayback:true}); else playNext();
});

mainAudio.addEventListener('waiting', function() {
    if (mainAudio.ended) return;
    playbackHealth.stalls += 1;
    if (mainAudio.paused) return;
    if (bufferedSecondsAhead() <= 1) {
        prioritizePlaybackNetwork();
        showLoader(true);
    }
    scheduleStreamRecovery('waiting');
});

mainAudio.addEventListener('stalled', function() {
    if (mainAudio.ended) return;
    playbackHealth.stalls += 1;
    if (mainAudio.paused) return;
    if (bufferedSecondsAhead() <= 1) {
        prioritizePlaybackNetwork();
        showLoader(true);
    }
    scheduleStreamRecovery('stalled');
});

mainAudio.addEventListener('canplay', function() {
    restorePendingPosition();
    showLoader(false);
});

mainAudio.addEventListener('loadedmetadata', restorePendingPosition);
// Passive, low-frequency supervisor: detects a genuinely frozen playhead.
// Never restarts while hidden: old CC3 WebViews throttle JS in navigation apps.
setInterval(function() {
    if (playbackIsFrozen() && !streamRecoveryInFlight && !streamRecoveryTimer) {
        playbackHealth.stalls += 1;
        scheduleStreamRecovery('frozen-playhead', 200);
    }
}, 5000);
mainAudio.addEventListener('progress', maybePrecacheNextTrack);
mainAudio.addEventListener('canplaythrough', maybePrecacheNextTrack);
mainAudio.addEventListener('progress', function(){
    if(!isCurrentTrackFullyReady())return;
    if(IS_NATIVE_APP && nativeCacheQueue.length && !nativeCacheWorkerRunning)scheduleNativeCacheWorker(0);
    if(!IS_NATIVE_APP && webCacheQueue.length && !webCacheWorkerRunning)scheduleWebCacheWorker(0);
});

mainAudio.addEventListener('timeupdate', function() {
    recordMediaAdvance();
    const track = playbackPlaylist[currentIndex];
    if (track && isFinite(mainAudio.currentTime) && mainAudio.currentTime > 0) {
        track._resumeTime = mainAudio.currentTime;
        countTrackListening(track, Number(mainAudio.currentTime));
        if ((Number(track._listenedSeconds) || 0) >= 12)
            consecutiveUnplayableTracks = 0;
        saveNativePlaybackSnapshot();
        maybePrefetchSmartRadio();
        maybePrecacheNextTrack();
        if(mainAudio.currentTime>=10&&track._serverRecordedForUrl!==track.url){
            track._serverRecordedForUrl=track.url;
            sourceHealthUpdate(track,'success');
        }
        if(mainAudio.currentTime>=12&&track._pendingSaveSource&&
            track._pendingSaveSource.url===track.url&&!track._savingNewSource){
            const saved=track._pendingSaveSource;
            track._savingNewSource=true;
            api('update_track_url',{track_id:track.id,url:saved.url,thumb:saved.thumb})
              .then(result=>{
                if(result?.success){
                    const owner=playlists.find(pl=>(pl.tracks||[]).some(t=>String(t.id)===String(track.id)));
                    const original=owner?.tracks?.find(t=>String(t.id)===String(track.id));
                    if(original){original.url=saved.url;original.thumb=saved.thumb;
                        original.source=saved.source;
                        if(currentUser)saveOfflinePlaylistsSnapshot(playlists);}
                    if(track._pendingSaveSource===saved)track._pendingSaveSource=null;
                }
              }).catch(()=>{}).finally(()=>{track._savingNewSource=false;});
        }

        // Count actually heard tracks whether or not they live in a playlist.
        if (mainAudio.currentTime>=10&&track._tasteListenRecordedForUrl!==track.url) {
            track._tasteListenRecordedForUrl=track.url;
            tasteRecord('listen',track);
        }

        // Do not enqueue a completed offline file after a partial listen.
    }
});

mainAudio.addEventListener('error', function() {
    const track = playbackPlaylist[currentIndex];
    if (!track || !track.url) return;
    const mediaCode = mainAudio.error?.code || 0;
    console.warn('Audio media error', { code: mediaCode, source: track.source || '', retries: track._streamRetries || 0 });
    recordPlayerEvent('media-error',mediaCode);
    if(!track._playingFromCache)sourceHealthUpdate(track,'error');
    showLoader(false);
    // Unsupported sources fail quickly in Wave; other playlists still get
    // bounded same-track retry and exact-title/artist alternate source search.
    if (mediaCode===4 && playbackTab==='mix:wave' && track._waveRadio &&
        (track._streamRetries || 0)>=1 &&
        advancePastUnplayableTrack('unsupported-wave')) return;
    scheduleStreamRecovery('media-error', getNetworkProfile().weak ? 2500 : 1200);
});

// Offline playback catalog is device-local. It includes music heard from
// searches/radio, not only tracks that happen to be in named playlists.
const OFFLINE_CATALOG_PREFIX='dag_offline_catalog_v1:';
function offlineCatalogKey(){return OFFLINE_CATALOG_PREFIX+String(currentUser||'guest').toLowerCase();}
function offlineCatalogRead(){
    try{const x=JSON.parse(localStorage.getItem(offlineCatalogKey())||'[]');return Array.isArray(x)?x:[];}
    catch(e){return [];}
}
function offlineCatalogRemember(track){
    if(!track?.url||!track?.artist||!track?.title)return;
    const normalized=normalizeCacheTrack(track);
    const previous=offlineCatalogRead().filter(t=>canonicalTrackUrl(t)!==canonicalTrackUrl(normalized));
    previous.unshift({...normalized,lastUsed:Date.now()});
    try{localStorage.setItem(offlineCatalogKey(),JSON.stringify(previous));}catch(e){}
}
function offlineCandidateTracks(){
    const seen=new Set(),results=[];
    const add=track=>{
        if(!track?.url||!track.title)return;
        const id=canonicalTrackUrl(track);
        if(!id||seen.has(id))return;
        seen.add(id);results.push(track);
    };
    const index=readNativeAudioIndex(),owner=currentCacheOwner();
    if(IS_NATIVE_APP)for(const row of Object.values(index)){
        if(row?.path&&(!Array.isArray(row.owners)||row.owners.includes(owner)))
            add({title:row.title||'Сохранённая песня',artist:row.artist||'Khaib Player',
                url:row.url,source:row.source||'',thumb:row.thumb||''});
    }
    for(const item of offlineCatalogRead())add(item);
    for(const pl of playlists)for(const t of pl.tracks||[])add(t);
    const state=tasteLoad();
    for(const item of Object.values(state.tracks||{}))if(item?.track)add(item.track);
    return results;
}
let offlineBuildSerial=0;
async function offlineTrackList(){
    const serial=++offlineBuildSerial,candidates=offlineCandidateTracks(),ready=[];
    // Listing a large web library should not load every audio file into memory.
    let webKeys;
    if(!IS_NATIVE_APP && 'caches' in window){
        try{
            const cache=await caches.open('dag-audio-cache');
            webKeys=new Set((await cache.keys()).map(request=>request.url));
        }catch(_){}
    }
    for(const track of candidates){
        if(serial!==offlineBuildSerial)return [];
        if(!isRemoteMediaUrl(track.url)){
            if(/^(?:blob:|data:audio\/|file:|content:|capacitor:)/i.test(track.url))ready.push(track);
            continue;
        }
        if(webKeys){
            if(offlineWebKeys(track).some(key=>webKeys.has(new URL(key,location.href).href)) && await webTrackAlreadyCached(track))ready.push(track);
            continue;
        }
        const cached=await getDeviceCachedAudio(track);
        if(serial!==offlineBuildSerial){
            if(cached?.isBlob)URL.revokeObjectURL(cached.url);
            return [];
        }
        if(cached?.inCache)ready.push(track);
        // getDeviceCachedAudio creates a temporary blob URL for web checks;
        // playTrack obtains a new one only for the actually chosen song.
        if(cached?.isBlob)URL.revokeObjectURL(cached.url);
    }
    return ready;
}
function offlineStatus(message){
    const status=document.getElementById('quick-mix-status');
    if(status){status.textContent=message;status.hidden=!message;}
}
async function startOfflineListening(options={}){
    const initialToken=currentPlaybackToken;
    const playing=playbackPlaylist[currentIndex];
    const currentlyWanted=playbackWanted;
    const tracks=await offlineTrackList();
    if(!tracks.length){
        offlineStatus('В памяти нет готовых аудиофайлов. Скачайте плейлист при наличии сети.');
        return false;
    }
    if(options.auto&&(!currentlyWanted||currentPlaybackToken!==initialToken||
        playbackPlaylist[currentIndex]!==playing))return false;
    // Offline candidate scanning is async: never replace a healthy stream
    // that resumed on its own while the temporary network loss was checked.
    if(options.auto&&navigator.onLine!==false&&!networkRetryPending &&
        !mainAudio.paused&&mainAudio.readyState>=3)return false;
    const existing=playing&&tracks.findIndex(t=>canonicalTrackUrl(t)===canonicalTrackUrl(playing));
    currentTab='offline';
    playlist=tracks;
    renderPlaylist();
    // Keep the actual playback queue in sync with what the user sees.
    const btn=document.getElementById('studio-header-offline');
    if(btn)btn.classList.add('active');
    document.getElementById('studio-header-wave')?.classList.remove('active');
    const label=document.getElementById('active-tab-name');
    if(label){label.textContent='ОФЛАЙН · '+tracks.length+' ПЕСЕН';label.style.display='block';}
    if(existing>=0&&currentlyWanted&&playing?._playingFromCache){
        playbackPlaylist=tracks.slice();playbackTab='offline';currentIndex=existing;
        updateActiveTrackInList(existing);
    }else if(options.autoplay!==false){
        await playTrack(existing>=0?existing:0);
    }
    offlineStatus('Офлайн · '+tracks.length+' проверенных сохранённых треков');
    return true;
}
window.openOfflineListening=function(){return startOfflineListening({autoplay:true});};
window.addEventListener('offline', function() {
    recordPlayerEvent('network-offline');
    if (currentIndex < 0 || mainAudio.ended || !playbackWanted) return;
    const track = playbackPlaylist[currentIndex];
    if (track && track._playingFromCache) return;
    const selectedToken = currentPlaybackToken;
    // Preserve the buffered song while sound continues. At a stall, check
    // the current complete file first; otherwise use any verified local song.
    if (!mainAudio.paused && mainAudio.readyState >= 3) {
        networkRetryPending = true;
        artistEl.textContent = 'Нет сети — играет загруженный буфер';
        return;
    }
    (async function() {
        const cached = track ? await getDeviceCachedAudio(track) : null;
        if (cached?.isBlob && cached.url) URL.revokeObjectURL(cached.url);
        if (selectedToken !== currentPlaybackToken || navigator.onLine !== false ||
            !playbackWanted) return;
        if (cached?.inCache) {
            recoverCurrentStream('network-offline');
        } else {
            // Switch only if a complete local file exists.
            await startOfflineListening({auto:true,autoplay:true});
        }
    })().catch(error => console.warn('Local failover unavailable:',error));
});

window.addEventListener('online', function() {
    recordPlayerEvent('network-online');
    nativeApiReachable = true;
    syncPlaylistOfflineCache();
    if (IS_NATIVE_APP) scheduleNativeCacheWorker(500);
    else scheduleWebCacheWorker(500);
    scheduleWaveWarmup();
    if(radioRetryTimer&&isContinuousRadio()&&playbackWanted){
        clearTimeout(radioRetryTimer);
        radioRetryTimer=null;
        playSmartRadioNext().catch(()=>{});
    }
    if (playbackWanted && networkRetryPending && currentIndex >= 0 &&
        (mainAudio.paused || mainAudio.readyState < 2 || playbackIsFrozen())) {
        recoverCurrentStream('network-online');
    } else if (mainAudio.readyState >= 3 && !mainAudio.paused) {
        networkRetryPending = false;
    }
});

if (connectionInfo && typeof connectionInfo.addEventListener === 'function') {
    connectionInfo.addEventListener('change', function() {
        // Если радиосеть вернулась после провала, продолжаем тот же трек.
        if (playbackWanted && networkRetryPending && navigator.onLine &&
            (mainAudio.paused || mainAudio.readyState < 2 || playbackIsFrozen())) {
            recoverCurrentStream('connection-change');
        }
        if (navigator.onLine !== false) {
            scheduleNativeCacheWorker(1000);
        }
    });
}

async function playTrack(index, options = {}) {
    const targetList = options.fromPlayback ? playbackPlaylist : playlist;
    if(index < 0 || index >= targetList.length) return;
    if (!options.fromPlayback) {
        const selected=targetList[index];
        if(selected){selected._sourceSwitches=0;selected._failedAlternateUrls=[];
            selected._pendingSaveSource=null;}
        recordManualPlaybackTransition();
        playbackPlaylist = [...targetList];
        playbackTab = String(currentTab);
        // Every explicit track selection (search, playlists, liked, offline,
        // collections and radio mixes) opens the SAME big now-playing screen.
        // Invoke synchronously in the tap, before network/Media3 loading:
        // no second player, autoplay restart or second audio element.
        window.studioExpandPlayer?.();
        smartRadioRequestSerial++; // Discard pending suggestions after a manual selection.
        smartRadioPrefetch = null;
        smartShufflePlayed.clear();
        const label=document.getElementById('smart-radio-next-info');
        if (label) label.textContent='Подбор начнётся ближе к концу плейлиста.';
    }
    playbackWanted = true;
    prioritizePlaybackNetwork();
    cancelContinuousRadioRetry();
    currentIndex = index;
    if (isShuffle) smartShufflePlayed.add(index);
    // The radio has no song limit, but TEYES must not keep thousands of old
    // audio objects in RAM during a long drive. Retain recent back history.
    if(isContinuousRadio()&&playbackPlaylist.length>150&&currentIndex>100){
        const drop=currentIndex-75;
        playbackPlaylist.splice(0,drop);
        currentIndex-=drop;
        smartShufflePlayed.clear();
    }
    nextTrackPrefetchKey = '';
    streamRecoveryInFlight = false;
    const track = playbackPlaylist[currentIndex];
    track._awaitingNextStart = (!!options.fromPlayback ||
        (playbackTab==='mix:wave'&&track._waveRadio)) && !(Number(options.resumeAt) > 0);
    offlineCatalogRemember(track);
    const feedback=document.getElementById('wave-station-status');
    if(feedback)feedback.textContent='';
    if(playbackTab==='mix:wave'&&track?._waveRadio)radioRememberPlayed('wave',track);
    if(playbackTab==='mix:charts')radioRememberPlayed('charts',track);
    if(Object.prototype.hasOwnProperty.call(INSTANT_MIX_ARTISTS,String(playbackTab).replace(/^mix:/,'')))
        radioRememberPlayed(String(playbackTab),track);
    currentPlaybackToken++;
    const token = currentPlaybackToken;

    if (!options.recovery) {
        track._sourceLookupGeneration=(track._sourceLookupGeneration||0)+1;
        track._sourceSwitches=0;
        track._failedAlternateUrls=[];
        track._pendingSaveSource=null;
        track._listenedSeconds = 0;
        track._listenedIntervals = [];
        track._listenedLastPosition = null;
        track._listenedWasAtStart = false;
        track._streamRetries = 0;
        track._earlyEndRetries = 0;
        track._cachedRecoveryAttempts = 0;
        track._refreshAttempted = false; // legacy saved playback metadata
        track._sourceLookupDone = false;
        track._verifiedSourceLookupDone = false;
        track._sourceCandidates = null;
    }
    track._serverRecordedForUrl='';
    clearUnexpectedPauseTimer();
    resetMediaAdvanceClock();
    const nativeResume = Number(options.resumeAt) > 0 ? Number(options.resumeAt) :
        (IS_NATIVE_APP && dagRestorePosition && dagRestorePosition.url === track.url ? dagRestorePosition.position : 0);
    dagRestorePosition = null;
    track._resumeTime = nativeResume;
    track._playingFromCache = false;
    track._cacheQueuedForPlay = false;
    networkRetryPending = false;
    pendingResumeTime = nativeResume;
    clearStreamRecoveryTimer();
    clearPlaybackWatchdog();

    updateActiveTrackInList(index);
    updatePlayingHeart();
    titleEl.textContent = track.title;
    artistEl.textContent = track.artist;
    titleEl.title=String(track.title||'');
    artistEl.title=String(track.artist||'');
    showLoader(true);
    updateState(false);

    if ('mediaSession' in navigator) {
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: track.title,
                artist: track.artist,
                album: 'Khaib Player',
                artwork: [{ src: playlistCoverUrl(playlists.find(pl=>String(pl.id)===String(playbackTab))?.cover)
                    || track.thumb || 'images/faviconch.png' }]
            });
            navigator.mediaSession.setActionHandler('play', function() { if (!playbackWanted) resumePlayback(); });
            navigator.mediaSession.setActionHandler('pause', function() { if (playbackWanted) pausePlayback(); });
            navigator.mediaSession.setActionHandler('previoustrack', playPrev);
            navigator.mediaSession.setActionHandler('nexttrack', playNext);
        } catch(e) {}
    }

    if (currentBlobUrl) {
        URL.revokeObjectURL(currentBlobUrl);
        currentBlobUrl = null;
    }

    // Media3 replaces the previous MediaItem in bridge.load().
    // Separate asynchronous pause/stop calls can race the next load and
    // unexpectedly silence a newly selected song on Android head units.
    if (!NATIVE_MEDIA3_ACTIVE) {
        // Avoid loading an empty source before loading the selected one.
        mainAudio.pause();
    }

    let finalUrl = resolveMediaUrl(track.url);
    try {
        let isCached = false;

        const immediateLegacyStart =
            AUDIO_COMPAT_PROFILE.fullFileFallback && !hasKnownOfflineCopy(track) &&
            currentTab!=='offline' && playbackTab!=='offline' &&
            navigator.onLine !== false &&
            track.url &&
            isRemoteMediaUrl(track.url);

        if (immediateLegacyStart) {
            // Не теряем пользовательский жест на ожидании CacheStorage/IndexedDB.
            // Старому WebView сразу отдаём самый совместимый полный поток.
            track._playingFromCache = false;
            finalUrl = shouldProxyMedia(track)
                ? buildProxyUrl(track, { weak: isWeakConnection(), norange: true, retry: 0 })
                : resolveMediaUrl(track.url);
        } else if (track.url && isRemoteMediaUrl(track.url)) {
            // Radio and freshly discovered mixes should not block playback on
            // a slow CacheStorage/IndexedDB lookup. Offline and saved playlists
            // still use their full cache-first path.
            const directMixStream=String(playbackTab).startsWith('mix:') &&
                (track._waveRadio||track._quickMix) && currentTab!=='offline' && !hasKnownOfflineCopy(track);
            const cachedRes = directMixStream
                ? {url:resolveMediaUrl(track.url),isBlob:false,inCache:false}
                : await getStartupCachedAudio(track, options.fromPlayback ? 180 : 280);
            if (token !== currentPlaybackToken) {
                if (cachedRes?.isBlob && cachedRes.url) URL.revokeObjectURL(cachedRes.url);
                return;
            }

            if (cachedRes.inCache) {
                finalUrl = NATIVE_MEDIA3_ACTIVE
                    ? (cachedRes.nativeUrl || cachedRes.url) : cachedRes.url;
                isCached = true;
                track._playingFromCache = true;

                if (cachedRes.isBlob) {
                    currentBlobUrl = cachedRes.url;
                }
            } else {
                track._playingFromCache = false;
                finalUrl = shouldProxyMedia(track)
                    ? buildProxyUrl(track, {
                        weak: isWeakConnection(),
                        norange: AUDIO_COMPAT_PROFILE.fullFileFallback
                    })
                    : resolveMediaUrl(track.url);
            }
        }

        if (!navigator.onLine && !isCached && track.url && isRemoteMediaUrl(track.url)) {
            networkRetryPending = true;
            showLoader(false);
            titleEl.textContent = track.title;
            artistEl.textContent = 'Нет сети — ищем сохранённую музыку';
            updateState(false);
            if (playbackTab !== 'offline') {
                // Do not loop if the device has no complete cached audio.
                startOfflineListening({auto:true,autoplay:true}).catch(()=>{});
            }
            return;
        }

        if (token !== currentPlaybackToken || !playbackWanted) return;
        if (NATIVE_MEDIA3_ACTIVE) {
            window.DAG_ACTIVE_MEDIA_CACHE_KEY = canonicalTrackUrl(track);
            window.DAG_ACTIVE_MEDIA_TITLE = track.title;
            window.DAG_ACTIVE_MEDIA_ARTIST = track.artist;
        }
        mainAudio.src = finalUrl;
        updatePlayingHeart();
        mainAudio.loop = false;
        mainAudio.preload = 'auto';
        mainAudio.load();
        prepareNativeResumePosition();

        armPlaybackWatchdog(token, 'startup-timeout');
        await requestAudioPlay();

        if (token !== currentPlaybackToken) return;
        restoreNativeEqualizerAfterPlaybackStart();
        // Не рисуем ложное состояние воспроизведения. Событие playing
        // само выключит loader и включит анимацию только когда пошёл звук.
    } catch (error) {
        if (token !== currentPlaybackToken) return;
        clearPlaybackWatchdog();

        console.warn('Audio startup failed', { reason: String(error?.message || error || ''), url: finalUrl?.split('?')[0] });
        if (error && error.name === 'NotAllowedError') {
            playbackWanted = false;
            showLoader(false);
            updateState(false);
            artistEl.textContent = 'Нажмите ▶ для запуска';
            return;
        }

        scheduleStreamRecovery('play-failed', getNetworkProfile().weak ? 2500 : 1000);
    }
}

function updateActiveTrackInList(index) {
    const rows = document.querySelectorAll('.track-row');
    rows.forEach(r => r.classList.remove('active'));
    const current = playbackPlaylist[currentIndex];
    if (!current) return;
    const visibleIndex = playlist.findIndex(t => canonicalTrackUrl(t) === canonicalTrackUrl(current));
    if (visibleIndex >= 0 && rows[visibleIndex]) rows[visibleIndex].classList.add('active');
}

function syncCarNativeMedia(playing) {
    // Media3 reports its own real state to the same Android MediaSession.
    if (NATIVE_MEDIA3_ACTIVE) return;
    const media = window.DAG_NATIVE_BRIDGE?.media;
    if (!IS_NATIVE_APP || !media || typeof media.update !== 'function') return;
    const track = playbackPlaylist[currentIndex];
    media.update({playing: !!playing, title: track?.title || 'Khaib Player',
        artist: track?.artist || ''}).catch(function(error) {
        console.warn('Android media service unavailable:', error);
    });
}
let lastAndroidButton = {action:'', at:0};
window.addEventListener('dag-android-media-button', function(event) {
    const action = String(event.detail?.action || '');
    const now = Date.now();
    if (lastAndroidButton.action === action && now - lastAndroidButton.at < 200) return;
    lastAndroidButton = {action, at:now};
    if (action === 'play' && !playbackWanted) resumePlayback();
    else if (action === 'pause' && playbackWanted) pausePlayback();
    else if (action === 'next' && (playbackPlaylist.length || playbackQueue.length)) playNext();
    else if (action === 'previous' && playbackPlaylist.length) playPrev();
    else if (action === 'toggle' && playbackPlaylist.length) togglePlay();
});
function notifyPausedCacheReady(track) {
    if (playbackWanted || currentIndex < 0 || !track ||
        canonicalTrackUrl(playbackPlaylist[currentIndex]) !== canonicalTrackUrl(track)) return;
    artistEl.textContent = 'Трек сохранён в кэше · нажмите ▶';
}
function pausePlayback() {
    if (!playbackWanted) return;
    playbackWanted = false;
    cancelContinuousRadioRetry();
    lastManualPauseAt = Date.now();
    lastMediaAdvanceAt = 0;
    currentPlaybackToken++; // ignore delayed cache responses / retry callbacks
    clearStreamRecoveryTimer();
    clearPlaybackWatchdog();
    clearUnexpectedPauseTimer();
    const incomplete = mainAudio.readyState < 2;
    const position = Number.isFinite(mainAudio.currentTime) ? mainAudio.currentTime : 0;
    const pausedTrack = playbackPlaylist[currentIndex];
    mainAudio.pause();
    if (incomplete) {
        const track = playbackPlaylist[currentIndex];
        if (track) track._resumeTime = position;
        // The native Media3 pause is already enqueued above. An additional
        // asynchronous stop can overtake the next load on a rapid Play/Next.
        // Only browser HTML5 Audio needs the network request cancelled here.
        if (!NATIVE_MEDIA3_ACTIVE) {
            mainAudio.removeAttribute('src');
            mainAudio.load(); // abort a stuck WebView network request
        }
    }
    showLoader(false);
    updateState(false);
    releaseWakeLock();
    syncCarNativeMedia(false);
    saveNativePlaybackSnapshot(true);
    if (IS_NATIVE_APP) scheduleNativeCacheWorker(500);
    else scheduleWebCacheWorker(500);
    // Pausing must never publish an unfinished automatic offline download.
}
function resumePlayback() {
    const track = playbackPlaylist[currentIndex];
    if (!track) return;
    playbackWanted = true;
    prioritizePlaybackNetwork();
    resetMediaAdvanceClock(mainAudio.currentTime);
    window.skipCounter = 0;
    if (eqGraphReady && eqAudioContext && eqAudioContext.state === 'suspended') {
        try { eqAudioContext.resume(); } catch (e) {}
    }
    if (!mainAudio.getAttribute('src') || mainAudio.error || mainAudio.networkState === 3) {
        playbackWanted = false;
        playTrack(currentIndex, { fromPlayback:true, resumeAt:Number(track._resumeTime || 0) });
        return;
    }
    showLoader(true);
    updateState(false);
    const token = currentPlaybackToken;
    armPlaybackWatchdog(token, 'manual-play-timeout');
    requestAudioPlay().catch(function(error) {
        if (token !== currentPlaybackToken || !playbackWanted) return;
        clearPlaybackWatchdog();
        showLoader(false);
        if (error && error.name === 'NotAllowedError') {
            playbackWanted = false;
            updateState(false);
            artistEl.textContent = 'Нажмите ▶ ещё раз для запуска';
        } else {
            scheduleStreamRecovery('manual-play-failed', 1500);
        }
    });
}
function togglePlay() {
    if (!playbackPlaylist[currentIndex]) return;
    if (playbackWanted) pausePlayback(); else resumePlayback();
}
function updateState(playing) {
    const btn = document.getElementById('btn-play');
    // A loading stream can have audio.paused=true; second tap must PAUSE, not play again.
    const pauseIcon = !!playing || playbackWanted;
    btn.innerHTML = pauseIcon ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play" style="padding-left:5px;"></i>';
    btn.setAttribute('aria-label', pauseIcon ? 'Пауза / остановить загрузку' : 'Воспроизвести');
    document.querySelector('.vinyl-wrapper').classList.toggle('spinning', !!playing);
    if (playing || playbackWanted) startProgressLoop(); else stopProgressLoop();
}


// Private, per-account listening profile stored only on this device.
// No listening history is sent to the DAGSTUDIO server by this feature.
const TASTE_STORAGE_PREFIX='dag_taste_v1_';
function tasteOwnerKey() { return String(currentUser||'guest').toLowerCase().slice(0,80); }
function tasteTrackId(track) {
    return normalizeTrackIdentity(track?.artist)+'|'+normalizeTrackIdentity(track?.title);
}
function tasteLoad() {
    try { const t=JSON.parse(localStorage.getItem(TASTE_STORAGE_PREFIX+tasteOwnerKey())||'null');
        return t&&typeof t==='object'&&t.tracks&&t.artists?
            {...t,genres:t.genres||{}}:{tracks:{},artists:{},regions:{},genres:{}}; }
    catch(e){return {tracks:{},artists:{},regions:{},genres:{}};}
}
function tasteSave(state) {
    const trim=(dict,limit)=>Object.fromEntries(Object.entries(dict||{})
        .sort((a,b)=>(b[1].at||0)-(a[1].at||0)).slice(0,limit));
    const summary={
        tracks:trim(state.tracks,350),artists:trim(state.artists,100),
        regions:trim(state.regions,30),genres:trim(state.genres,25)
    };
    try {localStorage.setItem(TASTE_STORAGE_PREFIX+tasteOwnerKey(),JSON.stringify(summary));}catch(e){}
    window.DAG_PROFILE_SYNC?.change('taste',summary);
}
function tasteRecord(kind,track) {
    if(!track?.artist||!track?.title||!['listen','finish','skip','like','dislike'].includes(kind))return;
    const state=tasteLoad(),id=tasteTrackId(track),artist=normalizeTrackIdentity(track.artist);
    if(!id||!artist)return;
    const change=kind==='like'?5:kind==='finish'?3:kind==='listen'?1:kind==='dislike'?-8:-2;
    const now=Date.now();
    const update=(dict,key)=>{
        if(!key)return;
        const obj=dict[key]||{score:0,at:0};
        obj.score=Math.max(-40,Math.min(80,(Number(obj.score)||0)+change));
        obj.at=now;
        dict[key]=obj;
    };
    update(state.tracks,id);update(state.artists,artist);
    // Keep only playable, user-approved or fully completed tracks in the wave.
    // Do not store a listening event as a like; skipped/disliked tracks are excluded.
    const saved=state.tracks[id];
    if(kind==='like'||kind==='finish'||kind==='listen') {
        if(track.url&&/^https?:\/\//i.test(String(track.url))) {
            saved.track={title:String(track.title).slice(0,180),
                artist:String(track.artist).slice(0,120),url:String(track.url),
                thumb:String(track.thumb||'').slice(0,600),
                source:String(track.source||'').slice(0,80),genre:String(track.genre||'').slice(0,65)};
            if(kind!=='listen')saved.positive=true;
            saved[kind]=true;
        }
    } else if(kind==='dislike') {
        saved.positive=false;
    }
    state.artists[artist].label=String(track.artist).slice(0,100);
    const genre=normalizeTrackIdentity(track.genre);
    if(genre&&genre.length>=3&&genre.length<45)update(state.genres,genre);
    if(track._mixRegion)update(state.regions,String(track._mixRegion));
    tasteSave(state);
    const hint=document.getElementById('personal-radio-hint');
    if(hint)hint.textContent='Предпочтения обновлены на этом устройстве';
}
function tastePositiveTracks() {
    const state=tasteLoad(),result=[],seen=new Set();
    function add(track) {
        if(!track?.url||!track.title||!track.artist)return;
        const identity=tasteTrackId(track);
        if(state.tracks?.[identity]?.positive===false)return;
        if(seen.has(identity))return;
        seen.add(identity);result.push(track);
    }
    // Only user-approved or fully heard tracks seed the personal radio.
    // Playlist membership alone does not make the Wave a copy of the library.
    for(const pl of playlists)for(const track of (pl.tracks||[]))
        if(state.tracks?.[tasteTrackId(track)]?.positive)add(track);
    // Complete plays are persisted locally for the current account/device.
    for(const record of Object.values(state.tracks||{}).sort((a,b)=>(b.at||0)-(a.at||0)))
        if((record?.positive||record?.listen)&&record.track)add(record.track);
    return result;
}

// The Wave learns from explicitly included playlists and listening history.
// Excluded playlists are deliberately not used as recommendation seeds.
function waveLibrarySeeds(){
    const learned=tasteLoad(),seeds=[],ids=new Set();
    const append=track=>{
        if(!track?.url||!track?.artist||!track?.title)return;
        const key=tasteTrackId(track);
        if(!key||ids.has(key)||learned.tracks?.[key]?.positive===false)return;
        ids.add(key);seeds.push(track);
    };
    const excludedIds=new Set();
    for(const pl of playlists||[])if(playlistExcludedFromLikes(pl.id))
        for(const t of pl.tracks||[])excludedIds.add(tasteTrackId(t));
    for(const pl of playlists||[])if(!playlistExcludedFromLikes(pl.id))
        for(const track of pl.tracks||[])append(track);
    for(const track of tastePositiveTracks())
        if(!excludedIds.has(tasteTrackId(track)))append(track);
    return seeds;
}
// Persist a bounded play history so reopening a radio station does not keep
// choosing the same first search result. Old entries eventually age out.
const RADIO_RECENT_PREFIX='dag_radio_recent_v2:';
function radioHistoryKey(kind){return RADIO_RECENT_PREFIX+tasteOwnerKey()+':'+kind;}
function radioTrackIdentity(track){return tasteTrackId(track)||canonicalTrackUrl(track);}
function radioRecentTracks(kind){
    try{
        const stored=JSON.parse(localStorage.getItem(radioHistoryKey(kind))||'[]');
        return Array.isArray(stored)?stored.filter(x=>typeof x==='string').slice(0,180):[];
    }catch(e){return [];}
}
const WAVE_RECENT_ARTISTS_PREFIX='dag_wave_recent_artists_v1:';
function waveRecentArtists(){
    try {
        const artists=JSON.parse(localStorage.getItem(WAVE_RECENT_ARTISTS_PREFIX+tasteOwnerKey())||'[]');
        return Array.isArray(artists)?artists.filter(a=>typeof a==='string').slice(0,24):[];
    } catch(error){return [];}
}
function radioRememberPlayed(kind,track){
    const key=radioTrackIdentity(track);
    if(!key)return;
    try{localStorage.setItem(radioHistoryKey(kind),JSON.stringify(
        [key,...radioRecentTracks(kind).filter(item=>item!==key)].slice(0,180)));
    }catch(e){}
    if(kind==='wave'){
        const artist=normalizeTrackIdentity(track?.artist);
        if(artist){
            try{localStorage.setItem(WAVE_RECENT_ARTISTS_PREFIX+tasteOwnerKey(),
                JSON.stringify([artist,...waveRecentArtists().filter(item=>item!==artist)].slice(0,24)));
            }catch(e){}
        }
    }
}
// Wave station is a local preference. It does not alter saved playlists.
const WAVE_GENRE_STORAGE_KEY='dag_wave_genre_v1';
const WAVE_LOCAL_STATIONS={
    avar:['Аварские','аварск','аварские песни','на аварском'],
    dargin:['Даргинские','даргинск','даргинские песни','на даргинском'],
    kumyk:['Кумыкские','кумыкск','кумыкские песни','на кумыкском'],
    lezgin:['Лезгинские','лезгинск','лезгинские песни','на лезгинском'],
    chechen:['Чеченские','чеченск','чеченские песни','на чеченском'],
    lak:['Лакские','лакск','лакские песни','на лакском']
};
const waveYear=new Date().getUTCFullYear();
const WAVE_ERAS={
    fresh:['Новинки',waveYear,'новинки '+waveYear,'хиты '+waveYear,'новые песни '+waveYear],
    era2020:['2020-е',2020,'хиты 2024','хиты 2025','хиты 2020','хиты 2022'],
    era2010:['2010-е',2010,'хиты 2015','хиты 2010','хиты 2018','хиты 2019'],
    era2000:['2000-е',2000,'хиты 2000-х','дискотека 2000','хиты 2000х'],
    era1990:['90-е',1990,'хиты 90-х','дискотека 90-х','хиты 90х'],
    era1980:['80-е',1980,'хиты 80-х','дискотека 80-х','хиты 80х']
};
const WAVE_GENRES=['all','caucasus','russian','foreign','nasheeds',
    ...Object.keys(WAVE_LOCAL_STATIONS),...Object.keys(WAVE_ERAS)];
function getWaveGenre(){
    try {
        const saved=localStorage.getItem(WAVE_GENRE_STORAGE_KEY);
        return WAVE_GENRES.includes(saved)?saved:'all';
    }catch(_){return 'all';}
}
function setWaveGenre(genre){
    if(!WAVE_GENRES.includes(genre)||genre===getWaveGenre())return false;
    try{localStorage.setItem(WAVE_GENRE_STORAGE_KEY,genre);}catch(_){return false;}
    waveWarmState=null;
    waveSearchOwner='';waveSearchCursor=0;
    if(typeof window!=='undefined')
        window.dispatchEvent?.(new CustomEvent('dag-wave-genre-changed',{detail:{genre}}));
    return true;
}
if(typeof window!=='undefined'){
    window.getWaveGenre=getWaveGenre;
    window.setWaveGenre=setWaveGenre;
    window.waveStationGroups={
        regions:Object.entries(WAVE_LOCAL_STATIONS).map(([key,[label]])=>[key,label]),
        years:Object.entries(WAVE_ERAS).map(([key,[label]])=>[key,label])
    };
}
const WAVE_CURSOR_PREFIX='dag_wave_cursor_v4_four_priority:';
let waveSearchCursor=0,waveSearchOwner='';
function nextWaveSearchCursor(){
    const selected=getWaveGenre();
    const owner=tasteOwnerKey()+(selected==='all'?'':':'+selected);
    if(owner!==waveSearchOwner){
        waveSearchOwner=owner;
        let saved=0;
        try{saved=Number(localStorage.getItem(WAVE_CURSOR_PREFIX+owner));}catch(e){}
        waveSearchCursor=Number.isSafeInteger(saved)&&saved>=0?saved:0;
    }
    const index=waveSearchCursor++;
    try{localStorage.setItem(WAVE_CURSOR_PREFIX+owner,String(waveSearchCursor));}catch(e){}
    return index;
}
async function radioSearchPage(query,page,net,mode='full',requestOptions={}){
    const options={query,page,mode,network:net.weak?'weak':'normal',
        save_data:net.saveData?1:0};
    let response=null;
    try{response=await api('search_global',options,requestOptions);}catch(e){
        if(page===1)throw e;
    }
    // Some providers have only one page. Always try their main page before
    // declaring an idle Wave/Charts station out of music.
    if(page>1&&(!response?.success||!Array.isArray(response.data)||!response.data.length))
        response=await api('search_global',{...options,page:1},requestOptions);
    // A provider can fail even while the official verified MP3 catalogue is
    // working. Use it as a bounded fallback when full discovery is empty.
    // Fast mode must remain fast and never queue an extra blocking request.
    if(mode==='full'&&(!response?.success||!Array.isArray(response.data)||!response.data.length)){
        const verified=await api('search_playable_catalog',{query},requestOptions);
        if(verified?.success&&Array.isArray(verified.data)&&verified.data.length)
            return verified;
    }
    return response;
}
// Wave thematic directions come from included playlist names, declared genres,
// and a few explicitly recognized styles. They are search hints, not invented
// song metadata. Dates are taken only from a provider's release_date field.
const WAVE_THEME_RULES=[
    {id:'avar',match:/аварск|аварцы|аварские|avarian|avar songs|avar music/i,
        queries:['аварские песни','аварская музыка','аварские новинки']},
    {id:'russian-pop',match:/русск|российск|russian pop|русская поп|поп музыка|поп-хиты/i,
        queries:['русская поп музыка','русские хиты','русские песни новинки']},
    {id:'nasheeds',match:/нашид|анашид|nasheed|anashid|islamic vocal|naat/i,
        queries:['нашиды новинки','nasheed new releases','нашиды без музыки']},
    {id:'dagestan',match:/дагестан|dagestan/i,
        queries:['дагестанские песни','дагестанская музыка','дагестанские новинки']},
    {id:'caucasus',match:/кавказ|caucasus/i,
        queries:['кавказские песни','кавказская музыка','кавказские новинки']},
    {id:'lezgin',match:/лезгин|lezgin/i,
        queries:['лезгинские песни','лезгинская музыка','лезгинские новинки']},
    {id:'dargin',match:/даргин|dargin/i,
        queries:['даргинские песни','даргинская музыка','даргинские новинки']},
    {id:'lak',match:/лакск|lak songs/i,
        queries:['лакские песни','лакская музыка','лакские новинки']},
    {id:'kumyk',match:/кумык|kumyk/i,
        queries:['кумыкские песни','кумыкская музыка','кумыкские новинки']},
    {id:'chechen',match:/чечен|chechen/i,
        queries:['чеченские песни','чеченская музыка','чеченские новинки']},
    {id:'rap',match:/рэп|хип ?хоп|hip.?hop|rap music/i,
        queries:['русский рэп','рэп новинки','хип хоп музыка']},
    {id:'rock',match:/рок муз|русский рок|rock music/i,
        queries:['русский рок','рок музыка новинки','рок песни']},
    {id:'dance',match:/танцевал|dance music|дискотек|dance pop/i,
        queries:['танцевальная музыка','танцевальные хиты','танцевальные новинки']},
    {id:'chanson',match:/шансон|chanson/i,
        queries:['русский шансон','шансон новинки','песни шансон']}
];
function waveThemeDirections(library=waveLibrarySeeds()){
    const enabled=(playlists||[]).filter(pl=>!playlistExcludedFromLikes(pl.id));
    const chosen=new Map();
    const include=(hint)=>{
        if(!hint)return;
        for(const rule of WAVE_THEME_RULES){
            if(rule.match.test(String(hint)))chosen.set(rule.id,rule);
        }
    };
    for(const pl of enabled){
        // The playlist label is a strong indication of what the listener meant.
        include(pl.name);
        for(const track of pl.tracks||[])include(track?.genre);
    }
    for(const track of library){
        include(track?.genre);
        // A known artist can suggest a broader style, but a result must not
        // be restricted to this one artist during discovery.
        if(/руки\s+вверх|ruki\s+vver(?:h|kh)/i.test(String(track.artist||'')))
            chosen.set('russian-pop',WAVE_THEME_RULES.find(rule=>rule.id==='russian-pop'));
    }
    return [...chosen.values()].filter(Boolean);
}
function waveSearchDirections(library=waveLibrarySeeds()){
    const station=getWaveGenre();
    const local=WAVE_LOCAL_STATIONS[station],era=WAVE_ERAS[station];
    if(local||era){
        const terms=(local||era).slice(2);
        if(local)terms.push(local[0].toLowerCase()+' хиты',local[0].toLowerCase()+' новинки');
        return terms.map(query=>({query,fallback:query,kind:'theme',theme:station,page:1}));
    }
    // Моя волна: Russian, Caucasus, international hits and vocal nasheeds.
    // The year in a search query is a discovery hint, NOT a verified
    // release date. Never fabricate a date for an undated provider track.
    const year=new Date().getUTCFullYear();
    const russian=[
        ['русские песни новинки','Мари Краймбрери'],
        ['российские поп хиты','JONY'],
        ['новые русские песни','Zivert'],
        ['русский рэп новинки','Miyagi'],
        ['русская музыка новинки','Баста'],
        ['русские хиты','Егор Крид'],
        ['русские песни','Хабиб'],
        ['русская поп музыка','МОТ'],
        ['русские новые песни','Нюша'],
        ['русский поп','Джиган'],
        ['русские танцевальные песни','Сергей Лазарев'],
        ['русский рэп','MACAN'],
        // December 2026 chart performers are discovery hints, not assertions
        // that every track by them was released in 2026.
        ['русские хиты чарта','ICEGERGERT'],
        ['русские хиты новые','NAVAI'],
        ['российский топ','MATRANG'],
        ['новинки российского чарта','BEARWOLF']
    ];
    const caucasus=[
        ['кавказские новинки','Ислам Итляшев','caucasus'],
        ['кавказские песни','Султан Лагучев','caucasus'],
        ['дагестанские новинки','Эльбрус Джанмирзоев','dagestan'],
        ['кавказские хиты','Зульфия Чотчаева','caucasus'],
        ['лезгинские новинки','Мика Рамазанова','lezgin'],
        ['аварские новинки','Зара Гамзатова','avar'],
        ['чеченские новинки','Ислам Мальсуйгенов','chechen'],
        ['дагестанская музыка','Эльдар Далгатов','dagestan'],
        ['даргинские новинки','Фатима Рабаданова','dargin'],
        ['кумыкские новинки','Ислам Айдаров','kumyk'],
        ['кавказские песни на русском','Мурат Тхагалегов','caucasus'],
        ['осетинские новинки','Мадина Кайтмазова','ossetian'],
        ['кавказские хиты','Марат Альборов','caucasus'],
        ['кавказские новинки','Альберт Назранов','caucasus']
    ];
    // The same artist pool powers both Caucasus collections and Wave.
    // Unit tests can exercise this discovery function without the UI bundle.
    const priorityCaucasus=typeof INSTANT_MIX_ARTISTS!=='undefined'
        ?INSTANT_MIX_ARTISTS.caucasus:caucasus.map(entry=>entry[1]);
    const caucasusSeeds=[...new Set([...priorityCaucasus,...caucasus.map(entry=>entry[1])])];
    const foreign=[
        ['зарубежные хиты','The Weeknd'],['мировые новинки','Dua Lipa'],
        ['популярные песни мира','Sabrina Carpenter'],['новая зарубежная музыка','Billie Eilish'],
        ['global top hits','Bruno Mars'],['latest international songs','Taylor Swift'],
        ['new global pop','Ariana Grande'],['international chart hits','Lady Gaga'],
        ['foreign pop releases','Ed Sheeran'],['world top songs','SZA'],
        ['international hits','Benson Boone'],['new english songs','Olivia Rodrigo'],
        ['international top hits','BTS'],['world dance hits','HUGEL']
    ];
    // Only catalogues with a playable audio URL can supply a nasheed.
    // These are search directions, not a claim that an external recording
    // is available to download or that its date is known.
    const nasheeds=[
        ['новые нашиды','нашиды'],
        ['nasheed new releases','Ali Gashi'],
        ['исламские нашиды','нашид'],
        ['arabic nasheed vocals','nasheed'],
        ['нашиды 2026','Abdulaziz Alrashed'],
        ['анашиды новинки','анашид'],
        ['nasheed vocal only','Maher Zain'],
        ['нашиды на русском','нашиды'],
        ['english nasheed 2026','Ahmed Bukhatir'],
        ['arabic anasheed','Muhammad Al Muqit'],
        ['new islamic nasheed','Sami Yusuf'],
        ['нашиды новые','нашид']
    ];
    const directions=[];
    for(let i=0;i<Math.max(russian.length,caucasusSeeds.length,foreign.length,nasheeds.length);i++){
        const rus=russian[i%russian.length],cau=caucasus[i%caucasus.length];
        const caucasusArtist=caucasusSeeds[i%caucasusSeeds.length];
        const outside=foreign[i%foreign.length],vocal=nasheeds[i%nasheeds.length];
        // Fast exact-artist search is a fallback because many providers
        // do not index "2026" in title/artist and report no release_date.
        directions.push({query:rus[0]+' '+year,fallback:rus[1],
            kind:'theme',theme:'russian-pop',page:1});
        directions.push({query:cau[0]+' '+year,fallback:caucasusArtist,
            kind:'theme',theme:cau[2],page:1});
        directions.push({query:outside[0]+' '+year,fallback:outside[1],
            kind:'theme',theme:'foreign',page:1});
        directions.push({query:vocal[0]+' '+year,fallback:vocal[1],
            kind:'theme',theme:'nasheeds',page:1});
    }
    // Personal preferences can influence ranking and help later discovery,
    // but cannot replace the three-genre current-year opening rotation.
    for(const theme of waveThemeDirections(library)){
        if(!['russian-pop','dagestan','caucasus','avar','lezgin','dargin',
            'kumyk','chechen','nasheeds'].includes(theme.id))continue;
        directions.push({query:theme.queries[0]+' '+year,
            fallback:theme.queries[1],kind:'theme',theme:theme.id,page:1});
    }
    const selected=getWaveGenre();
    if(selected==='all')return directions;
    // Constrain every search direction, including personalized hints, to
    // the explicitly selected station rather than mixing other categories.
    const allowed=selected==='caucasus'
        ?new Set(['caucasus','dagestan','avar','lezgin','dargin','kumyk','chechen'])
        :new Set([selected==='russian'?'russian-pop':
            selected==='nasheeds'?'nasheeds':'foreign']);
    const subset=directions.filter(item=>allowed.has(item.theme));
    return selected==='foreign'||selected==='nasheeds'?subset.slice(0,16)
        :selected==='russian'?subset.slice(0,20):subset;
}
// Normalizes artist collaborations so that an identical singer or group
// cannot be followed by another track credited to that same participant.
function waveArtistCredits(artist){
    const cleaned=String(artist||'')
        .replace(/\((feat[.]?|ft[.]?)([^)]*)\)/gi,' $1 $2 ')
        .replace(/\([^)]*\)/g,' ')
        .replace(/\s+(?:feat[.]?|ft[.]?|при участии|[xх×])\s+/gi,'|')
        .replaceAll('/','|').replaceAll('&','|');
    return [...new Set(cleaned.split(/[|,+;×]/)
        .map(value=>normalizeTrackIdentity(value).replace(/^группа\s+/,''))
        .filter(Boolean))];
}
function waveSameArtist(a,b){
    const first=new Set(waveArtistCredits(a));
    return first.size>0&&waveArtistCredits(b).some(credit=>first.has(credit));
}
// A provider's loose query match does not establish that a recording is a
// nasheed. Use explicit title/genre keywords or a known nasheed performer.
const WAVE_NASHEED_ARTISTS=[
    'Ali Gashi','Abdulaziz Alrashed','Maher Zain','Ahmed Bukhatir',
    'Muhammad Al Muqit','Sami Yusuf','Humood AlKhudher'
];
function waveIsNasheedTrack(track){
    const text=normalizeTrackIdentity([track?.title,track?.genre,track?.artist]
        .filter(Boolean).join(' '));
    if(/нашид|анашид|nasheed|anashid|\bnaat\b|islamic vocal/.test(text))
        return true;
    const singer=normalizeTrackIdentity(track?.artist);
    return WAVE_NASHEED_ARTISTS.some(name=>{
        const known=normalizeTrackIdentity(name);
        return singer===known||singer.startsWith(known+' ')||
            singer.includes(' '+known+' ');
    });
}
// Genres from provider metadata and known performers are checked when a user
// explicitly locks Wave to one category. Search queries alone are not proof.
function waveGenreMatchesTrack(track,selected,direction){
    const local=WAVE_LOCAL_STATIONS[selected],era=WAVE_ERAS[selected];
    if(local||era){
        const text=[track?.title,track?.artist,track?.genre].filter(Boolean).join(' ').toLowerCase();
        if(local)return text.includes(local[1]);
        // A release date wins over a title or a compilation tag. Never
        // write a guessed year into the track's metadata.
        const released=quickMixReleaseTimestamp(track);
        const first=era[1],last=selected==='fresh'?first:Math.min(waveYear,first+9);
        if(released){
            const year=new Date(released).getUTCFullYear();
            return year>=first&&year<=last;
        }
        const years=text.match(/(?:19|20)[0-9]{2}/g)||[];
        if(years.some(y=>Number(y)>=first&&Number(y)<=last))return true;
        return first<2000 && new RegExp('(?:^|[^0-9])'+String(first).slice(-2)+'[- ]?[хxеe]').test(text);
    }
    if(selected==='nasheeds'||direction?.theme==='nasheeds')
        return waveIsNasheedTrack(track);
    if(selected==='all')return true;
    const artist=normalizeTrackIdentity(track?.artist);
    if(!artist)return false;
    const expected=normalizeTrackIdentity(direction?.fallback);
    if(expected&&(artist===expected||artist.includes(expected+' ')||
        artist.startsWith(expected+' feat')))return true;
    const catalog=typeof INSTANT_MIX_ARTISTS!=='undefined'
        ?INSTANT_MIX_ARTISTS[selected]||[]:[];
    if(catalog.some(name=>{
        const normalized=normalizeTrackIdentity(name);
        return artist===normalized||artist.startsWith(normalized+' ')||
            artist.includes(' '+normalized+' ');
    }))return true;
    const genre=normalizeTrackIdentity(track?.genre);
    if(!genre)return false;
    if(selected==='caucasus')return /кавказ|дагест|авар|лезгин|даргин|кумык|чечен|ингуш|осет|кабардин|балкар|карача|адыг|caucas|dagestan/.test(genre);
    if(selected==='russian')return /русск|российск|russian/.test(genre)&&
        !/кавказ|дагест|caucas/.test(genre);
    if(selected==='foreign')return /зарубеж|international|foreign|english|world pop/.test(genre);
    return false;
}
function waveReleasePriority(track,now=Date.now()){
    const released=quickMixReleaseTimestamp(track);
    if(!released)return {bucket:1,bonus:0,verified:false};
    const age=Math.max(0,(now-released)/86400000);
    // A track from the previous year is not a current-year premiere even
    // when fewer than 540 days old. Prefer undated over verified older music.
    if(new Date(released).getUTCFullYear()!==new Date(now).getUTCFullYear())
        return {bucket:0,bonus:-Math.min(30,Math.round(age/60)),verified:true};
    return {bucket:2,bonus:Math.round(34*(1-age/900)),verified:true};
}
// The Wave starts from the first *usable* search result. Promise.all would
// unnecessarily wait for a slow or blocked source after another already
// supplied a playable-URL candidate. This does not verify the audio stream.
function waveFirstNonempty(pending){
    return new Promise(resolve=>{
        if(!pending.length){resolve([]);return;}
        let left=pending.length,done=false;
        for(const promise of pending){
            Promise.resolve(promise).then(items=>{
                if(done)return;
                if(Array.isArray(items)&&items.length){
                    done=true;resolve(items);
                }else if(--left===0){done=true;resolve([]);}
            },()=>{if(!done&&--left===0){done=true;resolve([]);}});
        }
    });
}
async function findWaveNextTrack(){
    if(navigator.onLine===false)return null;
    const library=waveLibrarySeeds();
    // A new listener can hear the editorial Wave before creating a playlist.
    const excluded=new Set((playlists||[]).filter(pl=>playlistExcludedFromLikes(pl.id))
        .flatMap(pl=>pl.tracks||[]).map(t=>tasteTrackId(t)));
    const known=[...(playlists||[]).flatMap(pl=>pl.tracks||[]),
        ...playbackPlaylist,...playbackQueue];
    const titles=new Set(known.map(t=>tasteTrackId(t)));
    const urls=new Set(known.map(t=>String(t.url||'')));
    const history=new Set(radioRecentTracks('wave'));
    const recentArtists=new Set(waveRecentArtists().slice(0,10));
    const prior=normalizeTrackIdentity(playbackPlaylist[currentIndex]?.artist);
    const previousCredit=playbackPlaylist[currentIndex]?.artist||'';
    const seedArtists=[...new Set(library.map(t=>normalizeTrackIdentity(t.artist)).filter(Boolean))];
    const seedGenres=[...new Set(library.map(t=>normalizeTrackIdentity(t.genre)).filter(Boolean))];
    const topics=waveThemeDirections(library);
    const seen=t=>!t?.url||!t?.title||!t?.artist||excluded.has(tasteTrackId(t))||
        urls.has(String(t.url))||titles.has(tasteTrackId(t));
    const net=getNetworkProfile(),selectedGenre=getWaveGenre(),
        directions=waveSearchDirections(library);
    if(!directions.length)return null;
    // Query two nearby directions concurrently and use the FIRST usable response.
    // Do not wait for an unavailable provider or the slower second genre.
    const cursor=nextWaveSearchCursor(),count=Math.min(2,directions.length);
    const queries=Array.from({length:count},(_,i)=>({
        ...directions[(cursor+i)%directions.length],
        page:Math.min(12,(directions[(cursor+i)%directions.length].page||1)+
            Math.floor((cursor+i)/directions.length))
    }));
    // Evaluate usability before racing replies. A fast provider returning the
    // current performer, a saved duplicate or the wrong genre is not a win.
    async function queryTracks(direction,mode='fast',broad=false){
        try{
            const fastQuery=direction.fallback||direction.query;
            const response=await radioSearchPage(broad?direction.query:fastQuery,1,net,mode,{waveDiscovery:true});
            const items=response?.success&&Array.isArray(response.data)?response.data:[];
            return rankedCandidates(items.filter(t=>
                waveGenreMatchesTrack(t,selectedGenre,direction) &&
                !/для загрузки воспользуйтесь|для скачивания перейдите/i.test(t.title||''))
                .map(t=>({...t,_waveQueryKind:direction.kind,_waveQueryTheme:direction.theme})));
        }catch(error){
            recordPlayerEvent('wave-discovery-error');
            return [];
        }
    }
    function rankedCandidates(pool){
        const unique=quickMixUnique(pool).filter(t=>!seen(t)&&
            !waveSameArtist(t.artist,previousCredit));
        return unique.map(track=>{
            const artist=normalizeTrackIdentity(track.artist),genre=normalizeTrackIdentity(track.genre);
            const taste=tasteCandidateScore(track,seedArtists);
            if(taste<=-1000)return null;
            const genreMatch=genre&&seedGenres.includes(genre)?14:0;
            const topicMatch=track._waveQueryKind==='theme'?16:0;
            const explicitTheme=topics.some(theme=>theme.match.test(String(track.genre||'')))?18:0;
            const release=waveReleasePriority(track);
            const recentRepeat=history.has(radioTrackIdentity(track))?50:0;
            const artistRepeat=recentArtists.has(artist)?32:0;
            const sameArtist=artist===prior?55:0;
            // Previously liked artists should not overwhelm genre discovery.
            const artistBias=seedArtists.includes(artist)?-18:8;
            const popularity=Math.min(34,
                Math.log10(Math.max(0,Number(track.play_count)||0)+1)*7+
                Math.log10(Math.max(0,Number(track.favorite_count)||0)+1)*4);
            const score=topicMatch+explicitTheme+genreMatch+artistBias+
                Math.min(22,Math.max(-22,taste))+release.bonus+popularity+
                (typeof sourceHealthScore==='function'?sourceHealthScore(track.source):0)-
                recentRepeat-artistRepeat-sameArtist;
            return {track,artist,score,release};
        }).filter(Boolean).sort((a,b)=>b.score-a.score);
    }
    // Only search the next pair after BOTH original directions are unusable.
    // Avoid repeatedly searching identical directions and waiting through
    // a long sequence of provider timeouts. The continuous radio retries
    // another cycle automatically when none of these requests can help.
    let ranked=await waveFirstNonempty(queries.map(direction=>queryTracks(direction)));
    if(!ranked.length&&directions.length>2){
        const alternatives=Array.from({length:Math.min(2,directions.length-2)},(_,i)=>
            directions[(cursor+2+i)%directions.length]);
        ranked=await waveFirstNonempty(alternatives.map(direction=>queryTracks(direction)));
    }
    if(!ranked.length){
        ranked=await waveFirstNonempty(queries.map((direction,i)=>queryTracks(direction,'full',i===1)));
    }
    if(!ranked.length)return null;
    // Strong diversity first, then genuinely dated recent releases, then
    // undated discoveries, then known older tracks as a last resort.
    const unplayed=ranked.filter(item=>!history.has(radioTrackIdentity(item.track)));
    let eligible=unplayed.length?unplayed:ranked;
    const otherArtists=eligible.filter(item=>item.artist!==prior);
    if(otherArtists.length)eligible=otherArtists;
    const newArtists=eligible.filter(item=>!recentArtists.has(item.artist));
    if(newArtists.length)eligible=newArtists;
    // Discovery should introduce NEW performers before replaying favourite
    // playlist seed artists, while keeping the curated 2026 genre priority.
    const undiscoveredArtists=eligible.filter(item=>!seedArtists.includes(item.artist));
    if(undiscoveredArtists.length)eligible=undiscoveredArtists;
    const topical=eligible.filter(item=>item.track._waveQueryKind==='theme');
    if(topical.length&&topics.length)eligible=topical;
    const releaseYear=new Date().getUTCFullYear();
    const latestYear=eligible.filter(item=>quickMixReleaseTimestamp(item.track)&&
        new Date(quickMixReleaseTimestamp(item.track)).getUTCFullYear()===releaseYear);
    if(latestYear.length)eligible=latestYear;
    const latest=eligible.filter(item=>item.release.bucket===2);
    if(latest.length)eligible=latest;
    else {
        const undated=eligible.filter(item=>item.release.bucket===1);
        if(undated.length)eligible=undated;
    }
    eligible.sort((a,b)=>b.score-a.score);
    const best=eligible[0].score;
    const shortlist=eligible.filter(item=>item.score>=best-18).slice(0,12);
    // Highest scored verified/available hit first; search cursor and recent
    // playback history provide variation without random old-song promotion.
    const picked=shortlist[0]?.track;
    if(!picked)return null;
    const {_waveQueryKind,_waveQueryTheme,...song}=picked;
    // Some search providers include the artist twice and wrap the
    // separator in HTML layout whitespace. Keep the actual song title.
    song.artist=String(song.artist||'').replace(/\s+/g,' ').trim();
    song.title=String(song.title||'').replace(/\s+/g,' ').trim();
    const prefix=song.artist+' — ';
    if(song.artist&&song.title.startsWith(prefix)&&song.title.length>prefix.length)
        song.title=song.title.slice(prefix.length);
    return {...song,_smartRadio:true,_waveRadio:true,_waveGenre:selectedGenre};
}

// Prepare the first recommendation while the player is idle. This is only a
// background discovery/cache hint: audio never starts without a user action.
let waveWarmState=null,waveWarmTimer=null;
function waveWarmCandidateAllowed(track){
    if(!track?._waveRadio||!track.url)return false;
    if((track._waveGenre||'all')!==getWaveGenre())return false;
    if(typeof playbackTab!=='undefined'&&playbackTab==='mix:wave'&&
        waveSameArtist(track.artist,playbackPlaylist[currentIndex]?.artist))return false;
    if(radioRecentTracks('wave').includes(radioTrackIdentity(track)))return false;
    return !(playlists||[]).some(pl=>(pl.tracks||[]).some(saved=>
        canonicalTrackUrl(saved)===canonicalTrackUrl(track)||
        radioTrackIdentity(saved)===radioTrackIdentity(track)));
}
function warmWaveFirstTrack(){
    if(navigator.onLine===false||playbackWanted||(IS_NATIVE_APP&&getNetworkProfile().weak))
        return Promise.resolve(null);
    const owner=tasteOwnerKey()+'|'+getWaveGenre();
    if(waveWarmState?.owner===owner){
        if(waveWarmState.candidate&&Date.now()-waveWarmState.at<4*60*1000&&
            waveWarmCandidateAllowed(waveWarmState.candidate))
            return Promise.resolve(waveWarmState.candidate);
        if(waveWarmState.promise)return waveWarmState.promise;
    }
    const state={owner,at:Date.now(),candidate:null,promise:null};
    waveWarmState=state;
    state.promise=findWaveNextTrack().then(candidate=>{
        if(waveWarmState!==state||owner!==tasteOwnerKey()+'|'+getWaveGenre())return null;
        state.candidate=waveWarmCandidateAllowed(candidate)?candidate:null;
        if(state.candidate&&!playbackWanted&&navigator.onLine!==false&&
            !getNetworkProfile().weak&&!trafficSaverEnabled())
            cacheTrackSilently(state.candidate,{reason:'next'});
        return state.candidate;
    }).catch(()=>null).finally(()=>{state.promise=null;});
    return state.promise;
}
function scheduleWaveWarmup(){
    clearTimeout(waveWarmTimer);
    waveWarmTimer=setTimeout(()=>{
        if(!document.hidden)warmWaveFirstTrack().catch(()=>{});
    },800);
}
window.addEventListener('dag-library-changed',()=>{
    waveWarmState=null;
    scheduleWaveWarmup();
});

// Explicit library favourites are different from listening-derived Wave.
const LIKES_EXCLUSIONS_PREFIX='dag_likes_exclusions_v1:';
function playlistLikesExclusions(){
    try {
        const x=JSON.parse(localStorage.getItem(LIKES_EXCLUSIONS_PREFIX+tasteOwnerKey())||'{}');
        return x&&typeof x==='object'?x:{};
    }catch(e){return {};}
}
function playlistExcludedFromLikes(id) {
    return playlistLikesExclusions()[String(id)]===true;
}
function setPlaylistExcludedFromLikes(id,excluded) {
    const data=playlistLikesExclusions();
    if(excluded)data[String(id)]=true;
    else delete data[String(id)];
    try{localStorage.setItem(LIKES_EXCLUSIONS_PREFIX+tasteOwnerKey(),JSON.stringify(data));}catch(e){}
    window.DAG_PROFILE_SYNC?.change('likes_exclusions',data);
    window.dispatchEvent(new CustomEvent('dag-library-changed'));
}
// "Мне нравится" is the explicit, reversible heart collection.
// Songs in regular playlists remain there but do not become liked implicitly.
function favoritePlaylist(){
    return playlists.find(pl => pl.type === 'favorites') || null;
}
function favoriteTrackMatches(left,right){
    if(!left?.url || !right?.url)return false;
    if(canonicalTrackUrl(left) === canonicalTrackUrl(right))return true;
    const a=tasteTrackId(left),b=tasteTrackId(right);
    return !!a && a===b && !!normalizeTrackIdentity(left.artist) && !!normalizeTrackIdentity(right.artist);
}
function isFavoriteTrack(track){
    const favorite=favoritePlaylist();
    return !!favorite && !!track?.url &&
        (favorite.tracks||[]).some(saved => favoriteTrackMatches(saved,track));
}
function likedPlaylistTracks(){
    const favorite=favoritePlaylist(),found=[],seen=new Set();
    if(!favorite)return found;
    for(const track of favorite.tracks||[]){
        if(!track?.url)continue;
        const id=tasteTrackId(track)||canonicalTrackUrl(track);
        if(!id||seen.has(id))continue;
        seen.add(id);found.push(track);
    }
    return found;
}
function tastePreferredArtists(seeds=[]) {
    const state=tasteLoad(),names=new Map();
    for(const [name,data] of Object.entries(state.artists||{}))
        if(data?.label)names.set(name,data.label);
    for(const track of seeds)if(track?.artist&&!track?._smartRadio)
        names.set(normalizeTrackIdentity(track.artist),String(track.artist));
    for(const record of Object.values(state.tracks||{}))if(record?.track?.artist)
        names.set(normalizeTrackIdentity(record.track.artist),String(record.track.artist));
    const sorted=Object.entries(state.artists||{}).sort((a,b)=>b[1].score-a[1].score);
    const ranked=sorted.filter(([name,data])=>data.score>0&&names.has(name)).map(([name])=>names.get(name));
    const current=smartRadioQueryArtists(seeds);
    return [...new Set([...ranked,...current])].filter(Boolean).slice(0,24);
}
function tastePreferredGenres() {
    const state=tasteLoad();
    return Object.entries(state.genres||{}).filter(([,record])=>record.score>=2)
        .sort((a,b)=>b[1].score-a[1].score).slice(0,4).map(([genre])=>genre);
}
function tasteCandidateScore(track,seedArtists=[]) {
    const state=tasteLoad();
    const artist=normalizeTrackIdentity(track?.artist),id=tasteTrackId(track);
    const record=Number(state.tracks?.[id]?.score||0);
    if(record<=-5)return -1000;
    const positiveArtist=Number(state.artists?.[artist]?.score||0);
    const genre=normalizeTrackIdentity(track?.genre);
    const positiveGenre=genre?Number(state.genres?.[genre]?.score||0):0;
    const belongs=seedArtists.some(v=>normalizeTrackIdentity(v)===artist);
    return record*2+positiveArtist*3+positiveGenre*2+(belongs?8:0);
}
function tasteReset() {
    showConfirm('Очистить локальную историю предпочтений на этом устройстве?',()=>{
        localStorage.removeItem(TASTE_STORAGE_PREFIX+tasteOwnerKey());
        window.DAG_PROFILE_SYNC?.change('taste',{tracks:{},artists:{},regions:{},genres:{}});
        const hint=document.getElementById('personal-radio-hint');
        if(hint)hint.textContent='Предпочтения сброшены';
    });
}
function dislikeCurrentTrack() {
    const track=playbackPlaylist[currentIndex];
    if(!track)return;
    tasteRecord('dislike',track);
    const hint=document.getElementById('personal-radio-hint');
    if(hint)hint.textContent='Эту песню реже будем предлагать';
    if(playbackWanted)playNext();
}
function recordManualPlaybackTransition() {
    const previous=playbackPlaylist[currentIndex];
    if(!previous||!playbackWanted||mainAudio.ended)return;
    const secs=Number(mainAudio.currentTime)||0,duration=Number(mainAudio.duration)||0;
    if(secs>=5&&(duration<=0||secs<duration*.5))tasteRecord('skip',previous);
}

// SMART RADIO MATCHER START
function smartRadioNormalize(value) {
    return String(value || '').toLowerCase()
        .replace(/\([^)]*(?:remix|live|cover|instrumental)[^)]*\)/gi, ' ')
        .replace(/[^a-zа-яё0-9]+/gi, ' ').replace(/\s+/g, ' ').trim();
}
function smartRadioArtistTokens(artist) {
    return smartRadioNormalize(artist)
        .split(/\s+/).filter(token => token.length >= 3 &&
            !['feat','featuring','with','the','and','remix','official','music'].includes(token));
}
function smartRadioIdentity(track) {
    return smartRadioNormalize(track?.artist) + '|' + smartRadioNormalize(track?.title);
}
function smartRadioQueryArtists(tracks) {
    const names = [];
    const seen = new Set();
    for (const track of tracks) {
        if (track?._smartRadio || !track?.artist) continue;
        const artist = String(track.artist).split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0]
            .split(/\s*(?:&|,|\/|\s+x\s+)\s*/i)[0].trim();
        const normalized = smartRadioNormalize(artist);
        if (!normalized || seen.has(normalized) || normalized.length < 3) continue;
        seen.add(normalized);
        names.push(artist);
    }
    return names;
}
function smartRadioPickCandidate(candidates, seeds, knownTracks, randomValue = Math.random()) {
    const seedArtists = seeds.filter(t => !t?._smartRadio)
        .flatMap(t => smartRadioArtistTokens(t.artist));
    const seedTokens = new Set(seedArtists);
    if (!seedTokens.size) return null;
    const knownUrls = new Set(knownTracks.map(t => String(t.url || '').trim()));
    const knownNames = new Set(knownTracks.map(smartRadioIdentity));
    const ranked = [];
    for (const track of candidates || []) {
        if (!track?.url || !track?.title || !track?.artist || !/^https?:\/\//i.test(track.url)) continue;
        if (knownUrls.has(String(track.url).trim()) || knownNames.has(smartRadioIdentity(track))) continue;
        const artist = smartRadioArtistTokens(track.artist);
        const shared = artist.filter(token => seedTokens.has(token));
        const taste = tasteCandidateScore(track,seeds.map(s=>s.artist));
        if(taste<=-1000)continue;
        // A recommendation must match a seed artist or a positively learned
        // artist. Do not guess genre similarity from a song title.
        if(!shared.length&&taste<=0)continue;
        const score=shared.length*4+(artist.length===shared.length?2:0)+taste;
        ranked.push({track,score});
    }
    if (!ranked.length) return null;
    ranked.sort((a,b) => b.score - a.score);
    const best = ranked[0].score;
    const shortlist = ranked.filter(entry => entry.score >= best - 4).slice(0, 25);
    const index = Math.min(shortlist.length - 1,
        Math.floor(Math.max(0, Math.min(0.999999, Number(randomValue) || 0)) * shortlist.length));
    return shortlist[index].track;
}
// SMART RADIO MATCHER END

function renderSmartRadioState() {
    const menu = document.getElementById('smart-radio-menu-btn');
    const queue = document.getElementById('smart-radio-queue-btn');
    for (const button of [menu,queue]) {
        if (!button) continue;
        button.setAttribute('aria-pressed',smartRadioEnabled?'true':'false');
        button.classList.toggle('active',smartRadioEnabled);
    }
    const text = smartRadioEnabled ? 'Умное продолжение: включено' : 'Умное продолжение: выключено';
    const menuLabel = document.getElementById('smart-radio-menu-label');
    const queueLabel = document.getElementById('smart-radio-queue-label');
    if (menuLabel) menuLabel.textContent = text;
    if (queueLabel) queueLabel.textContent = text;
}
function toggleSmartRadio() {
    smartRadioEnabled = !smartRadioEnabled;
    localStorage.setItem(SMART_RADIO_KEY,smartRadioEnabled?'on':'off');
    window.DAG_PROFILE_SYNC?.change('smart_radio',smartRadioEnabled);
    smartRadioRequestSerial++;
    smartRadioPrefetch = null;
    renderSmartRadioState();
    const label=document.getElementById('smart-radio-next-info');
    if(label) label.textContent=smartRadioEnabled?'Похожие песни появятся ближе к концу плейлиста.':'Умное продолжение выключено.';
}
async function findSmartRadioTrack() {
    if (navigator.onLine === false) return null;
    const seeds = playbackPlaylist.filter(t => !t._smartRadio);
    const artists = tastePreferredArtists(seeds);
    const genres=tastePreferredGenres();
    if (!artists.length&&!genres.length) return null;
    const seen = [...playbackPlaylist,...playbackQueue];
    const searches=[...artists,...genres.filter(g=>!artists.some(a=>normalizeTrackIdentity(a)===g))];
    const start = smartRadioSearchCursor++ % searches.length;
    const page = 1 + Math.floor(smartRadioSearchCursor / Math.max(1,searches.length)) % 3;
    const net = getNetworkProfile();
    // No more than three searches on an automatic transition.
    for (let i=0; i<Math.min(3,searches.length); i++) {
        const artist = searches[(start+i)%searches.length];
        const response = await api('search_global',{
            query:artist,page:i===0?page:1,
            network:net.weak?'weak':'normal',save_data:net.saveData?1:0
        });
        if (!response?.success || !Array.isArray(response.data)) continue;
        const picked = smartRadioPickCandidate(response.data,seeds,seen,Math.random());
        if (picked) return {...picked,_smartRadio:true};
    }
    return null;
}
let chartSearchCursor=0,chartSearchOwner='';
function nextChartSearchCursor(){
    const owner=tasteOwnerKey();
    if(owner!==chartSearchOwner){
        chartSearchOwner=owner;
        let saved=0;
        try{saved=Number(localStorage.getItem('dag_chart_cursor_v1:'+owner));}catch(e){}
        chartSearchCursor=Number.isSafeInteger(saved)&&saved>0?saved:
            Math.floor(Math.random()*43)+1;
    }
    const next=chartSearchCursor++;
    try{localStorage.setItem('dag_chart_cursor_v1:'+owner,String(chartSearchCursor));}catch(e){}
    return next;
}
async function findChartNextTrack(){
    if(navigator.onLine===false)return null;
    const config=QUICK_MIXES.charts;
    const queries=[...new Set([`новинки ${new Date().getFullYear()}`,...config.artists])];
    const net=getNetworkProfile();
    const known=[...playbackPlaylist,...playbackQueue];
    const history=new Set(radioRecentTracks('charts'));
    const prior=normalizeTrackIdentity(playbackPlaylist[currentIndex]?.artist);
    let fallback=null;
    for(let i=0;i<Math.min(4,queries.length);i++){
        const cursor=nextChartSearchCursor();
        const query=queries[cursor%queries.length];
        const page=1+Math.floor(cursor/queries.length)%12;
        try{
            const response=await radioSearchPage(query,page,net);
            if(!response?.success||!Array.isArray(response.data))continue;
            const available=quickMixRankTracks(quickMixUnique(response.data,known),config);
            const newToListener=available.filter(t=>!history.has(radioTrackIdentity(t)));
            const distinctArtist=newToListener.filter(t=>normalizeTrackIdentity(t.artist)!==prior);
            const choices=distinctArtist.length?distinctArtist:newToListener;
            const verified=choices.filter(t=>{
                const date=quickMixReleaseTimestamp(t);
                return date&&Date.now()-date<=365*86400000;
            });
            const ranked=verified.length?verified:choices;
            if(ranked.length){
                const shortlist=ranked.slice(0,Math.min(6,ranked.length));
                const picked=shortlist[Math.floor(Math.random()*shortlist.length)];
                return {...picked,_quickMix:true,_smartRadio:true,_chartRadio:true};
            }
            if(!fallback&&available.length)fallback=available[0];
        }catch(e){recordPlayerEvent('charts-discovery-error');}
    }
    // Relax only the rolling history, not the current queue's identities.
    return fallback?{...fallback,_quickMix:true,_smartRadio:true,_chartRadio:true}:null;
}
function isContinuousRadio(){return playbackTab==='mix:wave'||playbackTab==='mix:charts';}
function maybePrefetchSmartRadio() {
    // Genre collections need a SAME-GENRE next song, not generic Smart Radio.
    // Schedule the lightweight metadata search while the current song still
    // has a safe audio buffer, so Next/ended need not wait on the providers.
    const category=String(playbackTab).startsWith('mix:')
        ?String(playbackTab).slice(4):'';
    if (INSTANT_MIX_ARTISTS[category]) {
        maybePrefetchInstantMixNext(category);
        return;
    }
    if ((trafficSaverEnabled()&&!isContinuousRadio()) ||
        (!smartRadioEnabled && !isContinuousRadio()) ||
        smartRadioBusy || (isRepeat&&!isContinuousRadio()) || playbackQueue.length ||
        playbackTab==='search' || navigator.onLine===false || !playbackWanted ||
        currentIndex!==playbackPlaylist.length-1 || !playbackPlaylist[currentIndex]) return;
    if (!isContinuousRadio() && isShuffle && smartShufflePlayed.size < playbackPlaylist.length) return;
    const duration = Number(mainAudio.duration);
    const position = Number(mainAudio.currentTime);
    // Give the current decoder time to establish a safe audio reservoir
    // before issuing the next small metadata query.
    if (!Number.isFinite(position) || position < 8 || mainAudio.paused || mainAudio.readyState<3)return;
    const remaining=duration-position;
    if(!isContinuousRadio()&&(!Number.isFinite(duration)||duration<=0||
        remaining>95||remaining<0))return;
    // Only search/download when enough of the current song is buffered; on
    // mobile radio we must not trade reliable sound for recommendations.
    const net=getNetworkProfile();
    // Metadata-only next-track discovery starts while the first track is
    // still playing; full background audio downloads remain separately gated.
    // This avoids a 30-60 second buffer requirement that delayed track #2.
    if (!playbackPlaylist[currentIndex]._playingFromCache &&
        !isCurrentTrackFullyReady() &&
        bufferedSecondsAhead() < (net.veryWeak ? 28 : (net.weak ? 20 : 15))) return;
    const token=currentPlaybackToken, serial=smartRadioRequestSerial;
    if (smartRadioPrefetch?.token === token && smartRadioPrefetch.serial === serial) return;
    const state={token,serial,candidate:null,promise:null,pending:true};
    smartRadioPrefetch=state;
    const info=document.getElementById('smart-radio-next-info');
    if (info) info.textContent='Следующий из сети: подбираем…';
    state.promise=(playbackTab==='mix:wave'?findWaveNextTrack():
        playbackTab==='mix:charts'?findChartNextTrack():findSmartRadioTrack()).then(candidate=>{
        if (smartRadioPrefetch !== state || token!==currentPlaybackToken ||
            serial!==smartRadioRequestSerial ||
            (!smartRadioEnabled&&!isContinuousRadio())) return null;
        if(playbackTab==='mix:wave'&&candidate&&
            waveSameArtist(candidate.artist,playbackPlaylist[currentIndex]?.artist))
            candidate=null;
        state.candidate=candidate;
        if (candidate) {
            if(isContinuousRadio()&&currentIndex===playbackPlaylist.length-1){
                playbackPlaylist.push(candidate);
                state.queued=true;
                if(playbackTab==='mix:charts')addChartRadioTrack(candidate);
                renderPlaybackQueue();
                maybePrecacheNextTrack();
            }
            if (info) info.textContent='Следующий из сети: '+candidate.artist+' — '+candidate.title;
            if (isCurrentTrackFullyReady() ||
                (!getNetworkProfile().weak && bufferedSecondsAhead()>=25)) {
                cacheTrackSilently(candidate,{reason:'next',priority:true});
            }
        } else if (info) info.textContent='Подбор продолжится после текущего трека.';
        return candidate;
    }).catch(()=>{
        if (smartRadioPrefetch===state && info)
            info.textContent='Подбор продолжится после текущего трека.';
        return null;
    }).finally(()=>{state.pending=false;});
}
let radioRetryTimer=null,radioRetryAttempts=0;
function cancelContinuousRadioRetry(){
    clearTimeout(radioRetryTimer);
    radioRetryTimer=null;
    radioRetryAttempts=0;
}
function scheduleContinuousRadioRetry(){
    if(!isContinuousRadio()||!playbackWanted||radioRetryTimer)return;
    const token=currentPlaybackToken,serial=smartRadioRequestSerial;
    const mode=playbackTab;
    const delay=playbackTab==='mix:wave'
        ?Math.min(18000,1800+radioRetryAttempts++*2400)
        :Math.min(45000,3500+radioRetryAttempts++*4500);
    radioRetryTimer=setTimeout(()=>{
        radioRetryTimer=null;
        if(playbackWanted&&playbackTab===mode&&
            token===currentPlaybackToken&&serial===smartRadioRequestSerial)
            playSmartRadioNext().catch(()=>{});
    },delay);
}
async function playSmartRadioNext() {
    if (smartRadioBusy) return true;
    if (!smartRadioEnabled&&!isContinuousRadio()) return false;
    if (playbackTab==='search' || !playbackPlaylist.length) return false;
    if(navigator.onLine===false){
        if(!isContinuousRadio())return false;
        showLoader(false);
        const hint=document.getElementById('smart-radio-next-info');
        if(hint)hint.textContent='Ждём интернет для новых песен…';
        scheduleContinuousRadioRetry();
        return true;
    }
    smartRadioBusy=true;
    const prefetched=smartRadioPrefetch;
    // Keep the in-flight search valid until its result is consumed.
    const serial=smartRadioRequestSerial;
    const token=currentPlaybackToken;
    showLoader(true);
    artistEl.textContent='Подбираем похожую музыку из сети…';
    try {
        // Most tracks are selected before the playlist ends. If an earlier
        // network request is still in flight, wait briefly rather than start
        // several competing provider searches on TEYES mobile radio.
        let candidate=prefetched?.candidate || null;
        if(isContinuousRadio()&&prefetched?.queued&&candidate&&
            !(playbackTab==='mix:wave'&&
              waveSameArtist(candidate.artist,playbackPlaylist[currentIndex]?.artist))){
            const idx=playbackPlaylist.indexOf(candidate);
            if(idx>currentIndex){
                smartRadioPrefetch=null;cancelContinuousRadioRetry();
                playTrack(idx,{fromPlayback:true,fromSmartRadio:true});
                return true;
            }
        }
        if (!candidate && prefetched?.promise && prefetched.token===token) {
            candidate=await Promise.race([
                prefetched.promise,
                new Promise(resolve=>setTimeout(()=>resolve(null),5500))
            ]);
        }
        // A search can finish and enqueue its result while Next is awaiting
        // that same promise. Consume it once, without duplicating the song.
        if(isContinuousRadio()&&prefetched?.queued&&candidate&&
            !(playbackTab==='mix:wave'&&
              waveSameArtist(candidate.artist,playbackPlaylist[currentIndex]?.artist))){
            const queuedIndex=playbackPlaylist.indexOf(candidate);
            if(queuedIndex>currentIndex){
                smartRadioPrefetch=null;cancelContinuousRadioRetry();
                playTrack(queuedIndex,{fromPlayback:true,fromSmartRadio:true});
                return true;
            }
        }
        if (serial!==smartRadioRequestSerial || token!==currentPlaybackToken ||
            (!smartRadioEnabled&&!isContinuousRadio()) || !playbackWanted) return true;
        // A slow Wave metadata lookup must not trigger another overlapping
        // provider search. Keep the original result available for the retry.
        if (isContinuousRadio() && !candidate && prefetched?.pending &&
            prefetched.token===token && prefetched.serial===serial &&
            smartRadioPrefetch===prefetched) {
            showLoader(false);
            scheduleContinuousRadioRetry();
            return true;
        }
        if (smartRadioPrefetch===prefetched) smartRadioPrefetch=null;
        if (!candidate || (playbackTab==='mix:wave'&&
            (!candidate._waveRadio||
             waveSameArtist(candidate.artist,playbackPlaylist[currentIndex]?.artist)))||
            (playbackTab==='mix:charts'&&!candidate._chartRadio))
            candidate=playbackTab==='mix:wave'?
                await findWaveNextTrack():playbackTab==='mix:charts'?
                await findChartNextTrack():await findSmartRadioTrack();
        if (serial!==smartRadioRequestSerial || token!==currentPlaybackToken ||
            (!smartRadioEnabled&&!isContinuousRadio()) || !playbackWanted) return true;
        if (candidate&&!(playbackTab==='mix:wave'&&
            waveSameArtist(candidate.artist,playbackPlaylist[currentIndex]?.artist))) {
            // Keep the current and original list; don't overwrite the browsed playlist.
            // Wave is a continuous radio. Queue the new discovery directly
            // behind the current song and never display the track list.
            playbackPlaylist.push(candidate);
            if (playbackPlaylist.length > 150) {
                const old=playbackPlaylist.findIndex((t,i)=>t._smartRadio && i<currentIndex);
                if (old>=0) { playbackPlaylist.splice(old,1); currentIndex--; }
            }
            const next=document.getElementById('smart-radio-next-info');
            if (next) next.textContent='Сейчас из сети: '+candidate.artist+' — '+candidate.title;
            if(playbackTab==='mix:charts')addChartRadioTrack(candidate);
            recordPlayerEvent('smart-radio-next');
            cancelContinuousRadioRetry();
            playTrack(playbackPlaylist.length-1,{fromPlayback:true,fromSmartRadio:true});
            return true;
        }
        const hint=document.getElementById('smart-radio-next-info');
        if(hint) hint.textContent='Похожих треков пока нет. Повторяем плейлист.';
    } catch(error) {
        if (serial===smartRadioRequestSerial && token===currentPlaybackToken)
            recordPlayerEvent('smart-radio-search-failed');
    } finally {
        smartRadioBusy=false;
    }
    // A personal wave must never fall back to replaying the first library
    // song; let the listener retry after the providers recover.
    if(isContinuousRadio()){
        const label=document.getElementById('smart-radio-next-info');
        if(label)label.textContent='Ищем дальше — новые песни появятся автоматически.';
        showLoader(false);
        scheduleContinuousRadioRetry();
        return true;
    }
    if (serial===smartRadioRequestSerial && token===currentPlaybackToken &&
        playbackWanted && playbackPlaylist.length) {
        playTrack(0,{fromPlayback:true});
    }
    return true;
}
function toggleShuffle() {
    // One tap = actually rearrange the visible playlist (not merely flag the
    // next track as random). The playing audio continues without restarting.
    const visible=Array.isArray(playlist)&&playlist.length>1;
    const source=visible?playlist:playbackPlaylist;
    if(!source||source.length<2){
        // No popups from the shuffle button, even for an empty playlist.
        const status=document.getElementById('quick-mix-status');
        if(status){status.textContent='Для перемешивания нужно минимум две песни.';status.hidden=false;}
        return;
    }
    const playing=playbackPlaylist[currentIndex];
    const matching=visible&&playbackPlaylist.length===playlist.length&&
        playlist.every((t,i)=>canonicalTrackUrl(t)===canonicalTrackUrl(playbackPlaylist[i]));
    const selected=(matching||!visible)?playing:null;
    const rest=source.slice();
    if(selected)rest.splice(rest.indexOf(selected),1);
    for(let i=rest.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [rest[i],rest[j]]=[rest[j],rest[i]];
    }
    // Avoid a no-op even when a random permutation happens to match.
    const previous=source.slice();
    if(selected)previous.splice(previous.indexOf(selected),1);
    if(rest.length>1&&rest.every((t,i)=>t===previous[i]))
        rest.push(rest.shift());
    const mixed=selected?[selected,...rest]:rest;
    if(visible){
        playlist=mixed;
        if(String(currentTab).startsWith('mix:')&&quickMixCurrent?.key===String(currentTab).slice(4))
            quickMixCurrent.tracks=mixed;
    }
    if(matching||!visible){
        playbackPlaylist=mixed.slice();
        if(selected)currentIndex=0;
        else if(playing)currentIndex=playbackPlaylist.indexOf(playing);
    }
    // This control is a one-shot rearrangement; subsequent Next follows that
    // new visible order. Playback queue and saved server playlists are intact.
    isShuffle=false;
    smartShufflePlayed.clear();
    const button=document.getElementById('btn-shuffle');
    if(button){button.classList.remove('active');button.setAttribute('aria-pressed','false');}
    if(visible)renderPlaylist();
    // Reordering is immediate feedback. Do not open a blocking modal.
}
function toggleRepeat() { isRepeat = !isRepeat; document.getElementById('btn-repeat').classList.toggle('active'); }
function savePlaybackQueue() {
    try { localStorage.setItem(PLAYBACK_QUEUE_KEY, JSON.stringify(playbackQueue)); } catch (e) {}
    updatePlaybackQueueBadge();
    renderPlaybackQueue();
}
function updatePlaybackQueueBadge() {
    const badge = document.getElementById('queue-count');
    if (badge) badge.textContent = playbackQueue.length ? String(playbackQueue.length) : '';
    const pill=document.getElementById('showcase-queue-count');
    if(pill){pill.textContent=playbackQueue.length?String(playbackQueue.length):'0';
        pill.setAttribute('aria-label','В очереди: '+playbackQueue.length);}
}
function queueTrack(index) {
    const track = playlist[index];
    if (!track?.url) return;
    if (playbackQueue.length >= 50) return showNotification('В очереди не больше 50 треков.');
    playbackQueue.push({ title:track.title || 'Трек', artist:track.artist || '',
        url:track.url, thumb:track.thumb || '', source:track.source || '',type:'audio' });
    savePlaybackQueue();
}
function playQueuedTrack(index) {
    if (index < 0 || index >= playbackQueue.length) return;
    const track = playbackQueue.splice(index, 1)[0];
    savePlaybackQueue();
    let target = playbackPlaylist.findIndex(t => canonicalTrackUrl(t) === canonicalTrackUrl(track));
    if (target < 0) { target = playbackPlaylist.length; playbackPlaylist.push(track); }
    playTrack(target, {fromPlayback:true});
    closeModal('queue-modal');
}
function renderPlaybackQueue() {
    const list = document.getElementById('queue-list');
    if (!list) return;
    list.replaceChildren();
    const summary=document.getElementById('queue-modal-summary');
    if(summary)summary.textContent=playbackQueue.length
        ?'В очереди '+playbackQueue.length+' песен · перемещайте их большими кнопками ниже'
        :'Добавляйте песни в очередь значком списка у трека.';
    if (!playbackQueue.length) {
        const p = document.createElement('p');p.className='queue-empty';
        p.textContent='Очередь пуста. Добавляйте треки значком списка.';
        list.appendChild(p);return;
    }
    playbackQueue.forEach((track,i)=>{
        const row=document.createElement('div');row.className='queue-row';
        const label=document.createElement('span');label.className='queue-name';
        label.textContent=(i+1)+'. '+track.title+(track.artist ? ' — '+track.artist : '');
        const make=(text,title,disabled,action)=>{
            const btn=document.createElement('button');btn.type='button';
            btn.className='queue-mini-btn';btn.title=title;btn.setAttribute('aria-label',title);btn.textContent=text;
            btn.disabled=disabled;btn.onclick=action;return btn;
        };
        row.append(label,
            make('↑','Выше',i===0,()=>{[playbackQueue[i-1],playbackQueue[i]]=[playbackQueue[i],playbackQueue[i-1]];savePlaybackQueue();}),
            make('↓','Ниже',i===playbackQueue.length-1,()=>{[playbackQueue[i],playbackQueue[i+1]]=[playbackQueue[i+1],playbackQueue[i]];savePlaybackQueue();}),
            make('▶','Играть сейчас',false,()=>playQueuedTrack(i)),
            make('×','Убрать',false,()=>{playbackQueue.splice(i,1);savePlaybackQueue();}));
        list.appendChild(row);
    });
}
function openPlaybackQueue() {
    renderPlaybackQueue();
    document.getElementById('queue-modal').classList.add('show');
}
function clearPlaybackQueue() {
    playbackQueue.length=0;savePlaybackQueue();
}
// Continue the chosen category only: generic Smart Radio may cross genres.
// Each three-genre station prepares its next track in the background.
// Metadata only: do not download another audio file on weak connections.
let instantMixNextBusy=false;
const instantMixNextCursor={};
async function findInstantMixNextCandidate(key, current){
    const seeds=INSTANT_MIX_ARTISTS[key]||[];
    if(!seeds.length)return null;
    const count=Math.min(getNetworkProfile().weak?2:3,seeds.length);
    const cursor=instantMixNextCursor[key]||0;
    instantMixNextCursor[key]=cursor+count;
    const selected=Array.from({length:count},(_,i)=>seeds[(cursor+i)%seeds.length]);
    const tasks=selected.map(async artist=>{
        try {
            const results=await instantMixFastArtistSearch(key,artist);
            return quickMixUnique(results,playbackPlaylist).filter(track=>
                !waveSameArtist(track.artist,current?.artist));
        }catch(error){return [];}
    });
    const available=await waveFirstNonempty(tasks);
    return instantMixStartOrder(available,key)[0]||null;
}
function addInstantMixCandidate(key,candidate){
    if(!candidate?.url||!INSTANT_MIX_ARTISTS[key])return -1;
    let at=playbackPlaylist.findIndex((item,i)=>i>currentIndex &&
        canonicalTrackUrl(item)===canonicalTrackUrl(candidate));
    if(at<0){
        playbackPlaylist.push(candidate);
        at=playbackPlaylist.length-1;
    }
    if(quickMixCurrent?.key===key && Array.isArray(quickMixCurrent.tracks) &&
       !quickMixCurrent.tracks.some(item=>canonicalTrackUrl(item)===canonicalTrackUrl(candidate))){
        quickMixCurrent.tracks.push(candidate);
    }
    return at;
}
function maybePrefetchInstantMixNext(key){
    if(!playbackWanted||navigator.onLine===false||instantMixNextBusy||
       playbackQueue.length||currentIndex<0||
       currentIndex!==playbackPlaylist.length-1)return;
    const track=playbackPlaylist[currentIndex];
    if(!track?.url)return;
    const remaining=Number(mainAudio.duration)-Number(mainAudio.currentTime);
    // Prepare category metadata early, not only in the final 95 seconds.
    if(!Number.isFinite(remaining)||remaining<0||
       Number(mainAudio.currentTime)<8)return;
    const net=getNetworkProfile();
    // Audio is always more important than searching for another song.
    if(!track._playingFromCache&&!isCurrentTrackFullyReady() &&
       bufferedSecondsAhead()<(net.veryWeak?28:(net.weak?20:15)))return;
    const token=currentPlaybackToken,serial=smartRadioRequestSerial;
    if(smartRadioPrefetch?.token===token&&smartRadioPrefetch?.serial===serial &&
       smartRadioPrefetch?.instantKey===key)return;
    const state={token,serial,instantKey:key,candidate:null,promise:null};
    smartRadioPrefetch=state;
    state.promise=findInstantMixNextCandidate(key,track).then(candidate=>{
        if(smartRadioPrefetch!==state||token!==currentPlaybackToken||
           serial!==smartRadioRequestSerial||playbackTab!=='mix:'+key||
           !playbackWanted)return null;
        state.candidate=candidate;
        if(candidate){
            addInstantMixCandidate(key,candidate);
            maybePrecacheNextTrack();
        }
        return candidate;
    }).catch(error=>{
        recordPlayerEvent('instant-mix-prefetch-error');
        return null;
    });
}
async function playInstantMixNext(key){
    if(instantMixNextBusy||!INSTANT_MIX_ARTISTS[key]||navigator.onLine===false)return;
    instantMixNextBusy=true;
    const token=currentPlaybackToken;
    const before=String(playbackTab),current=playbackPlaylist[currentIndex];
    const prefetch=smartRadioPrefetch?.instantKey===key&&
        smartRadioPrefetch.token===token?smartRadioPrefetch:null;
    try{
        let candidate=prefetch?.candidate||null;
        // A metadata search can hang even while music streaming works.
        // Do not wait forever for a queued next-song lookup on a car radio.
        if(!candidate&&prefetch?.promise)candidate=await Promise.race([
            prefetch.promise,
            new Promise(resolve=>setTimeout(()=>resolve(null),4500))
        ]);
        if(!candidate)candidate=await findInstantMixNextCandidate(key,current);
        if(token!==currentPlaybackToken||String(playbackTab)!==before||!playbackWanted)return;
        if(candidate){
            const index=addInstantMixCandidate(key,candidate);
            if(index>currentIndex)
                playTrack(index,{fromPlayback:true,fromSmartRadio:true});
        }else{
            const label=document.getElementById('smart-radio-next-info');
            if(label)label.textContent='Ищем следующую песню выбранной подборки…';
            // Avoid an infinite immediate loop if every source is temporarily down.
            setTimeout(()=>{
                if(currentPlaybackToken===token&&String(playbackTab)===before&&playbackWanted)
                    playInstantMixNext(key).catch(()=>{});
            },3000);
        }
    }finally{instantMixNextBusy=false;}
}
function playNext() {
    recordManualPlaybackTransition();
    if (playbackQueue.length) {
        const track=playbackQueue.shift();
        savePlaybackQueue();
        let index=playbackPlaylist.findIndex(t=>canonicalTrackUrl(t)===canonicalTrackUrl(track));
        if (index<0) { index=playbackPlaylist.length; playbackPlaylist.push(track); }
        playTrack(index,{fromPlayback:true});
        return;
    }
    if (!playbackPlaylist.length) return;
    const chosenMix=String(playbackTab).replace(/^mix:/,'');
    if(['caucasus','russian','foreign'].includes(chosenMix)){
        const next=playbackPlaylist[currentIndex+1];
        if(next&&!waveSameArtist(next.artist,playbackPlaylist[currentIndex]?.artist))
            playTrack(currentIndex+1,{fromPlayback:true});
        else playInstantMixNext(chosenMix).catch(()=>{});
        return;
    }
    // Continuous stations never wrap to the first song. A buffered result is
    // used immediately; otherwise discovery keeps trying in the background.
    if (isContinuousRadio()) {
        const queued=playbackPlaylist[currentIndex+1];
        if(queued&&(playbackTab==='mix:charts'||queued._waveRadio)&&
            !(playbackTab==='mix:wave'&&
              waveSameArtist(queued.artist,playbackPlaylist[currentIndex]?.artist))){
            smartRadioPrefetch=null;
            cancelContinuousRadioRetry();
            playTrack(currentIndex+1,{fromPlayback:true,fromSmartRadio:true});
        }else playSmartRadioNext();
        return;
    }
    if (isShuffle && playbackPlaylist.length>1) {
        let remaining=playbackPlaylist.map((t,i)=>i).filter(i=>!smartShufflePlayed.has(i));
        if (!remaining.length) {
            if (smartRadioEnabled && playbackTab!=='search' && navigator.onLine!==false) {
                playSmartRadioNext();
                return;
            }
            smartShufflePlayed.clear();
            smartShufflePlayed.add(currentIndex);
            remaining=playbackPlaylist.map((t,i)=>i).filter(i=>i!==currentIndex);
        }
        playTrack(remaining[Math.floor(Math.random()*remaining.length)],{fromPlayback:true});
    } else {
        const next=currentIndex+1;
        if (next>=playbackPlaylist.length) {
            if (smartRadioEnabled && playbackTab!=='search' && navigator.onLine!==false) {
                playSmartRadioNext();
                return;
            }
            playTrack(0,{fromPlayback:true});
        } else playTrack(next,{fromPlayback:true});
    }
}

function playPrev() {
    recordManualPlaybackTransition();
    if (!playbackPlaylist.length) return;
    const p = currentIndex <= 0 ? playbackPlaylist.length - 1 : currentIndex - 1;
    playTrack(p, {fromPlayback:true});
}

document.getElementById('btn-shuffle').onclick = toggleShuffle;
document.getElementById('btn-repeat').onclick = toggleRepeat;
document.getElementById('btn-next').onclick = playNext; 
document.getElementById('btn-prev').onclick = playPrev; 

let progressTimer = null;
function startProgressLoop() {
    updateProgress();
    if (progressTimer !== null) return;
    progressTimer = setInterval(function() { if (!document.hidden) updateProgress(); }, 400);
}
function stopProgressLoop() {
    if (progressTimer !== null) { clearInterval(progressTimer); progressTimer = null; }
}

function updateProgress() {
    if (document.hidden) return;
    const track = playbackPlaylist[currentIndex];
    if (!track || !mainAudio) return;
    const curr = Math.max(0, Number(mainAudio.currentTime) || 0);
    const dur = Number(mainAudio.duration);
    const knownDuration = Number.isFinite(dur) && dur > 0;
    const seekArea = document.getElementById('prog-area');
    if (seekArea) {
        seekArea.setAttribute('aria-disabled', knownDuration ? 'false' : 'true');
        seekArea.setAttribute('aria-valuenow', String(Math.round(curr)));
        seekArea.setAttribute('aria-valuemax', String(knownDuration ? Math.round(dur) : 0));
    }
    // With an unknown MP3 duration, still show elapsed time instead of 0:00.
    currTimeEl.innerText = formatTime(curr);
    durTimeEl.innerText = knownDuration ? formatTime(dur) : '--:--';
    if (!knownDuration) {
        progCurrent.style.width = '0%';
        progBuffer.style.width = '0%';
        return;
    }
    let bufferedUntil = 0;
    try {
        const ranges = mainAudio.buffered;
        for (let i = 0; i < ranges.length; i++) {
            if (ranges.start(i) <= curr + .25 && ranges.end(i) >= curr) {
                bufferedUntil = Math.max(bufferedUntil, ranges.end(i));
            }
        }
    } catch (error) {}
    const playedPct = Math.min(100, Math.max(0, curr / dur * 100));
    const bufferedPct = Math.min(100, Math.max(playedPct, bufferedUntil / dur * 100));
    progCurrent.style.width = playedPct.toFixed(2) + '%';
    progBuffer.style.width = bufferedPct.toFixed(2) + '%';
}

function formatTime(s) {
    if (!Number.isFinite(Number(s))) return '0:00';
    const time = Math.max(0, Math.floor(Number(s)));
    const m = Math.floor(time / 60);
    const sc = time % 60;
    return m + ':' + (sc < 10 ? '0' : '') + sc;
}

const progressArea = document.getElementById('prog-area');
function seekFromProgressClientX(clientX) {
    const track = playbackPlaylist[currentIndex];
    const duration = Number(mainAudio.duration);
    if (!track || !Number.isFinite(duration) || duration <= 0) return false;
    const bar = progressArea.querySelector('.progress-bar-wrap');
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return false;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const seconds = Math.min(duration - 0.25, Math.max(0, ratio * duration));
    if (!Number.isFinite(seconds)) return false;
    mainAudio.currentTime = seconds;
    track._resumeTime = seconds;
    updateProgress();
    return true;
}
if (progressArea) {
    let dragging = false;
    let pointerHandledAt = 0;
    if (window.PointerEvent) {
        progressArea.addEventListener('pointerdown', event => {
            if (event.button !== 0 && event.pointerType === 'mouse') return;
            dragging = true;
            pointerHandledAt = Date.now();
            try { progressArea.setPointerCapture(event.pointerId); } catch (error) {}
            event.preventDefault();
        });
        // Seek once on release: Android startService() must not be flooded
        // with seek commands while a finger slides across the TEYES display.
        const finish = event => {
            if (!dragging) return;
            dragging = false;
            seekFromProgressClientX(event.clientX);
            pointerHandledAt = Date.now();
        };
        progressArea.addEventListener('pointerup', finish);
        progressArea.addEventListener('pointercancel', () => { dragging = false; });
    }
    // Older Android WebView still gets a normal click/tap.
    progressArea.addEventListener('click', event => {
        if (Date.now() - pointerHandledAt > 400) seekFromProgressClientX(event.clientX);
    });
}
mainAudio.addEventListener('durationchange', updateProgress);
mainAudio.addEventListener('timeupdate', updateProgress);
mainAudio.addEventListener('progress', updateProgress);
mainAudio.addEventListener('loadedmetadata', updateProgress);
mainAudio.addEventListener('seeked', updateProgress);
document.addEventListener('visibilitychange', function() {
    if (!document.hidden) {
        resetMediaAdvanceClock(mainAudio.currentTime);
        updateProgress();
        if (playbackWanted) startProgressLoop();
    }
});

// --- GLOBAL SEARCH LOGIC ---
const mainSearchInput = document.getElementById('search-input');
const searchHistoryBox = document.getElementById('search-history');
const searchClearButton = document.getElementById('search-clear-btn');
function syncSearchClearButton() {
    if (searchClearButton) searchClearButton.hidden = !(mainSearchInput?.value || '').trim();
}
searchClearButton?.addEventListener('click', () => {
    if (!mainSearchInput) return;
    mainSearchInput.value = '';
    clearTimeout(searchTimeout);
    clearSearchResults();
    syncSearchClearButton();
    mainSearchInput.focus();
});
mainSearchInput?.addEventListener('input', syncSearchClearButton);
syncSearchClearButton();

// Supplementary verified MP3 sources use the SAME playable search list.
let playableCatalogSearchTimer=null;
let playableCatalogSearchSerial=0;
let playableCatalogSearchPending=false;
let playableCatalogRows=[];
let playableCatalogQuery='';
const playableCatalogSources=new Set(['[MUZRECORD]','[HITMOS]','[MUZPACE]']);
function mergePlayableCatalogRows(rows,query){
    const base=Array.isArray(rows)?rows.slice():[];
    if(playableCatalogQuery!==query||!playableCatalogRows.length)return base;
    const seen=new Set(base.map(t=>canonicalTrackUrl(t)).filter(Boolean));
    for(const track of playableCatalogRows){
        if(!track?.url||!playableCatalogSources.has(String(track.source)))continue;
        const key=canonicalTrackUrl(track);
        if(!key||seen.has(key))continue;
        seen.add(key);
        base.push(track);
    }
    return base;
}
async function requestPlayableCatalogs(query,serial){
    try{
        const response=await api('search_playable_catalog',{query});
        // The serialized query owns the response. A search can start from
        // history or another UI action without a matching input value.
        if(serial!==playableCatalogSearchSerial||playableCatalogQuery!==query)return;
        const list=response?.success&&Array.isArray(response.data)?response.data:[];
        playableCatalogRows=list.filter(t=>{
            if(!playableCatalogSources.has(String(t?.source))||!t?.url||!t.title||!t.artist)return false;
            try{
                const url=new URL(t.url);
                return url.protocol==='https:'&&
                    ((t.source==='[MUZRECORD]'&&url.hostname==='s.muzrecord.com')||
                     (t.source==='[MUZPACE]'&&url.hostname==='cdn.muzpace.net')||
                     (t.source==='[HITMOS]'&&/^plc[0-9]{1,3}\.hitmos\.fm$/.test(url.hostname)));
            }catch(_){return false;}
        });
        if(currentTab!=='search'||currentSearchQuery!==query||!playableCatalogRows.length)return;
        const original=Array.isArray(searchPlaylistCache)?searchPlaylistCache:[];
        const combined=mergePlayableCatalogRows(original,query);
        if(combined.length===original.length)return;
        searchPlaylistCache=combined;
        playlist=combined;
        renderPlaylist();
        const sourceCount=new Set(combined.map(t=>t.source).filter(Boolean)).size;
        searchStatus('Найдено: '+combined.length+' · источников: '+sourceCount);
    }catch(error){
        // New sources must never disrupt the working Muzofond search.
        if(serial===playableCatalogSearchSerial)recordPlayerEvent('supplemental-search-failed');
    }
}
function queuePlayableCatalogSearch(override, immediate=false){
    const query=String(override??mainSearchInput?.value??'').trim().replace(/\s+/g,' ');
    // Typing stays debounced, but Enter and an actual search must start the
    // verified catalogue immediately. Never discard an in-flight lookup.
    if(query===playableCatalogQuery &&
       (playableCatalogRows.length||playableCatalogSearchPending||
        (playableCatalogSearchTimer&&!immediate)))return;
    clearTimeout(playableCatalogSearchTimer);
    playableCatalogSearchTimer=null;
    const serial=++playableCatalogSearchSerial;
    // A previous query may still be fetching; only this query's request is
    // pending. The old response is rejected by the new serial on arrival.
    playableCatalogSearchPending=false;
    playableCatalogRows=[];
    playableCatalogQuery=query;
    if(query.length<2||query.length>80||query.toLowerCase()==='dagxam')return;
    const start=()=>{
        playableCatalogSearchTimer=null;
        playableCatalogSearchPending=true;
        Promise.resolve(requestPlayableCatalogs(query,serial))
            .catch(()=>{})
            .finally(()=>{if(serial===playableCatalogSearchSerial)playableCatalogSearchPending=false;});
    };
    if(immediate)start();
    else playableCatalogSearchTimer=setTimeout(start,720);
}
mainSearchInput?.addEventListener('input',()=>queuePlayableCatalogSearch());
mainSearchInput?.addEventListener('keydown',event=>{
    if(event.key==='Enter')queuePlayableCatalogSearch();
});
const catalogHeading=document.querySelector('.dag-search-heading small');
if(catalogHeading)catalogHeading.textContent='Поиск по музыкальным источникам';


const searchHistoryButton = document.getElementById('search-history-btn');
const SEARCH_HISTORY_MAX = 8;
function readSearchHistory() {
    try {
        const stored = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        if (!Array.isArray(stored)) return [];
        const seen = new Set();
        return stored.map(value => String(value || '').trim().replace(/\s+/g, ' '))
            .filter(value => {
                const key = value.toLocaleLowerCase();
                if (key === 'dagxam' || value.length < 2 || value.length > 120 || seen.has(key)) return false;
                seen.add(key);
                return true;
            }).slice(0, SEARCH_HISTORY_MAX);
    } catch (_) { return []; }
}
function closeSearchHistory() {
    if (searchHistoryBox) {
        searchHistoryBox.hidden = true;
        searchHistoryBox.style.display = 'none';
    }
    searchHistoryButton?.setAttribute('aria-expanded', 'false');
}
function writeSearchHistory(history) {
    const values=history.slice(0,SEARCH_HISTORY_MAX);
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(values)); }
    catch (_) { /* Private browsing and storage quota must never block search. */ }
    window.DAG_PROFILE_SYNC?.change('search_history',values);
}
function saveSearchQuery(query) {
    const text = String(query || '').trim().replace(/\s+/g, ' ');
    if (text.toLocaleLowerCase() === 'dagxam' || text.length < 2 || text.length > 120) return;
    const key = text.toLocaleLowerCase();
    const history = readSearchHistory().filter(value => value.toLocaleLowerCase() !== key);
    writeSearchHistory([text, ...history]);
}
function showSearchHistory(force = false) {
    if (!mainSearchInput || !searchHistoryBox) return;
    if (!force && mainSearchInput.value.trim()) { closeSearchHistory(); return; }
    const history = readSearchHistory();
    searchHistoryBox.replaceChildren();
    if (!history.length) { closeSearchHistory(); return; }
    const header = document.createElement('div');
    header.className = 'dag-search-history-head';
    const label = document.createElement('strong');
    label.textContent = 'Последние запросы';
    const count = document.createElement('span');
    count.textContent = history.length + ' из ' + SEARCH_HISTORY_MAX;
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'dag-search-history-clear';
    clear.textContent = 'Очистить всё';
    clear.setAttribute('aria-label', 'Очистить всю историю поиска');
    clear.addEventListener('click', event => {
        event.stopPropagation();
        writeSearchHistory([]);
        closeSearchHistory();
        mainSearchInput.focus();
    });
    header.append(label, count, clear);
    searchHistoryBox.appendChild(header);
    const items = document.createElement('div');
    items.className = 'dag-search-history-items';
    history.forEach(query => {
        const row = document.createElement('div');
        row.className = 'dag-search-history-row';
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.className = 'search-suggestion-item';
        pick.setAttribute('aria-label', 'Найти: ' + query);
        const icon = document.createElement('i');
        icon.className = 'fas fa-clock-rotate-left';
        icon.setAttribute('aria-hidden', 'true');
        const caption = document.createElement('span');
        caption.textContent = query;
        pick.append(icon, caption);
        pick.addEventListener('click', () => {
            mainSearchInput.value = query;
            syncSearchClearButton();
            closeSearchHistory();
            performSearch(query, true);
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'dag-search-history-remove';
        remove.setAttribute('aria-label', 'Удалить из истории: ' + query);
        remove.title = 'Удалить запрос';
        const cross = document.createElement('i');
        cross.className = 'fas fa-xmark';
        cross.setAttribute('aria-hidden', 'true');
        remove.appendChild(cross);
        remove.addEventListener('click', event => {
            event.stopPropagation();
            writeSearchHistory(readSearchHistory().filter(value => value !== query));
            showSearchHistory(true);
        });
        row.append(pick, remove);
        items.appendChild(row);
    });
    searchHistoryBox.appendChild(items);
    searchHistoryBox.hidden = false;
    searchHistoryBox.style.display = 'block';
    searchHistoryButton?.setAttribute('aria-expanded', 'true');
}
// Remove the old account-name seed, without changing legitimate user searches.
function clearLegacySearchSeed() {
    if (!mainSearchInput || String(mainSearchInput.value || '').trim().toLocaleLowerCase() !== 'dagxam') return false;
    // Browser/password-manager autofill can arrive after DOMContentLoaded.
    // Never treat the account login as a music search.
    mainSearchInput.value = '';
    mainSearchInput.defaultValue = '';
    syncSearchClearButton();
    closeSearchHistory();
    return true;
}
clearLegacySearchSeed();
mainSearchInput?.addEventListener('focus', () => {
    clearLegacySearchSeed();
    showSearchHistory();
});
mainSearchInput?.addEventListener('change', clearLegacySearchSeed);
window.addEventListener('pageshow', clearLegacySearchSeed);
// Autofill often runs asynchronously after the search UI has been rendered.
window.setTimeout(clearLegacySearchSeed, 50);
window.setTimeout(clearLegacySearchSeed, 900);
mainSearchInput?.addEventListener('input', closeSearchHistory);
searchHistoryButton?.addEventListener('click', () => {
    if (searchHistoryBox && !searchHistoryBox.hidden && searchHistoryBox.style.display === 'block') {
        closeSearchHistory();
        return;
    }
    mainSearchInput?.focus();
    showSearchHistory(true);
});
document.addEventListener('click', event => {
    if (!document.getElementById('search-container-box')?.contains(event.target)) closeSearchHistory();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeSearchHistory();
});

let searchRequestSerial = 0;
let searchEnrichmentTimer = null;
function searchStatus(message, retry = false) {
    const holder = document.getElementById('search-container-box');
    if (!holder || !holder.parentElement) return;
    let status = document.getElementById('dag-search-status');
    if (!status) {
        status = document.createElement('div');
        status.id = 'dag-search-status';
        status.className = 'dag-search-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        holder.appendChild(status);
    }
    status.replaceChildren();
    status.hidden = !message;
    status.classList.toggle('is-error', !!retry);
    status.classList.toggle('is-loading', !!message && !retry && /поиск|ищем|загружаем|проверяем/i.test(message));
    if (!message) return;
    const symbol = document.createElement('i');
    symbol.className = retry ? 'fas fa-circle-exclamation'
        : status.classList.contains('is-loading') ? 'fas fa-spinner fa-spin' : 'fas fa-circle-check';
    symbol.setAttribute('aria-hidden', 'true');
    status.appendChild(symbol);
    const caption = document.createElement('span');
    caption.textContent = message;
    status.appendChild(caption);
    if (retry) {
        const again = document.createElement('button');
        again.type = 'button';
        again.innerHTML = '<i class="fas fa-rotate-right" aria-hidden="true"></i> Повторить';
        again.addEventListener('click', () => performSearch(currentSearchQuery, true));
        status.appendChild(again);
    }
}
function clearSearchResults() {
    clearTimeout(playableCatalogSearchTimer);
    playableCatalogSearchSerial++;
    playableCatalogRows=[];
    playableCatalogQuery='';
    playableCatalogSearchPending=false;
    clearTimeout(searchEnrichmentTimer);
    searchRequestSerial++;
    isSearchLoading = false;
    currentSearchQuery = '';
    currentSearchPage = 1;
    hasMoreSearchResults = false;
    searchPlaylistCache = [];
    searchStatus('');
    syncSearchClearButton();
    if (currentTab === 'search') {
        playlist = [];
        renderPlaylist();
    }
}
function displaySearchMessage(message) {
    listEl.replaceChildren();
    const caption = document.createElement('p');
    caption.className = 'dag-search-empty';
    caption.textContent = message;
    listEl.appendChild(caption);
}
// New releases and trending charts from the official, public Audius API.
// The entire request goes through our own HTTPS server (Android DNS fallback).
window.browseOfficialAudius = async function(mode='latest') {
    if(mode!=='latest' && mode!=='trending') return;
    const id=++searchRequestSerial;
    clearTimeout(searchTimeout);
    if(mainSearchInput) {
        mainSearchInput.value='';
        syncSearchClearButton();
    }
    currentSearchQuery='';
    currentSearchPage=1;
    hasMoreSearchResults=false;
    isSearchLoading=true;
    document.querySelector('.main-container.studio-showcase')?.classList.remove('showcase-wave-only');
    window.studioShowList?.('search');
    if(currentTab!=='search') switchTab('search');
    displaySearchMessage('Загружаем каталог Audius…');
    searchStatus(mode==='latest'?'Новые релизы Audius…':'Популярные треки Audius…');
    try {
        const response=await api('official_audius_feed',{mode,page:1});
        if(id!==searchRequestSerial)return;
        if(!response?.success || !Array.isArray(response.data))
            throw new Error(response?.error||'Официальный Audius API недоступен.');
        playlist=response.data;
        searchPlaylistCache=response.data;
        renderPlaylist();
        if(!playlist.length)displaySearchMessage('Каталог временно пуст. Выберите другой источник.');
        searchStatus('Audius · '+(mode==='latest'?'новые релизы':'популярное')+
            ' · '+playlist.length+' треков');
    } catch(error){
        if(id!==searchRequestSerial)return;
        playlist=[];
        searchPlaylistCache=[];
        renderPlaylist();
        recordConnectivityFailure(error);
        // Keep discovery useful in Russia even when Audius blocks the server.
        // Charts/hits use the existing 7+ optional provider search pipeline;
        // do not pretend they are Audius tracks or invent release dates.
        searchStatus('Audius не отвечает · переключаемся на резервные источники…');
        showNotification('Audius временно недоступен. Ищем музыку в остальных источниках.');
        try {
            await startQuickMix(mode==='latest'?'charts':'hits');
        } catch(fallbackError) {
            displaySearchMessage('Внешние источники временно недоступны. Повторите поиск позже.');
            searchStatus(explainConnectionFailure(fallbackError),true);
        }
    } finally {
        if(id===searchRequestSerial)isSearchLoading=false;
    }
};


// Quick results are displayed first, then a full provider pass fills gaps.
// Preserve the current selection and any already-playing song while enriching.
function scheduleSearchEnrichment(query, requestId) {
    clearTimeout(searchEnrichmentTimer);
    searchEnrichmentTimer = setTimeout(async () => {
        searchEnrichmentTimer = null;
        if(requestId !== searchRequestSerial || currentSearchQuery !== query ||
           navigator.onLine === false) return;
        try {
            const net = getNetworkProfile();
            const result = await api('search_global', {
                query, page: 1, mode: 'full',
                network: net.weak ? 'weak' : 'normal',
                save_data: net.saveData ? 1 : 0
            });
            if(requestId !== searchRequestSerial || currentSearchQuery !== query) return;
            if(!result?.success || !Array.isArray(result.data))
                throw new Error(result?.error || 'Расширенный поиск недоступен');
            const original = Array.isArray(searchPlaylistCache) ? searchPlaylistCache : [];
            const seen = new Set(original.map(t => canonicalTrackUrl(t)).filter(Boolean));
            const extra = result.data.filter(t => {
                const url = canonicalTrackUrl(t);
                if(!url || seen.has(url)) return false;
                seen.add(url);
                return true;
            });
            searchPlaylistCache = typeof mergePlayableCatalogRows === 'function'
                ? mergePlayableCatalogRows(original.concat(extra),query)
                : original.concat(extra);
            hasMoreSearchResults = result.data.length >= 15;
            if(currentTab === 'search') {
                playlist = searchPlaylistCache;
                if(extra.length || (!original.length && result.data.length)) renderPlaylist();
                if(!searchPlaylistCache.length) {
                    const available = Object.values(result.sources || {}).some(status => status?.ok);
                    displaySearchMessage(available
                        ? 'Ничего не найдено. Уточните название или исполнителя.'
                        : 'Источники временно недоступны. Повторите поиск.');
                    searchStatus(available ? 'Результатов пока нет.' : 'Источники не отвечают.', true);
                } else {
                                        const providers = new Set(searchPlaylistCache.map(track => String(track?.source || '')).filter(Boolean)).size;
                    searchStatus('Найдено: '+searchPlaylistCache.length+
                        ' · источников: '+providers);
                }
            }
        } catch(error) {
            if(requestId !== searchRequestSerial || currentSearchQuery !== query) return;
            if(currentTab === 'search') {
                const partial = searchPlaylistCache.length > 0;
                if(!partial) displaySearchMessage(explainConnectionFailure(error));
                searchStatus(partial
                    ? 'Показаны доступные результаты · часть источников не ответила'
                    : 'Не удалось выполнить поиск.', !partial);
            }
        }
    }, 450);
}

async function performSearch(rawQuery, save = false) {
    const query = String(rawQuery || '').trim().replace(/\s+/g, ' ');
    clearTimeout(searchTimeout);
    if (query.toLocaleLowerCase() === 'dagxam') {
        clearLegacySearchSeed();
        clearSearchResults();
        return;
    }
    if (!query) { clearSearchResults(); return; }
    clearTimeout(searchEnrichmentTimer);
    const requestId = ++searchRequestSerial;
    // Only queries that actually start a search enter the recent-eight list.
    // Auto-search and Enter follow the same deduplicated history policy.
    saveSearchQuery(query);
    closeSearchHistory();
    try { localStorage.setItem('dag_last_search', query); } catch(error) {}
    currentSearchQuery = query;
    queuePlayableCatalogSearch(query, true);
    currentSearchPage = 1;
    hasMoreSearchResults = true;
    isSearchLoading = true;
    const root = document.querySelector('.main-container.studio-showcase');
    root?.classList.remove('showcase-wave-only');
    window.studioShowList?.('search');
    if (currentTab !== 'search') switchTab('search');
    displaySearchMessage('Ищем музыку…');
    searchStatus('Поиск по доступным музыкальным источникам…');
    try {
        const net = getNetworkProfile();
        const result = await api('search_global', {
            query, page: 1, mode: 'fast',
            network: net.weak ? 'weak' : 'normal',
            save_data: net.saveData ? 1 : 0
        });
        if (requestId !== searchRequestSerial || currentSearchQuery !== query) return;
        if (result?.error) {
            const error = new Error(String(result.error));
            error.error_code = String(result.error_code || 'api');
            throw error;
        }
        const tracks = result?.success && Array.isArray(result.data) ? result.data : null;
        if (!tracks) throw new Error('Сервер поиска вернул некорректный ответ.');
        searchPlaylistCache = mergePlayableCatalogRows(tracks,query);
        playlist = searchPlaylistCache;
        hasMoreSearchResults = false; // Full pass decides pagination.
        renderPlaylist();
        if (!result.search_complete) scheduleSearchEnrichment(query, requestId);
        else hasMoreSearchResults=tracks.length>=15;
                const providersWithSongs = new Set(searchPlaylistCache.map(track => String(track?.source || '')).filter(Boolean)).size;
        if (searchPlaylistCache.length) {
            searchStatus((result.search_complete?'Найдено: ':'Первые результаты: ') + searchPlaylistCache.length +
                ' · источников: ' + providersWithSongs + (result.search_complete?'':' · уточняем поиск…'));
        } else if (result.search_complete) {
            const reachable=Object.values(result.sources||{}).some(s=>s?.ok);
            displaySearchMessage(reachable
                ? 'По вашему запросу песен не найдено. Попробуйте название или исполнителя.'
                : 'Музыкальный источник временно недоступен. Повторите поиск позже.');
            searchStatus(reachable?'Совпадений не найдено.':'Источник не отвечает.',!reachable);
        } else {
            displaySearchMessage('Проверяем остальные музыкальные источники…');
            searchStatus('Ищем более полные результаты…');
        }
    } catch(error) {
        if (requestId !== searchRequestSerial) return;
        hasMoreSearchResults = false;
        recordConnectivityFailure(error);
        if (!searchPlaylistCache.length) {
            displaySearchMessage('Пробуем расширенный поиск…');
            searchStatus('Уточняем запрос у музыкальных источников…');
        } else {
            searchStatus('Найдено: '+searchPlaylistCache.length+
                ' · проверяем остальные источники…');
        }
        scheduleSearchEnrichment(query, requestId);
        console.warn('DAGSTUDIO fast search unavailable:', String(error?.message || error));
    } finally {
        if (requestId === searchRequestSerial) isSearchLoading = false;
    }
}
async function loadMoreSearchResults() {
    if (isSearchLoading || !hasMoreSearchResults || currentTab !== 'search' || !currentSearchQuery) return;
    const requestId = searchRequestSerial;
    const query = currentSearchQuery;
    const page = currentSearchPage + 1;
    isSearchLoading = true;
    const loader = document.createElement('div');
    loader.className = 'more-loader';
    loader.textContent = 'Загружаем следующие песни…';
    listEl.appendChild(loader);
    try {
        const net = getNetworkProfile();
        const result = await api('search_global', {
            query, page, network: net.weak ? 'weak' : 'normal',
            save_data: net.saveData ? 1 : 0
        });
        if (requestId !== searchRequestSerial || currentSearchQuery !== query || currentTab !== 'search') return;
        if (result?.error) throw new Error(String(result.error));
        if (!result?.success || !Array.isArray(result.data)) throw new Error('Следующая страница поиска недоступна.');
        const seen = new Set(playlist.map(track => canonicalTrackUrl(track)));
        const unique = result.data.filter(track => {
            const key = canonicalTrackUrl(track);
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        if (unique.length) {
            playlist = playlist.concat(unique);
            searchPlaylistCache = playlist;
            currentSearchPage = page;
            renderPlaylist();
            searchStatus('Найдено: ' + playlist.length + ' · поиск продолжается');
        }
        if (result.data.length < 15 || !unique.length) hasMoreSearchResults = false;
    } catch(error) {
        if (requestId === searchRequestSerial) {
            recordConnectivityFailure(error);
            // Keep songs already found; the retry control reruns the search.
            hasMoreSearchResults = false;
            searchStatus('Следующие песни не загрузились · '+explainConnectionFailure(error), true);
        }
    } finally {
        loader.remove();
        if (requestId === searchRequestSerial) isSearchLoading = false;
    }
}

const playlistArea = document.querySelector('.playlist-area');
if(playlistArea) {
    playlistArea.addEventListener('scroll', function() {
        if (this.scrollTop + this.clientHeight >= this.scrollHeight - 160) {
            if (currentTab === 'search' && !isSearchLoading && hasMoreSearchResults)
                loadMoreSearchResults();
            else if (String(currentTab).startsWith('mix:'))loadMoreQuickMix();
        }
    });
}

if(mainSearchInput) {
    mainSearchInput.addEventListener('input', (e) => {
        if(searchHistoryBox) searchHistoryBox.style.display = 'none';
        clearTimeout(searchTimeout);
        clearTimeout(searchEnrichmentTimer);
        // An in-flight answer must not overwrite what the user is typing.
        searchRequestSerial++;
        if (clearLegacySearchSeed()) { clearSearchResults(); return; }
        const query = e.target.value;
        if (!query.trim()) { clearSearchResults(); return; }
        const delay = getNetworkProfile().weak ? 460 : 240;
        searchTimeout = setTimeout(() => { performSearch(query, false); }, delay);
    });
    mainSearchInput.addEventListener('keydown', (e) => { 
        if(e.key === 'Enter') {
            clearTimeout(searchTimeout);
            if (clearLegacySearchSeed()) { e.preventDefault(); return; }
            performSearch(e.target.value, true);
        } 
    });
}


const QUICK_MIXES={
    charts:{title:'Новые релизы',mode:'recent',autoPlayOnDiscover:true,
        queries:['новинки музыки','новинки '+new Date().getFullYear(),'new releases','new music'],
        artists:['Zivert','Баста','Miyagi','The Weeknd','Dua Lipa',
          'новинки '+new Date().getFullYear(),'new music releases',
          'новые песни','latest songs','новинки России','new pop music',
          'Кавказские новинки','новая музыка','new hip hop','new rock music',
          'Султан Лагучев','Мурат Тхагалегов','Эльмира Магомедова',
          'Зульфия Чотчаева','Роза Мальсагова','Шамиль Кашешов']},
    russian:{title:'Русские',mode:'popular',
        // Genre-based searches make the catalogue less dependent on a fixed
        // set of performers. A year in a search is not a verified release date.
        queries:['русские хиты '+new Date().getFullYear(),
          'русские песни новинки','новые русские песни','русская музыка',
          'русский поп','русские хиты','русские песни '+new Date().getFullYear()],
        artists:['Zivert','Баста','Мот','Мияги','Егор Крид','Полина Гагарина',
          'Дима Билан','Ани Лорак','JONY','Хабиб','Макс Корж','Клава Кока',
          'Нюша','Мари Краймбрери','Сергей Лазарев','Ева Польна']},
    caucasus:{title:'Кавказские',mode:'popular',russianFirst:true,
        // Search directions only: providers do not guarantee verified track language.
        // Start with Caucasian songs in Russian; national republic catalogues follow.
        russianQueries:[
          'кавказские песни на русском '+new Date().getFullYear(),
          'кавказские хиты '+new Date().getFullYear(),
          'Ислам Итляшев '+new Date().getFullYear(),
          'Султан Лагучев '+new Date().getFullYear(),
          'Эльбрус Джанмирзоев '+new Date().getFullYear(),
          'Мурат Тхагалегов '+new Date().getFullYear(),
          'Ислам Мальсуйгенов '+new Date().getFullYear(),
          'Руслан Швыдченко '+new Date().getFullYear(),
          'Зульфия Чотчаева '+new Date().getFullYear(),
          'кавказские новинки на русском',
          'дагестанские песни на русском',
          'чеченские песни на русском',
          'кавказские хиты на русском',
          'осетинские песни на русском'
        ],regions:[
        // Region labels are discovery directions, not certified song-language tags.
        // Search broadly first; artist names remain fallback queries.
        {id:'dag_ru',label:'Дагестан · на русском',queries:[
          'дагестанские новые песни','дагестанская музыка','Ислам Итляшев',
          'Султан Лагучев','Эльбрус Джанмирзоев','Магамет Дзыбов',
          'Рустам Нахушев','Артур Бесаев','Эльдар Далгатов',
          'Тимур Темиров','Эльмира Магомедова','Зульфия Чотчаева']},
        {id:'dag_avar',label:'Дагестан · аварские',queries:[
          'аварские песни','аварские новинки','Зара Гамзатова','аварские']},
        {id:'chechnya',label:'Чечня',queries:[
          'чеченские песни','чеченские новинки','Тимур Муцураев','Иман Амирбекова','Увайс Шарипов']},
        {id:'ingushetia',label:'Ингушетия',queries:[
          'ингушские песни','ингушские новинки','Роза Мальсагова','Зара Аушева']},
        {id:'ossetia',label:'Северная Осетия',queries:[
          'осетинские песни','осетинские новинки','Мадина Кайтмазова','Амина Дзуцева']},
        {id:'kabardino',label:'Кабардино-Балкария',queries:[
          'кабардинские песни','балкарские песни','кабардинские','балкарские']},
        {id:'karachay',label:'Карачаево-Черкесия',queries:[
          'карачаевские песни','карачаевские новинки','Ислам Итляшев','карачаевские']},
        {id:'adygea',label:'Адыгея',queries:[
          'адыгейские песни','адыгейские новинки','Мурат Калакуток']},
        {id:'dag_dargin',label:'Дагестан · даргинские',queries:[
          'даргинские песни','даргинские новинки','Фатима Рабаданова']},
        {id:'dag_lezgin',label:'Дагестан · лезгинские',queries:[
          'лезгинские песни','лезгинские новинки','Мика Рамазанова']},
        {id:'dag_kumyk',label:'Дагестан · кумыкские',queries:[
          'кумыкские песни','кумыкские новинки','Ислам Айдаров']},
        {id:'dag_lak',label:'Дагестан · лакские',queries:[
          'лакские песни','лакские новинки','лакская']},
        {id:'dag_tabasaran',label:'Дагестан · табасаранские',queries:[
          'табасаранские песни','табасаранские новинки','табасаранская']},
        {id:'south_georgia',label:'Грузия',queries:[
          'грузинские песни','грузинские новинки','Сосо Павлиашвили']},
        {id:'south_armenia',label:'Армения',queries:[
          'армянские песни','армянские новинки','Тата Симонян']},
        {id:'south_azerbaijan',label:'Азербайджан',queries:[
          'азербайджанские песни','азербайджанские новинки','Ройа Айхан']}
    ]},
    foreign:{title:'Зарубежные',mode:'popular',
        queries:['global hits '+new Date().getFullYear(),
          'new music '+new Date().getFullYear(),'new pop music','new songs','international hits','latest music'],
        artists:['Dua Lipa','The Weeknd','Taylor Swift','Billie Eilish','Bruno Mars',
          'Lady Gaga','Sabrina Carpenter','Ariana Grande','Ed Sheeran','SZA']},
    hits:{title:'Лучшее · подборка',mode:'popular',
        queries:['хиты новинки','популярные песни','песни новинки','popular music'],
        artists:['Баста','Zivert','Miyagi','Ислам Итляшев','The Weeknd','Dua Lipa']},
    road:{title:'В дорогу',mode:'popular',
        queries:['музыка в дорогу','песни в дорогу','дорожные хиты'],
        artists:['Zivert','Макс Корж','Баста','Би-2','Сплин','Кино']},
    rock:{title:'Рок',mode:'popular',
        queries:['русский рок новинки','русский рок','новый рок'],
        artists:['Би-2','Сплин','ДДТ','Ария','Кино','Наутилус Помпилиус']},
    retro:{title:'Ретро',mode:'classic',
        artists:['Руки Вверх','Мираж','Комбинация','Наутилус Помпилиус','Ласковый май','Алла Пугачёва']}
};
// Fast direct playback for the four visible collections. Genre search hints
// are not release-date evidence. Unknown dates remain unverified.
const INSTANT_MIX_ARTISTS={
    caucasus:[
        "Эльбрус Джанмирзоев","Ислам Итляшев","Султан Лагучев","Мурат Тхагалегов",
        "Ислам Мальсуйгенов","Магамет Дзыбов","Рустам Нахушев","Руслан Добрый",
        "Патимат Расулова","Азамат Биштов","Зульфия Чотчаева","Алибек Казаров",
        "Артур Текеев","Бахтавар","Артур Бесаев","Роберт Катчиев",
        "Рейсан Магомедкеримов","Айдамир Мугу","Артур Кунижев","Сакит Самедов",
        "Амина Магомедова","Ahmed Shad","Alim Zu","Эльдар Агачев",
        "Альберт Назранов","Азамат Пхешхов","Заур Тхагалегов","Шамиль Кашешов",
        "Мурат Гочияев","Авет Маркарян","Шамхан Далдаев","Shodi",
        "Альберт Эркенов","Анора","Арсен Шахунц","Роберт Каракетов",
        "Анзор Хусинов","Шейх Мансур","Рустам Батербиев","Антон и Альфия",
        "Айна Гетагазова","Мика Рамазанова","Зара Гамзатова","Эльдар Далгатов",
        "Фатима Рабаданова","Аслан Кятов","Руслан Шанов"
    ],
    russian:['Zivert','JONY','Мари Краймбрери','Баста','Клава Кока',
        'Егор Крид','МОТ','Полина Гагарина','Хабиб'],
    foreign:['Dua Lipa','The Weeknd','Sabrina Carpenter','Billie Eilish',
        'Ariana Grande','Taylor Swift','Bruno Mars','Lady Gaga'],
    charts:['Zivert','Dua Lipa','Султан Лагучев','The Weeknd',
        'Мари Краймбрери','Sabrina Carpenter','JONY','Баста']
};
const instantMixWarmCache=new Map();
let instantMixWarmGeneration=0;
function instantMixValidRelease(track,key){
    const date=quickMixReleaseTimestamp(track);
    if(!date)return true;
    const year=new Date(date).getUTCFullYear();
    const current=new Date().getUTCFullYear();
    // Current-year hits rank first. Older releases remain playable fallback
    // in genre stations, but not in the strict New Releases station.
    return key==='charts'?year>=current:true;
}
function instantMixFreshCandidates(tracks,key,artist=''){
    const identity=normalizeTrackIdentity(artist);
    return quickMixUnique(tracks).filter(track=>{
        if(!instantMixValidRelease(track,key))return false;
        const singer=normalizeTrackIdentity(track.artist);
        if(identity)return singer.includes(identity)||
            (singer.length>5&&identity.includes(singer));
        if(key==='charts')return true;
        // When the source has no genre metadata, do not inject an
        // arbitrary performer into a category merely due to a broad query.
        const known=(INSTANT_MIX_ARTISTS[key]||[]).some(name=>{
            const normalized=normalizeTrackIdentity(name);
            return singer.includes(normalized)||
                (singer.length>5&&normalized.includes(singer));
        });
        if(known)return true;
        const genre=normalizeTrackIdentity(track.genre);
        if(key==='caucasus')return /кавказ|дагест|авар|лезгин|даргин|кумык|чечен|ингуш|осет|кабардин|балкар|карача|адыг|азербайджан/.test(genre);
        if(key==='russian')return /русск|российск|russian/.test(genre)&&
            !/кавказ|дагест|кавказск/.test(genre);
        if(key==='foreign')return /зарубеж|international|foreign|english/.test(genre);
        return false;
    });
}
async function instantMixFastArtistSearch(key,artist){
    const net=getNetworkProfile();
    const result=await api('search_global',{query:artist,page:1,mode:'fast',
        network:net.weak?'weak':'normal',save_data:net.saveData?1:0});
    if(!result?.success||!Array.isArray(result.data))return [];
    return instantMixFreshCandidates(result.data,key,artist);
}
function warmInstantMix(key){
    if(!INSTANT_MIX_ARTISTS[key]||navigator.onLine===false||
        playbackWanted||getNetworkProfile().weak||trafficSaverEnabled())
        return Promise.resolve([]);
    const old=instantMixWarmCache.get(key);
    if(old&&Date.now()-old.at<90*1000)return old.promise||Promise.resolve(old.tracks);
    const entry={at:Date.now(),tracks:[],promise:null};
    instantMixWarmCache.set(key,entry);
    entry.promise=instantMixFastArtistSearch(key,INSTANT_MIX_ARTISTS[key][0])
        .then(tracks=>{
            if(instantMixWarmCache.get(key)===entry)entry.tracks=tracks;
            return tracks;
        }).catch(()=>[]).finally(()=>{entry.promise=null;});
    return entry.promise;
}
if(typeof window!=='undefined')window.warmInstantMixSelections=function(){
    if(navigator.onLine===false||getNetworkProfile().weak||
        trafficSaverEnabled()||playbackWanted)return;
    const generation=++instantMixWarmGeneration;
    Object.keys(INSTANT_MIX_ARTISTS).forEach((key,i)=>{
        setTimeout(()=>{
            if(generation===instantMixWarmGeneration&&!document.hidden&&
                !playbackWanted)warmInstantMix(key).catch(()=>{});
        },i*300);
    });
};
function instantMixStartOrder(tracks,key){
    const result=quickMixRankTracks(tracks,QUICK_MIXES[key]);
    if(result.length<2)return result;
    const recent=new Set(radioRecentTracks('mix:'+key));
    const latest=quickMixReleaseTimestamp(result[0]);
    const ix=result.findIndex(track=>
        quickMixReleaseTimestamp(track)===latest&&!recent.has(radioTrackIdentity(track)));
    if(ix>0){const [fresh]=result.splice(ix,1);result.unshift(fresh);}
    return result;
}

let quickMixRequestId=0;
let quickMixCurrent=null;
function quickMixUnique(tracks,known=[]) {
    const urls=new Set(known.map(t=>String(t.url||'')));
    const names=new Set(known.map(t=>normalizeTrackIdentity(t.artist)+'|'+normalizeTrackIdentity(t.title)));
    const result=[];
    for(const track of tracks||[]) {
        if(!track?.url||!track?.title||!track?.artist||!/^https?:\/\//i.test(track.url)) continue;
        const key=normalizeTrackIdentity(track.artist)+'|'+normalizeTrackIdentity(track.title);
        if(urls.has(track.url)||names.has(key))continue;
        urls.add(track.url);names.add(key);result.push({...track,_quickMix:true});
    }
    return result;
}
// Audius exposes real play counters and release dates. Unknown metadata from
// other providers remains unknown rather than being guessed from filenames.
function quickMixReleaseTimestamp(track) {
    const raw=String(track?.release_date||'');
    if(!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(raw))return 0;
    // Reject impossible calendar dates instead of letting Date.parse normalize them.
    // Only a provider-supplied, valid release date can influence chronology.
    const datePart=raw.slice(0,10);
    const parsed=Date.parse(datePart+'T00:00:00Z');
    return Number.isFinite(parsed)&&parsed>0&&parsed<Date.now()+86400000&&
        new Date(parsed).toISOString().slice(0,10)===datePart?parsed:0;
}
function quickMixRank(track,config,sourcePosition=0,now=Date.now()) {
    const plays=Math.max(0,Number(track?.play_count)||0);
    const favorites=Math.max(0,Number(track?.favorite_count)||0);
    const date=quickMixReleaseTimestamp(track);
    const age=date?Math.max(0,(now-date)/86400000):Infinity;
    const popularity=Math.min(65,Math.log10(plays+1)*10+Math.log10(favorites+1)*5);
    const recent=age<365?22*(1-age/730):age<730?11*(1-(age-365)/365):0;
    // Result order remains a fallback for sources without public metrics.
    const relevance=Math.max(0,12-Math.floor(sourcePosition/3));
    if(config?.mode==='classic')
        return popularity+relevance+(age>7*365&&age<Infinity?12:0);
    // Editorial 2026 matches are preferred among songs with no verified
    // provider release date, without fabricating a release_date field.
    return popularity+recent+relevance+(track?._editorial2026Match?36:0);
}
function quickMixRankTracks(tracks,config) {
    const now=Date.now(),currentYear=new Date(now).getUTCFullYear();
    const ranked=(tracks||[]).map((track,index)=>{
        const released=quickMixReleaseTimestamp(track);
        return {track,index,released,year:released?new Date(released).getUTCFullYear():0,
            score:quickMixRank(track,config,index,now)};
    });
    const scoreOrder=(a,b)=>b.score-a.score||a.index-b.index;
    const dateOrder=(a,b)=>b.released-a.released||scoreOrder(a,b);
    // Keep classics as classics. For all other categories: verified releases
    // from this and the previous calendar year first (newest dated tracks first),
    // then older dated music, and undated results as a transparent fallback.
    // Search terms containing a year never prove a release date.
    if(config?.mode==='classic')return quickMixDiversify(ranked.sort(scoreOrder).map(e=>e.track));
    if(config?.russianFirst){
        // Russian-language Caucasus discoveries precede national discoveries
        // within each verified release-year tier. Never infer a release year
        // from a query, and never claim the query proves the track's language.
        const priority=e=>{
            const fresh=e.year===currentYear?0:(e.year>0?2:4);
            return fresh+(e.track._caucasusRussianSearch===true?0:1);
        };
        const engagement=e=>Math.min(70,
            Math.log10(Math.max(0,Number(e.track.play_count)||0)+1)*12+
            Math.log10(Math.max(0,Number(e.track.favorite_count)||0)+1)*5);
        ranked.sort((a,b)=>priority(a)-priority(b)||
            (a.year===currentYear&&b.year===currentYear?
                engagement(b)-engagement(a):0)||
            b.released-a.released||scoreOrder(a,b));
        return quickMixAvoidAdjacentArtists(ranked.map(e=>({...e.track,_releaseVerified:!!e.released})));
    }
    const dated=ranked.filter(e=>e.year>0);
    const undated=ranked.filter(e=>!e.released).sort(scoreOrder);
    // Strict real RELEASE DATE chronology (day, month and year).
    // Diversify performers only among tracks with the same published date.
    // Never float an older release above a newer one just to alternate artists.
    // Unverified tracks follow all dated releases: search words are not dates.
    const dates=[...new Set(dated.map(e=>e.released))].sort((a,b)=>b-a);
    const verifiedByDate=dates.flatMap(date=>quickMixDiversify(
        dated.filter(e=>e.released===date).sort(scoreOrder)
            .map(e=>({...e.track,_releaseVerified:true}))
    ));
    const undatedFallback=quickMixDiversify(undated.map(e=>({...e.track,_releaseVerified:false})));
    if(config?.mode==='popular'){
        const current=verifiedByDate.filter(t=>
            new Date(quickMixReleaseTimestamp(t)).getUTCFullYear()===currentYear);
        const previous=verifiedByDate.filter(t=>
            new Date(quickMixReleaseTimestamp(t)).getUTCFullYear()!==currentYear);
        const engagement=t=>Math.min(70,
            Math.log10(Math.max(0,Number(t.play_count)||0)+1)*12+
            Math.log10(Math.max(0,Number(t.favorite_count)||0)+1)*5);
        // Only actual upstream play/favorite counters identify top tracks.
        // If metrics are absent, retain the strictly chronological order.
        if(current.some(t=>engagement(t)>0)){
            current.sort((a,b)=>engagement(b)-engagement(a)||
                quickMixReleaseTimestamp(b)-quickMixReleaseTimestamp(a));
            return [...quickMixDiversify(current),...previous,...undatedFallback];
        }
        return [...current,...previous,...undatedFallback];
    }
    return [...verifiedByDate,...undatedFallback];
}
// Only update the unplayed tail. Never restart or move the current song when
// a later provider answers with newer Russian/national Caucasus tracks.
function syncCaucasusPlaybackQueue(state){
    if(state?.key!=='caucasus'||playbackTab!=='mix:caucasus'||
        currentIndex<0||!playbackPlaylist[currentIndex])return;
    const finished=playbackPlaylist.slice(0,currentIndex+1);
    const knownUrls=new Set(finished.map(t=>canonicalTrackUrl(t)));
    const knownTitles=new Set(finished.map(t=>normalizeTrackIdentity(t.artist)+'|'+
        normalizeTrackIdentity(t.title)));
    const upcoming=quickMixAvoidAdjacentArtists([finished[finished.length-1],
        ...state.tracks.filter(t=>!knownUrls.has(canonicalTrackUrl(t))&&
        !knownTitles.has(normalizeTrackIdentity(t.artist)+'|'+normalizeTrackIdentity(t.title)))
    ]).slice(1);
    playbackPlaylist.splice(currentIndex+1,playbackPlaylist.length-currentIndex-1,...upcoming);
    if(typeof renderPlaybackQueue==='function')renderPlaybackQueue();
}
// Avoid consecutive identical singers, including duet participants. The
// verified release ordering is preserved whenever a different artist is next.
function quickMixAvoidAdjacentArtists(ordered){
    const remaining=(ordered||[]).slice(),out=[];
    const credits=value=>String(value||'')
        .replace(/\(\s*(?:feat\.?|ft\.?)\s+([^)]+)\)/gi,'|$1')
        .replace(/\([^)]*\)/g,'')
        .replace(/\s+(?:feat\.?|ft\.?|при участии|[xх×])\s+/gi,'|')
        .split(/[|&,+;/×]/).map(normalizeTrackIdentity).filter(Boolean);
    const same=(a,b)=>{
        const first=new Set(credits(a));return credits(b).some(name=>first.has(name));
    };
    while(remaining.length){
        const prior=out[out.length-1];
        let next=prior?remaining.findIndex(track=>!same(prior.artist,track.artist)):0;
        if(next<0)next=0; // Only one performer remains.
        out.push(remaining.splice(next,1)[0]);
    }
    return out;
}
function quickMixDiversify(ordered){
    const buckets=new Map(),result=[];
    for(const track of ordered){
        const artist=normalizeTrackIdentity(track?.artist)||'unknown';
        if(!buckets.has(artist))buckets.set(artist,[]);
        buckets.get(artist).push(track);
    }
    let previous='',safety=0;
    while(result.length<ordered.length && safety++<ordered.length+1){
        let picked=null,score=-1;
        for(const [artist,tracks] of buckets){
            if(!tracks.length)continue;
            const available=artist!==previous?2:0;
            const rank=-ordered.indexOf(tracks[0])/Math.max(1,ordered.length);
            const value=available+rank;
            if(value>score){score=value;picked=artist;}
        }
        if(picked===null)break;
        result.push(buckets.get(picked).shift());
        previous=picked;
    }
    return result;
}
function openQuickMixes() {
    const dialog=document.getElementById('quick-mixes-modal');
    if(!dialog)return;
    // Existing playback continues untouched when opening or closing the list.
    renderQuickMixButtons();
    dialog.classList.add('show');
    const button=document.getElementById('header-mixes-btn');
    if(button)button.setAttribute('aria-expanded','true');
    (dialog.querySelector('.quick-mix-btn.active')||dialog.querySelector('.quick-mix-btn'))?.focus();
}
// Every query uses search_global: the PHP endpoint fans it out across its
// seven configured providers and reports availability per provider. Results
// are merged across providers while keeping different regions represented.
function openCaucasusRadio() {
    closeModal('quick-mixes-modal');
    const root=document.getElementById('caucasus-regions');
    const modal=document.getElementById('caucasus-radio-modal');
    if(!root||!modal)return;
    root.innerHTML='';
    const add=(name,description,id)=>{
        const btn=document.createElement('button');
        btn.type='button';btn.className='caucasus-region-btn';
        const title=document.createElement('strong'),sub=document.createElement('small');
        title.textContent=name;sub.textContent=description;
        btn.append(title,sub);
        btn.onclick=()=>startCaucasusRadio(id);
        root.appendChild(btn);
    };
    add('Весь Кавказ','Все республики и направления','all');
    for(const region of QUICK_MIXES.caucasus.regions)
        add(region.label,'Поиск по исполнителям и названиям',region.id);
    modal.classList.add('show');
}
function startCaucasusRadio(regionId) {
    const config=QUICK_MIXES.caucasus;
    closeModal('caucasus-radio-modal');
    if(regionId==='all')return startQuickMix('caucasus');
    const region=config.regions.find(item=>item.id===regionId);
    if(!region)return;
    QUICK_MIXES.caucasus_selected={title:region.label,mode:'popular',
        // Search several singers from this republic in parallel, not one.
        splitRegionQueries:true,regions:[region]};
    startQuickMix('caucasus_selected');
}
function quickMixSearchPlan(config) {
    if (Array.isArray(config?.regions)) {
        if(config.russianFirst){
            // "Весь Кавказ" first searches Russian-language Caucasus releases,
            // then covers every national tradition without repeating dag_ru.
            const russian=[...new Set(config.russianQueries||[])].map((query,i)=>({
                region:'Кавказ · на русском',queries:[...new Set([query,query.replace(/\s+20\d{2}$/,'')])],
                id:'caucasus-ru:'+i,kind:'caucasus-russian'
            }));
            const requested=typeof INSTANT_MIX_ARTISTS!=='undefined'
                ?INSTANT_MIX_ARTISTS.caucasus:[];
            const performerDirections=requested.map((artist,i)=>({
                region:'Кавказ · исполнители',queries:[artist],
                id:'caucasus-artist:'+i,kind:'caucasus-artist'
            }));
            const national=config.regions.filter(region=>region.id!=='dag_ru')
                .map(region=>({
                    region:region.label,queries:[...new Set(region.queries)],
                    id:region.id,kind:'caucasus-national'
                }));
            return [...russian,...performerDirections,...national];
        }
        if(config.splitRegionQueries){
            // A listener who selected one republic should still hear
            // multiple performers. Parallelize its category and artist seeds.
            return config.regions.flatMap(region=>[...new Set(region.queries)]
                .map((query,i)=>({
                    region:region.label,queries:[query],
                    id:region.id+':'+i,kind:i<2?'theme':'artist'
                })));
        }
        // The all-Caucasus mix searches each republic instead of repeating
        // the first region for an entire initial batch.
        return config.regions.map(region=>({
            region:region.label,queries:[...new Set(region.queries)],id:region.id
        }));
    }
    const themes=(config?.queries||[]).map((query,i)=>({
        region:'',queries:[query],id:'topic:'+i,kind:'theme'
    }));
    const artists=(config?.artists||[]).map((artist,i)=>({
        region:'',queries:[artist],id:'artist:'+i,kind:'artist'
    }));
    // Alternate theme discovery with distinct artist queries so a category
    // isn't limited to the six first performers from the old list.
    const plan=[];
    for(let i=0;i<Math.max(themes.length,artists.length);i++){
        if(themes[i])plan.push(themes[i]);
        if(artists[i])plan.push(artists[i]);
    }
    return plan;
}
function quickMixSpreadSources(tracks,limit=8) {
    const buckets=new Map();
    for(const track of tracks||[]) {
        const source=String(track.source||'UNKNOWN');
        if(!buckets.has(source))buckets.set(source,[]);
        buckets.get(source).push(track);
    }
    // Balance artists within a provider before truncation. This also works
    // when Muzofond is the only source that answered.
    for(const [source,tracks] of buckets) buckets.set(source,quickMixDiversify(tracks));
    const result=[];
    while(result.length<limit) {
        let added=false;
        for(const queue of buckets.values()) {
            if(queue.length) { result.push(queue.shift());added=true; }
            if(result.length>=limit)break;
        }
        if(!added)break;
    }
    return result;
}
function quickMixSourcesCaption(state) {
    const checked=state?.checkedSources?.size||0;
    const found=state?.activeSources?.size||0;
    return checked?(' · серверов ответили: '+found+'/'+checked):'';
}
function setQuickMixStatus(message) {
    const feedback=document.getElementById('wave-station-status');
    if(feedback&&currentTab==='mix:wave')feedback.textContent=message||'';
    const el=document.getElementById('quick-mix-status');
    if(el){el.textContent=message;el.hidden=!message;}
    const list=document.getElementById('playlist-container');
    if(list && String(currentTab).startsWith('mix:')){
        let state=list.querySelector('.showcase-search-status');
        if(!state){state=document.createElement('div');
            state.className='showcase-search-status';state.setAttribute('role','status');
            list.appendChild(state);
        }
        state.textContent=message||'';
        state.hidden=!message;
    }
}
function addChartRadioTrack(track){
    const state=quickMixCurrent;
    if(!track?.url||state?.key!=='charts')return;
    if(!quickMixUnique([track],state.tracks).length)return;
    state.tracks.push(track);
    if(currentTab==='mix:charts'){
        playlist=state.tracks;
        const pane=document.querySelector('.playlist-area');
        const scroll=pane?.scrollTop||0;
        renderPlaylist();
        if(pane)pane.scrollTop=scroll;
    }
}
function renderQuickMixButtons() {
    document.querySelectorAll('.quick-mix-btn').forEach(btn=>{
        btn.classList.toggle('active',currentTab==='mix:'+btn.dataset.mix);
        // Category buttons stay available while a previous search is running.
        btn.disabled=false;
    });
}
document.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || document.getElementById('alert-modal')?.classList.contains('show'))return;
    const visible=Array.from(document.querySelectorAll('.studio-side-dialog.show'));
    // Confirmation prompts have a higher stacking level than ordinary panels.
    const dialog=document.getElementById('confirm-modal')?.classList.contains('show')
        ?document.getElementById('confirm-modal')
        :visible[visible.length-1] || document.querySelector('#track-manager-modal.show');
    if(!dialog)return;
    event.preventDefault();closeModal(dialog.id);
    if(dialog.id==='quick-mixes-modal'||dialog.id==='caucasus-radio-modal')
        document.getElementById('header-mixes-btn')?.focus();
});
document.querySelectorAll('.studio-side-dialog').forEach(dialog=>{
    dialog.addEventListener('click',event=>{
        if(event.target===dialog)closeModal(dialog.id);
    });
});
function renderQuickMixView() {
    if(!quickMixCurrent)return;
    const search=document.getElementById('search-container-box');
    const label=document.getElementById('active-tab-name');
    if(search)search.style.display=search.parentElement?.classList.contains('right-col-header')?'block':'none';
    if(label){label.textContent=quickMixCurrent.title.toUpperCase();label.style.display='block';}
    document.getElementById('tab-search-btn')?.classList.remove('active');
    document.getElementById('btn-pl-select')?.classList.remove('active');
    playlist=quickMixCurrent.tracks;
    renderPlaylist();
    if(quickMixCurrent.key==='charts' && !playlist.length)
        setQuickMixStatus(quickMixCurrent.loading?'Ищем новые релизы по всем музыкальным источникам…':
            'Нет подтверждённых новинок. Прокрутите вниз для продолжения поиска.');
}
// A temporary provider failure must not make the initial Wave require
// another manual click. Only the Wave retries; other mixes are unchanged.
let waveFirstRetryTimer=null;
function scheduleWaveFirstRetry(requestId,attempt) {
    clearTimeout(waveFirstRetryTimer);
    const delay=Math.min(20000,2500+attempt*2500);
    waveFirstRetryTimer=setTimeout(async ()=>{
        waveFirstRetryTimer=null;
        if(requestId!==quickMixRequestId||quickMixCurrent?.key!=='wave'||
            currentTab!=='mix:wave'||
            (playbackPlaylist[currentIndex]?._waveRadio&&
             (playbackPlaylist[currentIndex]._waveGenre||'all')===getWaveGenre()))return;
        if(navigator.onLine===false){
            scheduleWaveFirstRetry(requestId,attempt+1);
            return;
        }
        const candidate=await findWaveNextTrack().catch(()=>null);
        if(requestId!==quickMixRequestId||quickMixCurrent?.key!=='wave'||
            currentTab!=='mix:wave')return;
        if(!candidate){
            scheduleWaveFirstRetry(requestId,attempt+1);
            return;
        }
        quickMixCurrent.loading=false;
        quickMixCurrent.tracks=[candidate];
        playlist=[candidate];
        renderQuickMixView();
        playTrack(0).catch(()=>{});
    },delay);
}

// Discover 2026 singles from independent editorial catalogs, then ask the
// existing full-audio providers for exact artist/title matches. The metadata
// source itself does not grant audio or download rights.
const recentCatalog2026 = new Map();
async function loadCatalog2026(category) {
    const key=String(category);
    const hit=recentCatalog2026.get(key);
    if(hit && Date.now()-hit.at<20*60000)return hit.items;
    const result=await api('catalog_2026',{category:key});
    const items=result?.success&&Array.isArray(result.data)?result.data:[];
    recentCatalog2026.set(key,{at:Date.now(),items});
    return items;
}
function catalog2026Match(track,editorial) {
    if(!track?.url || !editorial?.title || !editorial?.artist)return false;
    const name=normalizeTrackIdentity;
    return name(track.artist)===name(editorial.artist) &&
        name(track.title)===name(editorial.title);
}
async function enrichMixFrom2026Catalog(key,requestId,addFound) {
    if(!['russian','caucasus','charts'].includes(key)||navigator.onLine===false)return;
    const categories=key==='charts'?['russian','caucasus']:[key];
    // No more than two separate full-audio searches. Playback and first paint
    // always take priority over metadata enrichment.
    let used=0;
    for(const category of categories){
        if(requestId!==quickMixRequestId)return;
        const list=await loadCatalog2026(category).catch(()=>[]);
        const seeds=list.filter(t=>t?.title&&t?.artist).slice(0,key==='charts'?1:2);
        for(const seed of seeds){
            if(requestId!==quickMixRequestId||used++>=2)return;
            const query=(seed.artist+' '+seed.title).slice(0,180);
            try {
                const net=getNetworkProfile();
                const response=await api('search_global',{
                    query,page:1,mode:'fast',network:net.weak?'weak':'normal',
                    save_data:net.saveData?1:0
                });
                if(requestId!==quickMixRequestId)return;
                const matches=(response?.data||[]).filter(t=>catalog2026Match(t,seed));
                const safe=matches.map(t=>({
                    ...t,_editorial2026Match:true,
                    catalog_source:seed.catalog_source,
                    catalog_source_url:seed.source_url,
                    // A release article date is NOT an audio release date.
                    catalog_published_date:seed.published_date||'',
                    catalog_release_date:seed.release_date||''
                }));
                if(safe.length)addFound({region:category==='caucasus'?'Кавказ':'Россия',kind:'editorial'},safe);
            }catch(error){recordPlayerEvent('catalog-2026-discovery-error');}
        }
    }
}

async function startQuickMix(key) {
    const seeds=key==='wave'?waveLibrarySeeds():[];
    // Wave is ONLINE discovery, not a replay of the user's own playlists.
    const waveTracks=[];
    if(key==='wave'){
        // All four editorial directions work without saved playlists.
        QUICK_MIXES.wave={title:'Моя волна',mode:'popular',
            artists:[...new Set([...seeds.map(t=>t.genre),...seeds.map(t=>t.artist)])]
                .filter(Boolean).slice(0,18)};
    }
    const config=QUICK_MIXES[key];
    if(!config)return;
    if(navigator.onLine===false&&!(key==='wave'&&waveTracks.length)) {
        setQuickMixStatus('Для подборок нужен интернет.');return;
    }
    // Prime the existing audio element synchronously in the click.
    if(INSTANT_MIX_ARTISTS[key])primeWaveAudioFromClick(true);
    closeModal('quick-mixes-modal');
    if(key!=='wave')window.studioMixScreen?.(key,config.title);
    const requestId=++quickMixRequestId;
    quickMixCurrent={key,title:config.title,tracks:waveTracks.slice(),loading:true,
        loadingMore:false, pageNumbers:new Map(), exhaustedQueries:new Set(),
        checkedSources:new Set(),activeSources:new Set(),searchedRegions:new Set()};
    if(key==='wave'){
        // Playback starts with the first NEW suggestion from the network.
        // Hide the browser; the giant player remains the only wave UI.
        currentTab='mix:wave';playlist=[];renderQuickMixView();
        const selected=getWaveGenre();
        const stationLabel={all:'Русские · Кавказские · Зарубежные · Нашиды',
            caucasus:'Кавказские',russian:'Русские',foreign:'Зарубежные',
            nasheeds:'Нашиды'}[selected];
        const label=stationLabel||WAVE_LOCAL_STATIONS[selected]?.[0]||WAVE_ERAS[selected]?.[0]||'Моя волна';
        setQuickMixStatus(label+' · подключаем звук…');
        const warm=waveWarmState?.owner===tasteOwnerKey()+'|'+getWaveGenre()?waveWarmState:null;
        let first=warm?.candidate||null;
        const reusedPending=Boolean(!first&&warm?.promise);
        // The warm request has bounded network budgets. Reuse it instead of
        // discarding it after 180ms and starting another provider search.
        if(reusedPending)first=await warm.promise;
        if(requestId!==quickMixRequestId||quickMixCurrent?.key!=='wave')return;
        if(first&&!waveWarmCandidateAllowed(first))first=null;
        if(waveWarmState===warm)waveWarmState=null;
        if(!first&&!reusedPending)first=await findWaveNextTrack();
        if(requestId!==quickMixRequestId || quickMixCurrent?.key!=='wave')return;
        quickMixCurrent.loading=false;
        if(!first){
            setQuickMixStatus('Ищем ещё — «Моя волна» продолжит подбор автоматически…');
            scheduleWaveFirstRetry(requestId,0);
            return;
        }
        quickMixCurrent.tracks=[first];
        playlist=[first];
        currentTab='mix:wave';
        renderQuickMixView();
        await playTrack(0);
        // Subsequent discoveries populate the next slot as soon as media is
        // playing and buffered; pressing Next then consumes that new slot.
        return;
    }
    // Immediately display this collection instead of keeping the previous
    // playlist on screen while the first remote search is in progress.
    currentTab='mix:'+key;
    playlist=quickMixCurrent.tracks;
    renderQuickMixView();
    renderQuickMixButtons();
    setQuickMixStatus(config.regions?'Ищем песни народов Кавказа…':
        config.mode==='classic'?'Ищем любимую классику…':
        config.mode==='recent'?'Проверяем даты новых релизов на всех музыкальных источниках…':
        'Ищем свежие песни разных исполнителей…');
    let started=waveTracks.length>0;
    if(started){
        currentTab='mix:'+key;
        playlist=quickMixCurrent.tracks;
        renderQuickMixView();
        playTrack(0);
        renderQuickMixButtons();
    }
    if(navigator.onLine===false){
        quickMixCurrent.loading=false;
        setQuickMixStatus('Локальная «Моя волна» · '+waveTracks.length+' сохранённых песен');
        return;
    }
    // Three parallel directions on normal networks; two on weak mobile/CC3.
    // A query's first fast result is painted immediately instead of waiting
    // for every region/performer in the batch to complete.
    const batchSize=key==='charts'?4:(getNetworkProfile().weak?2:3);
    const allDirections=quickMixSearchPlan(config);
    const initialLimit=INSTANT_MIX_ARTISTS[key]?Math.min(8,allDirections.length):
        config.regions?allDirections.length:key==='charts'?16:Math.min(20,allDirections.length);
    const plan=allDirections.slice(0,initialLimit);
    function publishMixResults(item,tracks) {
        if(requestId!==quickMixRequestId||!tracks?.length)return;
        const safe=INSTANT_MIX_ARTISTS[key]?instantMixFreshCandidates(tracks,key):tracks;
        const fresh=quickMixUnique(safe,quickMixCurrent.tracks);
        const next=quickMixSpreadSources(fresh,6);
        if(!next.length)return;
        quickMixCurrent.tracks.push(...next);
        quickMixCurrent.tracks=INSTANT_MIX_ARTISTS[key]?
            instantMixStartOrder(quickMixCurrent.tracks,key):
            quickMixRankTracks(quickMixCurrent.tracks,config);
        if(item.region)quickMixCurrent.searchedRegions.add(item.region);
        const first=!started;
        started=true;
        if(key==='caucasus'){
            syncCaucasusPlaybackQueue(quickMixCurrent);
        }else if(playbackTab==='mix:'+key&&playbackWanted){
            const known=new Set(playbackPlaylist.map(t=>canonicalTrackUrl(t)));
            playbackPlaylist.push(...next.filter(t=>!known.has(canonicalTrackUrl(t))));
        }
        if(currentTab==='mix:'+key){
            playlist=quickMixCurrent.tracks;
            if(first){
                renderQuickMixView();
                if(config.autoPlayOnDiscover!==false)playTrack(0);
                renderQuickMixButtons();
            }else renderPlaylist();
        }
        const dates=quickMixCurrent.tracks.filter(track=>track._releaseVerified).length;
        setQuickMixStatus('Найдено '+quickMixCurrent.tracks.length+' треков'+
            (dates?' · с датой от источника: '+dates:' · даты выпуска не указаны')+
            (config.regions?' · направлений: '+quickMixCurrent.searchedRegions.size:'')+
            quickMixSourcesCaption(quickMixCurrent));
    }
    if(INSTANT_MIX_ARTISTS[key]){
        const warm=instantMixWarmCache.get(key);
        if(warm?.tracks?.length&&Date.now()-warm.at<90*1000)
            publishMixResults({kind:'artist',region:''},warm.tracks);
        if(!started){
            const promises=INSTANT_MIX_ARTISTS[key].slice(0,3)
                .map(async artist=>{
                    try{
                        const found=await instantMixFastArtistSearch(key,artist);
                        if(requestId===quickMixRequestId&&quickMixCurrent?.key===key&&found.length)
                            publishMixResults({kind:'artist',region:''},found);
                        return found;
                    }catch(error){recordPlayerEvent('instant-mix-search-error');return [];}
                });
            // Do not wait for the second/third provider response after
            // the first usable artist result starts audio.
            await waveFirstNonempty(promises);
            if(requestId!==quickMixRequestId)return;
        }
    }
    if(['russian','caucasus','charts'].includes(key)) {
        setTimeout(()=>{
            if(requestId===quickMixRequestId && quickMixCurrent?.key===key)
                enrichMixFrom2026Catalog(key,requestId,publishMixResults).catch(()=>{});
        },1800);
    }
    for(let offset=0;offset<plan.length;offset+=batchSize) {
        if(requestId!==quickMixRequestId)return;
        const batch=plan.slice(offset,offset+batchSize);
        const results=await Promise.all(batch.map(async item=>{
            // A fast first pass caps the server waiting time. If it has no
            // matches, retry with the regular provider budget; a region may
            // then fall back from its broad name to a specific singer.
            for(let index=0;index<item.queries.length;index++){
                const query=item.queries[index];
                if(requestId!==quickMixRequestId)return [];
                const modes=index===0?['fast',...(item.queries.length===1?['full']:[])]:['full'];
                for(const mode of modes){
                    try{
                        const net=getNetworkProfile();
                        const response=await api('search_global',{
                            query,page:1,mode,network:net.weak?'weak':'normal',
                            save_data:net.saveData?1:0
                        });
                        if(requestId!==quickMixRequestId)return [];
                        if(response?.sources&&typeof response.sources==='object'){
                            for(const [server,status] of Object.entries(response.sources)){
                                quickMixCurrent.checkedSources.add(server);
                                if(status?.ok)quickMixCurrent.activeSources.add(server);
                            }
                        }
                        if(response?.success&&Array.isArray(response.data)&&response.data.length){
                            const ranked=quickMixRankTracks(quickMixUnique(response.data),config);
                            if(ranked.length){
                                quickMixCurrent.pageNumbers.set(query,1);
                                const found=ranked.map(track=>({...track,
                                    _mixRegion:item.region,_mixSearchQuery:query,
                                    _caucasusRussianSearch:item.kind==='caucasus-russian'}));
                                publishMixResults(item,found);
                                return found;
                            }
                        }
                    }catch(error){recordPlayerEvent('quick-mix-search-error');}
                }
            }
            return [];
        }));
        if(requestId!==quickMixRequestId)return;
        if(config.regions&&!results.some(tracks=>tracks.length)&&!started)
            setQuickMixStatus('Ищем песни разных республик…'+quickMixSourcesCaption(quickMixCurrent));
    }
    // The initial page is deliberately bounded. Remaining directions, newer
    // search pages and different performers load when the listener scrolls.
    quickMixCurrent.nextDirection=plan.length%Math.max(1,allDirections.length);
    if(requestId!==quickMixRequestId)return;
    quickMixCurrent.loading=false;
    renderQuickMixButtons();
    if(!started&&INSTANT_MIX_ARTISTS[key]&&!NATIVE_MEDIA3_ACTIVE&&
        String(mainAudio?.src||'').startsWith('data:audio/wav;base64,')){
        mainAudio.pause();
        mainAudio.loop=false;
        playbackWanted=false;
        updateState(false);
    }
    if(!started)setQuickMixStatus(config.mode==='recent'
        ?'Источники не ответили. Проверьте подключение или попробуйте ещё раз.'
        :'Нет доступных песен. Попробуйте другую подборку.'+
        quickMixSourcesCaption(quickMixCurrent));
    else setQuickMixStatus(key==='charts'
        ?'Найдено '+quickMixCurrent.tracks.length+' треков · с подтверждённой датой: '+
          quickMixCurrent.tracks.filter(t=>t._releaseVerified).length+
          ' · остальные без даты · прокрутите для новых'+quickMixSourcesCaption(quickMixCurrent)
        :'Подборка · '+quickMixCurrent.tracks.length+
          ' треков · прокрутите ниже для новых'+quickMixSourcesCaption(quickMixCurrent));
}
// Background pages advance by query and are merged by both URL and
// artist/title. Never recycle the first-page results on repeated scrolls.
async function loadMoreQuickMix() {
    const state=quickMixCurrent;
    if(!state||state.loading||state.loadingMore||
        currentTab!=='mix:'+state.key||navigator.onLine===false)return;
    if(state.exhausted){
        if(state.key!=='charts')return;
        // Chart providers refresh their catalogues. Once all old pages have
        // been visited, start a fresh rotated pass after a small cooldown.
        if(Date.now()-Number(state.lastRefreshAt||0)<30000)return;
        state.lastRefreshAt=Date.now();
        state.exhausted=false;
        state.exhaustedQueries.clear();
        state.pageNumbers.clear();
        state.nextDirection=Number(state.nextDirection||0)+3;
    }
    state.loadingMore=true;
    const requestId=quickMixRequestId;
    const config=QUICK_MIXES[state.key];
    const directions=quickMixSearchPlan(config);
    const offset=Number(state.nextDirection||0);
    const picks=[],requestedQueries=new Set();
    for(let attempt=0;attempt<directions.length&&picks.length<2;attempt++){
        const direction=directions[(offset+attempt)%directions.length];
        const query=direction.queries.find(q=>!state.exhaustedQueries.has(q) &&
            !requestedQueries.has(q))||'';
        if(query){picks.push({direction,query});requestedQueries.add(query);}
    }
    state.nextDirection=(offset+Math.max(1,picks.length))%Math.max(1,directions.length);
    if(!picks.length){state.exhausted=true;state.loadingMore=false;
        if(state.key==='charts')state.lastRefreshAt=Date.now();
        setQuickMixStatus(state.key==='charts'
            ?'Все страницы проверены. Обновим чарты при следующем поиске.'
            :'Все доступные треки проверены. Можно выбрать другую подборку.');
        return;}
    setQuickMixStatus('Ищем новые песни…');
    const collected=[];
    try {
        // Fetch two independent directions simultaneously rather than waiting
        // for a full upstream timeout before starting the second request.
        const pageResults=await Promise.all(picks.map(async ({direction,query})=>{
            if(requestId!==quickMixRequestId||state!==quickMixCurrent)return [];
            // Unsearched directions start at page 1; already visited ones
            // continue on the next page instead of skipping their first songs.
            const page=Math.min(16,(state.pageNumbers.get(query)||0)+1);
            state.pageNumbers.set(query,page);
            if(page>=16)state.exhaustedQueries.add(query);
            try{
                const net=getNetworkProfile();
                let response=await api('search_global',{query,page,mode:'fast',
                    network:net.weak?'weak':'normal',save_data:net.saveData?1:0});
                if(requestId!==quickMixRequestId||state!==quickMixCurrent)return [];
                if(!response?.success||!response.data?.length){
                    // The fast request can time out before a slower provider
                    // replies. Retry once with the complete search budget.
                    response=await api('search_global',{query,page,mode:'full',
                        network:net.weak?'weak':'normal',save_data:net.saveData?1:0});
                }
                if(requestId!==quickMixRequestId||state!==quickMixCurrent)return [];
                if(response?.sources)for(const [server,health] of Object.entries(response.sources)){
                    state.checkedSources.add(server);
                    if(health?.ok)state.activeSources.add(server);
                }
                if(!response?.success||!response.data?.length){
                    state.exhaustedQueries.add(query);
                    return [];
                }
                const fresh=quickMixUnique(response.data,state.tracks)
                    .map(track=>({...track,_mixRegion:direction.region,_mixSearchQuery:query,
                        _caucasusRussianSearch:direction.kind==='caucasus-russian'}));
                if(response.data.length<12)state.exhaustedQueries.add(query);
                return quickMixRankTracks(fresh,config).slice(0,4);
            }catch(err){
                recordPlayerEvent('quick-mix-more-error');
                state.pageNumbers.set(query,Math.max(0,page-1));
                return [];
            }
        }));
        if(requestId!==quickMixRequestId||state!==quickMixCurrent)return;
        for(const results of pageResults)
            collected.push(...quickMixUnique(results,[...state.tracks,...collected]));
        if(requestId!==quickMixRequestId||state!==quickMixCurrent)return;
        const unique=quickMixUnique(collected,state.tracks);
        if(unique.length){
            state.tracks.push(...unique);
            state.tracks=quickMixRankTracks(state.tracks,config);
            if(state.key==='caucasus'){
                syncCaucasusPlaybackQueue(state);
            }else if(state.key!=='wave'&&playbackTab==='mix:'+state.key&&playbackWanted){
                const known=new Set(playbackPlaylist.map(t=>canonicalTrackUrl(t)));
                playbackPlaylist.push(...unique.filter(t=>!known.has(canonicalTrackUrl(t))));
            }
            playlist=state.tracks;
            const scroller=document.querySelector('.playlist-area');
            const oldScroll=scroller?.scrollTop||0;
            renderPlaylist();
            if(scroller)scroller.scrollTop=oldScroll;
        }
        state.exhausted=state.exhaustedQueries.size>=directions.reduce((n,d)=>n+d.queries.length,0);
        if(state.exhausted&&state.key==='charts')state.lastRefreshAt=Date.now();
        setQuickMixStatus(unique.length
            ?'Добавлено '+unique.length+' новых треков · всего '+state.tracks.length
            :state.exhausted&&state.key==='charts'
                ?'Пока нет новых релизов. Продолжим поиск при следующем обновлении.'
                :state.exhausted?'Новых песен больше не найдено.'
                :'Продолжите прокрутку — ищем другие релизы.');
    }finally{state.loadingMore=false;}
}
// --- ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК ---
function switchTab(id) {
    const downloadBar=document.getElementById('playlist-download-bar');
    // Offline download belongs after the final playlist track, not above it.
    if(downloadBar)downloadBar.hidden=true;
    if(id==='search'||!String(id).startsWith('mix:')){
        quickMixRequestId++;
        if(quickMixCurrent)quickMixCurrent.loading=false;
    }
    currentTab = id; 
    const searchBtn = document.getElementById('tab-search-btn'); 
    const plSelectBtn = document.getElementById('btn-pl-select'); 
    const label = document.getElementById('active-tab-name'); 
    const searchContainer = document.getElementById('search-container-box'); 

    if (searchBtn) searchBtn.classList.remove('active'); 
    if (plSelectBtn) plSelectBtn.classList.remove('active'); 
    
    if(id === 'search') { 
        if(label) label.style.display = 'none'; 
        if(searchContainer) searchContainer.style.display = 'block'; 
        if(searchBtn) searchBtn.classList.add('active'); 
        playlist = searchPlaylistCache; 
        renderPlaylist(); 
    } else if(String(id).startsWith('mix:')&&quickMixCurrent?.key===String(id).slice(4)){
        renderQuickMixView();
    } else {
        const pl = playlists.find(p => String(p.id) === String(id)); 
        if(pl) { 
            if(label) { label.innerText = (pl.type==='favorites'?'Избранное':pl.name).toUpperCase(); label.style.display = 'block'; }
            if(searchContainer) searchContainer.style.display =
                searchContainer.parentElement?.classList.contains('right-col-header')?'block':'none'; 
            if(plSelectBtn) plSelectBtn.classList.add('active'); 
            playlist = [...pl.tracks]; 
            renderPlaylist(); 
        } 
    }
    renderQuickMixButtons();
}


// --- RENDER PLAYLIST С ДИНАМИЧЕСКИМИ ЛОГОТИПАМИ ---
/* Multi-select changes only the visible library. Audio playback uses its own
   queue; offline deletion affects this device only, never server playlists. */
const multiTracks={tab:'',active:false,busy:false,keys:new Set()};
function multiTrackContext(){
    if(currentTab==='offline')return {kind:'offline',tab:'offline'};
    const pl=playlists.find(p=>String(p.id)===String(currentTab));
    if(currentTab==='studio-likes'||pl?.type==='favorites')
        return {kind:'likes',tab:String(currentTab)};
    return pl?{kind:'playlist',tab:String(currentTab),id:pl.id}:null;
}
function multiTrackKey(track,index,context){
    if(context.kind==='playlist')return 'id:'+String(track?.id||'index-'+index);
    if(context.kind==='likes')return 'liked:'+String(track?.id||tasteTrackId(track)||canonicalTrackUrl(track));
    return 'cache:'+canonicalTrackUrl(track);
}
function multiTrackEligible(track,context){
    if(!track?.url)return false;
    if(context.kind==='playlist')return !!track.id;
    if(context.kind==='likes')return !!(track.title&&track.artist);
    // Uploaded local files are not disposable audio-cache downloads.
    return !!canonicalTrackUrl(track)&&isRemoteMediaUrl(track.url);
}
function multiTrackSelected(context){
    return playlist.filter((track,i)=>multiTrackEligible(track,context)&&
        multiTracks.keys.has(multiTrackKey(track,i,context)));
}
function multiTrackRedraw(){
    const scroll=listEl.scrollTop;
    renderPlaylist();
    listEl.scrollTop=scroll;
}
function multiTrackToggle(index){
    const context=multiTrackContext(),track=playlist[index];
    if(!context||!multiTracks.active||multiTracks.busy||!multiTrackEligible(track,context))return;
    const key=multiTrackKey(track,index,context);
    if(multiTracks.keys.has(key))multiTracks.keys.delete(key);
    else multiTracks.keys.add(key);
    multiTrackRedraw();
}
function multiTrackDownload(){
    const ctx=multiTrackContext();
    if(!ctx||ctx.kind==='offline'||multiTracks.busy)return;
    const tracks=multiTrackSelected(ctx).filter(canSaveTrackOffline);
    if(!tracks.length)return showNotification('Нет выбранных треков, доступных для скачивания.');
    rememberOfflineProfileSelection(tracks);
    startOfflineBatch(tracks);
}
let multiFavoriteBusy=false;
// One confirmation and one profile sync for all hearts; ordinary playlists
// retain their own entries and the currently playing song is uninterrupted.
window.removeFavoriteTracksBulk=function(tracks,completed){
    if(multiFavoriteBusy)return showNotification('Дождитесь завершения удаления.');
    if(!currentUser)return showNotification('Войдите в аккаунт для изменения «Избранное».');
    const selected=[],seen=new Set();
    for(const track of tracks||[]){
        if(!track?.url||!track.title||!track.artist||!isFavoriteTrack(track))continue;
        const identity=tasteTrackId(track)||canonicalTrackUrl(track);
        if(!identity||seen.has(identity))continue;
        seen.add(identity);selected.push(track);
    }
    if(!selected.length)return showNotification('Нет выбранных любимых песен.');
    showConfirm('Убрать из «Избранное» '+selected.length+
        ' песен? В остальных плейлистах они сохранятся.',()=>{
        if(multiFavoriteBusy)return;
        multiFavoriteBusy=true;
        void (async()=>{
            let removed=0,failed=0;
            try{
                for(const track of selected){
                    const key=tasteTrackId(track)||canonicalTrackUrl(track);
                    if(favoriteToggleInFlight.has(key)){failed++;continue;}
                    favoriteToggleInFlight.add(key);
                    try{
                        const result=await api('set_favorite',{liked:false,track:{
                            title:track.title,artist:track.artist,url:track.url,
                            thumb:track.thumb||'',type:'audio'}});
                        if(!result?.success)throw Error(result?.error||'Ошибка избранного');
                        const fav=favoritePlaylist();
                        if(fav)fav.tracks=(fav.tracks||[]).filter(t=>!favoriteTrackMatches(t,track));
                        tasteUndoLike(track);
                        removed++;
                    }catch(error){failed++;console.warn('Bulk favorites:',error);}
                    finally{favoriteToggleInFlight.delete(key);}
                }
                if(removed){
                    saveOfflinePlaylistsSnapshot(playlists);
                    renderCurrentPlaylistFromAccountData();
                    await loadUserData(true).catch(()=>false);
                }
            }finally{
                multiFavoriteBusy=false;
                if(typeof completed==='function')completed({removed,failed});
                showNotification('Убрано из «Избранное»: '+removed+
                    (failed?' · ошибок: '+failed:''));
            }
        })();
    });
};
async function multiTrackDeletePlaylist(ctx,tracks){
    const owner=playlists.find(p=>String(p.id)===String(ctx.id));
    if(!owner||owner.type==='favorites')return {removed:0,failed:tracks.length};
    let removed=0,failed=0;const garbage=[];
    for(const track of tracks){
        if(!track.id||!(owner.tracks||[]).some(t=>String(t.id)===String(track.id))){
            failed++;continue;
        }
        try{
            const response=await api('delete_track',{track_id:track.id});
            if(!response?.success)throw Error(response?.error||'Ошибка сервера');
            owner.tracks=owner.tracks.filter(t=>String(t.id)!==String(track.id));
            garbage.push(track);removed++;
        }catch(error){failed++;console.warn('Bulk playlist:',error);}
    }
    if(removed){
        saveOfflinePlaylistsSnapshot(playlists);
        renderCurrentPlaylistFromAccountData();
        await loadUserData(true).catch(()=>false);
        const playing=playbackPlaylist[currentIndex];
        for(const track of garbage)
            if(canonicalTrackUrl(track)!==canonicalTrackUrl(playing))
                await deleteDeviceCachedTrack(track,false).catch(()=>{});
    }
    return {removed,failed};
}
async function multiTrackDeleteOffline(tracks){
    if(nativeCacheWorkerRunning||webCacheWorkerRunning)
        return {removed:0,failed:tracks.length,reason:'Подождите завершения скачивания.'};
    const playing=playbackPlaylist[currentIndex];
    if(playbackWanted&&tracks.some(t=>canonicalTrackUrl(t)===canonicalTrackUrl(playing)))
        return {removed:0,failed:tracks.length,reason:'Приостановите воспроизведение выбранной песни.'};
    const deleted=new Set();let removed=0,failed=0;
    for(const track of tracks){
        const url=canonicalTrackUrl(track);
        if(!url||!isRemoteMediaUrl(track.url)){failed++;continue;}
        try{
            if(!(await deleteDeviceCachedTrack(track,true,true))){failed++;continue;}
            deleted.add(url);removed++;
        }catch(error){failed++;}
    }
    if(removed){
        try{
            localStorage.setItem(offlineKeepKey(),JSON.stringify(
                offlineKeptUrls().filter(url=>!deleted.has(url))));
            localStorage.setItem(offlineCatalogKey(),JSON.stringify(
                offlineCatalogRead().filter(t=>!deleted.has(canonicalTrackUrl(t)))));
        }catch(error){}
        if(playbackTab==='offline'){
            const current=playbackPlaylist[currentIndex];
            playbackPlaylist=playbackPlaylist.filter(t=>!deleted.has(canonicalTrackUrl(t)));
            currentIndex=current?playbackPlaylist.findIndex(t=>
                canonicalTrackUrl(t)===canonicalTrackUrl(current)):-1;
            if(currentIndex<0){
                playbackWanted=false;
                try{mainAudio.pause();mainAudio.removeAttribute('src');mainAudio.load();}catch(error){}
                updateState(false);
            }
        }
        for(const url of deleted)markOfflinePending(url,false);
        const playing=playbackPlaylist[currentIndex];
        if(playing&&deleted.has(canonicalTrackUrl(playing)))playing._playingFromCache=false;
        updatePlayingHeart();
        if(currentTab==='offline')playlist=await offlineTrackList();
    }
    return {removed,failed};
}
function multiTrackDeleteSelected(){
    const ctx=multiTrackContext();
    if(!ctx||multiTracks.busy)return;
    const selected=multiTrackSelected(ctx);
    if(!selected.length)return showNotification('Сначала отметьте песни.');
    if(ctx.kind==='likes'){
        window.removeFavoriteTracksBulk(selected,()=>{
            if(currentTab===ctx.tab){
                multiTracks.active=false;multiTracks.keys.clear();
                playlist=likedPlaylistTracks();multiTrackRedraw();
            }
        });
        return;
    }
    if(ctx.kind==='offline'&&(nativeCacheWorkerRunning||webCacheWorkerRunning))
        return showNotification('Подождите завершения скачивания.');
    if(ctx.kind==='offline'&&playbackWanted&&selected.some(t=>
        canonicalTrackUrl(t)===canonicalTrackUrl(playbackPlaylist[currentIndex])))
        return showNotification('Сначала поставьте играющую песню на паузу.');
    showConfirm(ctx.kind==='offline'
        ?'Удалить '+selected.length+' аудиофайлов только с устройства? Плейлисты не изменятся.'
        :'Удалить '+selected.length+' песен только из этого плейлиста?',()=>{
        if(multiTracks.busy)return;
        multiTracks.busy=true;multiTrackRedraw();
        void (async()=>{
            let result={removed:0,failed:selected.length};
            try{result=ctx.kind==='offline'
                ?await multiTrackDeleteOffline(selected)
                :await multiTrackDeletePlaylist(ctx,selected);}
            catch(error){console.warn('Bulk removal:',error);}
            finally{
                multiTracks.busy=false;multiTracks.active=false;multiTracks.keys.clear();
                if(currentTab===ctx.tab)multiTrackRedraw();
                showNotification(result.reason||('Удалено: '+result.removed+
                    (result.failed?' · не удалось: '+result.failed:'')));
            }
        })();
    });
}
function multiTrackToolbar(ctx){
    const selectable=playlist.filter(t=>multiTrackEligible(t,ctx));
    if(!selectable.length)return null;
    const box=document.createElement('div');box.className='track-multi-toolbar';
    box.setAttribute('role','group');box.setAttribute('aria-label','Выбор нескольких песен');
    const button=(label,icon,callback,cls='')=>{
        const el=document.createElement('button');el.type='button';el.className='track-multi-btn '+cls;
        el.disabled=multiTracks.busy;
        const i=document.createElement('i');i.className='fas fa-'+icon;
        i.setAttribute('aria-hidden','true');el.append(i,document.createTextNode(label));
        el.addEventListener('click',callback);return el;
    };
    if(!multiTracks.active){
        box.appendChild(button('Выбрать несколько','check-double',()=>{
            multiTracks.active=true;multiTracks.keys.clear();multiTrackRedraw();
        },'track-multi-start'));
        const hint=document.createElement('small');hint.className='track-multi-hint';
        hint.textContent='Выделите песни, затем выберите действие';box.appendChild(hint);
        return box;
    }
    const count=multiTrackSelected(ctx).length;
    const status=document.createElement('strong');status.className='track-multi-count';
    status.setAttribute('aria-live','polite');
    status.textContent=multiTracks.busy?'Удаляем…':'Выбрано: '+count+' из '+selectable.length;
    box.appendChild(status);
    box.appendChild(button(count===selectable.length?'Снять все':'Выбрать все','list-check',()=>{
        if(count===selectable.length)multiTracks.keys.clear();
        else playlist.forEach((t,i)=>{
            if(multiTrackEligible(t,ctx))multiTracks.keys.add(multiTrackKey(t,i,ctx));
        });
        multiTrackRedraw();
    }));
    if(ctx.kind!=='offline'){
        const save=button('Скачать','download',multiTrackDownload,'track-multi-save');
        save.disabled=multiTracks.busy||!multiTrackSelected(ctx).some(canSaveTrackOffline);
        box.appendChild(save);
    }
    const del=button('Удалить выбранные','trash',multiTrackDeleteSelected,'track-multi-remove');
    del.disabled=multiTracks.busy||!count;box.appendChild(del);
    box.appendChild(button('Отмена','xmark',()=>{
        multiTracks.active=false;multiTracks.keys.clear();multiTrackRedraw();
    },'track-multi-cancel'));
    return box;
}

function renderPlaylistOfflineFooter(){
    const selected=playlists.find(p=>String(p.id)===String(currentTab));
    if(!selected||!playlist.length)return;
    const footer=document.createElement('div');
    footer.className='showcase-download-footer';
    footer.id='showcase-download-footer';
    const button=document.createElement('button');
    button.className='showcase-download-button';
    button.type='button';
    button.appendChild(document.createElement('i')).className='fas fa-download';
    button.appendChild(document.createTextNode(' Скачать плейлист для офлайна'));
    button.addEventListener('click',()=>preparePlaylistDownload());
    const status=document.createElement('span');
    status.className='showcase-download-progress';
    status.id='showcase-download-progress';
    status.setAttribute('role','status');
    status.textContent=offlineBatch?.pending.size?
      'Скачивание: '+offlineBatch.finished+' из '+offlineBatch.total:
      'Для поездок без интернета';
    footer.append(button,status);
    listEl.appendChild(footer);
}
function renderPlaylist() { 
    listEl.innerHTML = '';
    if(currentTab==='offline')renderDownloadsHeader();
    const multiCtx=multiTrackContext();
    if(!multiCtx||multiTracks.tab!==multiCtx.tab){
        multiTracks.tab=multiCtx?.tab||'';
        multiTracks.active=false;multiTracks.keys.clear();
    }
    if(multiCtx&&multiTracks.active){
        const possible=new Set(playlist.map((track,i)=>multiTrackEligible(track,multiCtx)
            ?multiTrackKey(track,i,multiCtx):null).filter(Boolean));
        for(const key of multiTracks.keys)if(!possible.has(key))multiTracks.keys.delete(key);
    }
    listEl.classList.toggle('track-multi-mode',!!multiCtx&&multiTracks.active);
    const toolbar=multiCtx?multiTrackToolbar(multiCtx):null;
    if(toolbar)listEl.appendChild(toolbar);
    const fragment = document.createDocumentFragment();
    
    let currentThemeName = localStorage.getItem('dag_theme') || 'brown';
    let activeThemeImg = colorThemes[currentThemeName] ? colorThemes[currentThemeName].img : 'images/cover.png';

    if (playlist.length === 0) {
        if(currentTab==='offline'){
            const empty=document.createElement('p');empty.className='device-library-empty';
            empty.textContent=downloadsLoading?'':'Здесь появятся скачанные песни. Нажмите «Скачать» или включите трек из плейлиста с интернетом.';
            listEl.appendChild(empty);return;
        }
        let msg = "Нет треков";
        if (currentTab === 'search') msg = "Используйте поиск";
        
        listEl.innerHTML = `<div style="text-align:center; padding:40px; color:#444;">${msg}</div>`;
            return;
    }

    playlist.forEach((t, i) => { 
        const div = document.createElement('div'); div.className = 'track-row ' + (playbackPlaylist[currentIndex] && canonicalTrackUrl(t) === canonicalTrackUrl(playbackPlaylist[currentIndex]) ? 'active' : '');
        const isSearchCard = currentTab === 'search';
        if (isSearchCard) {
            div.classList.add('dag-search-card');
            div.setAttribute('role','button');
            div.setAttribute('tabindex','0');
            div.setAttribute('aria-label','Слушать: '+(t.artist||'Исполнитель')+' — '+(t.title||'Трек'));
            div.addEventListener('keydown', e=>{
                if(e.target===div&&(e.key==='Enter'||e.key===' ')){
                    e.preventDefault();playTrack(i);
                }
            });
        } 
        let iconHtml = '';
        // Every track uses the active DAGSTUDIO ornament, so the entire list
        // follows palette changes (including externally sourced tracks).
        let trackThumb = activeThemeImg;
        let isDefaultLogo = true;

        if(trackThumb) {
            let imgClass = isDefaultLogo ? "theme-aware-thumb" : "";
            iconHtml = `<img src="${trackThumb}" class="${imgClass}" loading="lazy" decoding="async" style="width:48px; height:48px; border-radius:50%; object-fit:cover; margin-right:12px;" alt="">`;
        } else {
            iconHtml = `<div class="track-icon-box link" style="margin-right:12px;"><i class="fas fa-music"></i></div>`;
        }
        
        const downloadBtn = currentTab!=='offline' && canSaveTrackOffline(t)
            ? `<button type="button" class="btn-list-action track-action-download" title="Скачать для офлайна" aria-label="Скачать трек для офлайна"
                onclick="event.stopPropagation(); window.downloadTrack(${i})"><i class="fas fa-download" aria-hidden="true"></i></button>`
            : '';

        const isSavedPlaylist = playlists.some(pl=>String(pl.id)===String(currentTab));
        const activeSavedPlaylist = isSavedPlaylist
            ? playlists.find(pl=>String(pl.id)===String(currentTab)) : null;
        const addBtn = `<button type="button" class="btn-list-action track-action-save"
            title="Добавить в плейлист" aria-label="Добавить трек в плейлист"
            onclick="event.stopPropagation(); openSaveModal(${i})"><i class="fas fa-plus" aria-hidden="true"></i></button>`;
        const removeBtn = activeSavedPlaylist && activeSavedPlaylist.type!=='favorites' && t.id
            ? `<button type="button" class="btn-list-action track-action-remove del"
                title="Удалить из этого плейлиста" aria-label="Удалить трек из плейлиста"
                onclick="event.stopPropagation(); window.deleteTrackGeneral('${String(t.id).replace(/[^0-9]/g,'')}','${String(currentTab).replace(/[^0-9]/g,'')}')"><i class="fas fa-trash" aria-hidden="true"></i></button>`
            : '';
        const offlineRemoveBtn = currentTab==='offline'
            ? `<button type="button" class="btn-list-action track-action-remove del"
                title="Удалить из офлайна" aria-label="Удалить скачанную песню"
                onclick="event.stopPropagation(); window.removeOfflineSavedTrack(${i})"><i class="fas fa-trash" aria-hidden="true"></i></button>`
            : '';
        const actionBtn = `${downloadBtn}${addBtn}${removeBtn}${offlineRemoveBtn}`;

        div.innerHTML = '';

        const left = document.createElement('div'); left.className = 'track-left';
        const title = document.createElement('div'); title.className = 't-title'; title.textContent = t.title || '';
        const artist = document.createElement('div'); artist.className = 't-artist';
        const meta = document.createElement('div'); meta.className = 'dag-track-meta';
        artist.textContent=t.artist||'Неизвестен';
        if(t.source && (currentTab==='search'||String(currentTab).startsWith('mix:'))) {
            const sourceBadge=document.createElement('span');
            sourceBadge.className='source-badge';
            const labels={'[MUZOFOND]':'Muzofond','[HITMOZ]':'Hitmoz',
            '[MUZRECORD]':'MuzRecord','[HITMOS]':'Hitmos.fm','[MUZPACE]':'MuzPace'};
            sourceBadge.textContent=isSearchCard?(labels[t.source]||t.source):t.source;
            const target=isSearchCard?meta:artist;
            if(!isSearchCard) target.appendChild(document.createTextNode(' '));
            target.appendChild(sourceBadge);
        }
        if(['[JAMENDO]','[OPENVERSE]','[COMMONS]','[ARCHIVE]'].includes(t.source) &&
            (currentTab==='search'||String(currentTab).startsWith('mix:'))) {
            // CC attribution: show the author (above), source and CC license.
            const official=String(t.source_url||'');
            const fromJamendo=t.source==='[JAMENDO]';
            const fromArchive=t.source==='[ARCHIVE]';
            const sourceValid =
                (fromJamendo && /^https:\/\/(?:www\.)?jamendo\.com\/track\/[0-9]+(?:[/?#]|$)/.test(official)) ||
                (fromArchive && /^https:\/\/archive\.org\/details\/[A-Za-z0-9_.%-]+$/.test(official)) ||
                (!fromArchive && !fromJamendo && /^https:\/\/commons\.wikimedia\.org\/wiki\/(?:File|Category):/.test(official));
            if(sourceValid){
                const link=document.createElement('a');
                link.textContent=fromJamendo?' · Jamendo':fromArchive?' · Internet Archive':' · Wikimedia Commons';
                link.href=official;
                link.target='_blank';
                link.rel='noopener noreferrer';
                link.title='Официальная запись исполнителя';
                link.addEventListener('click',event=>event.stopPropagation());
                (isSearchCard?meta:artist).appendChild(link);
            }
            const license=String(t.license_url||'');
            if(/^https:\/\/creativecommons\.org\/(?:licenses\/[a-z-]+\/[0-9.]+|publicdomain\/(?:zero|mark)\/1\.0)\/?$/.test(license)){
                const licenseLink=document.createElement('a');
                licenseLink.textContent=' · CC';
                licenseLink.href=license;
                licenseLink.target='_blank';
                licenseLink.rel='noopener noreferrer';
                licenseLink.title='Условия лицензии записи';
                licenseLink.addEventListener('click',event=>event.stopPropagation());
                (isSearchCard?meta:artist).appendChild(licenseLink);
            }
        }
        if(currentTab==='mix:caucasus' && t._mixRegion) {
            const regionBadge=document.createElement('span');
            regionBadge.className='mix-region-badge';
            regionBadge.title='Поисковое направление: '+t._mixRegion+'. Язык исполнения не проверен.';
            regionBadge.textContent=t._mixRegion;
            artist.appendChild(document.createTextNode(' '));
            artist.appendChild(regionBadge);
        }
        
        left.appendChild(title); left.appendChild(artist);
        if (isSearchCard && meta.childNodes.length) left.appendChild(meta);

        const actions = document.createElement('div'); actions.className = 'track-actions'; actions.innerHTML = actionBtn;

        const iconWrap = document.createElement('div');
        let artwork = null;
        if (isSearchCard) {
            iconWrap.className = 'dag-track-artwork';
            const picture = String(t.thumb||'').trim();
            if (picture && !/^(?:\/?images\/(?:cover|icon(?:-192)?|faviconch|[rfsz])\.png)(?:\?.*)?$/i.test(picture)) {
                try {
                    const resolved = new URL(picture, document.baseURI);
                    if (resolved.protocol==='https:' || resolved.origin===location.origin) {
                        artwork = document.createElement('img');
                        artwork.src=resolved.href;
                        artwork.alt=''; artwork.loading='lazy'; artwork.decoding='async';
                        artwork.onerror=()=>{artwork.remove();iconWrap.classList.remove('has-artwork');};
                        iconWrap.classList.add('has-artwork');
                        iconWrap.appendChild(artwork);
                    }
                } catch(error) { /* No trusted artwork URL; show a music note. */ }
            }
            const fallback = document.createElement('i');
            fallback.className='fas fa-music dag-track-note';
            fallback.setAttribute('aria-hidden','true');
            iconWrap.appendChild(fallback);
            const playGlyph=document.createElement('i');
            playGlyph.className='fas fa-play dag-track-play-glyph';
            playGlyph.setAttribute('aria-hidden','true');
            iconWrap.appendChild(playGlyph);
        } else {
            iconWrap.innerHTML = iconHtml;
        }

        if(multiCtx&&multiTracks.active&&multiTrackEligible(t,multiCtx)){
            const checked=multiTracks.keys.has(multiTrackKey(t,i,multiCtx));
            div.classList.toggle('track-multi-selected',checked);
            const pick=document.createElement('button');
            pick.type='button';pick.className='track-multi-check';
            pick.setAttribute('aria-label',(checked?'Снять отметку: ':'Выбрать: ')+String(t.title||'Трек'));
            pick.setAttribute('aria-pressed',String(checked));
            pick.innerHTML='<i class="fas fa-'+(checked?'check':'square')+'" aria-hidden="true"></i>';
            pick.addEventListener('click',e=>{e.stopPropagation();multiTrackToggle(i);});
            div.appendChild(pick);
        }
        div.appendChild(isSearchCard?iconWrap:iconWrap.firstChild); div.appendChild(left); div.appendChild(actions);
        div.onclick = () => {
            if(multiCtx&&multiTracks.active){multiTrackToggle(i);return;}
            playTrack(i);
        }; 
        fragment.appendChild(div); 
    }); 
    listEl.appendChild(fragment);
    renderPlaylistOfflineFooter();
    if(currentIndex !== -1) updateActiveTrackInList(currentIndex);
    updatePlayingHeart();
}

let playlistSavePending = false;
function setPlaylistSaveBusy(busy){
    playlistSavePending=!!busy;
    const list=document.getElementById('playlist-select-list');
    list?.classList.toggle('is-saving',!!busy);
    list?.querySelectorAll('button,input').forEach(el=>{el.disabled=!!busy;});
}
function openPlaylistSelect(isSaving = false){
    if(!currentUser)return showNotification('Войдите в аккаунт, чтобы добавлять треки.');
    const list=document.getElementById('playlist-select-list');
    if(!list)return;
    list.replaceChildren();
    list.classList.remove('is-saving');playlistSavePending=false;
    const track=isSaving?selectedTrackForSave:null;
    if(isSaving&&!track?.url)return showNotification('Сначала выберите песню.');
    if(isSaving){
        const summary=document.createElement('div');summary.className='playlist-save-summary';
        const icon=document.createElement('i');icon.className='fas fa-music';
        const label=document.createElement('span');
        const name=document.createElement('strong');name.textContent=track.title||'Трек';
        const artist=document.createElement('small');artist.textContent=track.artist||'Неизвестен';
        label.append(name,artist);summary.append(icon,label);list.appendChild(summary);
    }
    if(!playlists.some(pl=>pl?.id)){
        const empty=document.createElement('p');empty.className='playlist-select-empty';
        empty.textContent='Плейлистов пока нет. Создайте первый ниже.';
        list.appendChild(empty);
    }
    playlists.filter(pl=>pl?.id&&(pl.type!=='favorites'||pl.tracks?.length)).forEach(pl=>{
        if(pl.type==='favorites')pl={...pl,name:'Избранное'};
        const btn=document.createElement('button');btn.type='button';
        btn.className='playlist-select-btn';
        const already=!!(isSaving&&(pl.tracks||[]).some(t=>favoriteTrackMatches(t,track)));
        btn.setAttribute('aria-label',(isSaving?'Добавить песню в ':'Открыть ')+(pl.name||'плейлист'));
        if(String(pl.id)===String(currentTab)){btn.classList.add('is-selected');btn.setAttribute('aria-current','true');}
        const glyph=document.createElement('span');glyph.className='playlist-select-glyph';
        const icon=document.createElement('i');icon.className='fas fa-'+(pl.type==='favorites'?'star':'music');
        glyph.appendChild(icon);
        const copy=document.createElement('span');copy.className='playlist-select-copy';
        const name=document.createElement('strong');name.textContent=pl.name||'Плейлист';
        const count=document.createElement('small');count.textContent=already?'Уже добавлено':String((pl.tracks||[]).length)+' песен';
        copy.append(name,count);
        const action=document.createElement('i');action.className='fas fa-'+(already?'check':'plus');
        btn.classList.toggle('is-added',already);btn.disabled=already;
        btn.append(glyph,copy,action);
        btn.addEventListener('click',()=>{
            if(isSaving){void addToPlaylist(pl.id);return;}
            closeModal('save-modal');
            if(typeof window.studioCenterOpenPlaylist==='function')window.studioCenterOpenPlaylist(pl.id);
            else{window.studioShowList?.('playlists');switchTab(pl.id);}
        });
        list.appendChild(btn);
    });
    if(isSaving){
        const create=document.createElement('form');create.className='playlist-save-create';
        const input=document.createElement('input');input.type='text';input.maxLength=100;
        input.autocomplete='off';input.placeholder='Название нового плейлиста';
        input.setAttribute('aria-label','Название нового плейлиста');
        const button=document.createElement('button');button.type='submit';
        button.className='playlist-save-create-btn';button.textContent='Создать и добавить';
        create.append(input,button);
        create.addEventListener('submit',event=>{event.preventDefault();void createPlaylistWithTrack(input.value);});
        list.appendChild(create);
    }
    document.getElementById('save-modal')?.classList.add('show');
}

function updatePlayingHeart() {
    const button=document.getElementById('wave-download-btn');
    const track=playbackPlaylist[currentIndex];
    if(button){
        const allowed=!!track && canSaveTrackOffline(track);
        const render=saved=>{
            button.disabled=!allowed || saved;
            button.classList.toggle('stored',saved);
            button.innerHTML='<i class="fas fa-'+(saved?'circle-check':'download')+'" aria-hidden="true"></i>';
            button.title=saved?'Сохранено на устройстве':'Скачать для офлайна';
            button.setAttribute('aria-label',button.title);
        };
        const check={};
        button.offlineCheck=check;
        const cached=!!(allowed&&track._playingFromCache);
        render(cached);
        if(allowed&&!cached&&offlineKeptUrls().includes(canonicalTrackUrl(track))){
            const verify=IS_NATIVE_APP?getNativeCachedAudio(track):webTrackAlreadyCached(track);
            verify.then(found=>{
                if(button.offlineCheck===check&&playbackPlaylist[currentIndex]===track)render(!!found);
            }).catch(()=>{});
        }
    }
    const waveSave=document.getElementById('wave-add-playlist-btn');
    if(waveSave){
        const root=document.querySelector('.main-container');
        const enabled=Boolean(track?.url &&
            (root?.classList.contains('showcase-wave-only') ||
             root?.classList.contains('vision-player-expanded')));
        waveSave.hidden=!enabled;
        waveSave.disabled=!enabled;
    }
}

function refreshFavoriteControls(){
    // The full-screen Wave owns its view; a heart tap must not redraw it.
    if(currentTab === 'mix:wave'){updatePlayingHeart();return;}
    const scroller=document.querySelector('.playlist-area');
    const scrollY=scroller?.scrollTop||0;
    if(currentTab === 'studio-likes')playlist=likedPlaylistTracks();
    // Do not touch the active playback list or replay the current song.
    renderPlaylist();
    if(scroller)scroller.scrollTop=scrollY;
    updatePlayingHeart();
}

function tasteUndoLike(track){
    const state=tasteLoad(),identity=tasteTrackId(track);
    const entry=state.tracks?.[identity];
    if(!entry?.like)return;
    entry.like=false;
    entry.positive=!!entry.finish;
    entry.score=Math.max(-40,(Number(entry.score)||0)-5);
    const artist=normalizeTrackIdentity(track.artist);
    if(state.artists?.[artist]) {
        const score=Number(state.artists[artist].score)||0;
        state.artists[artist].score=Math.max(-40,score-5);
        state.artists[artist].at=Date.now();
    }
    entry.at=Date.now();
    tasteSave(state);
}

async function setTrackFavorite(track,forceLiked){
    if(!track?.url || !track.title || !track.artist)return;
    if(!currentUser){
        showNotification('Войдите в аккаунт, чтобы добавлять любимые песни.');
        return;
    }
    const key=tasteTrackId(track)||canonicalTrackUrl(track);
    if(favoriteToggleInFlight.has(key))return;
    const liked=typeof forceLiked==='boolean'?forceLiked:!isFavoriteTrack(track);
    if(liked===isFavoriteTrack(track))return;
    favoriteToggleInFlight.add(key);
    refreshFavoriteControls();
    try {
        const result=await api('set_favorite', {
            liked,
            track:{title:track.title,artist:track.artist,url:track.url,
                   thumb:track.thumb||'',type:'audio'}
        });
        if(!result?.success)throw new Error(result?.error||'Не удалось обновить избранное');
        let favorite=favoritePlaylist();
        if(!favorite && liked && result.playlist_id) {
            favorite={id:result.playlist_id,name:'Мне нравится',type:'favorites',
                icon:'heart',cover:'',tracks:[]};
            playlists.unshift(favorite);
        }
        if(favorite){
            favorite.tracks=(favorite.tracks||[]).filter(t=>!favoriteTrackMatches(t,track));
            if(liked)favorite.tracks.push({
                id:result.track_id,playlist_id:favorite.id,
                title:track.title,artist:track.artist,url:track.url,
                thumb:track.thumb||'',type:'audio'
            });
        }
        if (liked) {
            tasteRecord('like',track);
            queuePlaylistTrackOnDevice(track);
        } else tasteUndoLike(track);
        saveOfflinePlaylistsSnapshot(playlists);
        refreshFavoriteControls();
        window.dispatchEvent(new CustomEvent('dag-library-changed'));
        showNotification(liked?'Добавлено в «Избранное»':'Убрано из «Избранное»');
        // Refresh with authoritative server IDs without delaying the heart.
        loadUserData(true).catch(err=>console.warn('Favorites sync deferred:',err));
    } catch(error) {
        showNotification(String(error?.message||error||'Ошибка избранного'));
    } finally {
        favoriteToggleInFlight.delete(key);
        refreshFavoriteControls();
    }
}
window.toggleFavoriteTrack=function(index){
    return setTrackFavorite(playlist[index]);
};
function savePlayingTrack(){
    return setTrackFavorite(playbackPlaylist[currentIndex]);
}
// The Wave's fullscreen view hides track rows, including their + actions.
// Save the selected playback track without switching lists or pausing music.
function saveWavePlayingTrack(){
    const root=document.querySelector('.main-container');
    if(!root?.classList.contains('showcase-wave-only') &&
       !root?.classList.contains('vision-player-expanded'))return;
    const track=playbackPlaylist[currentIndex];
    if(!track?.url)return showNotification('Сначала выберите песню.');
    selectedTrackForSave=track;openPlaylistSelect(true);
}
function openSaveModal(index){
    const track=playlist[index];
    if(!track?.url)return showNotification('Сначала выберите песню.');
    selectedTrackForSave=track;openPlaylistSelect(true);
}
function saveTrackPayload(track){
    return {title:track.title,artist:track.artist,url:track.url,
        thumb:track.thumb||'',type:'audio'};
}
async function addToPlaylist(plId){
    if(playlistSavePending)return;
    const track=selectedTrackForSave;
    const pl=playlists.find(p=>String(p.id)===String(plId));
    if(!pl||!track?.url)return showNotification('Не удалось выбрать трек или плейлист.');
    if((pl.tracks||[]).some(t=>favoriteTrackMatches(t,track)))
        return showNotification('Эта песня уже есть в выбранном плейлисте.');
    setPlaylistSaveBusy(true);
    try{
        if(pl.type==='favorites'){
            await setTrackFavorite(track,true);
            if(isFavoriteTrack(track))closeModal('save-modal');
            return;
        }
        const response=await api('add_track',{playlist_id:plId,track:saveTrackPayload(track)});
        if(!response?.success)throw new Error(response?.error||'Не удалось добавить трек.');
        markOfflinePending(canonicalTrackUrl(track),true);
        queuePlaylistTrackOnDevice(track);
        closeModal('save-modal');
        const synced=await loadUserData(true);
        showNotification(synced?'Трек добавлен в «'+(pl.name||'Плейлист')+'»':
            'Трек сохранён на сервере. Синхронизация повторится при подключении.');
    }catch(error){showNotification(error?.message||'Ошибка добавления песни.');}
    finally{setPlaylistSaveBusy(false);}
}
async function createPlaylistWithTrack(rawName){
    if(playlistSavePending)return;
    const track=selectedTrackForSave,name=String(rawName||'').trim();
    if(!track?.url||!currentUser)return showNotification('Войдите в аккаунт и выберите песню.');
    if(!name)return showNotification('Введите название плейлиста.');
    setPlaylistSaveBusy(true);
    try{
        const created=await api('create_playlist',{name,type:'standard'});
        if(!created?.success||!created.id)throw new Error(created?.error||'Не удалось создать плейлист.');
        const added=await api('add_track',{playlist_id:created.id,track:saveTrackPayload(track)});
        if(!added?.success){
            await loadUserData(true);
            throw new Error(added?.error||'Плейлист создан, но песня не добавлена.');
        }
        closeModal('save-modal');
        markOfflinePending(canonicalTrackUrl(track),true);
        queuePlaylistTrackOnDevice(track);
        const synced=await loadUserData(true);
        showNotification(synced?'Новый плейлист создан, песня добавлена':
            'Плейлист и песня сохранены. Синхронизация повторится при подключении.');
    }catch(error){showNotification(error?.message||'Не удалось создать плейлист.');}
    finally{setPlaylistSaveBusy(false);}
}

function openMenu() {
    showDeviceCacheStatus();
    if (currentUser) {
        if (navigator.onLine === false) updatePlaylistSyncStatus('error', 'Нет сети · используем локальные плейлисты');
        document.getElementById('auth-section').style.display = 'none';
        document.getElementById('user-section').style.display = 'block';
        document.getElementById('user-name-disp').innerText = currentUser;
    } else {
        document.getElementById('auth-section').style.display = 'block';
        document.getElementById('user-section').style.display = 'none';
    }

    document.getElementById('menu-modal').classList.add('show');
    refreshAppVersionInfo();
}
function toggleAuthMode() { isRegMode = !isRegMode; const title = document.getElementById('auth-title'); const btn = document.querySelector('#auth-section button'); const toggle = document.querySelector('.auth-toggle'); if (isRegMode) { title.innerText = "РЕГИСТРАЦИЯ"; btn.innerText = "СОЗДАТЬ АККАУНТ"; toggle.innerText = "Уже есть аккаунт? Войти"; } else { title.innerText = "ВХОД"; btn.innerText = "ВОЙТИ"; toggle.innerText = "Нет аккаунта? Зарегистрироваться"; } }

async function handleAuth() {
    const nameEl = document.getElementById('auth-name');
    const passEl = document.getElementById('auth-pass');
    const submitBtn = document.getElementById('auth-submit-btn');
    const name = nameEl ? nameEl.value.trim() : '';
    const pass = passEl ? passEl.value : '';

    if(!name || !pass) {
        showNotification('Введите логин и пароль');
        return;
    }

    const action = isRegMode ? 'register' : 'login';
    const oldText = submitBtn ? submitBtn.innerHTML : '';

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + (isRegMode ? 'СОЗДАЁМ...' : 'ВХОД...');
    }

    try {
        const res = await api(action, { name: name, pass: pass });

        if (res && res.success) {
            // Сервер после регистрации сразу создаёт сессию, поэтому вход и
            // регистрация завершаются одинаково и без промежуточного тупика.
            currentUser = res.username || name;
            if (currentUser) {
                localStorage.setItem(LAST_DEVICE_USER_KEY, currentUser);
                if (IS_NATIVE_APP) {
                    localStorage.setItem(LAST_NATIVE_USER_KEY, currentUser);
                }
            }
            isRegMode = false;
            closeModal('menu-modal');

            if (res.theme) setTheme(res.theme, false);
            window.DAG_PROFILE_SYNC?.start(currentUser).catch(()=>{});
            await loadUserData();
            showNotification(action === 'register'
                ? 'Аккаунт создан. Вы вошли в Khaib Player.'
                : 'Добро пожаловать, ' + currentUser + '!');
            return;
        }

        showNotification((res && res.error) ? res.error : 'Не удалось выполнить вход.');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = isRegMode ? 'СОЗДАТЬ АККАУНТ' : 'ВОЙТИ';
        }
    }
}

// An unfinished bulk selection belongs only to the signed-in account.
function resetDeviceDownloadQueue(){
    offlineBuildSerial++;
    clearTimeout(nativeCacheRetryTimer);
    clearTimeout(webCacheRetryTimer);
    offlineBatch=null;
    nativeCacheQueue.length=0;nativeCacheQueuedUrls.clear();
    webCacheQueue.length=0;webCacheQueuedUrls.clear();
    webCacheAbortController?.abort();
}

async function handleLogout() {
    await api('logout');
    resetDeviceDownloadQueue();
    window.DAG_PROFILE_SYNC?.signOut();
    currentUser = null;
    localStorage.removeItem(LAST_DEVICE_USER_KEY);
    if (IS_NATIVE_APP) {
        localStorage.removeItem(LAST_NATIVE_USER_KEY);
    }
    playlists = [];
    playlist = [];
    updatePlayingHeart();
    switchTab('search');
    closeModal('menu-modal');
}

function preloadThemeImages() {
    // На магнитолах с ограниченной RAM не декодируем сразу пять изображений тем.
    const images = IS_NATIVE_APP
        ? [(colorThemes[localStorage.getItem('dag_theme')] || colorThemes.brown).img]
        : Object.values(colorThemes).map(theme => theme.img);
    images.forEach(src => { const img = new Image(); img.src = src; });
}
preloadThemeImages();

// Общая цветовая система интерфейса: один тон управляет ВСЕМИ поверхностями.
// Рассчитана на старые Android WebView (без CSS color-mix / OKLCH).
function hexRgb(color) {
    const normalized = String(color || '').replace('#', '');
    const hex = normalized.length === 3
        ? normalized.split('').map(ch => ch + ch).join('')
        : normalized;
    return [0, 2, 4].map(pos => parseInt(hex.slice(pos, pos + 2), 16) || 0);
}
function rgbHex(rgb) {
    return '#' + rgb.map(value => Math.max(0, Math.min(255, Math.round(value)))
        .toString(16).padStart(2, '0')).join('');
}
function blendThemeColors(base, tint, intensity) {
    const first = hexRgb(base);
    const second = hexRgb(tint);
    return rgbHex(first.map((v, i) => v * (1 - intensity) + second[i] * intensity));
}
function applyThemePalette(themeName) {
    const theme = colorThemes[themeName] || colorThemes.khaib;
    const root = document.documentElement;
    const main = theme.main;
    const bright = blendThemeColors(main, '#ffffff', .36);
    const middle = blendThemeColors(main, '#ffffff', .2);
    const mutedText = blendThemeColors('#a6b0b9', main, .14);
    const header = blendThemeColors('#141a20', main, .12);
    const shades = {
        '--accent-color': main,
        '--accent-dark': theme.dark,
        '--accent-rgb': theme.rgb,
        '--accent-glow': 'rgba(' + theme.rgb + ', .27)',
        '--main-color': main,
        '--dark-color': theme.dark,
        '--theme-rgb': theme.rgb,
        '--theme-bright': bright,
        '--theme-bright-rgb': hexRgb(bright).join(', '),
        '--theme-middle': middle,
        '--theme-page': blendThemeColors('#090c0f', main, .055),
        '--theme-body-a': blendThemeColors('#171c22', main, .12),
        '--theme-body-b': blendThemeColors('#0b1015', main, .085),
        '--theme-shell-a': blendThemeColors('#171d23', main, .18),
        '--theme-shell-b': blendThemeColors('#0c1014', main, .095),
        '--theme-header': header,
        '--theme-header-rgb': hexRgb(header).join(', '),
        '--theme-left-a': blendThemeColors('#171b20', main, .2),
        '--theme-left-b': blendThemeColors('#12171c', main, .12),
        '--theme-right-a': blendThemeColors('#10151a', main, .13),
        '--theme-right-b': blendThemeColors('#0c1115', main, .085),
        '--theme-modal-a': blendThemeColors('#222a30', main, .2),
        '--theme-modal-b': blendThemeColors('#13181d', main, .12),
        '--theme-surface': blendThemeColors('#20272d', main, .19),
        '--theme-surface-hover': blendThemeColors('#303a43', main, .23),
        '--theme-tile-top': blendThemeColors('#272d36', main, .33),
        '--theme-tile-bottom': blendThemeColors('#11171e', main, .13),
        '--theme-icon-surface': blendThemeColors('#252c35', main, .44),
        '--theme-icon-edge': blendThemeColors('#45515d', main, .42),
        '--theme-icon-text': blendThemeColors(bright, '#ffffff', .18),
        '--theme-control': blendThemeColors('#1b2229', main, .18),
        '--theme-control-hover': blendThemeColors('#313940', main, .22),
        '--theme-field': blendThemeColors('#141b20', main, .14),
        '--theme-field-focus': blendThemeColors('#1c242a', main, .17),
        '--theme-border': blendThemeColors('#35404b', main, .25),
        '--theme-outline': blendThemeColors('#47535c', main, .31),
        '--theme-muted': mutedText,
        '--theme-bright-text': blendThemeColors('#f1f5f8', main, .065),
        '--theme-on-accent': '#101317',
        '--bg-color': blendThemeColors('#0b0e11', main, .1),
        '--card-bg': blendThemeColors('#11161b', main, .15),
        '--panel-bg': blendThemeColors('#151b21', main, .17),
        '--border-color': blendThemeColors('#2a343d', main, .2),
        '--text-color': blendThemeColors('#f5f6f8', main, .055),
        '--text-muted': mutedText
    };
    Object.keys(shades).forEach(key => root.style.setProperty(key, shades[key]));
    // CSS rules for Khaib Player consume these shared dynamic tokens.
    const khTokens = {
        '--kh-rgb': theme.rgb,
        '--kh-rose': main,
        '--kh-rose-light': bright,
        '--kh-focus': 'rgba(' + theme.rgb + ', .48)',
        '--kh-line': 'rgba(' + theme.rgb + ', .22)',
        '--kh-glow': 'rgba(' + theme.rgb + ', .22)'
    };
    Object.entries(khTokens).forEach(([key,value]) => root.style.setProperty(key,value));
    root.dataset.dagTheme = themeName;
    // Visualizer preview follows the same applied palette (including Rainbow).
    if(typeof window!=='undefined'&&typeof Event!=='undefined')
        window.dispatchEvent?.(new Event('dag-theme-applied'));
    const meta = document.querySelector('meta[name="theme-color"]');
    // Use a visible, contrast-safe tint instead of the almost black 12% header.
    // The same color follows the browser toolbar and native Android status bar.
    const statusBarColor = blendThemeColors('#15111d', main, .48);
    if (meta) meta.setAttribute('content', statusBarColor);
    root.style.setProperty('--dag-status-bar-color', statusBarColor);
    // Match the native system bar to the active player palette.
    const barPlugin = window.Capacitor?.Plugins?.DAGCarMode;
    if (typeof barPlugin?.setStatusBarTheme === 'function') {
        const color = statusBarColor;
        if (window.dagLastStatusBarColor !== color) {
            window.dagLastStatusBarColor = color;
            Promise.resolve().then(() => barPlugin.setStatusBarTheme({color})).catch(() => {
                if (window.dagLastStatusBarColor === color) window.dagLastStatusBarColor = '';
            });
        }
    }
}

// On TEYES use a single lightweight timer; pause palette writes in background.
// One full hue circle takes the chosen number of seconds.
const RAINBOW_SPEED_KEY='dag_rainbow_cycle_seconds_v1';
let rainbowTimer=null;
function rainbowSpeedSeconds(){
    const value=Number(localStorage.getItem(RAINBOW_SPEED_KEY)||16);
    return Number.isFinite(value)?Math.max(4,Math.min(60,value)):16;
}
function rainbowRgb(hue){
    const h=((Number(hue)||0)%360+360)%360, s=.75, l=.53;
    const c=(1-Math.abs(2*l-1))*s;
    const x=c*(1-Math.abs((h/60)%2-1));
    const m=l-c/2;
    const sector=Math.floor(h/60);
    const parts=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][sector];
    return parts.map(value=>Math.round((value+m)*255));
}
function applyRainbowFrame(now=Date.now()){
    if(localStorage.getItem('dag_theme')!=='rainbow'||document.hidden)return;
    const seconds=rainbowSpeedSeconds();
    const hue=((now%(seconds*1000))/(seconds*1000))*360;
    const rgb=rainbowRgb(hue);
    const main=rgbHex(rgb);
    colorThemes.rainbow.main=main;
    colorThemes.rainbow.rgb=rgb.join(', ');
    colorThemes.rainbow.dark=blendThemeColors(main,'#111319',.45);
    document.documentElement.style.setProperty('--kh-logo-hue',Math.round(hue+12)+'deg');
    applyThemePalette('rainbow');
}
function stopRainbowCycle(){
    if(rainbowTimer!==null){clearInterval(rainbowTimer);rainbowTimer=null;}
}
function syncRainbowSpeedControl(){
    const visible=localStorage.getItem('dag_theme')==='rainbow';
    const panel=document.getElementById('rainbow-speed-control');
    if(panel)panel.hidden=!visible;
    const value=rainbowSpeedSeconds();
    const slider=document.getElementById('rainbow-speed-input');
    const label=document.getElementById('rainbow-speed-value');
    if(slider)slider.value=String(value);
    if(label)label.textContent=value+' с / круг';
}
function startRainbowCycle(){
    stopRainbowCycle();
    syncRainbowSpeedControl();
    if(localStorage.getItem('dag_theme')!=='rainbow')return;
    applyRainbowFrame();
    rainbowTimer=setInterval(()=>applyRainbowFrame(),180);
}
function setRainbowSpeed(value){
    const seconds=Number(value);
    if(!Number.isFinite(seconds)||seconds<4||seconds>60)return;
    localStorage.setItem(RAINBOW_SPEED_KEY,String(seconds));
    window.DAG_PROFILE_SYNC?.change('rainbow_speed',seconds);
    syncRainbowSpeedControl();
    if(localStorage.getItem('dag_theme')==='rainbow')applyRainbowFrame();
}
document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&localStorage.getItem('dag_theme')==='rainbow')applyRainbowFrame();
});

let themeLocalChangeEpoch=0;
let lastRemoteThemeCheckAt=0;
let remoteThemeCheckInFlight=null;
async function synchronizeProfileTheme(force=false) {
    if(!currentUser || navigator.onLine===false) return false;
    if(remoteThemeCheckInFlight) return remoteThemeCheckInFlight;
    const now=Date.now();
    if(!force && now-lastRemoteThemeCheckAt<60000) return false;
    lastRemoteThemeCheckAt=now;
    const username=currentUser;
    const epoch=themeLocalChangeEpoch;
    const promise=(async()=>{
        const remote=await api('check_auth');
        if(currentUser!==username || themeLocalChangeEpoch!==epoch) return false;
        if(remote?.logged_in && remote.username===username &&
            colorThemes[remote.theme]) {
            if(localStorage.getItem('dag_theme')!==remote.theme) {
                setTheme(remote.theme,false);
                console.info('DAGSTUDIO profile theme updated from server');
            }
            return true;
        }
        if(remote?.error) lastRemoteThemeCheckAt=0; // retry on next foreground
        return false;
    })();
    remoteThemeCheckInFlight=promise;
    try {return await promise;}
    finally {if(remoteThemeCheckInFlight===promise) remoteThemeCheckInFlight=null;}
}
function getKhaibThemeLogo() {
    const name = localStorage.getItem('dag_theme') || 'khaib';
    return (colorThemes[name] || colorThemes.khaib).logo;
}
function applyThemeLogos(themeName) {
    const theme = colorThemes[themeName] || colorThemes.khaib;
    const logo = theme.logo || colorThemes.khaib.logo;
    const placeholder = theme.img;
    // Only brand and placeholder images change. Do not overwrite a real
    // track's artwork in the player or downloaded playlists.
    document.querySelectorAll('img[data-khaib-brand], .khaib-inline-mark, .showcase-brand-icon, .vision-top-brand-art').forEach(image => {
        if (image.tagName === 'IMG') {
            if (image.getAttribute('src') !== logo) image.setAttribute('src',logo);
            image.dataset.khaibBrand = '1';
        }
    });
    document.querySelectorAll('img.theme-aware-thumb').forEach(image => {
        if (image.getAttribute('src') !== placeholder) image.setAttribute('src',placeholder);
    });
    const cover = document.getElementById('cover-img');
    if (cover) {
        const current = (cover.getAttribute('src') || '').split('?')[0].replace(/^\//,'');
        const placeholders = Object.values(colorThemes).map(entry=>entry.img);
        if (!current || placeholders.includes(current)) cover.setAttribute('src',placeholder);
    }
    document.querySelectorAll('link[rel="icon"]').forEach(icon => {
        icon.setAttribute('href','/'+logo);
        icon.setAttribute('type','image/svg+xml');
    });
    const touch = document.querySelector('link[rel="apple-touch-icon"]');
    if (touch) touch.setAttribute('href','/'+placeholder);
}
if (typeof window !== 'undefined') {
    window.getKhaibThemeLogo = getKhaibThemeLogo;
    window.applyThemeLogos = applyThemeLogos;
}

function setTheme(themeName, save = true) {
    if(themeName === 'brown') themeName = 'khaib';
    if(!colorThemes[themeName]) return;
    const t = colorThemes[themeName]; const root = document.documentElement;
    applyThemePalette(themeName);

    applyThemeLogos(themeName);

    localStorage.setItem('dag_theme', themeName);
    startRainbowCycle();
    if(save && currentUser) {
        // A slow response from an older sync must not replace a recent local choice.
        themeLocalChangeEpoch++;
        api('update_theme', {theme: themeName}).then(response => {
            if(response?.error) {
                console.warn('Theme sync to profile failed:', response.error);
                showNotification('Цвет изменён на устройстве, но не сохранён в профиле. Проверьте сеть.');
            }
        }).catch(error => console.warn('Theme sync unavailable:', error));
    }
    document.querySelectorAll('.theme-dot[data-theme]').forEach(btn => {
        const selected = btn.dataset.theme === themeName;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
}

function loadTheme() {
    const marker = 'khaib_brand_applied_v1';
    if(localStorage.getItem(marker) !== '1') {localStorage.setItem(marker,'1');localStorage.setItem('dag_theme','khaib');}
    setTheme(localStorage.getItem('dag_theme') || 'khaib', false);
}

loadTheme();

window.openMenu = openMenu;
window.toggleAuthMode = toggleAuthMode;
window.handleAuth = handleAuth;
window.handleLogout = handleLogout;

['auth-name', 'auth-pass'].forEach(function(id) {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('keydown', function(event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                handleAuth();
            }
        });
    }
});

checkAuth();

// Any foreground device (PC, PWA, Android/TEYES, iOS) sees the same account.
// Keep this small: never restart music, switch playlists or load audio here.
let lastForegroundProfileRefresh=0;
const refreshForegroundProfile=async()=>{
    if(!currentUser||navigator.onLine===false)return;
    if(Date.now()-lastForegroundProfileRefresh<30000)return;
    lastForegroundProfileRefresh=Date.now();
    await Promise.all([
        synchronizeProfileTheme(true),
        window.DAG_PROFILE_SYNC?.refresh(true),
        loadUserData(true)
    ]);
};
window.addEventListener('dag-native-state',event=>{
    if(event.detail?.isActive)refreshForegroundProfile().catch(()=>{});
});
document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)refreshForegroundProfile().catch(()=>{});
});
window.addEventListener('focus',()=>refreshForegroundProfile().catch(()=>{}));
window.addEventListener('online',()=>refreshForegroundProfile().catch(()=>{}));
setInterval(()=>{
    if(!document.hidden&&currentUser&&navigator.onLine!==false){
        synchronizeProfileTheme().catch(()=>{});
        window.DAG_PROFILE_SYNC?.refresh().catch(()=>{});
    }
},90000);

// Native installer reports actual download/verification progress. This is
// cosmetic only: a success message comes from the Android system installer.
window.addEventListener('dag-apk-update-progress', function(event) {
    if (!IS_NATIVE_APP || NATIVE_PLATFORM !== 'android') return;
    const update = event.detail || {};
    const percent = Number(update.percent);
    const suffix = Number.isFinite(percent) && percent >= 0
        ? ' ' + Math.max(0, Math.min(100, Math.round(percent))) + '%' : '';
    const states = {
        downloading: 'Загружаем APK…',
        retrying: 'Повторяем загрузку…',
        verifying: 'Проверяем APK…',
        installing: 'Открываем установку…'
    };
    const label = states[String(update.state || '')];
    if (!label) return;
    if (explicitApkDownloadBusy) {
        setApkDownloadLabel(label + (update.state === 'downloading' ? suffix : ''), true);
        return;
    }
    setManualUpdateButtonState('is-checking', label + (update.state === 'downloading' ? suffix : ''));
    const apply = document.getElementById('app-update-apply-btn');
    if (apply && updateActionInProgress) apply.textContent = label + (update.state === 'downloading' ? suffix : '');
});

// Site, installed PWA and Android share the same visible update dialog.
// A foreground refresh is only a version check; no music is interrupted.
setTimeout(() => offerNativeUpdateOnLaunch(true).catch(() => {}), 3000);
setInterval(() => {
    if (!document.hidden) offerNativeUpdateOnLaunch().catch(() => {});
}, DAG_UPDATE_POLL_MS);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) offerNativeUpdateOnLaunch(true).catch(() => {});
});
window.addEventListener('online', () => offerNativeUpdateOnLaunch(true).catch(() => {}));
window.addEventListener('focus', () => offerNativeUpdateOnLaunch().catch(() => {}));
if (IS_NATIVE_APP) {
    window.addEventListener('dag-native-state', event => {
        if (event.detail?.isActive)
            offerNativeUpdateOnLaunch(true).catch(() => {});
    });
}
if (IS_NATIVE_APP) {
    // Никаких фоновых OTA-скачиваний и updater.set() по таймеру или при возврате
    // из сна магнитолы: OTA запускается только кнопкой меню.
    window.addEventListener('dag-android-back', function() {
        const overlays = Array.from(document.querySelectorAll('.modal-overlay.show'));
        if (overlays.length) closeModal(overlays[overlays.length - 1].id);
        else if (document.getElementById('track-manager-modal')?.classList.contains('show')) closeModal('track-manager-modal');
        else if (currentTab !== 'search') switchTab('search');
        // Главное окно не закрываем по случайной аппаратной кнопке "Назад".
    });
}
