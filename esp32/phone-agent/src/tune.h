#pragma once
// Runtime audio settings, changeable without a rebuild: from this chip's page
// (http://xiao-phone.local) or the website (/admin/phone). Kept in flash (NVS) and
// synced with the server (/api/device/settings); the server copy is the one both
// pages show. Keys, ranges and defaults match lib/device-tune.ts in the app.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
  uint32_t ver;          // server settings version these values came from
  char language[4];      // call language (server uses it; shown on both pages)
  int32_t jitter_start_ms;
  int32_t jitter_target_ms;
  int32_t jitter_force_ms;
  int32_t jitter_max_ms;
  int32_t trim;
  int32_t agent_gain_pct;
  int32_t caller_gain_pct;
  int32_t duplex_gate;
  int32_t usb_rates;     // bit 0..3 = 8/16/32/48 kHz offered to the phone (applies after restart)
  int32_t sdk_jitter;
  int32_t interrupt_ms;  // agent settings: the server uses them, the chip only shows them
  int32_t silence_ms;
  float speech_threshold;
} tune_t;

extern volatile tune_t g_tune;

void tune_init(void);  // load from flash (defaults if none)
// Set one value from the chip's page ("jitter_start_ms", "240"). Clamped. Marks it to push to the server.
bool tune_set(const char *key, const char *value);
void tune_reset(void);             // all defaults (marked to push)
bool tune_dirty(void);             // local changes not yet on the server
// JSON object of the values, e.g. {"jitter_start_ms":240,...}; returns length.
int tune_values_json(char *buf, size_t cap);
// Apply a server reply (flat object with "ver", "language" and the keys). Skipped while
// local changes are waiting to be pushed, unless `force`.
struct cJSON;
void tune_apply_server(const struct cJSON *obj, bool force);
void tune_sync_start(void);        // background: push local changes / pick up website changes while idle
const char *tune_sync_status(void);

// Per-call audio stats, filled by main.c during the call and sent with /api/device/stop.
typedef struct {
  bool valid;
  uint32_t secs, rate, agent_in, dry, cut, trimmed, full;
  uint32_t buf_min, buf_max, agent_peak, caller_peak;  // buf in agent samples (8 per ms)
  int rssi;
} call_audio_t;
extern call_audio_t g_call_audio;
int call_audio_json(char *buf, size_t cap);  // {"secs":..,...}
