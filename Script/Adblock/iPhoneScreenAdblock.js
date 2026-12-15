/**
 * iPhone Screen Adblock — Minimal Splash-Only JSON Cleaner
 * Scope: Strictly splash/startup endpoints for 6 apps that require structured JSON
 * responses to prevent local cache fallback or breaking non-splash config fields:
 *   1. JD / JingFen (api.m.jd.com functionId=start)
 *   2. Weibo (sdkad.php, ad/preload, wbpullad.lua / preload/get_ad)
 *   3. Taobao (mtop.taobao.wireless.home.splash.awesome.get)
 *   4. Amap (ws/valueadded/alimama/splash_screen)
 *   5. Xiaohongshu (api/sns/v1/system_service/config — splash/loading_img keys only)
 *   6. Bilibili (x/v2/splash/show|list|event/list2?|brand/list)
 *
 * Fail-open guarantee: Any parse error or unexpected payload immediately calls $done({}).
 */

const FUTURE_TS_SEC = 3818332800; // 2090-12-31 00:00:00 UTC
const FUTURE_END_SEC = 3818419199; // 2090-12-31 23:59:59 UTC
const FUTURE_TS_MS = "3818332800000";
const FUTURE_END_MS = "3818419199000";
const ONE_YEAR_SEC = 31536000;

const url = (typeof $request !== "undefined" && $request && $request.url) || "";
const rawBody = (typeof $response !== "undefined" && $response && $response.body) || "";

if (!url || !rawBody) {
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

    // 4. JD / JingFen start splash
    else if (url.includes("functionId=start")) {
      const obj = JSON.parse(rawBody);
      if (obj && typeof obj === "object") {
        if (Array.isArray(obj.images)) obj.images = [];
        if ("showTimesDaily" in obj) obj.showTimesDaily = 0;
        if ("countdown" in obj) obj.countdown = 0;
        outBody = JSON.stringify(obj);
      }
    }

    // 5. Taobao splash awesome get
    else if (url.includes("mtop.taobao.wireless.home.splash.awesome.get")) {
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

    $done(outBody !== null ? { body: outBody } : {});
  } catch (err) {
    console.log(`[iPhoneScreenAdblock] passthrough due to error: ${err}`);
    $done({});
  }
}
