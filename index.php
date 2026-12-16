<!DOCTYPE html>
<html lang="ru" class="studio-booting">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Khaib Player</title>
    <meta name="theme-color" content="#151118">
    <meta name="application-name" content="Khaib Player">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="referrer" content="no-referrer">
    <meta name="dag-build-commit" content="__DAG_BUILD_COMMIT__">
    <script>(function(){
        var logos={khaib:'khaib-mark.svg',red:'khaib-mark-red.svg',green:'khaib-mark-green.svg',blue:'khaib-mark-blue.svg',purple:'khaib-mark-purple.svg',rainbow:'khaib-mark.svg'};
        var rgb={khaib:'183,115,128',red:'185,99,113',green:'114,156,131',blue:'115,148,184',purple:'157,133,181',rainbow:'183,115,128'};
        var accent={khaib:'#B77380',red:'#B96371',green:'#729C83',blue:'#7394B8',purple:'#9D85B5',rainbow:'#B77380'};
        var name='khaib';
        try{
            if(localStorage.getItem('khaib_brand_applied_v1')!=='1'){
                localStorage.setItem('khaib_brand_applied_v1','1');
                localStorage.setItem('dag_theme','khaib');
            }
            name=localStorage.getItem('dag_theme')||'khaib';
        }catch(e){}
        if(!logos[name])name='khaib';
        var root=document.documentElement;
        root.dataset.dagTheme=name;
        // Set the iPhone layout before first paint, including Home Screen launches.
        if (/iPhone|iPod/i.test(navigator.userAgent)) {
            root.classList.add('dag-iphone');
            if (navigator.standalone || root.classList.contains('native-app') ||
                window.matchMedia('(display-mode: standalone)').matches) {
                root.classList.add('dag-iphone-app');
            }
        }
        // Older APKs still use a CSS inset; a new APK reserves it natively.
        if (/Android/i.test(navigator.userAgent) && (root.classList.contains('native-app') || /DAGSTUDIO-NATIVE/i.test(navigator.userAgent))) {
            root.classList.add('dag-android-shell');
            if (!root.style.getPropertyValue('--dag-status-inset-top')) root.style.setProperty('--dag-status-inset-top','24px');
        }
        root.style.setProperty('--kh-boot-logo','url("images/'+logos[name]+'")');
        root.style.setProperty('--kh-boot-rgb',rgb[name]);
        root.style.setProperty('--kh-boot-accent',accent[name]);
        var statusColor='rgb('+rgb[name].split(',').map(function(channel,i){
            return Math.round([21,17,29][i]*.52+Number(channel)*.48);
        }).join(',')+')';
        root.style.setProperty('--dag-status-bar-color',statusColor);
        document.querySelector('meta[name="theme-color"]').setAttribute('content',statusColor);
    })();</script>
    <link rel="manifest" href="/manifest.json?v=2218">
    <link rel="icon" type="image/png" sizes="512x512" href="/images/faviconch.png?v=kh1">
    <link rel="icon" type="image/png" sizes="192x192" href="/images/icon-192.png?v=kh1">
    
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="Khaib Player">
    <link rel="apple-touch-icon" sizes="180x180" href="/images/faviconch.png?v=kh1">
    
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <!-- Text fonts are optional; every icon font is hosted locally. -->
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&family=Manrope:wght@400;500;600;700;800&family=Oswald:wght@400;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
    <!-- Icons bundled locally: no CDN or DNS dependency for Android/PWA. -->
    <link rel="stylesheet" href="vendor/fontawesome/css/all.min.css?v=6722">
    
    <link rel="preload" href="style.css?v=2229" as="style">
    <link rel="stylesheet" href="style.css?v=2229">
    <link rel="stylesheet" href="modern.css?v=16">
    <link rel="stylesheet" href="studio.css?v=6">
    <link rel="stylesheet" href="studio-next.css?v=23">
    <link rel="stylesheet" href="studio-touch.css?v=12">
    <link rel="stylesheet" href="studio-vision.css?v=19">
    <link rel="stylesheet" href="studio-sidebar-modern.css?v=13">
    <link rel="stylesheet" href="search-polish.css?v=1">
    <link rel="stylesheet" href="khaib-theme.css?v=6">
    <style>
        /* A translucent iPhone status bar can initially report a zero inset.
           Use a minimum only in portrait app mode. Safari's own toolbar
           already reserves space. All player controls share this one inset. */
        html.dag-iphone{
            --dag-status-inset-top:max(env(safe-area-inset-top,0px),
                env(safe-area-max-inset-top,0px),var(--dag-iphone-min-top,0px));
        }
        @media (orientation:portrait){
            html.dag-iphone-app{--dag-iphone-min-top:20px}
        }
        @media (orientation:portrait) and (max-aspect-ratio:1/2){
            html.dag-iphone-app{--dag-iphone-min-top:59px}
        }
        html.dag-iphone .main-container.vision-ui>.vision-player-back{
            position:fixed!important;
            top:calc(12px + var(--dag-status-inset-top))!important;
        }
        html.dag-iphone .playlist-editor-page .playlist-editor-shell{
            padding-top:calc(10px + var(--dag-status-inset-top))!important;
            padding-left:calc(12px + env(safe-area-inset-left,0px))!important;
            padding-right:calc(12px + env(safe-area-inset-right,0px))!important;
        }
        @media (max-width:768px){
            html.dag-iphone #menu-modal.showcase-settings-page.show{
                padding-top:var(--dag-status-inset-top)!important;
                box-sizing:border-box!important;
            }
            html.dag-iphone .main-container.vision-ui.showcase-wave-only>.vision-wave-genre-panel{
                left:calc(8px + env(safe-area-inset-left,0px))!important;
                right:calc(8px + env(safe-area-inset-right,0px))!important;
            }
        }
        /* OTA compatibility for installed Android APKs without native top padding.
           The independent floor cannot be overwritten by a zero inset from old firmware. */
        html.dag-android-shell:not([data-dag-native-top-reserved]){
            --dag-legacy-top: max(32px, var(--dag-status-inset-top, 0px), env(safe-area-inset-top, 0px));
        }
        html.dag-android-shell:not([data-dag-native-top-reserved]) .main-container.studio-showcase.vision-ui>.showcase-sidebar{
            padding-top:calc(10px + var(--dag-legacy-top))!important;
        }
        html.dag-android-shell:not([data-dag-native-top-reserved]) .main-container.studio-showcase.vision-ui .vision-topbar{
            padding-top:calc(10px + var(--dag-legacy-top))!important;
        }
        html.dag-android-shell:not([data-dag-native-top-reserved]) #menu-modal.showcase-settings-page.show>.menu-modal-box{
            padding-top:var(--dag-legacy-top)!important;
        }
        html.dag-android-shell:not([data-dag-native-top-reserved]) .main-container.studio-showcase.vision-ui>.vision-player-back{
            top:calc(12px + var(--dag-legacy-top))!important;
        }
        html.studio-booting .main-container{visibility:hidden!important}
        #studio-boot-splash{display:none}
        html.studio-booting #studio-boot-splash{
            display:grid;position:fixed;inset:0;z-index:10000;
            justify-items:center;align-content:center;gap:14px;padding:24px;
            background:radial-gradient(circle at 50% 38%,rgba(var(--kh-boot-rgb,183,115,128),.13),transparent 46%),#100f14;
            color:#f8f5fa;text-align:center;font:800 1.12rem Inter,Arial,sans-serif;letter-spacing:.075em
        }
        html.studio-booting #studio-boot-splash:before{
            content:"";display:block;width:92px;height:92px;margin-bottom:8px;
            background:var(--kh-boot-logo,url("images/khaib-mark.svg")) center/contain no-repeat
        }
        #studio-boot-splash span{color:var(--kh-boot-accent,#b77380);font-size:.75rem;font-weight:600;letter-spacing:.025em;max-width:330px;line-height:1.6}
        #studio-boot-splash button{padding:12px 22px;border:1px solid var(--kh-boot-accent,#b77380);border-radius:12px;background:#201c24;color:#fff;font:700 14px Inter,Arial,sans-serif}
        #studio-boot-splash button[hidden]{display:none!important}
    </style>
    <script>(function(){
        var done=false;
        function reveal(){
            if(done)return;
            if(!document.querySelector('.main-container.vision-ui .vision-topbar')||
               !document.getElementById('vision-home-hero'))return;
            done=true;document.documentElement.classList.remove('studio-booting');
        }
        window.addEventListener('dag-vision-ready',reveal);
        document.addEventListener('DOMContentLoaded',reveal);
        setTimeout(function(){
            if(done)return;
            reveal();if(done)return;
            var label=document.querySelector('#studio-boot-splash span');
            var button=document.getElementById('studio-boot-retry');
            if(label)label.textContent='Не удалось загрузить интерфейс. Проверьте соединение и повторите попытку.';
            if(button)button.hidden=false;
        },14000);
    })();</script>
