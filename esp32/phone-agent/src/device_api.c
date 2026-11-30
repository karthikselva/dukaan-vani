// Talks to the Next.js app's /api/device/* routes. The server signs the Agora
// token and starts the agent, so no Agora secrets live on the device.
#include "device_api.h"

#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "applog.h"
#include "env_config.h"
#include "esp_wifi.h"
#include "tune.h"


#define RESP_MAX 2048

typedef struct {
  char *buf;
  int len;
  int cap;
} resp_t;

static esp_err_t on_http_event(esp_http_client_event_t *evt) {
  resp_t *r = (resp_t *)evt->user_data;
  if (evt->event_id == HTTP_EVENT_ON_DATA && r && r->len + evt->data_len < r->cap) {
    memcpy(r->buf + r->len, evt->data, evt->data_len);
    r->len += evt->data_len;
    r->buf[r->len] = 0;
  }
  return ESP_OK;
}

// POST json body to path; response text lands in resp (NUL-terminated). Returns the HTTP status.
int device_api_post(const char *path, const char *body, char *resp, int cap) {
  char url[160];
  snprintf(url, sizeof url, "%s%s", APP_BASE_URL, path);
  resp_t r = {.buf = resp, .len = 0, .cap = cap};
  resp[0] = 0;

  esp_http_client_config_t cfg = {
      .url = url,
      .method = HTTP_METHOD_POST,
      .timeout_ms = 20000,  // starting an agent takes a few seconds
      .event_handler = on_http_event,
      .user_data = &r,
      .crt_bundle_attach = esp_crt_bundle_attach,  // only used for https://
      .buffer_size = 1024,
      .buffer_size_tx = 512,
  };
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (!c) return -1;

  char auth[96];
  snprintf(auth, sizeof auth, "Bearer %s", DEVICE_SECRET);
  esp_http_client_set_header(c, "Authorization", auth);
  esp_http_client_set_header(c, "Content-Type", "application/json");
  esp_http_client_set_post_field(c, body, strlen(body));

  esp_err_t err = esp_http_client_perform(c);
  int status = err == ESP_OK ? esp_http_client_get_status_code(c) : -1;
  if (err != ESP_OK) applog("POST %s failed: %s", path, esp_err_to_name(err));
  esp_http_client_cleanup(c);
  return status;
}

static bool copy_str(const cJSON *root, const char *key, char *dst, size_t cap) {
  const cJSON *v = cJSON_GetObjectItem(root, key);
  if (!cJSON_IsString(v) || strlen(v->valuestring) >= cap) return false;
  strcpy(dst, v->valuestring);
  return true;
}

bool device_api_start(device_session_t *out) {
  static char resp[RESP_MAX];
  int status = device_api_post("/api/device/start", "{}", resp, sizeof resp);
  if (status != 200) {
    applog("start: HTTP %d %s", status, resp);
    return false;
  }
  cJSON *root = cJSON_Parse(resp);
  if (!root) return false;
  const cJSON *uid = cJSON_GetObjectItem(root, "uid");
  bool ok = copy_str(root, "app_id", out->app_id, sizeof out->app_id) &&
            copy_str(root, "channel", out->channel, sizeof out->channel) &&
            copy_str(root, "token", out->token, sizeof out->token) &&
            copy_str(root, "agent_id", out->agent_id, sizeof out->agent_id) && cJSON_IsNumber(uid);
  if (ok) out->uid = (uint32_t)uid->valuedouble;
  // Older servers send no "transport": they are Agora.
  if (!copy_str(root, "transport", out->transport, sizeof out->transport)) strcpy(out->transport, "agora");
  // Settings from the website (/admin/phone), unless this chip's page has unsynced edits.
  tune_apply_server(cJSON_GetObjectItem(root, "tune"), false);
  cJSON_Delete(root);
  if (!ok) applog("start: unexpected response");
  return ok;
}

void device_api_stop(const char *agent_id) {
  static char resp[256];
  static char body[1100];
  // With the call's audio stats and the settings it ran with, for the website's quality table.
  int n = snprintf(body, sizeof body, "{\"agent_id\":\"%s\"", agent_id);
  if (g_call_audio.valid) {
    wifi_ap_record_t ap;
    if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) g_call_audio.rssi = ap.rssi;
    n += snprintf(body + n, sizeof body - n, ",\"ver\":%lu,\"stats\":", (unsigned long)g_tune.ver);
    n += call_audio_json(body + n, sizeof body - n);
    n += snprintf(body + n, sizeof body - n, ",\"tune\":");
    n += tune_values_json(body + n, sizeof body - n);
    g_call_audio.valid = false;
  }
  snprintf(body + n, sizeof body - n, "}");
  int status = device_api_post("/api/device/stop", body, resp, sizeof resp);
  applog("stop: HTTP %d", status);
}
