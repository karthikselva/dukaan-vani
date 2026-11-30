// Wi-Fi (home network + fallback access point) and the status page.
#include "web.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "agent.h"
#include "applog.h"
#include "call_state.h"
#include "env_config.h"
#include "esp_event.h"
#include "esp_http_server.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "esp_system.h"
#include "soc/rtc_cntl_reg.h"
#include "soc/soc.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "mdns.h"
#include "tune.h"
#include "usb_headset.h"
#include "web_tune_js.h"

#define AP_SSID "xiao-phone-test"
#define AP_PASS "agora1234"
#define HOSTNAME "xiao-phone"

static EventGroupHandle_t s_wifi;
#define WIFI_UP BIT0
static char s_ip[16] = "-";

static const char PAGE[] =
    "<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width'>"
    "<title>XIAO phone agent</title><style>"
    "body{font:15px system-ui;margin:0;background:#111;color:#eee}"
    "#sig{position:sticky;top:0;z-index:9;display:flex;align-items:center;gap:14px;padding:10px 16px;background:#222;border-bottom:3px solid #555}"
    "#sig b{font-size:34px;font-variant-numeric:tabular-nums}#sig small{display:block;color:#aaa}"
    "#wrap{display:flex;gap:16px;padding:16px;align-items:flex-start;flex-wrap:wrap}#main{flex:1 1 420px;min-width:0}"
    "#ref{flex:0 1 300px;border-collapse:collapse;font-size:13px}#ref td,#ref th{border:1px solid #333;padding:4px 6px;text-align:left}"
    "#ref tr.cur{outline:2px solid #fff}"
    "button{font:inherit;margin:4px 4px 4px 0;padding:6px 10px}"
    "#st{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:12px 0}"
    "#log{background:#000;padding:8px;height:50vh;overflow:auto;font:12px monospace;white-space:pre-wrap}"
    ".on{color:#6f6}.off{color:#888}</style></head><body>"
    "<div id=sig><b id=rv>--</b><div><span id=rl>Wi-Fi signal</span><small id=rd>waiting for Wi-Fi</small></div></div>"
    "<div id=wrap><div id=main>"
    "<h3>XIAO phone agent</h3><div id=st></div>"
    "<button onclick=\"cmd('press?key=play')\">Press headset button (answer / hang up)</button>"
    "<button onclick=\"cmd('press?key=up')\">Vol +</button><button onclick=\"cmd('press?key=down')\">Vol -</button>"
    "<label><input type=checkbox id=aa onchange=\"cmd('set?auto_answer='+(this.checked?1:0))\"> auto-answer</label>"
    "<div id=tn></div><pre id=log></pre></div>"
    "<table id=ref><tr><th>RSSI</th><th>Signal</th><th>Voice call</th></tr>"
    "<tr id=r0 style='color:#6f6'><td>-30 to -55</td><td>Excellent</td><td>Clean audio</td></tr>"
    "<tr id=r1 style='color:#9e6'><td>-55 to -65</td><td>Good</td><td>Fine</td></tr>"
    "<tr id=r2 style='color:#fd5'><td>-65 to -70</td><td>Fair</td><td>Occasional glitches</td></tr>"
    "<tr id=r3 style='color:#f93'><td>-70 to -80</td><td>Weak</td><td>Robotic voice, cuts</td></tr>"
    "<tr id=r4 style='color:#f55'><td>below -80</td><td>Very poor</td><td>Calls fail or drop</td></tr>"
    "<tr><td colspan=3 style='color:#aaa'>dBm is negative: closer to 0 is stronger. 10 dB = 10x. "
    "In a call, agent should be near 8000/s with dry 0.</td></tr></table></div><script>"
    "const B=[[-55,'Excellent','#6f6'],[-65,'Good','#9e6'],[-70,'Fair','#fd5'],[-80,'Weak','#f93'],[-999,'Very poor','#f55']];"
    "let seq=0,first=true;function cmd(p){fetch('/'+p)}"
    "async function poll(){try{let r=await fetch('/status?after='+seq),j=await r.json();"
    "if(j.wifi&&j.rssi){let k=B.findIndex(x=>j.rssi>=x[0]);rv.textContent=j.rssi+' dBm';rv.style.color=B[k][2];"
    "sig.style.borderColor=B[k][2];rl.textContent=B[k][1]+' signal';rd.textContent='channel '+j.ch+' · AP '+j.bssid;"
    "for(let i=0;i<5;i++)document.getElementById('r'+i).className=i==k?'cur':''}"
    "else{rv.textContent='--';rv.style.color='#888';sig.style.borderColor='#555';rl.textContent='Wi-Fi not connected';rd.textContent=''}"
    "let b=v=>`<span class=${v?'on':'off'}>${v?'yes':'no'}</span>`;"
    "st.innerHTML=`<b>Call</b><span>${j.call}</span><b>Agent</b><span>${j.agent}</span>"
    "<b>Home Wi-Fi</b><span>${j.wifi?j.ip:'not connected'}</span><b>Phone connected</b>${b(j.mounted)}"
    "<b>Phone audio</b>${b(j.spk)}<b>Call mic open</b>${b(j.mic)}"
    "<b>Caller level</b><span>${j.phone}</span><b>Agent level</b><span>${j.agentlvl}</span>`;"
    "if(first){aa.checked=j.auto_answer;first=false}"
    "if(j.log){for(const l of j.log.split('\\n')){if(!l)continue;let i=l.indexOf('|');seq=+l.slice(0,i);log.textContent+=l.slice(i+1)+'\\n'}"
    "log.scrollTop=1e9}}catch(e){}setTimeout(poll,700)}poll()</script><script src=/tune.js></script></body></html>";