</head>
<body>

<audio id="main-audio" playsinline preload="auto"></audio>
<div id="studio-boot-splash" role="status" aria-label="Загружается плеер">Khaib Player<span>Подготавливаем вашу музыку…</span><button id="studio-boot-retry" type="button" onclick="location.reload()" hidden>Повторить загрузку</button></div>

<div class="main-container">
    
    <div class="header-overlay">
        <div class="header-left">
            <div class="brand-display"><img src="images/khaib-mark.svg" alt="" class="khaib-inline-mark" data-khaib-brand="1"><span>Khaib</span><em>Player</em></div>
        </div>
        
        <div class="header-center"></div>

        <div class="header-right">
            <button class="icon-btn header-eq-btn" onclick="openEqualizer()" type="button" aria-label="Эквалайзер" title="Эквалайзер"><i class="fas fa-sliders"></i></button>
            <button id="studio-header-wave" class="studio-top-btn studio-wave-btn" type="button" onclick="openStudioWave()" title="Слушать Мою волну" aria-label="Моя волна"><i class="fas fa-wave-square" aria-hidden="true"></i><span>МОЯ ВОЛНА</span></button>
            <button id="studio-header-likes" hidden type="button" onclick="openStudioLikes()" aria-label="Архив избранного" aria-pressed="false">Архив</button>
            <button class="pl-select-btn header-playlists-btn" id="btn-pl-select" onclick="openPlaylistSelect()" type="button" aria-label="Плейлисты" title="Плейлисты">
                <i class="fas fa-folder-open" aria-hidden="true"></i><span class="header-playlists-label">ПЛЕЙЛИСТЫ</span>
            </button>
            <button class="icon-btn header-mixes-btn" id="header-mixes-btn" onclick="openQuickMixes()" type="button" aria-label="Музыкальные подборки" aria-haspopup="dialog" aria-controls="quick-mixes-modal" aria-expanded="false" title="Подборки"><i class="fas fa-layer-group"></i></button>
            <button class="mobile-menu-btn" onclick="openMenu()" aria-label="Меню"><i class="fas fa-bars"></i></button>
            <button class="menu-btn" onclick="openMenu()" aria-label="Профиль"><i class="fas fa-user"></i></button>
        </div>
    </div>

    <!-- ЛЕВАЯ ЧАСТЬ (ПЛЕЕР) -->
    <div class="left-col">
        <div class="visual-container">
            <div class="loader-overlay" id="loader-overlay"><div class="spinner"></div></div>
            <div class="vinyl-wrapper" id="vinyl-view"><div class="vinyl-img"><img src="images/cover.png" alt="Обложка" id="cover-img"></div>
                <button type="button" class="vinyl-wave-play" id="vinyl-wave-play" onclick="openStudioWave()" aria-label="Запустить Мою волну" title="Слушать Мою волну"><i class="fas fa-play" aria-hidden="true"></i></button>
            </div>
        </div>

        <div class="track-info-display">
            <div class="np-title" id="track-title">ВЫБЕРИТЕ ТРЕК</div>
            <div class="np-artist" id="track-artist">Khaib Player</div>
            <button type="button" id="wave-download-btn" class="now-playing-heart" onclick="event.stopPropagation(); downloadPlayingTrackOffline()" disabled
                title="Скачать для офлайна" aria-label="Скачать текущую песню для офлайна"><i class="fas fa-download" aria-hidden="true"></i></button>
            <div class="wave-track-tools" role="group" aria-label="Действия с текущей песней">
                <button type="button" id="wave-add-playlist-btn" class="wave-add-playlist-btn"
                    onclick="event.stopPropagation(); saveWavePlayingTrack()" aria-label="Добавить текущую песню в плейлист"
                    title="Добавить в плейлист" hidden disabled><i class="fas fa-plus" aria-hidden="true"></i></button>
            </div>
        </div>
        
        <div class="progress-area" id="prog-area">
            <div class="progress-bar-wrap"><div class="progress-buffer" id="prog-buffer"></div><div class="progress-current" id="prog-current"></div></div>
            <div class="time-display"><span id="curr-time">0:00</span><span id="dur-time">0:00</span></div>
        </div>
        
        <div class="main-btns">
            <button class="c-btn" id="btn-shuffle" aria-label="Перемешать"><i class="fas fa-shuffle"></i></button>
            <button class="c-btn" id="btn-prev" aria-label="Предыдущий"><i class="fas fa-backward-step"></i></button>
            <button class="play-btn" id="btn-play" onclick="togglePlay()" aria-label="Плей/Пауза"><i class="fas fa-play"></i></button>
            <button class="c-btn" id="btn-next" aria-label="Следующий"><i class="fas fa-forward-step"></i></button>
            <button class="c-btn" id="btn-repeat" aria-label="Повтор"><i class="fas fa-repeat"></i></button>
        </div>
    </div>

    <!-- ПРАВАЯ ЧАСТЬ (СПИСКИ) -->
    <div class="right-col" id="right-col-container">
        <div class="right-col-header">
            <button class="tab-btn active" id="tab-search-btn" onclick="switchTab('search')" aria-label="Поиск музыки" title="Поиск музыки">
                <i class="fas fa-search" aria-hidden="true"></i>
            </button>
            <button type="button" class="queue-toggle-btn" id="smart-shuffle-btn" onclick="toggleShuffle()" title="Перемешать треки плейлиста" aria-label="Перемешать треки плейлиста"><i class="fas fa-shuffle" aria-hidden="true"></i></button>
        </div>

        <div id="ios-install-banner" class="ios-install-banner" hidden role="region" aria-label="Установка на iPhone">
            <span class="ios-banner-icon"><i class="fab fa-apple"></i></span>
            <span class="ios-banner-copy"><strong>Khaib Player на iPhone</strong><small>Установи на экран «Домой»</small></span>
            <button type="button" class="ios-banner-action" onclick="showIOSInstallGuide()">Как установить</button>
            <button type="button" class="ios-banner-close" onclick="dismissIOSInstallBanner()" aria-label="Скрыть"><i class="fas fa-xmark"></i></button>
        </div>
        <div id="quick-mix-status" class="quick-mix-status" role="status" aria-live="polite" hidden></div>
        <div class="search-container-wrap" id="search-container-box" role="search" aria-label="Поиск музыки">
            <div class="dag-search-heading"><span>МУЗЫКАЛЬНЫЙ ПОИСК</span><small>Muzofond · MuzRecord · Hitmos · MuzPace</small></div>
            <div class="dag-search-field">
                <i class="fas fa-magnifying-glass dag-search-glass" aria-hidden="true"></i>
                <input type="search" id="search-input" class="search-input" name="dag_music_query" placeholder="Песня, исполнитель или плейлист" value="" autocomplete="off" data-lpignore="true" data-1p-ignore="true" autocapitalize="none" spellcheck="false" enterkeyhint="search" aria-label="Поиск трека или исполнителя" aria-controls="search-history">
                <button type="button" id="search-clear-btn" class="dag-search-clear" aria-label="Очистить поиск" hidden><i class="fas fa-xmark" aria-hidden="true"></i></button>
                <button type="button" id="search-history-btn" class="dag-search-history-toggle" title="Последние запросы" aria-label="Показать последние 8 запросов" aria-controls="search-history" aria-expanded="false"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i></button>
            </div>
            <div id="search-history" class="search-suggestions dag-search-history" role="region" aria-label="История поиска" hidden></div>
        </div>
        
        <div class="active-pl-label" id="active-tab-name"></div>
        <div class="playlist-download-bar" id="playlist-download-bar" hidden>
            <button type="button" onclick="preparePlaylistDownload()"><i class="fas fa-download"></i> Скачать плейлист</button>
            <span id="playlist-download-state">Для офлайн-прослушивания</span>
        </div>

        <div class="playlist-area" id="playlist-container">
            <div style="text-align:center; padding:40px; color:#444;" id="empty-msg">...</div>
        </div>
    </div>
