/**
 * iPhone Screen Adblock — Splash-Only Cleaner + AMDC Anti-Bypass + Auto-Splash Guard
 *
 * 1. Alibaba AMDC Anti-Bypass (http://.../amdc/mobileDispatch):
 *    - Only affects Amap / Taobao / Xianyu / Taobao Union / Alibaba apps (UA-filtered;
 *      Alipay and DingTalk are untouched) so they use normal HTTPS DNS instead of bypassing MITM.
 *
 * 2. Explicit handlers for 6 apps requiring structured JSON responses:
 *    - JD / JingFen (start, basicConfig httpdns=0, delivery_show)
 *    - Weibo (sdkad.php, ad/preload, wbpullad.lua / preload/get_ad)
 *    - Taobao (mtop.taobao.wireless.home.splash.awesome.get, mtop.taobao.cloudvideo.video.query)
 *    - Amap (ws/valueadded/alimama/splash_screen)
 *    - Xiaohongshu (api/sns/v1/system_service/config — splash/loading_img only)
 *    - Bilibili (x/v2/splash/show|list|event/list2?|brand/list)
 *
 * 3. Auto-Splash Guard (fallback for newly renamed/unlisted splash APIs on MITM hosts):
 *    - Strictly inspects JSON payloads on high-confidence splash URLs.
 *    - Automatically zeroes display duration / pushes splash schedule to 2090 / clears splash items.
 *    - Records newly discovered endpoints in $persistentStore and notifies once (no spam).
 *
 * Fail-open guarantee: Any parse error or non-matching payload immediately calls $done({}).
 */

const FUTURE_TS_SEC = 3818332800; // 2090-12-31 00:00:00 UTC
const FUTURE_END_SEC = 3818419199; // 2090-12-31 23:59:59 UTC
const FUTURE_TS_MS = "3818332800000";
const FUTURE_END_MS = "3818419199000";
const FUTURE_TS_MS_NUM = 3818332800000;
const FUTURE_END_MS_NUM = 3818419199000;
const ONE_YEAR_SEC = 31536000;
const STORE_KEY = "iphone_screen_adblock_auto_hits";
const MAX_STORED_HITS = 50;

const url = (typeof $request !== "undefined" && $request && $request.url) || "";
const reqHeaders = (typeof $request !== "undefined" && $request && $request.headers) || {};
const rawBody = (typeof $response !== "undefined" && $response && $response.body) || "";

function extractEndpointKey(rawUrl) {
  try {
    const m = rawUrl.match(/^https?:\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/i);
    if (!m) return rawUrl.slice(0, 120);
    const host = m[1];
    const path = m[2] || "/";
    const qs = m[3] || "";
    const fnMatch = qs.match(/(?:^|&)functionId=([^&]+)/i);
    return fnMatch ? `${host}${path}?functionId=${fnMatch[1]}` : `${host}${path}`;
  } catch (_) {
    return rawUrl.slice(0, 120);
  }
}

function recordAutoHit(rawUrl) {
  try {
    if (typeof $persistentStore === "undefined") return;
    const key = extractEndpointKey(rawUrl);
    let hits = {};
    const saved = $persistentStore.read(STORE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        hits = parsed;
      }
    }
    if (hits[key]) return; // already recorded & notified once

    const keys = Object.keys(hits);
    if (keys.length >= MAX_STORED_HITS) {
      delete hits[keys[0]];
    }
    hits[key] = new Date().toISOString();
    $persistentStore.write(JSON.stringify(hits), STORE_KEY);

    if (typeof $notification !== "undefined" && typeof $notification.post === "function") {
      const host = key.split("/")[0] || "Splash";
      $notification.post("iPhone Screen Adblock 自动屏蔽", host, `已自动清理新开屏接口: ${key}`);
    }
  } catch (_) {
    // ignore storage/notification errors
  }
}

function pushFutureValue(val, isEnd) {
  if (typeof val === "number") {
    return val > 1e11
      ? (isEnd ? FUTURE_END_MS_NUM : FUTURE_TS_MS_NUM)
      : (isEnd ? FUTURE_END_SEC : FUTURE_TS_SEC);
  }
  if (typeof val === "string") {
    if (/^\d{13}$/.test(val)) return isEnd ? FUTURE_END_MS : FUTURE_TS_MS;
    if (/^\d{10}$/.test(val)) return String(isEnd ? FUTURE_END_SEC : FUTURE_TS_SEC);
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
      return isEnd ? "2090-12-31 23:59:59" : "2090-12-31 00:00:00";
    }
  }
  return val;
}