bool web_wifi_up(void) { return s_wifi && (xEventGroupGetBits(s_wifi) & WIFI_UP); }

// iPhone/iPad hotspots broadcast "Name’s iPad" with a curly apostrophe (U+2019), but .env is often
// typed with a straight one. When the network isn't found, retry with the other apostrophe.
static void swap_apostrophe(void) {
  wifi_config_t c;
  if (esp_wifi_get_config(WIFI_IF_STA, &c) != ESP_OK) return;
  char in[33] = {0}, out[33] = {0};
  memcpy(in, c.sta.ssid, 32);
  size_t o = 0;
  bool changed = false;
  for (size_t i = 0; in[i] && o < 32; i++) {
    if (in[i] == 0x27 && o + 3 <= 32) {
      out[o++] = (char)0xE2; out[o++] = (char)0x80; out[o++] = (char)0x99; changed = true;
    } else if ((unsigned char)in[i] == 0xE2 && (unsigned char)in[i + 1] == 0x80 && (unsigned char)in[i + 2] == 0x99) {
      out[o++] = 0x27; i += 2; changed = true;
    } else {
      out[o++] = in[i];
    }
  }
  if (!changed) return;
  memset(c.sta.ssid, 0, sizeof c.sta.ssid);
  memcpy(c.sta.ssid, out, o);
  esp_wifi_set_config(WIFI_IF_STA, &c);
  applog("Wi-Fi not found; trying '%s'", out);
}

static void on_wifi(void *arg, esp_event_base_t base, int32_t id, void *data) {
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
    esp_wifi_connect();
  } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
    wifi_event_sta_disconnected_t *d = (wifi_event_sta_disconnected_t *)data;
    applog("diag: Wi-Fi disconnected reason %d rssi %d", d->reason, d->rssi);
    if (d->reason == WIFI_REASON_NO_AP_FOUND) swap_apostrophe();
    if (web_wifi_up()) applog("home Wi-Fi lost; reconnecting");
    xEventGroupClearBits(s_wifi, WIFI_UP);
    vTaskDelay(pdMS_TO_TICKS(1000));
    esp_wifi_connect();
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    ip_event_got_ip_t *e = (ip_event_got_ip_t *)data;
    snprintf(s_ip, sizeof s_ip, IPSTR, IP2STR(&e->ip_info.ip));
    applog("home Wi-Fi up: http://%s (or http://" HOSTNAME ".local)", s_ip);
    xEventGroupSetBits(s_wifi, WIFI_UP);
  }
}

// Diagnostics: scan the APs for our SSID once, then log RSSI every 5 s.
static void diag_task(void *arg) {
  bool scanned = false;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(5000));
    if (!web_wifi_up()) continue;
    wifi_ap_record_t ap;
    if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK)
      applog("diag: rssi %d dBm ch %d bssid %02x:%02x:%02x:%02x:%02x:%02x", ap.rssi, ap.primary, ap.bssid[0],
             ap.bssid[1], ap.bssid[2], ap.bssid[3], ap.bssid[4], ap.bssid[5]);
    if (!scanned) {
      scanned = true;
      wifi_scan_config_t sc = {.ssid = (uint8_t *)WIFI_SSID};
      if (esp_wifi_scan_start(&sc, true) == ESP_OK) {
        uint16_t n = 12;
        static wifi_ap_record_t recs[12];
        esp_wifi_scan_get_ap_records(&n, recs);
        applog("diag: scan found %d APs for this SSID", n);
        for (int i = 0; i < n; i++)
          applog("diag:  ap %02x:%02x:%02x:%02x:%02x:%02x ch %d rssi %d", recs[i].bssid[0], recs[i].bssid[1],
                 recs[i].bssid[2], recs[i].bssid[3], recs[i].bssid[4], recs[i].bssid[5], recs[i].primary,
                 recs[i].rssi);
      }
      wifi_scan_config_t sa = {0};
      if (esp_wifi_scan_start(&sa, true) == ESP_OK) {
        uint16_t total = 0;
        esp_wifi_scan_get_ap_num(&total);
        esp_wifi_clear_ap_list();
        applog("diag: %d 2.4 GHz networks visible in total", total);
      }
    }
  }
}