</div>

<!-- МОДАЛЬНЫЕ ОКНА -->
<div id="ios-install-modal" class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="ios-install-title" onclick="if(event.target===this)closeModal('ios-install-modal')">
  <div class="modal-box ios-install-modal-box">
    <button type="button" class="modal-close" onclick="closeModal('ios-install-modal')" aria-label="Закрыть">&times;</button>
    <div class="ios-install-heading">
      <div class="ios-install-logo"><i class="fab fa-apple"></i></div>
      <div><span class="quick-mixes-eyebrow">Khaib Player</span>
        <h3 class="modal-title" id="ios-install-title">На экран iPhone</h3>
        <p>Как приложение — без IPA и без App Store.</p></div>
    </div>
    <p id="ios-install-other-browser" class="ios-install-other-browser" hidden>Для простого и надёжного способа открой pl.khaib.ru в Safari на iPhone.</p>
    <div class="ios-install-steps">
      <div class="ios-install-step"><b>1</b><span><strong>Открой pl.khaib.ru в Safari</strong><small>На своём iPhone или iPad.</small></span></div>
      <div class="ios-install-step"><b>2</b><span><strong>Нажми «Поделиться» <i class="fas fa-arrow-up-from-bracket"></i></strong><small>Квадрат со стрелкой в панели Safari.</small></span></div>
      <div class="ios-install-step"><b>3</b><span><strong>Выбери «На экран Домой»</strong><small>При необходимости прокрути список. Затем «Добавить».</small></span></div>
    </div>
    <p class="ios-install-disclaimer"><i class="fas fa-circle-info"></i> С иконки плеер запускается без обычной панели Safari. Фоновая работа и кэш ограничиваются возможностями iOS.</p>
    <button type="button" class="modal-btn btn-primary" onclick="closeModal('ios-install-modal')">ПОНЯТНО</button>
  </div>
