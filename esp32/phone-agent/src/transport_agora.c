// Voice transport: Agora (Conversational AI agent over Agora RTC, via the Agora IoT SDK).
// Implements agent.h. To use another platform, add transport_<name>.c with the same
// functions and build it instead (see docs/swapping-vendors.md).
// One Agora conversational-agent session per phone call.
// Start: POST /api/device/start (server signs the token and starts the agent),
// then join the channel with G.711 u-law 8 kHz. Stop: leave + /api/device/stop.
// All Agora/HTTP work runs on one task so start/stop never overlap.
#include "agent.h"

#include <string.h>

#include "agora_rtc_api.h"
#include "applog.h"
#include "esp_timer.h"
#include "device_api.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "tune.h"
#include "usb_headset.h"

#define AGENT_UID 123456  // AGENT_UID in server/src/providers/agora.ts
#define EV_JOINED BIT0

typedef enum { CMD_START, CMD_STOP } cmd_t;

static QueueHandle_t s_cmds;
static EventGroupHandle_t s_ev;
static volatile agent_state_t s_state = AGENT_OFF;
// When the agent left (ms since boot), 0 while it's here. A leave only counts
// once nobody has come back for AGENT_RETURN_MS. Dukaan Vani never swaps the
// agent mid-call (no language hand-off): the server stops the agent to hang up
// after the goodbye, so wait only long enough to ride out a brief rejoin.
static volatile int64_t s_left_at;
#define AGENT_RETURN_MS 1500
static volatile bool s_sending;
static volatile bool s_want;  // a call currently wants an agent
static connection_id_t s_conn = CONNECTION_ID_INVALID;
static device_session_t s_sess;
static bool s_sdk_ready;

const char *agent_state_name(agent_state_t s) {
  switch (s) {
    case AGENT_OFF: return "off";
    case AGENT_STARTING: return "starting";
    case AGENT_LIVE: return "live";
    case AGENT_STOPPING: return "stopping";
    case AGENT_FAILED: return "failed";
  }
  return "?";
}

agent_state_t agent_state(void) { return s_state; }
bool agent_has_left(void) {
  int64_t left = s_left_at;
  return left && esp_timer_get_time() / 1000 - left >= AGENT_RETURN_MS;
}

// ---- Agora callbacks ----------------------------------------------------------

static void on_join(connection_id_t c, uint32_t uid, int ms) {
  applog("joined channel in %d ms", ms);
  xEventGroupSetBits(s_ev, EV_JOINED);
}
static void on_user_joined(connection_id_t c, uint32_t uid, int ms) {
  applog("remote user %lu joined%s", (unsigned long)uid, uid == AGENT_UID ? " (agent)" : " (NOT the agent!)");
  if (uid == AGENT_UID && s_left_at) {
    applog("agent back after %lld ms (language switch)", esp_timer_get_time() / 1000 - s_left_at);
    s_left_at = 0;
  }
}
static void on_user_offline(connection_id_t c, uint32_t uid, int reason) {
  if (uid == AGENT_UID) {
    applog("agent left (reason %d); waiting up to %d ms for a new one", reason, AGENT_RETURN_MS);
    s_left_at = esp_timer_get_time() / 1000;
    usb_headset_clear_agent();  // the next agent starts from an empty jitter buffer
  }
}
static void on_error(connection_id_t c, int code, const char *msg) { applog("agora error %d: %s", code, msg ? msg : ""); }
static void on_lost(connection_id_t c) { applog("agora connection lost"); }
static void on_audio(connection_id_t c, uint32_t uid, uint16_t ts, const void *data, size_t len,
                     const audio_frame_info_t *info) {
  static uint32_t frames;
  if (frames++ % 250 == 0)
    applog("agent audio from %lu: type %d, %u bytes/frame", (unsigned long)uid, info ? (int)info->data_type : -1,
           (unsigned)len);
  if (uid != AGENT_UID) return;  // only ever play the agent
  if (info && info->data_type == AUDIO_DATA_TYPE_PCM) usb_headset_play_agent((const int16_t *)data, len / 2);
}

void agent_send_caller(const int16_t *pcm, size_t samples) {
  if (!s_sending) return;
  audio_frame_info_t info = {.data_type = AUDIO_DATA_TYPE_PCM};
  agora_rtc_send_audio_data(s_conn, pcm, samples * sizeof(int16_t), &info);
}

// ---- session ------------------------------------------------------------------

