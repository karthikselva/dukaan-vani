// Runtime audio settings: flash storage, the chip page's edits, and sync with the server.
#include "tune.h"

#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "agent.h"
#include "applog.h"
#include "call_state.h"
#include "cJSON.h"
#include "device_api.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs.h"
#include "web.h"

volatile tune_t g_tune;
call_audio_t g_call_audio;

typedef struct {
  const char *key;
  size_t off;
  bool is_float;
  float min, max, def;
} field_t;

#define F(k, mn, mx, d) {#k, offsetof(tune_t, k), false, mn, mx, d}
// Same keys, ranges and defaults as lib/device-tune.ts.
static const field_t FIELDS[] = {
    F(jitter_start_ms, 40, 1000, 240),
    F(jitter_target_ms, 0, 1000, 200),
    F(jitter_force_ms, 50, 2000, 400),
    F(jitter_max_ms, 300, 1900, 1500),
    F(trim, 0, 1, 1),
    F(agent_gain_pct, 10, 400, 100),
    F(caller_gain_pct, 10, 400, 100),
    F(duplex_gate, 0, 32000, 0),
    F(usb_rates, 1, 15, 15),
    F(sdk_jitter, 0, 1, 1),
    F(interrupt_ms, 100, 1500, 400),
    F(silence_ms, 300, 2000, 700),
    {"speech_threshold", offsetof(tune_t, speech_threshold), true, 0.1f, 0.9f, 0.5f},
};
#define N_FIELDS (sizeof FIELDS / sizeof FIELDS[0])
static const char *LANGS[] = {"en", "hi", "kn", "ta", "te", "mr", "bn"};

// Flash copy: the settings plus whether they still need pushing. Bump MAGIC when tune_t changes.
#define MAGIC 0x54554E01
typedef struct {
  uint32_t magic;
  tune_t t;
  bool dirty;
} stored_t;

static bool s_dirty;
static char s_status[64] = "not synced yet";

static void set_field(const field_t *f, float v) {
  if (v < f->min) v = f->min;
  if (v > f->max) v = f->max;
  uint8_t *base = (uint8_t *)&g_tune;
  if (f->is_float) *(volatile float *)(base + f->off) = v;
  else *(volatile int32_t *)(base + f->off) = (int32_t)(v + (v >= 0 ? 0.5f : -0.5f));
}

static float get_field(const field_t *f) {
  const uint8_t *base = (const uint8_t *)&g_tune;
  return f->is_float ? *(const volatile float *)(base + f->off) : (float)*(const volatile int32_t *)(base + f->off);
}

static void set_language(const char *v) {
  for (size_t i = 0; i < sizeof LANGS / sizeof LANGS[0]; i++)
    if (!strcmp(v, LANGS[i])) {
      strcpy((char *)g_tune.language, LANGS[i]);
      return;
    }
}

static void defaults(void) {
  for (size_t i = 0; i < N_FIELDS; i++) set_field(&FIELDS[i], FIELDS[i].def);
  strcpy((char *)g_tune.language, "en");
}

static void save(void) {
  stored_t s = {.magic = MAGIC, .dirty = s_dirty};
  memcpy(&s.t, (const void *)&g_tune, sizeof s.t);
  nvs_handle_t h;
  if (nvs_open("tune", NVS_READWRITE, &h) != ESP_OK) return;
  nvs_set_blob(h, "v", &s, sizeof s);
  nvs_commit(h);
  nvs_close(h);
}

void tune_init(void) {
  defaults();
  g_tune.ver = 0;
  stored_t s;
  size_t len = sizeof s;
  nvs_handle_t h;
  if (nvs_open("tune", NVS_READONLY, &h) == ESP_OK) {
    if (nvs_get_blob(h, "v", &s, &len) == ESP_OK && len == sizeof s && s.magic == MAGIC) {
      memcpy((void *)&g_tune, &s.t, sizeof s.t);
      s_dirty = s.dirty;
      // Re-clamp in case ranges changed.
      for (size_t i = 0; i < N_FIELDS; i++) set_field(&FIELDS[i], get_field(&FIELDS[i]));
    }
    nvs_close(h);
  }
  applog("settings v%lu%s: buffer %ld/%ld ms, volume agent %ld%% caller %ld%%, gate %ld, rates 0x%lx",
         (unsigned long)g_tune.ver, s_dirty ? " (local changes)" : "", (long)g_tune.jitter_start_ms,
         (long)g_tune.jitter_target_ms, (long)g_tune.agent_gain_pct, (long)g_tune.caller_gain_pct,
         (long)g_tune.duplex_gate, (unsigned long)g_tune.usb_rates);
}

bool tune_set(const char *key, const char *value) {
  if (!strcmp(key, "language")) {
    set_language(value);
  } else {
    const field_t *f = NULL;
    for (size_t i = 0; i < N_FIELDS; i++)
      if (!strcmp(key, FIELDS[i].key)) f = &FIELDS[i];
    if (!f) return false;
    set_field(f, strtof(value, NULL));
  }
  s_dirty = true;
  save();
  applog("settings: %s = %s (local; syncs to the server after the call)", key, value);
  return true;
}