</div>
<!-- Подборки собраны в одну кнопку около эквалайзера: без длинной полосы над поиском. -->
<div id="quick-mixes-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true" aria-labelledby="quick-mixes-title">
    <div class="modal-box quick-mixes-modal-box">
        <button type="button" class="modal-close" onclick="closeModal('quick-mixes-modal')" aria-label="Закрыть подборки">&times;</button>
        <div class="quick-mixes-heading">
            <div class="quick-mixes-logo" aria-hidden="true"><i class="fas fa-layer-group"></i></div>
            <div>
                <div class="quick-mixes-eyebrow">KHAIB RADIO</div>
                <h3 class="modal-title" id="quick-mixes-title">ПОДБОРКИ</h3>
                <p class="quick-mixes-intro">Выбери подборку — сразу включим музыку, без дополнительных экранов.</p>
            </div>
        </div>
        <div class="quick-mixes-grid" id="quick-mixes">
            <button type="button" class="quick-mix-btn" data-mix="caucasus" onclick="startQuickMix('caucasus')">
                <span class="mix-icon" aria-hidden="true"><i class="fas fa-mountain"></i></span>
                <span class="mix-copy"><strong>Кавказские</strong><small>Свежие песни Кавказа</small></span>
                <i class="fas fa-play mix-arrow" aria-hidden="true"></i></button>
            <button type="button" class="quick-mix-btn" data-mix="russian" onclick="startQuickMix('russian')">
                <span class="mix-icon" aria-hidden="true"><i class="fas fa-music"></i></span>
                <span class="mix-copy"><strong>Русские</strong><small>Русские новинки</small></span>
                <i class="fas fa-play mix-arrow" aria-hidden="true"></i></button>
            <button type="button" class="quick-mix-btn" data-mix="foreign" onclick="startQuickMix('foreign')">
                <span class="mix-icon" aria-hidden="true"><i class="fas fa-globe"></i></span>
                <span class="mix-copy"><strong>Зарубежные</strong><small>Свежие мировые песни</small></span>
                <i class="fas fa-play mix-arrow" aria-hidden="true"></i></button>
            <button type="button" class="quick-mix-btn" data-mix="charts" onclick="startQuickMix('charts')">
                <span class="mix-icon" aria-hidden="true"><i class="fas fa-bolt"></i></span>
                <span class="mix-copy"><strong>Новые релизы</strong><small>Сначала самые свежие</small></span>
                <i class="fas fa-play mix-arrow" aria-hidden="true"></i></button>
        </div>
        <div class="quick-mixes-footer"><i class="fas fa-headphones" aria-hidden="true"></i> Новинки с подтверждёнными датами идут первыми. Если источник не сообщает дату выпуска, она остаётся неизвестной.</div>
    </div>
</div>

<!-- Read-only version check; installation starts only after an explicit tap. -->
<div id="app-update-modal" class="modal-overlay dag-update-overlay" role="dialog" aria-modal="true" aria-labelledby="app-update-title" aria-describedby="app-update-available-message">
    <div class="modal-box dag-update-box">
        <div class="dag-update-glyph"><i class="fas fa-rotate" aria-hidden="true"></i></div>
        <span class="dag-update-kicker">Khaib Player</span>
        <h3 id="app-update-title">Доступно обновление</h3>
        <p id="app-update-available-message">Опубликована новая версия плеера.</p>
        <div id="app-update-available-version" class="dag-update-version"></div>
        <div class="dag-update-actions">
            <button type="button" class="dag-update-later" onclick="dismissAvailableAppUpdate()">Позже</button>
            <button type="button" id="app-update-apply-btn" class="dag-update-apply" onclick="applyAvailableAppUpdate()">Обновить</button>
        </div>
    </div>
</div>

<div id="alert-modal" class="modal-overlay"><div class="modal-box"><span class="modal-close" onclick="closeModal('alert-modal')">&times;</span><h3 class="modal-title">УВЕДОМЛЕНИЕ</h3><p style="color:#ccc; margin-bottom:30px; font-size:1.1rem; line-height:1.5;" id="alert-msg">Сообщение</p><button class="modal-btn btn-primary" onclick="closeModal('alert-modal')">OK</button></div></div>
<div id="confirm-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true"><div class="modal-box"><button type="button" class="modal-close" onclick="closeModal('confirm-modal')" aria-label="Закрыть подтверждение">&times;</button><h3 class="modal-title">ПОДТВЕРЖДЕНИЕ</h3><p style="color:#ccc; margin-bottom:30px; font-size:1.1rem;" id="confirm-msg">Вы уверены?</p><div style="display:flex; gap:15px;"><button class="modal-btn btn-danger" onclick="closeModal('confirm-modal')">НЕТ</button><button class="modal-btn btn-primary" id="confirm-btn-yes">ДА</button></div></div></div>

