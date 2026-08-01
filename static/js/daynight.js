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
  const CACHE_VERSION = 2; // 定位链路升级后强制旧缓存失效
  const TTL_OK = 6 * 3600 * 1000; // 成功定位：6h
  const TTL_FALLBACK = 15 * 60 * 1000; // 兜底（无城市）：15min

  /* 城市（中文）→ [纬度, 经度]，用于 pconline / 兜底 */
  const CITY_CN = {
    北京: [39.9042, 116.4074], 上海: [31.2304, 121.4737], 广州: [23.1291, 113.2644],
    深圳: [22.5431, 114.0579], 杭州: [30.2741, 120.1551], 成都: [30.5728, 104.0668],
    南京: [32.0603, 118.7969], 武汉: [30.5928, 114.3055], 西安: [34.3416, 108.9398],
    重庆: [29.563, 106.5516], 天津: [39.3434, 117.3616], 苏州: [31.2989, 120.5853],
    郑州: [34.7466, 113.6254], 长沙: [28.2282, 112.9388], 青岛: [36.0671, 120.3826],
    大连: [38.914, 121.6147], 厦门: [24.4798, 118.0894], 福州: [26.0745, 119.2965],
    合肥: [31.8206, 117.2272], 昆明: [24.8801, 102.8329], 贵阳: [26.647, 106.6302],
    南宁: [22.817, 108.3665], 哈尔滨: [45.8038, 126.5349], 长春: [43.8171, 125.3235],
    沈阳: [41.8057, 123.4315], 石家庄: [38.0428, 114.5149], 太原: [37.8706, 112.5489],
    济南: [36.6512, 117.1201], 南昌: [28.682, 115.8579], 海口: [20.0442, 110.1999],
    兰州: [36.0611, 103.8343], 西宁: [36.6171, 101.7782], 银川: [38.4872, 106.2309],
    乌鲁木齐: [43.8256, 87.6168], 拉萨: [29.652, 91.1721], 呼和浩特: [40.8424, 111.7492],
    香港: [22.3193, 114.1694], 澳门: [22.1987, 113.5439], 台北: [25.033, 121.5654],
  };

  /* 常见英文城市名 → [中文, 纬度, 经度]（api.ip.sb 返回英文） */
  const CITY_EN = {
    Beijing: ["北京", 39.9042, 116.4074], Shanghai: ["上海", 31.2304, 121.4737],
    Guangzhou: ["广州", 23.1291, 113.2644], Shenzhen: ["深圳", 22.5431, 114.0579],
    Hangzhou: ["杭州", 30.2741, 120.1551], Chengdu: ["成都", 30.5728, 104.0668],
    Nanjing: ["南京", 32.0603, 118.7969], Wuhan: ["武汉", 30.5928, 114.3055],
    "Xi'an": ["西安", 34.3416, 108.9398], Chongqing: ["重庆", 29.563, 106.5516],
    Tianjin: ["天津", 39.3434, 117.3616], Suzhou: ["苏州", 31.2989, 120.5853],
    Qingdao: ["青岛", 36.0671, 120.3826], Dalian: ["大连", 38.914, 121.6147],
    Xiamen: ["厦门", 24.4798, 118.0894], Fuzhou: ["福州", 26.0745, 119.2965],
    Hefei: ["合肥", 31.8206, 117.2272], Kunming: ["昆明", 24.8801, 102.8329],
    Harbin: ["哈尔滨", 45.8038, 126.5349], Changchun: ["长春", 43.8171, 125.3235],
    Shenyang: ["沈阳", 41.8057, 123.4315], Shijiazhuang: ["石家庄", 38.0428, 114.5149],
    Taiyuan: ["太原", 37.8706, 112.5489], Jinan: ["济南", 36.6512, 117.1201],
    Nanchang: ["南昌", 28.682, 115.8579], Haikou: ["海口", 20.0442, 110.1999],
    Lanzhou: ["兰州", 36.0611, 103.8343], Xining: ["西宁", 36.6171, 101.7782],
    Yinchuan: ["银川", 38.4872, 106.2309], Urumqi: ["乌鲁木齐", 43.8256, 87.6168],
    Lhasa: ["拉萨", 29.652, 91.1721], Hohhot: ["呼和浩特", 40.8424, 111.7492],
    "Hong Kong": ["香港", 22.3193, 114.1694], Macau: ["澳门", 22.1987, 113.5439],
    Taipei: ["台北", 25.033, 121.5654],
  };

  /* 时区 → 代表点（纯兜底） */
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

  /* api.ip.sb：HTTPS 免 key、国内可达，英文城市 + 经纬度 */
  async function geoIpSb() {
    const res = await fetch("https://api.ip.sb/geoip", { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error("ip.sb http " + res.status);
    const j = await res.json();
    const name = j.city || j.region || "";
    const known = CITY_EN[name];
    if (known) return { city: known[0], lat: known[1], lng: known[2] };
    if (typeof j.latitude === "number" && typeof j.longitude === "number" && name) {
      return { city: name, lat: j.latitude, lng: j.longitude };
    }
    throw new Error("ip.sb bad payload");
  }

  /* pconline：中文省市区（GBK），经纬度查城市表 */
  async function geoPconline() {
    const res = await fetch("https://whois.pconline.com.cn/ipJson.jsp?json=true", {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error("pconline http " + res.status);
    const buf = await res.arrayBuffer();
    const txt = new TextDecoder("gbk").decode(buf);
    const j = JSON.parse(txt);
    const cname = (j.city || j.pro || "").replace(/(省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$/, "");
    const known = CITY_CN[cname];
    if (known) return { city: cname, lat: known[0], lng: known[1] };
    if (cname) return { city: cname, lat: CITY_CN.上海[0], lng: CITY_CN.上海[1] }; // 未知城市兜底坐标
    throw new Error("pconline bad payload");
  }

  async function fetchGeo() {
    // 并行收集两个来源，合并：城市名优先 pconline（中文准），
    // 坐标优先城市表，表外城市用 api.ip.sb 的真实坐标。
    const [pc, sb] = await Promise.allSettled([geoPconline(), geoIpSb()]);
    const pcData = pc.status === "fulfilled" ? pc.value : null;
    const sbData = sb.status === "fulfilled" ? sb.value : null;

    if (pcData) {
      // pconline 给中文名；坐标：表内用表，表外退回 api.ip.sb 或默认
      const inTable = CITY_CN[pcData.city] !== undefined;
      return {
        ok: true,
        city: pcData.city,
        lat: inTable ? pcData.lat : (sbData ? sbData.lat : pcData.lat),
        lng: inTable ? pcData.lng : (sbData ? sbData.lng : pcData.lng),
      };
    }
    if (sbData) {
      return { ok: true, city: sbData.city, lat: sbData.lat, lng: sbData.lng };
    }
    // 全部失败：用浏览器时区中心点兜底，不显示城市
    const tz = browserTz() || "Asia/Shanghai";
    const center = TZ_CENTER[tz] || [31.2304, 121.4737];
    return { ok: false, city: null, lat: center[0], lng: center[1] };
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
      writeCache({
        lat: state.lat, lng: state.lng, tz: state.tz, city: state.city,
        mode, nextChange: state.nextChange, updated: Date.now(),
      });
    }
  }

  async function init() {
    const cached = readCache();
    const tz = browserTz() || cached?.tz || "Asia/Shanghai";

    // 先用缓存立刻渲染（防闪烁第二道保险）
    if (cached && Date.now() - (cached.updated || 0) < (cached.ok ? TTL_OK : TTL_FALLBACK)) {
      state = { ...cached, tz };
      tick();
      renderLoc(state.city);
    }

    // 无缓存/过期 → 后台刷新定位
    const stale = !cached || Date.now() - (cached.updated || 0) >= (cached.ok ? TTL_OK : TTL_FALLBACK);
    if (stale) {
      const geo = await fetchGeo();
      state = {
        lat: geo.lat, lng: geo.lng, tz, city: geo.city || null,
        ok: geo.ok, updated: Date.now(),
      };
      writeCache(state);
      tick();
      renderLoc(state.city);
    } else if (!state) {
      state = { ...cached, tz };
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
