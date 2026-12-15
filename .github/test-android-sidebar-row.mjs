import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const css=read('studio-sidebar-modern.css');
const base=read('studio-vision.css'),index=read('index.php'),sw=read('sw.js'),js=read('script.js');
const start=css.indexOf('/* Android touchscreen navigation — horizontal');
assert.ok(start>0,'Last-loaded stylesheet includes touch navigation patch');
const patch=css.slice(start);
assert.match(base,/flex-direction:column!important/,'Tablet layout originally stacked icons');
assert.match(patch,/@media \(min-width:769px\) and \(max-width:1199px\)/);
assert.match(patch,/@media \(min-width:769px\) and \(pointer:coarse\)/);
assert.match(patch,/@media \(max-width:768px\)/);
assert.match(patch,/\.showcase-nav-btn \{\s*display:flex!important;flex-direction:row!important/);
assert.match(patch,/\.showcase-nav-btn > span \{\s*display:block!important/);
assert.match(patch,/min-height:54px!important/);
assert.match(patch,/min-height:56px!important/);
assert.match(patch,/touch-action:manipulation/);
assert.match(patch,/grid-template-columns:clamp\(185px,20vw,222px\)/);
assert.match(patch,/\.showcase-nav-btn:active/);
assert.match(patch,/prefers-reduced-motion:reduce/);
assert.match(index,/studio-sidebar-modern\.css\?v=13/);
assert.match(sw,/studio-sidebar-modern\.css\?v=13/);
assert.match(index,/script\.js\?v=2406/);
assert.match(sw,/dagstudio-player-shell-v2426/);
assert.match(js,/WEB_BUILD_LABEL = '2406'/);
// The last stylesheet rules must beat coarse-pointer and short-screen
// overrides: collapsed rail is icon-only and its toggle always remains shown.
const final=css.slice(css.lastIndexOf('/* 2402 / Android CC3:'));
assert.ok(final.length>4000,'Car navigation needs the final deterministic override');
assert.match(final,/\.showcase-nav-collapsed>\.showcase-sidebar \.showcase-nav-btn>span,/);
assert.match(final,/\.showcase-nav-collapsed>\.showcase-sidebar \.showcase-brand-text,/);
assert.match(final,/\.showcase-rail-toggle\s*\{[\s\S]*?display:grid!important/);
assert.match(final,/visibility:visible!important/);
assert.match(final,/white-space:nowrap!important/);
assert.match(final,/grid-template-columns:clamp\(210px,23vw,238px\)/);
assert.match(final,/grid-template-columns:78px minmax\(0,1fr\)/);
assert.match(read('studio-next.js'),/nav\.dataset\.rail=collapsed\?'collapsed':'expanded'/);
assert.match(index,/studio-next\.js\?v=24/);
assert.match(sw,/studio-next\.js\?v=24/);
console.log('ANDROID_LANDSCAPE_AND_MOBILE_SIDEBAR_HORIZONTAL_TOUCH_MENU_OK');

// Status-bar regression: native physical-pixel padding protects all views,
// including fixed settings. Old APKs receive a separate OTA-only fallback.
const activity=read('native/android/MainActivity.java');
assert.match(activity,/getInsetsIgnoringVisibility\(/);
assert.match(activity,/view\.setPadding\(safe\.left, top, safe\.right,/);
assert.match(activity,/setStatusBarColor\(Color\.TRANSPARENT\)/);
assert.match(activity,/setProperty\('--dag-status-inset-top','0px'\)/);
assert.match(activity,/setAttribute\('data-dag-native-top-reserved','1'\)/);
assert.match(index,/--dag-legacy-top: max\(32px, var\(--dag-status-inset-top, 0px\)/);
assert.match(index,/html\.dag-android-shell:not\(\[data-dag-native-top-reserved\]\) \.main-container\.studio-showcase\.vision-ui>\.showcase-sidebar\{/);
assert.match(index,/#menu-modal\.showcase-settings-page\.show>\.menu-modal-box\{\s*padding-top:var\(--dag-legacy-top\)!important/);
console.log('ANDROID_NATIVE_TOP_RESERVE_AND_LEGACY_SETTINGS_SAFE_AREA_OK');

// A transparent bar with native padding must reveal the player theme, not a white Activity.
const barPlugin=read('native/android/DAGCarModePlugin.java');
assert.match(activity,/statusBarBackground = Color\.parseColor\(color\)/);
assert.match(activity,/window\.setBackgroundDrawable\(new ColorDrawable\(statusBarBackground\)\)/);
assert.match(activity,/content\.setBackgroundColor\(statusBarBackground\)/);
assert.match(activity,/if \(Build\.VERSION\.SDK_INT < 35\) \{\s*window\.setStatusBarColor\(statusBarBackground\)/);
assert.match(barPlugin,/\(\(MainActivity\) activity\)\.setStatusBarTheme\(color\)/);
assert.match(js,/barPlugin\.setStatusBarTheme\(\{color\}\)/);
console.log('ANDROID_STATUS_BAR_THEME_BACKGROUND_AND_SAFE_AREA_OK');

assert.match(js,/const statusBarColor = blendThemeColors\('#15111d', main, \.48\)/);
assert.match(js,/meta\.setAttribute\('content', statusBarColor\)/);
assert.match(js,/const color = statusBarColor;/);
console.log('ANDROID_AND_WEB_VISIBLE_THEME_TINT_OK');