<div id="menu-modal" class="modal-overlay">
    <div class="modal-box menu-modal-box">
        <div class="menu-modal-heading">
            <button type="button" class="showcase-settings-back" onclick="closeModal('menu-modal')" aria-label="Вернуться к плееру"><i class="fas fa-arrow-left"></i><span>К музыке</span></button>
            <div class="showcase-settings-title"><span>Khaib Player</span><strong>Настройки</strong></div>
            <button type="button" class="modal-close showcase-settings-close" onclick="closeModal('menu-modal')" aria-label="Закрыть настройки"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </div>
        <div class="menu-layout">
            <section class="menu-account-column" aria-label="Профиль"><div class="menu-column-label">Профиль и плейлисты</div>
                <div id="auth-section">
            <h3 class="modal-title" id="auth-title">ВХОД</h3>
            <div class="auth-form">
                <div class="auth-group"><input type="text" id="auth-name" name="username" autocomplete="username" class="auth-input" placeholder="Ваш логин"><i class="fas fa-user auth-icon"></i></div>
                <div class="auth-group"><input type="password" id="auth-pass" name="password" autocomplete="current-password" class="auth-input" placeholder="Ваш пароль"><i class="fas fa-lock auth-icon"></i></div>
                <button id="auth-submit-btn" class="modal-btn btn-primary" onclick="handleAuth()">ВОЙТИ</button>
                <div class="auth-toggle" onclick="toggleAuthMode()">Нет аккаунта? Зарегистрироваться</div>
            </div>
        </div>
        
        <div id="user-section" style="display:none;">
            <div class="user-card"><div class="user-avatar"><i class="fas fa-user"></i></div><div class="user-details"><div class="user-name" id="user-name-disp">USER</div><div class="user-status">KHAIB MEMBER</div></div></div>
            <button class="menu-list-btn" onclick="openManagePlaylists()"><i class="fas fa-list"></i> Управление плейлистами</button>
            <button id="playlist-sync-btn" class="menu-list-btn" onclick="manualSyncPlaylists()" type="button"><i class="fas fa-arrows-rotate"></i><span>Синхронизировать профиль и плейлисты</span></button>
            <div id="playlist-sync-status" class="playlist-sync-status" role="status" aria-live="polite">Плейлисты сохранены на устройстве</div>
            <div id="profile-sync-status" class="playlist-sync-status" role="status" aria-live="polite">Настройки профиля доступны после входа в аккаунт</div>
            <button class="modal-btn btn-dark" onclick="handleLogout()" style="margin-top:25px;">ВЫЙТИ ИЗ АККАУНТА</button>
        </div>
                <div class="menu-playback-group" aria-label="Музыкальные предпочтения">
                    <div class="menu-column-label">Музыкальные предпочтения</div>
                    <button type="button" class="menu-list-btn" id="showcase-equalizer" onclick="openEqualizer()"><i class="fas fa-sliders" aria-hidden="true"></i> Эквалайзер</button>
                    <button type="button" class="menu-list-btn" onclick="dislikeCurrentTrack()"><i class="fas fa-thumbs-down"></i> Не нравится текущая песня</button>
                    <button type="button" class="menu-list-btn" onclick="tasteReset()"><i class="fas fa-eraser"></i> Сбросить музыкальные предпочтения</button>
                    <button type="button" class="menu-list-btn smart-radio-toggle" id="smart-radio-menu-btn"
                            onclick="toggleSmartRadio()" aria-pressed="true" title="Автоматически подбирать похожие песни после плейлиста">
                        <i class="fas fa-wand-magic-sparkles"></i> <span id="smart-radio-menu-label">Умное продолжение: включено</span>
                    </button>
                </div>
            </section>
            <section class="menu-action-column" aria-label="Оформление и приложение">
                <div class="theme-selector-wrapper">
                    <div class="theme-lbl">
                        <span class="theme-label-kicker"><i class="fas fa-palette" aria-hidden="true"></i> ПЕРСОНАЛИЗАЦИЯ</span>
                        <strong>Оформление плеера</strong>
                        <span>Выбери атмосферу — логотип, кнопки и визуализация изменятся вместе с цветом</span>
                    </div>
                    <div class="theme-current-summary" aria-live="polite" aria-atomic="true">
                        <span class="theme-current-orb" aria-hidden="true"></span>
                        <span>Сейчас выбрана тема <strong id="player-theme-current">Khaib</strong></span>
                        <i class="fas fa-check-circle" aria-hidden="true"></i>
                    </div>
                    <div class="theme-options" role="group" aria-label="Цветовая тема плеера">
                        <button type="button" class="theme-dot theme-choice theme-choice-khaib" data-theme="khaib" onclick="setTheme('khaib')" aria-label="Фирменная бордовая тема Khaib" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Khaib</strong><small class="theme-choice-note">Фирменный</small>
                        </button>
                        <button type="button" class="theme-dot theme-choice theme-choice-red" data-theme="red" onclick="setTheme('red')" aria-label="Тема Рубин, рубиновый цвет" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark-red.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Рубин</strong><small class="theme-choice-note">Тёплый акцент</small>
                        </button>
                        <button type="button" class="theme-dot theme-choice theme-choice-green" data-theme="green" onclick="setTheme('green')" aria-label="Тема Шалфей, зелёный цвет" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark-green.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Шалфей</strong><small class="theme-choice-note">Мягкий зелёный</small>
                        </button>
                        <button type="button" class="theme-dot theme-choice theme-choice-blue" data-theme="blue" onclick="setTheme('blue')" aria-label="Тема Сталь, стальной синий" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark-blue.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Сталь</strong><small class="theme-choice-note">Холодный синий</small>
                        </button>
                        <button type="button" class="theme-dot theme-choice theme-choice-purple" data-theme="purple" onclick="setTheme('purple')" aria-label="Тема Слива, лиловый цвет" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark-purple.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Слива</strong><small class="theme-choice-note">Нежный лиловый</small>
                        </button>
                        <button type="button" class="theme-dot theme-choice theme-choice-rainbow" data-theme="rainbow" onclick="setTheme('rainbow')" aria-label="Тема Радуга, плавная автоматическая смена цветов" aria-pressed="false">
                            <span class="theme-choice-visual" aria-hidden="true"><span class="theme-choice-glow"></span><img class="theme-choice-mark" src="images/khaib-mark.svg" alt="" loading="lazy" decoding="async"><span class="theme-choice-wave"><b></b><b></b><b></b><b></b><b></b></span></span>
                            <strong class="theme-choice-name">Радуга</strong><small class="theme-choice-note">Живой перелив</small>
                        </button>
                    </div>
                    <div id="rainbow-speed-control" class="rainbow-speed-control" hidden>
                        <label for="rainbow-speed-input"><i class="fas fa-gauge-high" aria-hidden="true"></i> Скорость смены цветов <strong id="rainbow-speed-value">16 с / круг</strong></label>
                        <input type="range" id="rainbow-speed-input" min="4" max="60" step="2" value="16" oninput="setRainbowSpeed(this.value)" aria-label="Длительность радужного цикла в секундах">
                        <div class="rainbow-speed-hints"><span>Быстрее</span><span>Медленнее</span></div>
                    </div>
                </div>
                <section class="vision-viz-settings" aria-labelledby="vision-viz-heading">
                    <div class="vision-viz-heading">
                        <span class="vision-viz-heading-icon"><i class="fas fa-wave-square" aria-hidden="true"></i></span>
                        <div class="vision-viz-title">
                            <span class="vision-viz-eyebrow">ПЕРСОНАЛИЗАЦИЯ ЗВУКА</span>
                            <strong id="vision-viz-heading">Визуализация музыки</strong>
                            <small>Анимация в центре большого плеера</small>
                        </div>
                        <span class="vision-viz-status" id="vision-viz-status">ВКЛЮЧЕНА</span>
                    </div>
                    <div class="vision-viz-live-preview" id="vision-viz-preview" role="img" aria-label="Предпросмотр выбранной анимации и её цвета">
                        <div class="vision-viz-preview-art" aria-hidden="true"></div>
                        <span class="vision-viz-preview-caption"><i class="fas fa-sparkles" aria-hidden="true"></i> Живой предпросмотр</span>
                        <span class="vision-viz-preview-off" aria-hidden="true">Анимация выключена</span>
                    </div>
                    <div class="vision-viz-theme-sync" aria-label="Цвет визуализации совпадает с темой плеера">
                        <span class="vision-viz-theme-dot" aria-hidden="true"></span>
                        <div><strong>Цвет как у плеера</strong><small>Меняется автоматически вместе с оформлением выше</small></div>
                        <span class="vision-viz-theme-name" id="vision-viz-theme-name">Khaib</span>
                    </div>
                    <div class="vision-viz-settings-grid">
                        <label class="vision-viz-setting" for="vision-viz-mode">Вид анимации
                            <select id="vision-viz-mode">
                                <option value="bars">Эквалайзер · по умолчанию</option>
                                <option value="auto">Авто · под тему плеера</option>
                                <option value="wave">Волна</option>
                                <option value="circle">Круговой спектр</option>
                                <option value="pulse">Пульс</option>
                                <option value="particles">Частицы</option>
                                <option value="neon">Неоновое кольцо</option>
                                <option value="minimal">Минималистичные полосы</option>
                                <option value="impulse">Центральный импульс</option>
                                <option value="off">Без анимации (обложка)</option>
                            </select>
                            <small id="vision-viz-mode-hint" class="vision-viz-mode-hint" aria-live="polite">Цвет синхронизируется с темой плеера</small>
                        </label>
                        <label class="vision-viz-setting" for="vision-viz-intensity">Интенсивность
                            <select id="vision-viz-intensity">
                                <option value="soft">Спокойная</option>
                                <option value="normal">Средняя</option>
                                <option value="strong">Яркая</option>
                            </select>
                        </label>
                        <label class="vision-viz-setting" for="vision-viz-quality">Плавность и нагрузка
                            <select id="vision-viz-quality">
                                <option value="auto">Автоматически · Android</option>
                                <option value="smooth">Максимальная плавность</option>
                                <option value="economy">Экономия ресурсов</option>
                                <option value="off">Без анимации</option>
                            </select>
                        </label>
                    </div>
                    <div class="vision-viz-note"><i class="fas fa-circle-info" aria-hidden="true"></i>
                        <span>Цвет полностью совпадает с темой плеера. «Авто» подбирает рисунок под выбранную тему. Анимация декоративная и не вмешивается в звук или эквалайзер; на слабых Android частота кадров снижается автоматически.</span>
                    </div>
                </section>
                <div class="menu-column-label">Приложение</div>
                <button id="app-update-btn" class="menu-list-btn app-update-btn app-update-btn-top" onclick="manualUpdateApplication()" type="button">
            <i class="fas fa-rotate"></i>
            <span>Обновить приложение</span>
        </button>
        <button type="button" id="ios-install-guide-btn" class="menu-list-btn" onclick="showIOSInstallGuide()" hidden><i class="fab fa-apple"></i> Установить на iPhone</button>
        <a id="android-apk-download-btn" class="menu-list-btn" href="/apk-download.php" style="text-decoration:none;" download="Khaib-Player.apk"><i class="fab fa-android"></i> Скачать APK</a>
        <button type="button" class="menu-list-btn" onclick="openCacheDashboard()"><i class="fas fa-hard-drive"></i> Кэш устройства</button>
        <button type="button" class="menu-list-btn" onclick="openPlayerDiagnostics()"><i class="fas fa-chart-line"></i> Проверка звука и сети</button>
        <button type="button" class="menu-list-btn" id="queue-menu-btn" onclick="openPlaybackQueue()"><i class="fas fa-list-ol"></i> Очередь воспроизведения <span id="queue-count"></span></button>
        <button type="button" class="menu-list-btn" onclick="openSleepTimer()"><i class="fas fa-moon"></i> Таймер сна</button>
        <div id="device-cache-status" class="playlist-sync-status" role="status" aria-live="polite">Кэш сохраняется отдельно на каждом устройстве.</div>
        <div class="app-version-footer" id="app-version-footer">
            <div class="app-version-main"><i class="fas fa-code-branch"></i> <span id="app-version-text">Версия: определяем…</span></div>
            <div class="app-version-extra" id="app-version-extra"></div>
        </div>
            </section>
        </div>
    </div>