const ZERO_TIME_KEYS = new Set([
  "displaytime",
  "display_time",
  "displayduration",
  "display_duration",
  "waittime",
  "wait_time",
  "showtime",
  "show_time",
  "showtimesdaily",
  "countdown",
  "skiptime",
  "skip_time",
  "allowdaydisplaynum",
]);

const FALSE_SWITCH_KEYS = new Set([
  "show_push_splash_ad",
  "showsplash",
  "show_splash",
  "enablesplash",
  "enable_splash",
  "coldstart",
  "hotstart",
]);

const SPLASH_LIST_KEYS = new Set([
  "splashads",
  "splash_ads",
  "splashlist",
  "splash_list",
  "openscreenads",
  "open_screen_ads",
  "materiallist",
  "material_list",
  "adlist",
  "ad_list",
  "ads",
  "creatives",
]);

const MEDIA_HINT_KEYS = new Set([
  "imgurl",
  "img_url",
  "imageurl",
  "image_url",
  "videourl",
  "video_url",
  "picurl",
  "pic_url",
  "adid",
  "ad_id",
  "creativeid",
  "creative_id",
  "displaytime",
  "display_time",
  "waittime",
  "wait_time",
  "starttime",
  "start_time",
  "endtime",
  "end_time",
]);

function looksLikeSplashItem(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const keys = Object.keys(item);
  for (const k of keys) {
    if (MEDIA_HINT_KEYS.has(k.toLowerCase())) return true;
  }
  return false;
}

function autoCleanSplash(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 8) return false;
  let changed = false;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (autoCleanSplash(item, depth + 1)) changed = true;
    }
    return changed;
  }

  const hasStart = Object.keys(node).some((k) =>
    ["starttime", "start_time", "begintime", "begin_time", "start_date", "gmtstart", "gmtstartms"].includes(k.toLowerCase())
  );
  const hasEnd = Object.keys(node).some((k) =>
    ["endtime", "end_time", "end_date", "gmtend", "gmtendms"].includes(k.toLowerCase())
  );

  for (const key of Object.keys(node)) {
    const lower = key.toLowerCase();
    const val = node[key];

    if (ZERO_TIME_KEYS.has(lower)) {
      if (typeof val === "number" && val !== 0) {
        node[key] = 0;
        changed = true;
      } else if (typeof val === "string" && /^\d+$/.test(val) && val !== "0") {
        node[key] = "0";
        changed = true;
      }
      continue;
    }

    if (FALSE_SWITCH_KEYS.has(lower)) {
      if (val === true) {
        node[key] = false;
        changed = true;
      } else if (val === "true") {
        node[key] = "false";
        changed = true;
      }
      continue;
    }

    if (hasStart && hasEnd) {
      if (["starttime", "start_time", "begintime", "begin_time", "start_date", "gmtstart", "gmtstartms"].includes(lower)) {
        const nextVal = pushFutureValue(val, false);
        if (nextVal !== val) {
          node[key] = nextVal;
          changed = true;
        }
        continue;
      }
      if (["endtime", "end_time", "end_date", "gmtend", "gmtendms"].includes(lower)) {
        const nextVal = pushFutureValue(val, true);
        if (nextVal !== val) {
          node[key] = nextVal;
          changed = true;
        }
        continue;
      }
    }

    if (SPLASH_LIST_KEYS.has(lower) && Array.isArray(val) && val.length > 0) {
      if (val.some(looksLikeSplashItem)) {
        node[key] = [];
        changed = true;
        continue;
      }
    }

    if (val && typeof val === "object") {
      if (autoCleanSplash(val, depth + 1)) changed = true;
    }
  }

  return changed;
}