static bool sdk_init(const char *app_id) {
  if (s_sdk_ready) return true;
  agora_rtc_event_handler_t h = {
      .on_join_channel_success = on_join,
      .on_user_joined = on_user_joined,
      .on_user_offline = on_user_offline,
      .on_error = on_error,
      .on_connection_lost = on_lost,
      .on_audio_data = on_audio,
  };
  rtc_service_option_t svc = {0};
  svc.area_code = AREA_CODE_GLOB;
  svc.log_cfg.log_level = RTC_LOG_WARNING;
  int rc = agora_rtc_init(app_id, &h, &svc);
  if (rc < 0) {
    applog("agora init failed: %s", agora_rtc_err_2_str(rc));
    return false;
  }
  applog("Agora SDK %s ready", agora_rtc_get_version());
  s_sdk_ready = true;
  return true;
}

static void do_start(void) {
  s_left_at = 0;
  s_state = AGENT_STARTING;
  usb_headset_clear_agent();
  applog("starting agent...");
  if (!device_api_start(&s_sess)) goto fail;
  if (strcmp(s_sess.transport, "agora") != 0) {
    applog("server asked for transport '%s'; this firmware only has 'agora'", s_sess.transport);
    goto fail_stop;
  }
  applog("agent %s on channel %s", s_sess.agent_id, s_sess.channel);
  if (!sdk_init(s_sess.app_id)) goto fail_stop;

  if (agora_rtc_create_connection(&s_conn) < 0) goto fail_stop;
  rtc_channel_options_t o = {0};
  o.auto_subscribe_audio = true;
  o.enable_audio_jitter_buffer = g_tune.sdk_jitter != 0;  // setting (tune.h)
  o.audio_codec_opt.audio_codec_type = AUDIO_CODEC_TYPE_G711U;
  o.audio_codec_opt.pcm_sample_rate = AGENT_RATE;
  o.audio_codec_opt.pcm_channel_num = 1;
  xEventGroupClearBits(s_ev, EV_JOINED);
  int rc = agora_rtc_join_channel(s_conn, s_sess.channel, s_sess.uid, s_sess.token, &o);
  if (rc < 0) {
    applog("join failed: %s", agora_rtc_err_2_str(rc));
    goto fail_conn;
  }
  if (!(xEventGroupWaitBits(s_ev, EV_JOINED, pdFALSE, pdTRUE, pdMS_TO_TICKS(15000)) & EV_JOINED)) {
    applog("join timed out");
    agora_rtc_leave_channel(s_conn);
    goto fail_conn;
  }
  s_sending = true;
  s_state = AGENT_LIVE;
  return;

fail_conn:
  agora_rtc_destroy_connection(s_conn);
  s_conn = CONNECTION_ID_INVALID;
fail_stop:
  device_api_stop(s_sess.agent_id);
fail:
  s_state = AGENT_FAILED;
}

static void do_stop(void) {
  if (s_state == AGENT_OFF) return;
  s_state = AGENT_STOPPING;
  s_sending = false;
  if (s_conn != CONNECTION_ID_INVALID) {
    agora_rtc_leave_channel(s_conn);
    agora_rtc_destroy_connection(s_conn);
    s_conn = CONNECTION_ID_INVALID;
  }
  if (s_sess.agent_id[0]) device_api_stop(s_sess.agent_id);
  memset(&s_sess, 0, sizeof s_sess);
  usb_headset_clear_agent();
  s_state = AGENT_OFF;
  applog("agent session closed");
}

static void agent_task(void *arg) {
  cmd_t cmd;
  for (;;) {
    if (xQueueReceive(s_cmds, &cmd, portMAX_DELAY) != pdTRUE) continue;
    // Skip starts queued for a call that has already ended.
    if (cmd == CMD_START && s_want && s_state == AGENT_OFF) do_start();
    if (cmd == CMD_STOP) do_stop();
  }
}

void agent_init(void) {
  s_cmds = xQueueCreate(4, sizeof(cmd_t));
  s_ev = xEventGroupCreate();
  xTaskCreatePinnedToCore(agent_task, "agent", 8192, NULL, 5, NULL, 0);
}

void agent_start(void) {
  // Reset now, not when the task gets to it, so the caller never sees the
  // previous call's "left" / "failed" flags.
  s_left_at = 0;
  s_want = true;
  if (s_state == AGENT_FAILED) s_state = AGENT_OFF;
  cmd_t c = CMD_START;
  xQueueSend(s_cmds, &c, 0);
}

void agent_stop(void) {
  s_want = false;
  cmd_t c = CMD_STOP;
  xQueueSend(s_cmds, &c, 0);
}