</div>

<div id="manage-pl-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true"><div class="modal-box"><button type="button" class="modal-close" onclick="closeModal('manage-pl-modal')" aria-label="Закрыть управление плейлистами">&times;</button><h3 class="modal-title">ПЛЕЙЛИСТЫ</h3><div id="manage-pl-list" class="playlist-list"></div><button class="modal-btn btn-primary" onclick="openNewPlModal()">+ СОЗДАТЬ ПЛЕЙЛИСТ</button></div></div>
<main id="track-manager-modal" class="playlist-editor-page" aria-label="Редактирование плейлиста" hidden>
    <div class="playlist-editor-shell">
        <header class="playlist-editor-header">
            <button type="button" class="playlist-editor-back" onclick="closeModal('track-manager-modal')" aria-label="Назад к плейлистам"><i class="fas fa-arrow-left"></i><span>Назад</span></button>
            <div><span class="studio-drawer-eyebrow">ВАША МУЗЫКА · KHAIB</span><h2>Редактор плейлиста</h2></div>
            <button type="button" class="playlist-editor-done" onclick="closeModal('track-manager-modal')"><i class="fas fa-check"></i> Готово</button>
        </header>
        <div class="playlist-editor-columns">
            <section class="playlist-editor-settings" aria-label="Оформление плейлиста">
                <div class="playlist-editor-cover-row">
                    <div class="playlist-editor-cover" id="tm-cover-preview"><img id="tm-cover-image" alt="Обложка плейлиста" hidden><i id="tm-cover-placeholder" class="fas fa-music" aria-hidden="true"></i></div>
                    <div class="playlist-editor-cover-controls">
                        <strong>Обложка плейлиста</strong>
                        <p>Выбранная картинка показывается в круге плеера вместо обложек отдельных песен этого плейлиста.</p>
                        <div class="playlist-editor-cover-buttons">
                            <button type="button" id="tm-cover-select" onclick="document.getElementById('tm-cover-file').click()"><i class="fas fa-image"></i> Выбрать фото</button>
                            <button type="button" id="tm-cover-remove" onclick="removePlaylistCover()"><i class="fas fa-rotate-left"></i> Сбросить</button>
                        </div>
                        <input type="file" id="tm-cover-file" accept="image/jpeg,image/png,image/webp" hidden onchange="uploadPlaylistCover(this)">
                        <small id="tm-cover-status" role="status" aria-live="polite">JPG, PNG или WebP · до 5 МБ</small>
                    </div>
                </div>
                <label class="playlist-editor-field" for="tm-rename-input">Название плейлиста</label>
                <div class="playlist-editor-name-row"><input type="text" id="tm-rename-input" class="tm-rename-input" maxlength="90" placeholder="Название плейлиста" aria-label="Название плейлиста" onblur="savePlaylistName()"><button type="button" onclick="savePlaylistName()"><i class="fas fa-floppy-disk"></i><span>Сохранить</span></button></div>
                <div class="playlist-icon-editor" aria-label="Оформление значка">
                    <div class="playlist-icon-editor-head">
                        <span class="playlist-icon-editor-preview"><i id="tm-playlist-icon-preview" class="fas fa-music" aria-hidden="true"></i></span>
                        <span><strong>Значок в меню</strong><small>Выберите символ для быстрого поиска плейлиста</small></span>
                    </div>
                    <div id="tm-playlist-icons" class="playlist-icon-grid" role="group" aria-label="Значки плейлиста"></div>
                </div>
                <label class="studio-likes-exclusion" for="tm-exclude-likes">
                    <input type="checkbox" id="tm-exclude-likes" onchange="setPlaylistExcludedFromLikes(editingPlaylistId,this.checked)">
                    <span><strong>Не учитывать в «Моей волне»</strong><small>Не учитывать этот плейлист в персональных рекомендациях. Песни остаются на месте.</small></span>
                </label>
            </section>
            <section class="playlist-editor-tracks" aria-label="Песни плейлиста">
                <div class="playlist-editor-tracks-heading"><div><span class="studio-drawer-eyebrow">СОДЕРЖИМОЕ</span><h3>Песни <span id="tm-track-count"></span></h3></div></div>
                <div class="tm-actions-bar"><button type="button" class="tm-act-btn" onclick="showAddLinkUI('link')"><i class="fas fa-link"></i> Добавить по ссылке</button><button type="button" class="tm-act-btn" onclick="triggerLocalUploadManager()"><i class="fas fa-file-audio"></i> Загрузить аудио</button></div>
                <div id="tm-add-link-area" hidden><input type="url" id="tm-link-input" class="auth-input" placeholder="Ссылка на аудиофайл"><input type="text" id="tm-link-name" class="auth-input" placeholder="Название песни"><button type="button" class="modal-btn btn-primary" id="tm-add-confirm-btn">Добавить песню</button></div>
                <div id="track-manage-list" class="track-manage-list"></div>
            </section>
        </div>
    </div>