static esp_err_t page_get(httpd_req_t *req) {
  httpd_resp_set_type(req, "text/html");
  return httpd_resp_send(req, PAGE, HTTPD_RESP_USE_STRLEN);
}

static int query_int(httpd_req_t *req, const char *key, int fallback) {
  char q[96], v[16];
  if (httpd_req_get_url_query_str(req, q, sizeof q) != ESP_OK) return fallback;
  if (httpd_query_key_value(q, key, v, sizeof v) != ESP_OK) return fallback;
  return atoi(v);
}

static esp_err_t status_get(httpd_req_t *req) {
  static char logbuf[4096], esc[4600], json[5400];
  applog_since((uint32_t)query_int(req, "after", 0), logbuf, sizeof logbuf);
  size_t e = 0;
  for (const char *p = logbuf; *p && e < sizeof esc - 3; p++) {
    if (*p == '"' || *p == '\\') { esc[e++] = '\\'; esc[e++] = *p; }
    else if (*p == '\n') { esc[e++] = '\\'; esc[e++] = 'n'; }
    else if ((unsigned char)*p >= 0x20) esc[e++] = *p;
  }
  esc[e] = 0;
  headset_status_t hs = usb_headset_status();
  wifi_ap_record_t ap = {0};
  bool have_ap = web_wifi_up() && esp_wifi_sta_get_ap_info(&ap) == ESP_OK;
  char bssid[18] = "";
  if (have_ap) snprintf(bssid, sizeof bssid, "%02x:%02x:%02x:%02x:%02x:%02x", ap.bssid[0], ap.bssid[1], ap.bssid[2], ap.bssid[3], ap.bssid[4], ap.bssid[5]);
  snprintf(json, sizeof json,
           "{\"rssi\":%d,\"ch\":%d,\"bssid\":\"%s\",\"call\":\"%s\",\"agent\":\"%s\",\"wifi\":%s,\"ip\":\"%s\",\"mounted\":%s,\"spk\":%s,\"mic\":%s,"
           "\"phone\":%d,\"agentlvl\":%d,\"auto_answer\":%s,\"log\":\"%s\"}",
           have_ap ? ap.rssi : 0, have_ap ? ap.primary : 0, bssid,
           call_state_name(g_state), agent_state_name(agent_state()), web_wifi_up() ? "true" : "false", s_ip,
           hs.mounted ? "true" : "false", hs.spk_open ? "true" : "false", hs.mic_open ? "true" : "false",
           hs.phone_peak, hs.agent_peak, g_call.auto_answer ? "true" : "false", esc);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t press_get(httpd_req_t *req) {
  char q[32], key[8] = "play";
  if (httpd_req_get_url_query_str(req, q, sizeof q) == ESP_OK) httpd_query_key_value(q, "key", key, sizeof key);
  uint16_t usage = !strcmp(key, "up") ? HS_KEY_VOLUME_UP : !strcmp(key, "down") ? HS_KEY_VOLUME_DOWN : HS_KEY_PLAY_PAUSE;
  applog("web: press %s", key);
  usb_headset_press(usage);
  return httpd_resp_send(req, "ok", 2);
}

static esp_err_t set_get(httpd_req_t *req) {
  int v = query_int(req, "auto_answer", -1);
  if (v >= 0) {
    g_call.auto_answer = v != 0;
    applog("web: auto-answer %s", v ? "on" : "off");
  }
  return httpd_resp_send(req, "ok", 2);
}

// ---- audio settings (tune.h): panel script, values, set, reset, restart ----

static esp_err_t tune_js_get(httpd_req_t *req) {
  httpd_resp_set_type(req, "application/javascript");
  return httpd_resp_send(req, TUNE_JS, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t tune_get(httpd_req_t *req) {
  static char vals[600], json[800];
  tune_values_json(vals, sizeof vals);
  snprintf(json, sizeof json, "{\"ver\":%lu,\"dirty\":%s,\"sync\":\"%s\",\"v\":%s}", (unsigned long)g_tune.ver,
           tune_dirty() ? "true" : "false", tune_sync_status(), vals);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t tune_set_get(httpd_req_t *req) {
  char q[96], k[24], v[16];
  if (httpd_req_get_url_query_str(req, q, sizeof q) != ESP_OK || httpd_query_key_value(q, "k", k, sizeof k) != ESP_OK ||
      httpd_query_key_value(q, "v", v, sizeof v) != ESP_OK || !tune_set(k, v)) {
    httpd_resp_set_status(req, "400 Bad Request");
    return httpd_resp_send(req, "bad setting", HTTPD_RESP_USE_STRLEN);
  }
  return httpd_resp_send(req, "ok", 2);
}

static esp_err_t tune_reset_get(httpd_req_t *req) {
  tune_reset();
  return httpd_resp_send(req, "ok", 2);
}

static esp_err_t restart_get(httpd_req_t *req) {
  applog("web: restarting");
  httpd_resp_send(req, "restarting", HTTPD_RESP_USE_STRLEN);
  vTaskDelay(pdMS_TO_TICKS(300));
  esp_restart();
  return ESP_OK;
}

// Restart into the ROM serial bootloader so the laptop can flash it over USB
// without holding B. Plug the XIAO into the laptop first.
static esp_err_t flashmode_get(httpd_req_t *req) {
  applog("web: restarting into flash mode");
  httpd_resp_send(req, "restarting into flash mode", HTTPD_RESP_USE_STRLEN);
  vTaskDelay(pdMS_TO_TICKS(300));
  REG_WRITE(RTC_CNTL_OPTION1_REG, RTC_CNTL_FORCE_DOWNLOAD_BOOT);
  esp_restart();
  return ESP_OK;
}

void web_start(void) {
  s_wifi = xEventGroupCreate();
  ESP_ERROR_CHECK(esp_netif_init());
  ESP_ERROR_CHECK(esp_event_loop_create_default());
  esp_netif_create_default_wifi_sta();
  esp_netif_create_default_wifi_ap();
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  ESP_ERROR_CHECK(esp_wifi_init(&cfg));
  ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_wifi, NULL));
  ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_wifi, NULL));

  wifi_config_t sta = {0};
  strncpy((char *)sta.sta.ssid, WIFI_SSID, sizeof sta.sta.ssid);
  strncpy((char *)sta.sta.password, WIFI_PASSWORD, sizeof sta.sta.password);
  // Campus/venue networks have many APs with one SSID. The default fast scan joins the FIRST
  // one found, which can be a far AP at -70 dBm while one at -42 dBm is next to us: choppy,
  // robotic agent audio and dropped calls. Scan every channel and join the strongest.
  sta.sta.scan_method = WIFI_ALL_CHANNEL_SCAN;
  sta.sta.sort_method = WIFI_CONNECT_AP_BY_SIGNAL;
  sta.sta.threshold.rssi = -127;
  wifi_config_t ap = {
      .ap = {.ssid = AP_SSID, .ssid_len = sizeof(AP_SSID) - 1, .password = AP_PASS, .max_connection = 2,
             .authmode = WIFI_AUTH_WPA2_PSK},
  };
  ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
  ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &sta));
  ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &ap));
  ESP_ERROR_CHECK(esp_wifi_start());
  esp_wifi_set_ps(WIFI_PS_NONE);  // power save adds latency bursts to call audio
  xTaskCreate(diag_task, "diag", 6144, NULL, 1, NULL);

  if (mdns_init() == ESP_OK) {
    mdns_hostname_set(HOSTNAME);
    mdns_service_add(NULL, "_http", "_tcp", 80, NULL, 0);
  }

  httpd_config_t hc = HTTPD_DEFAULT_CONFIG();
  hc.stack_size = 8192;
  hc.max_uri_handlers = 16;
  httpd_handle_t srv;
  ESP_ERROR_CHECK(httpd_start(&srv, &hc));
  httpd_uri_t routes[] = {
      {.uri = "/", .method = HTTP_GET, .handler = page_get},
      {.uri = "/status", .method = HTTP_GET, .handler = status_get},
      {.uri = "/press", .method = HTTP_GET, .handler = press_get},
      {.uri = "/set", .method = HTTP_GET, .handler = set_get},
      {.uri = "/flashmode", .method = HTTP_GET, .handler = flashmode_get},
      {.uri = "/tune.js", .method = HTTP_GET, .handler = tune_js_get},
      {.uri = "/tune", .method = HTTP_GET, .handler = tune_get},
      {.uri = "/tune_set", .method = HTTP_GET, .handler = tune_set_get},
      {.uri = "/tune_reset", .method = HTTP_GET, .handler = tune_reset_get},
      {.uri = "/restart", .method = HTTP_GET, .handler = restart_get},
  };
  for (size_t i = 0; i < sizeof routes / sizeof routes[0]; i++) httpd_register_uri_handler(srv, &routes[i]);
  applog("fallback Wi-Fi '%s' at http://192.168.4.1; joining '%s'...", AP_SSID, WIFI_SSID);

  if (!(xEventGroupWaitBits(s_wifi, WIFI_UP, pdFALSE, pdTRUE, pdMS_TO_TICKS(20000)) & WIFI_UP)) {
    applog("home Wi-Fi not up yet (wrong password or out of range?); still trying");
  }
}
