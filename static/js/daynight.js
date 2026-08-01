/**
 * daynight.js — 按 IP 城市日出日落驱动的白天/黑夜模式
 *
 * 定位链路：自建 /api/geo（db-ip + ip2region，同源无 CORS/限流）；
 * 失败时用浏览器原生时区中心点兜底（不显示城市，状态行隐藏）。
 *
 * 白天/黑夜：NOAA 太阳算法算高度角，> -0.833°（折射修正）为白天，
 *   真正按所在城市日出日落切换，自动适配季节/纬度（极昼极夜兼容）。
 * 首屏状态行：[data-hero-status] 一行叙事——
 *   「城市 · HH:MM · 距日落 47 分钟」（白天）
 *   「城市 · HH:MM · 距日出 6 小时 12 分」（夜晚）
 *   接近日出/日落 ±12 分钟显示「日出时分/日落时分」，极昼/极夜直显。
 *   定位失败：状态行整体隐藏（不显示坐标黑话）。防闪烁见 base.html 内联脚本。
 */
(() => {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  const CACHE_KEY = "zxt:daynight";
  const CACHE_VERSION = 4; // 缓存结构未变，保持 4（防闪烁契约不变）
  const TTL_FALLBACK = 2 * 60 * 1000; // 兜底（无城市）：2min，尽快重试（读取处使用）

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
  let state = null; // {lat, lng, tz, city, mode, nextChange, updated, ok}
  let geoFailed = false; // /api/geo 已确定失败 → 状态行隐藏
  let lastStatusText = ""; // 避免每秒重复写 DOM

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
    // 同值不写：避免每 60s tick 触发 MutationObserver（mermaid 监听此属性）
    if (document.documentElement.getAttribute("data-theme") !== mode) {
      document.documentElement.setAttribute("data-theme", mode);
    }
  }

  function fmtClock(tz, now) {
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(now);
    } catch {
      return now.toLocaleTimeString().slice(0, 5);
    }
  }

  /* 「47 分钟」/「1 小时 23 分」/「1 小时」 */
  function fmtDuration(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return m + " 分钟";
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} 小时 ${r} 分` : `${h} 小时`;
  }

  /* 状态行核心文案：距日落/日出还有多久（含日出日落时分、极昼极夜） */
  function skyEventText(now) {
    const times = sunTimes(state.lat, state.lng, now);
    if (times.polarDay) return "极昼";
    if (times.polarNight) return "极夜";

    const NEAR = 12 * 60 * 1000; // ±12 分钟算「时分」
    const mode = modeFor(state.lat, state.lng);

    if (mode === "day") {
      const diff = times.set - now;
      if (Math.abs(diff) < NEAR) return "日落时分";
      return "距日落 " + fmtDuration(diff);
    }
    // 夜晚：下一个日出（凌晨是今天的，傍晚是明天的）
    let rise = times.rise;
    if (now > times.set) {
      rise = sunTimes(state.lat, state.lng, new Date(now.getTime() + 24 * 3600 * 1000)).rise;
    }
    const diff = rise - now;
    if (Math.abs(diff) < NEAR) return "日出时分";
    return "距日出 " + fmtDuration(diff);
  }

  function renderStatus(now) {
    const box = document.querySelector("[data-hero-status]");
    if (!box) return;
    const textEl = box.querySelector("[data-hero-status-text]");
    if (!textEl) return;

    // 无城市：定位中显示占位；已确定失败则整行隐藏（不显示坐标黑话）
    if (!state.city) {
      if (geoFailed) {
        box.hidden = true;
        return;
      }
      box.hidden = false;
      if (lastStatusText !== "__locating__") {
        textEl.textContent = "正在定位你所在的天空…";
        lastStatusText = "__locating__";
      }
      return;
    }

    const text = `${state.city} · ${fmtClock(state.tz, now)} · ${skyEventText(now)}`;
    box.hidden = false;
    if (text !== lastStatusText) {
      textEl.textContent = text;
      lastStatusText = text;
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
    renderStatus(new Date());

    // 2) 无论缓存是否新鲜，每次加载都后台刷新一次定位（/api/geo）。
    const geo = await fetchGeo();
    if (geo.ok) {
      geoFailed = false;
      state = { ...state, lat: geo.lat, lng: geo.lng, city: geo.city || null, ok: true, updated: Date.now() };
      writeCache(stateToCache());
    } else {
      // 兜底坐标仍然驱动昼夜切换；只有「无缓存城市」时才隐藏状态行
      geoFailed = !state.city;
      state = { ...state, lat: geo.lat, lng: geo.lng, ok: false, updated: Date.now() };
      writeCache(stateToCache());
    }
    tick();
    renderStatus(new Date());

    setInterval(() => renderStatus(new Date()), 1000);
    setInterval(tick, 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