</main>
<div id="save-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true"><div class="modal-box"><button type="button" class="modal-close" onclick="closeModal('save-modal')" aria-label="Закрыть выбор плейлиста">&times;</button><h3 class="modal-title">ВЫБРАТЬ ПЛЕЙЛИСТ</h3><div id="playlist-select-list" class="playlist-list"></div></div></div>
<div id="input-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true"><div class="modal-box" style="padding-top: 30px;"><button type="button" class="modal-close" onclick="closeModal('input-modal')" aria-label="Закрыть создание плейлиста">&times;</button><h3 class="modal-title" style="margin-bottom: 20px;">НОВЫЙ ПЛЕЙЛИСТ</h3><input type="text" id="new-tab-name" class="auth-input" placeholder="Введите название..." style="margin-bottom: 25px; text-align:center; font-weight:bold;"><button class="modal-btn btn-dark" onclick="submitCreateTab()" style="padding: 12px; font-size: 0.9rem;">СОЗДАТЬ ПЛЕЙЛИСТ</button></div></div>

<input type="file" id="local-file-input" multiple accept="audio/*" style="display:none;" onchange="handleLocalFileSelect(this)">
<div id="equalizer-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true">
    <div class="modal-box equalizer-modal-box">
        <button type="button" class="modal-close" onclick="closeModal('equalizer-modal')" aria-label="Закрыть эквалайзер">&times;</button>
        <div class="eq-head">
            <div>
                <div class="eq-kicker">KHAIB SOUND</div>
                <h3 class="modal-title eq-title">ЭКВАЛАЙЗЕР</h3>
            </div>
            <button id="eq-power-btn" class="eq-power-btn" type="button" onclick="toggleEqualizerPower()" aria-pressed="true">
                <i class="fas fa-power-off"></i>
            </button>
        </div>
        <div class="eq-subtitle">Настройте звук под музыку и акустику устройства</div>
        <div id="eq-presets" class="eq-presets">
            <button type="button" data-eq-preset="flat">Ровный</button>
            <button type="button" data-eq-preset="bass">Бас</button>
            <button type="button" data-eq-preset="vocal">Вокал</button>
            <button type="button" data-eq-preset="rock">Рок</button>
            <button type="button" data-eq-preset="car">В автомобиле</button>
            <button type="button" data-eq-preset="electro">Электро</button>
        </div>
        <div id="eq-bands" class="eq-bands"></div>
        <label class="offline-economy eq-level-setting"><input id="eq-level-switch" type="checkbox" onchange="toggleSoftLeveling(this.checked)"> Мягкое выравнивание громкости</label>
        <p id="eq-level-note" class="eq-level-note">Ограничение пиков звука в браузере.</p>
        <div class="eq-footer">
            <span><i class="fas fa-circle-info"></i> Настройки сохраняются на этом устройстве</span>
            <button type="button" class="eq-reset-btn" onclick="resetEqualizer()">Сбросить</button>
        </div>
    </div>