void tune_reset(void) {
  uint32_t ver = g_tune.ver;
  defaults();
  g_tune.ver = ver;
  s_dirty = true;
  save();
  applog("settings: reset to defaults");
}

bool tune_dirty(void) { return s_dirty; }
const char *tune_sync_status(void) { return s_status; }

int tune_values_json(char *buf, size_t cap) {
  int n = snprintf(buf, cap, "{\"language\":\"%s\"", (const char *)g_tune.language);
  for (size_t i = 0; i < N_FIELDS && n < (int)cap; i++) {
    float v = get_field(&FIELDS[i]);
    n += FIELDS[i].is_float ? snprintf(buf + n, cap - n, ",\"%s\":%.2f", FIELDS[i].key, v)
                            : snprintf(buf + n, cap - n, ",\"%s\":%ld", FIELDS[i].key, (long)v);
  }
  if (n < (int)cap) n += snprintf(buf + n, cap - n, "}");
  return n;
}

void tune_apply_server(const cJSON *obj, bool force) {
  if (!cJSON_IsObject(obj)) return;
  if (s_dirty && !force) return;  // local edits win until they are pushed
  tune_t before;
  memcpy(&before, (const void *)&g_tune, sizeof before);
  for (size_t i = 0; i < N_FIELDS; i++) {
    const cJSON *v = cJSON_GetObjectItem(obj, FIELDS[i].key);
    if (cJSON_IsNumber(v)) set_field(&FIELDS[i], (float)v->valuedouble);
  }
  const cJSON *lang = cJSON_GetObjectItem(obj, "language");
  if (cJSON_IsString(lang)) set_language(lang->valuestring);
  const cJSON *ver = cJSON_GetObjectItem(obj, "ver");
  if (cJSON_IsNumber(ver)) g_tune.ver = (uint32_t)ver->valuedouble;
  s_dirty = false;
  if (memcmp(&before, (const void *)&g_tune, sizeof before) != 0) {
    save();
    if (before.ver != g_tune.ver) applog("settings: now v%lu from the server", (unsigned long)g_tune.ver);
    if (before.usb_rates != g_tune.usb_rates) applog("settings: USB rates changed; restart the chip to apply");
  }
}

// Every 20 s while no call is running: push local edits, or check in and pick up website edits.
static void sync_task(void *arg) {
  static char body[700], resp[1024];
  vTaskDelay(pdMS_TO_TICKS(5000));
  for (;;) {
    bool idle = (g_state == CALL_IDLE || g_state == CALL_NO_PHONE) && agent_state() == AGENT_OFF;
    if (web_wifi_up() && idle) {
      bool push = s_dirty;
      if (push) {
        int n = snprintf(body, sizeof body, "{\"ver\":%lu,\"language\":\"%s\",\"tune\":", (unsigned long)g_tune.ver,
                         (const char *)g_tune.language);
        n += tune_values_json(body + n, sizeof body - n);
        snprintf(body + n, sizeof body - n, "}");
      } else {
        snprintf(body, sizeof body, "{\"ver\":%lu}", (unsigned long)g_tune.ver);
      }
      int status = device_api_post("/api/device/settings", body, resp, sizeof resp);
      cJSON *root = status == 200 ? cJSON_Parse(resp) : NULL;
      if (root) {
        tune_apply_server(root, push);
        snprintf(s_status, sizeof s_status, "%s v%lu", push ? "pushed, now" : "in sync,", (unsigned long)g_tune.ver);
        cJSON_Delete(root);
      } else {
        snprintf(s_status, sizeof s_status, "sync failed (HTTP %d)", status);
      }
    }
    vTaskDelay(pdMS_TO_TICKS(s_dirty ? 3000 : 20000));
  }
}

void tune_sync_start(void) { xTaskCreate(sync_task, "tunesync", 6144, NULL, 2, NULL); }

int call_audio_json(char *buf, size_t cap) {
  const call_audio_t *a = &g_call_audio;
  uint32_t secs = a->secs ? a->secs : 1;
  return snprintf(buf, cap,
                  "{\"secs\":%lu,\"rate\":%lu,\"rssi\":%d,\"agent_per_s\":%lu,\"dry\":%lu,\"cut\":%lu,\"trim_ms\":%lu,"
                  "\"buf_min_ms\":%lu,\"buf_max_ms\":%lu,\"full\":%lu,\"agent_peak\":%lu,\"caller_peak\":%lu}",
                  (unsigned long)a->secs, (unsigned long)a->rate, a->rssi, (unsigned long)(a->agent_in / secs),
                  (unsigned long)a->dry, (unsigned long)a->cut, (unsigned long)(a->trimmed / 8),
                  (unsigned long)(a->buf_min == UINT32_MAX ? 0 : a->buf_min / 8), (unsigned long)(a->buf_max / 8),
                  (unsigned long)a->full, (unsigned long)a->agent_peak, (unsigned long)a->caller_peak);
}