if (!url) {
  $done({});
}
// 0. Alibaba AMDC anti-bypass (runs even if rawBody is non-JSON; UA-filtered so Alipay/DingTalk stay untouched)
else if (/\/amdc\/mobileDispatch/i.test(url)) {
  const ua = reqHeaders["User-Agent"] || reqHeaders["user-agent"] || "";
  if (/(AMap|Cainiao|%E9%97%B2%E9%B1%BC|IdleFish|Goofish|%E9%A3%9E%E7%8C%AA%E6%97%85%E8%A1%8C|%E5%96%B5%E8%A1%97|%E5%A4%A9%E7%8C%AB|Alibaba|MovieApp|Hema4iPhone|Moon|DMPortal|Taobao|TaoBao|TBClient)/i.test(ua)) {
    $done({ body: "blocked" });
  } else {
    $done({});
  }
} else if (!rawBody) {
  $done({});
} else {
  try {
    let outBody = null;

    // 1. Bilibili v2 splash (structured empty response avoids cached splash fallback)
    if (/\/x\/v2\/splash\//.test(url)) {
      if (url.includes("/splash/show")) {
        outBody = JSON.stringify({
          code: 0,
          message: "OK",
          ttl: 1,
          data: { show: [] },
        });
      } else if (/\/splash\/event\/list2?/.test(url)) {
        outBody = JSON.stringify({
          code: 0,
          message: "OK",
          ttl: 1,
          data: { event_list: [] },
        });
      } else if (url.includes("/splash/brand/list")) {
        outBody = JSON.stringify({
          code: 0,
          message: "OK",
          ttl: 1,
          data: {
            pull_interval: 86400,
            forcibly: 0,
            rule: 0,
            list: [],
            preload: [],
            has_new_splash_set: 0,
          },
        });
      } else {
        outBody = JSON.stringify({
          code: 0,
          message: "OK",
          ttl: 1,
          data: {
            max_time: 0,
            min_interval: 86400,
            pull_interval: 86400,
            keep_ids: [],
            list: [],
            show: [],
          },
        });
      }
    }

    // 2. Weibo sdkad.php (Weibo appends trailing "OK" to JSON body)
    else if (url.includes("/interface/sdk/sdkad.php")) {
      const hasOkSuffix = rawBody.endsWith("OK");
      const jsonStr = hasOkSuffix ? rawBody.slice(0, -2) : rawBody;
      const obj = JSON.parse(jsonStr);
      if (obj && typeof obj === "object") {
        if ("show_push_splash_ad" in obj) obj.show_push_splash_ad = false;
        if ("background_delay_display_time" in obj) obj.background_delay_display_time = ONE_YEAR_SEC;
        if ("lastAdShow_delay_display_time" in obj) obj.lastAdShow_delay_display_time = ONE_YEAR_SEC;
        if ("realtime_ad_video_stall_time" in obj) obj.realtime_ad_video_stall_time = 0;
        if ("realtime_ad_timeout_duration" in obj) obj.realtime_ad_timeout_duration = 0;
        if (Array.isArray(obj.ads)) {
          for (const item of obj.ads) {
            if (!item || typeof item !== "object") continue;
            item.displaytime = 0;
            item.displayintervel = ONE_YEAR_SEC;
            item.allowdaydisplaynum = 0;
            item.begintime = "2090-12-31 00:00:00";
            item.endtime = "2090-12-31 23:59:59";
          }
        }
        outBody = JSON.stringify(obj) + (hasOkSuffix ? "OK" : "");
      }
    }

    // 3. Weibo bootpreload / wbpullad
    else if (/\/v[12]\/ad\/preload/.test(url)) {
      const obj = JSON.parse(rawBody);
      const list = Array.isArray(obj?.ads)
        ? obj.ads
        : Array.isArray(obj?.ads?.creatives)
          ? obj.ads.creatives
          : null;
      if (list) {
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          item.start_time = FUTURE_TS_SEC;
          item.end_time = FUTURE_END_SEC;
          item.daily_display_cnt = 50;
          item.display_duration = 0;
        }
        outBody = JSON.stringify(obj);
      }
    } else if (url.includes("/wbapplua/wbpullad.lua") || url.includes("/preload/get_ad")) {
      const obj = JSON.parse(rawBody);
      if (Array.isArray(obj?.cached_ad?.ads)) {
        for (const item of obj.cached_ad.ads) {
          if (!item || typeof item !== "object") continue;
          item.show_count = 50;
          item.duration = 0;
          item.start_date = FUTURE_TS_SEC;
          item.end_date = FUTURE_END_SEC;
        }
        outBody = JSON.stringify(obj);
      }
    }

    // 4. JD / JingFen: start, basicConfig (disable HTTPDNS bypass), delivery_show
    else if (/[?&]functionId=start(?=&|$)/.test(url)) {
      const obj = JSON.parse(rawBody);
      if (obj && typeof obj === "object") {
        if (Array.isArray(obj.images)) obj.images = [];
        if (Array.isArray(obj?.data?.images)) obj.data.images = [];
        if (Array.isArray(obj?.data?.list)) obj.data.list = [];
        if ("showTimesDaily" in obj) obj.showTimesDaily = 0;
        if ("countdown" in obj) obj.countdown = 0;
        autoCleanSplash(obj);
        outBody = JSON.stringify(obj);
      }
    } else if (/[?&]functionId=basicConfig(?=&|$)/.test(url)) {
      const obj = JSON.parse(rawBody);
      if (obj?.data) {
        if (obj.data.JDHttpToolKit?.httpdns) {
          obj.data.JDHttpToolKit.httpdns.httpdns = 0;
        }
        if (obj.data.JDMessage?.socketmonitor) {
          obj.data.JDMessage.socketmonitor.isSocketEstablishedAhead = 0;
          obj.data.JDMessage.socketmonitor.isSocketReport = 0;
        }
        outBody = JSON.stringify(obj);
      }
    } else if (/[?&]functionId=delivery_show(?=&|$)/.test(url)) {
      const obj = JSON.parse(rawBody);
      if (obj?.data?.materialList) {
        if (Array.isArray(obj.data.materialList)) {
          obj.data.materialList = [];
        } else if (typeof obj.data.materialList === "object") {
          obj.data.materialList.startTime = FUTURE_TS_MS_NUM;
          obj.data.materialList.endTime = FUTURE_END_MS_NUM;
        }
        outBody = JSON.stringify(obj);
      }
    }

    // 5. Taobao splash awesome get + cloudvideo splash
    else if (url.includes("mtop.taobao.cloudvideo.video.query")) {
      const obj = JSON.parse(rawBody);
      if (obj?.data) {
        if ("duration" in obj.data) obj.data.duration = "0";
        if (Array.isArray(obj.data.resources)) obj.data.resources = [];
        if (Array.isArray(obj.data.caches)) obj.data.caches = [];
        if ("respTimeInMs" in obj.data) obj.data.respTimeInMs = FUTURE_TS_MS;
        outBody = JSON.stringify(obj);
      }
    } else if (url.includes("mtop.taobao.wireless.home.splash.awesome.get")) {
      const obj = JSON.parse(rawBody);
      const sections = obj?.data?.containers?.splash_home_base?.base?.sections;
      if (Array.isArray(sections)) {
        for (const sec of sections) {
          const splashList = sec?.bizData?.["taobao-splash"]?.data;
          if (!Array.isArray(splashList)) continue;
          for (const item of splashList) {
            if (!item || typeof item !== "object") continue;
            item.waitTime = "0";
            item.times = "0";
            item.hotStart = "false";
            item.coldStart = "false";
            item.haveVoice = "false";
            item.enable4G = "false";
            item.startTime = FUTURE_TS_MS;
            item.endTime = FUTURE_END_MS;
            item.gmtStart = "2090-12-31 00:00:00";
            item.gmtEnd = "2090-12-31 23:59:59";
            item.gmtStartMs = FUTURE_TS_MS;
            item.gmtEndMs = FUTURE_END_MS;
            if ("imgUrl" in item) item.imgUrl = "";
            if ("videoUrl" in item) item.videoUrl = "";
          }
        }
        outBody = JSON.stringify(obj);
      }
    }

    // 6. Amap splash_screen
    else if (url.includes("/valueadded/alimama/splash_screen")) {
      const obj = JSON.parse(rawBody);
      if (Array.isArray(obj?.data?.ad)) {
        for (const item of obj.data.ad) {
          if (item?.set?.setting) {
            item.set.setting.display_time = 0;
          }
          if (Array.isArray(item?.creative)) {
            for (const c of item.creative) {
              if (!c || typeof c !== "object") continue;
              c.start_time = FUTURE_TS_SEC;
              c.end_time = FUTURE_END_SEC;
            }
          }
        }
        outBody = JSON.stringify(obj);
      }
    }

    // 7. Xiaohongshu system_service/config (strip splash & loading_img only)
    else if (url.includes("/system_service/config")) {
      const obj = JSON.parse(rawBody);
      if (obj?.data && typeof obj.data === "object") {
        delete obj.data.splash;
        delete obj.data.loading_img;
        outBody = JSON.stringify(obj);
      }
    }

    // 8. Auto-Splash Guard fallback for newly renamed/unlisted splash APIs
    else {
      const obj = JSON.parse(rawBody);
      if (autoCleanSplash(obj)) {
        outBody = JSON.stringify(obj);
        recordAutoHit(url);
      }
    }

    $done(outBody !== null ? { body: outBody } : {});
  } catch (err) {
    console.log(`[iPhoneScreenAdblock] passthrough due to error: ${err}`);
    $done({});
  }
}
