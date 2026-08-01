/**
 * daynight.js — 按 IP 城市日出日落驱动的白天/黑夜模式
 *
 * 定位链路（防 ipapi.co 限流/被墙导致误判）：
 *   1. api.ip.sb/geoip  — HTTPS 免 key，国内可达，给城市+经纬度+时区
 *   2. pconline         — 中文省市区（GBK 解码），经纬度查城市小表
 *   3. 浏览器原生时区    — Intl resolvedOptions().timeZone（离线可用，最准）
 * 任何失败都不会误显示城市（只显示坐标兜底），失败缓存仅 15 分钟。
 *
 * 白天/黑夜：NOAA 太阳算法算高度角，> -0.833°（折射修正）为白天，
 *   真正按所在城市日出日落切换，自动适配季节/纬度（极昼极夜兼容）。
 * 首屏 meta：城市（[data-hero-loc]）+ 本地时钟（[data-hero-clock]）
 *   + 日落时间（[data-hero-sunset]）。防闪烁见 base.html 内联脚本。
 */
(() => {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  const CACHE_KEY = "zxt:daynight";
  const CACHE_VERSION = 4; // 定位链路升级后强制旧缓存失效
  const TTL_OK = 6 * 3600 * 1000; // 成功定位：6h
  const TTL_FALLBACK = 2 * 60 * 1000; // 兜底（无城市）：2min，尽快重试

  /* 时区 → 代表点（纯兜底，/api/geo 不可用时的坐标） */
  const TZ_CENTER = {
    "Asia/Shanghai": [31.2304, 121.4737], "Asia/Tokyo": [35.68, 139.69],
    "Asia/Hong_Kong": [22.32, 114.17], "Asia/Seoul": [37.57, 126.98],
    "Asia/Singapore": [1.35, 103.82], "America/New_York": [40.71, -74.01],
    "America/Los_Angeles": [34.05, -118.24], "America/Chicago": [41.88, -87.63],
    "Europe/London": [51.51, -0.13], "Europe/Paris": [48.86, 2.35],
    "Australia/Sydney": [-33.87, 151.21], "Europe/Berlin": [52.52, 13.4],
  };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let state = null; // {lat, lng, tz, city, mode, nextChange, updated}

  /* ---------- NOAA 太阳位置 ---------- */
  function solarPosition(lat, lng, date) {
    const JD = date.getTime() / 86400000 + 2440587.5;
    const T = (JD - 2451545.0) / 36525;
    const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
    const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const Mr = M * RAD;
    const C =
      Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
      Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
      Math.sin(3 * Mr) * 0.000289;
    const sunTrueLong = L0 + C;
    const omega = 125.04 - 1934.136 * T;
    const lambda = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
    const eps0 = 23 + 26 / 60 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 3600;
    const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
    const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) * DEG;
    const y = Math.tan((eps / 2) * RAD);
    const y2 = y * y;
    const EoT =
      4 * DEG *
      (y2 * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(Mr) +
        4 * e * y * Math.sin(Mr) * Math.cos(2 * L0 * RAD) -
        0.5 * y2 * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * Mr));
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
    const trueSolarTime = (minutes + EoT + 4 * lng) % 1440;
    let ha = trueSolarTime / 4 - 180;
    if (ha < -180) ha += 360;
    const latR = lat * RAD, declR = decl * RAD, haR = ha * RAD;
    const zenith =
      Math.acos(Math.sin(latR) * Math.sin(declR) + Math.cos(latR) * Math.cos(declR) * Math.cos(haR)) * DEG;
    return { altitude: 90 - zenith, hourAngle: ha, decl, EoT };
  }

  /* ---------- 当天日出/日落（含极昼极夜）---------- */
  function sunTimes(lat, lng, date) {
    const sun = solarPosition(lat, lng, date);
    const cosH =
      (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(sun.decl * RAD)) /
      (Math.cos(lat * RAD) * Math.cos(sun.decl * RAD));
    const H = Math.acos(clamp(cosH, -1, 1)) * DEG;
    const noonUTC = 720 - 4 * lng - sun.EoT;
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return {
      rise: new Date(start + (noonUTC - 4 * H) * 60000),
      set: new Date(start + (noonUTC + 4 * H) * 60000),
      polarDay: cosH < -1,
      polarNight: cosH > 1,
    };
  }

  function modeFor(lat, lng) {
    return solarPosition(lat, lng, new Date()).altitude > -0.833 ? "day" : "night";
  }

  function nextTransition(lat, lng, now) {
    const start = now.getTime();
    let prev = solarPosition(lat, lng, now).altitude;
    const step = 10 * 60 * 1000;
    for (let t = start + step; t < start + 36 * 3600 * 1000; t += step) {
      const alt = solarPosition(lat, lng, new Date(t)).altitude;
      if ((prev + 0.833) * (alt + 0.833) < 0) return t;
      prev = alt;
    }
    return start + 12 * 3600 * 1000;
  }

  /* ---------- 定位 ---------- */
  function browserTz() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return tz || null;
    } catch {
      return null;
    }
  }

  /* 自建 /api/geo：db-ip + ip2region（同源，无 CORS、无限流、免第三方）*/
  async function fetchGeo() {
    try {
      const res = await fetch("/api/geo", { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error("api/geo http " + res.status);
      const j = await res.json();
      if (!j.ok || typeof j.lat !== "number" || typeof j.lng !== "number") {
        throw new Error("api/geo bad payload");
      }
      return { ok: true, lat: j.lat, lng: j.lng, city: j.city || null };
    } catch {
      // 失败：浏览器时区中心点兜底，不显示城市
      const tz = browserTz() || "Asia/Shanghai";
      const center = TZ_CENTER[tz] || [31.2304, 121.4737];
      return { ok: false, city: null, lat: center[0], lng: center[1] };
    }
  }

  /* ---------- 缓存 ---------- */
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      return c && c.v === CACHE_VERSION && c.lat && c.tz ? c : null;
    } catch {
      return null;
    }
  }

  function writeCache(c) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ v: CACHE_VERSION, ...c }));
    } catch {
      /* ignore */
    }
  }

  /* ---------- 渲染 ---------- */
  function apply(mode) {
    document.documentElement.setAttribute("data-theme", mode);
  }

  function renderClock(tz) {
    const el = document.querySelector("[data-hero-clock]");
    if (!el) return;
    try {
      el.textContent = new Intl.DateTimeFormat("en-GB", {
        timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date());
    } catch {
      el.textContent = new Date().toLocaleTimeString();
    }
  }

  function renderLoc(city) {
    const el = document.querySelector("[data-hero-loc]");
    if (!el) return;
    if (city) el.textContent = city;
  }

  function renderSunset(tz, times) {
    const el = document.querySelector("[data-hero-sunset]");
    if (!el) return;
    if (times.polarDay) { el.textContent = "极昼"; return; }
    if (times.polarNight) { el.textContent = "极夜"; return; }
    try {
      el.textContent =
        "日落 " +
        new Intl.DateTimeFormat("en-GB", {
          timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false,
        }).format(times.set);
    } catch {
      el.textContent = "";
    }
  }

  /* ---------- 主循环 ---------- */
  function stateToCache(extra) {
    return {
      lat: state.lat, lng: state.lng, tz: state.tz, city: state.city, ok: !!state.ok,
      updated: Date.now(), ...extra,
    };
  }

  function tick() {
    if (!state) return;
    const now = new Date();
    const mode = modeFor(state.lat, state.lng);

    apply(mode);
    renderClock(state.tz);
    renderSunset(state.tz, sunTimes(state.lat, state.lng, now));

    if (state.mode !== mode) {
      state.mode = mode;
      state.nextChange = nextTransition(state.lat, state.lng, now);
      writeCache(stateToCache({ mode, nextChange: state.nextChange }));
    }
  }

  async function init() {
    const cached = readCache();
    const tz = browserTz() || cached?.tz || "Asia/Shanghai";

    // 1) 先用缓存立刻渲染（首屏不闪）；无缓存则用浏览器时区兜底坐标先出画面
    if (cached) {
      state = { ...cached, tz };
    } else {
      const center = TZ_CENTER[tz] || [31.2304, 121.4737];
      state = { lat: center[0], lng: center[1], tz, city: null, ok: false, mode: null, nextChange: 0, updated: 0 };
    }
    tick();
    renderLoc(state.city);

    // 2) 无论缓存是否新鲜，每次加载都后台刷新一次定位（/api/geo）。
    //    —— 修复：坏缓存（ok:false）之前会抑制刷新，导致一直显示错误城市。
    const geo = await fetchGeo();
    if (geo.ok) {
      state = { ...state, lat: geo.lat, lng: geo.lng, city: geo.city || null, ok: true, updated: Date.now() };
      writeCache(stateToCache());
      tick();
      renderLoc(geo.city || null);
    } else {
      state = { ...state, ok: false, updated: Date.now() };
      writeCache(stateToCache());
    }

    setInterval(() => renderClock(state.tz), 1000);
    setInterval(tick, 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