</div>


<div id="queue-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true" aria-labelledby="queue-modal-title">
    <div class="modal-box utility-modal studio-queue-dialog">
        <button type="button" class="modal-close" onclick="closeModal('queue-modal')" aria-label="Закрыть очередь">&times;</button>
        <h3 class="modal-title" id="queue-modal-title"><i class="fas fa-list-ol"></i> Очередь воспроизведения</h3>
        <p class="studio-queue-hint" id="queue-modal-summary">Добавляйте песни значком списка возле трека.</p>
        <div id="queue-list" class="queue-list"></div>
        <button class="modal-btn btn-dark" type="button" onclick="clearPlaybackQueue()">Очистить очередь</button>
    </div>
</div>
<div id="sleep-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true">
    <div class="modal-box utility-modal"><button type="button" class="modal-close" onclick="closeModal('sleep-modal')" aria-label="Закрыть">&times;</button>
        <h3 class="modal-title">Таймер сна</h3><p id="sleep-timer-state" class="utility-info">Выключен</p>
        <div class="utility-buttons">
            <button type="button" onclick="setSleepTimer(15)">15 минут</button>
            <button type="button" onclick="setSleepTimer(30)">30 минут</button>
            <button type="button" onclick="setSleepTimer(60)">60 минут</button>
            <button type="button" onclick="setSleepTimer('end')">После этой песни</button>
            <button type="button" onclick="setSleepTimer(0)">Отключить таймер</button>
        </div>
    </div>
</div>
<div id="diagnostics-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true">
    <div class="modal-box utility-modal"><button type="button" class="modal-close" onclick="closeModal('diagnostics-modal')" aria-label="Закрыть">&times;</button>
        <h3 class="modal-title">Состояние плеера</h3><pre id="diagnostics-info" class="diagnostics-info"></pre>
        <div class="utility-buttons">
            <button type="button" onclick="refreshPlayerDiagnostics()">Обновить данные</button>
            <button type="button" onclick="retryCurrentTrackManually()">Переподключить трек</button>
            <button id="connectivity-check-btn" type="button" onclick="testPlayerConnectivity()">Проверить соединение</button>
            <button id="source-health-test" type="button" onclick="testMusicSourceHealth()">Проверить источники</button>
            <button type="button" onclick="copyPlayerDiagnostics()">Копировать отчёт</button>
        </div>
        <pre id="connectivity-check-info" class="diagnostics-info" aria-live="polite"></pre>
        <pre id="source-health-info" class="diagnostics-info"></pre>
    </div>
</div>
<div id="cache-dashboard-modal" class="modal-overlay studio-side-dialog" role="dialog" aria-modal="true">
    <div class="modal-box utility-modal"><button type="button" class="modal-close" onclick="closeModal('cache-dashboard-modal')" aria-label="Закрыть">&times;</button>
        <h3 class="modal-title">Кэш устройства</h3><p class="utility-info" id="cache-dashboard-info">Проверяем…</p>
        <p class="utility-info" id="cache-progress-info">Фоновое скачивание не выполняется</p>
        <p class="utility-info" id="cache-verify-info"></p>
        <div class="offline-settings">
            <label for="cache-limit-select">Лимит кэша (на Android)</label>
            <select id="cache-limit-select" onchange="changeOfflineLimit(this.value)">
                <option value="256">256 МБ</option><option value="512" selected>512 МБ</option>
                <option value="1024">1024 МБ</option>
            </select>
            <label class="offline-economy"><input type="checkbox" id="traffic-saver-switch" onchange="toggleTrafficSaver(this.checked)"> Экономить мобильный трафик</label>
            <p>Режим экономии сокращает фоновые запросы. Битрейт зависит от музыкального источника.</p>
            <p>Добавленная песня сохраняется на этом устройстве, когда загрузка не мешает музыке. Плейлисты синхронизируются между устройствами.</p>
        </div>
        <div class="utility-buttons">
            <button type="button" onclick="downloadCurrentPlaylistOffline()">Сохранить текущий плейлист</button>
            <button type="button" onclick="downloadOfflineProfileSelection()">Скачать из профиля на это устройство</button>
            <button type="button" onclick="verifyOfflineCache()">Проверить файлы</button>
            <button type="button" onclick="openCacheDashboard()">Обновить сведения</button>
            <button type="button" onclick="clearOfflineAudioCache()">Очистить аудиокэш</button>
        </div>
    </div>
</div>

<!-- Build 2393: transparent full-width My Wave artwork, floating radio selector and synchronized Android. -->
<script src="profile-sync.js?v=3" defer></script>
<script src="script.js?v=2406" defer></script>
<script src="studio.js?v=9" defer></script>
<script src="studio-next.js?v=24" defer></script>
<script src="studio-center.js?v=10" defer></script>
<script src="studio-vision.js?v=19" defer></script>

</body>
</html>
