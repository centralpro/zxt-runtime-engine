/**
 * daynight.js — 按 IP 城市日出日落驱动的白天/黑夜模式
 *
 * 1. ipapi.co 取访客 lat/lng/timezone/city（失败回落上海）。
 * 2. NOAA 太阳算法算太阳高度角：> -0.833°（折射修正）→ 白天，否则黑夜。
 *    —— 真正按所在城市的日出/日落切换，自动适配季节与纬度（极昼/极夜也兼容）。
 * 3. 挂 html[data-theme="day|night"] 驱动整站 CSS 调色板。
 * 4. 首屏 meta：城市名（[data-hero-loc]）+ 本地时钟（[data-hero-clock]）
 *    + 日落时间（[data-hero-sunset]）。
 * 5. localStorage 缓存 {lat,lng,tz,city,mode,nextChange}：时钟每秒走、
 *    模式每分钟重判（只在跨过日出日落时写缓存）。首屏防闪烁见 base.html 内联脚本。
 */
(() => {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  const CACHE_KEY = "zxt:daynight";
  const TTL = 6 * 3600 * 1000; // 经纬度基本不变，6h 缓存足够
  const FALLBACK = { lat: 31.2304, lng: 121.4737, tz: "Asia/Shanghai", city: "上海" };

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
      4 *
      DEG *
      (y2 * Math.sin(2 * L0 * RAD) -
        2 * e * Math.sin(Mr) +
        4 * e * y * Math.sin(Mr) * Math.cos(2 * L0 * RAD) -
        0.5 * y2 * Math.sin(4 * L0 * RAD) -
        1.25 * e * e * Math.sin(2 * Mr));
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
    const trueSolarTime = (minutes + EoT + 4 * lng) % 1440;
    let ha = trueSolarTime / 4 - 180;
    if (ha < -180) ha += 360;
    const latR = lat * RAD;
    const declR = decl * RAD;
    const haR = ha * RAD;
    const zenith =
      Math.acos(
        Math.sin(latR) * Math.sin(declR) + Math.cos(latR) * Math.cos(declR) * Math.cos(haR),
      ) * DEG;
    return { altitude: 90 - zenith, hourAngle: ha, decl, EoT };
  }

  /* ---------- 当天日出/日落（含极昼极夜）---------- */
  function sunTimes(lat, lng, date) {
    const sun = solarPosition(lat, lng, date);
    const cosH =
      (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(sun.decl * RAD)) /
      (Math.cos(lat * RAD) * Math.cos(sun.decl * RAD));
    const H = Math.acos(clamp(cosH, -1, 1)) * DEG;
    const noonUTC = 720 - 4 * lng - sun.EoT; // 当地太阳正午的 UTC 分钟
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return {
      rise: new Date(start + (noonUTC - 4 * H) * 60000),
      set: new Date(start + (noonUTC + 4 * H) * 60000),
      polarDay: cosH < -1,
      polarNight: cosH > 1,
    };
  }

  /* 白天/黑夜：太阳高于 -0.833°（日出日落折射修正）为白天 */
  function modeFor(lat, lng) {
    return solarPosition(lat, lng, new Date()).altitude > -0.833 ? "day" : "night";
  }

  /* 下一次日出/日落切换时刻（10 分钟采样，供缓存防闪烁） */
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

  /* ---------- 缓存 / 定位 ---------- */
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      return c && c.lat && c.tz ? c : null;
    } catch {
      return null;
    }
  }

  function writeCache(c) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(c));
    } catch {
      /* ignore */
    }
  }

  async function fetchGeo() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch("https://ipapi.co/json/", { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error("geo http " + res.status);
      const j = await res.json();
      if (typeof j.latitude !== "number" || typeof j.longitude !== "number" || !j.time_zone)
        throw new Error("geo bad payload");
      return {
        lat: j.latitude,
        lng: j.longitude,
        tz: j.time_zone,
        city: j.city || j.country_name || "—",
      };
    } catch {
      return { ...FALLBACK };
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
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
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
    if (times.polarDay) {
      el.textContent = "极昼";
      return;
    }
    if (times.polarNight) {
      el.textContent = "极夜";
      return;
    }
    try {
      el.textContent =
        "日落 " +
        new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(times.set);
    } catch {
      el.textContent = "";
    }
  }

  /* ---------- 主循环 ---------- */
  function tick() {
    if (!state) return;
    const now = new Date();
    const mode = modeFor(state.lat, state.lng);

    apply(mode);
    renderClock(state.tz);
    renderSunset(state.tz, sunTimes(state.lat, state.lng, now));

    // 跨过日出/日落时，重算下一次切换时刻并写缓存
    if (state.mode !== mode) {
      state.mode = mode;
      state.nextChange = nextTransition(state.lat, state.lng, now);
      writeCache({
        lat: state.lat,
        lng: state.lng,
        tz: state.tz,
        city: state.city,
        mode,
        nextChange: state.nextChange,
        updated: Date.now(),
      });
    }
  }

  async function init() {
    const cached = readCache();

    // 先用缓存立刻渲染（防闪烁的第二道保险）
    if (cached && Date.now() - (cached.updated || 0) < TTL) {
      state = cached;
      tick();
      renderLoc(state.city);
    }

    // 无缓存或过期 → 后台刷新归属
    const stale = !cached || Date.now() - (cached.updated || 0) >= TTL;
    if (stale) {
      const geo = await fetchGeo();
      state = {
        lat: geo.lat,
        lng: geo.lng,
        tz: geo.tz,
        city: geo.city,
        updated: Date.now(),
      };
      tick();
      renderLoc(state.city);
    } else if (!state) {
      state = cached;
      tick();
      renderLoc(state.city);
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
