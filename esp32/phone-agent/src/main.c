// XIAO ESP32S3 phone agent.
//
// Plugged into an Android phone's USB-C port, the XIAO is a USB headset with a
// play/pause button. When a call rings it presses the button to answer, starts
// an Agora conversational agent and bridges the call audio to it. It hangs up
// (presses the button again) after SILENCE_HANGUP_MS without anyone speaking,
// after MAX_CALL_MS, or when the agent leaves; if the caller hangs up first the
// phone closes the mic stream and the agent session is stopped.
//
// Status page: http://xiao-phone.local (home Wi-Fi) or join "xiao-phone-test"
// (password agora1234) and open http://192.168.4.1.
#include <stdbool.h>
#include <string.h>

#include "agent.h"
#include "applog.h"
#include "call_state.h"
#include "driver/gpio.h"
#include "esp_psram.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs_flash.h"
#include "tune.h"
#include "usb_headset.h"
#include "web.h"

#define PIN_LED 21               // XIAO user LED, active low
#define RING_CONFIRM_MS 1000     // phone audio this long with no call = ringing
#define ANSWER_DELAY_MS 1500     // let it ring briefly so it feels natural
#define ANSWER_TIMEOUT_MS 5000   // the button press must open the mic by then
#define SILENCE_HANGUP_MS 30000  // nobody spoke for this long -> hang up
#define MAX_CALL_MS (5 * 60 * 1000)  // every agent minute is billed
#define VOICE_PEAK 1200          // level that counts as someone speaking
#define MIC_CONFIRM_MS 1500      // mic stream must stay open this long to count as a call
#define COOLDOWN_MS 4000         // ignore stream blips right after a call ends
#define DROP_GRACE_MS 5000       // right after answering, phones briefly close/reopen call audio; not a hang-up
#define REROUTE_WINDOW_MS 10000  // ... but only this soon after answering (iPhone re-routes audio then)
#define HANGUP_DEBOUNCE_MS 1000  // later in the call, the mic closed this long = hung up. Kept short so a
                                 // redial can never reopen the mic in time and inherit this call's agent
                                 // (and its verified caller): every new call gets a new session.

call_settings_t g_call = {.auto_answer = true, .ring_peak = 300};
volatile call_state_t g_state = CALL_NO_PHONE;

const char *call_state_name(call_state_t s) {
  switch (s) {
    case CALL_NO_PHONE: return "no phone";
    case CALL_IDLE: return "waiting for a call";
    case CALL_RINGING: return "ringing";
    case CALL_ANSWERING: return "answering";
    case CALL_ACTIVE: return "in call";
    case CALL_HANGING_UP: return "hanging up";
  }
  return "?";
}

static int64_t now_ms(void) { return esp_timer_get_time() / 1000; }

// Per-call audio totals (tune.h), sent to the server with /api/device/stop.
static void add_call_audio(const headset_stats_t *st) {
  call_audio_t *a = &g_call_audio;
  a->rate = st->rate;
  a->agent_in += st->agent_in;
  a->dry += st->underruns;
  a->cut += st->backlog_drops;
  a->trimmed += st->trimmed;
  a->full += st->agent_drop_full;
  if (st->buf_max && st->buf_min < a->buf_min) a->buf_min = st->buf_min;
  if (st->buf_max > a->buf_max) a->buf_max = st->buf_max;
  if (st->agent_peak > a->agent_peak) a->agent_peak = st->agent_peak;
  if (st->phone_peak > a->caller_peak) a->caller_peak = st->phone_peak;
}

static void finish_call_audio(int64_t ms) {
  g_call_audio.secs = (uint32_t)(ms / 1000);
  g_call_audio.valid = g_call_audio.secs > 0;
}

static void set_state(call_state_t s) {
  if (g_state == s) return;
  applog("call: %s -> %s", call_state_name(g_state), call_state_name(s));
  g_state = s;
}

static void led_task(void *arg) {
  gpio_set_direction(PIN_LED, GPIO_MODE_OUTPUT);
  bool on = false;
  for (;;) {
    call_state_t s = g_state;
    int period = s == CALL_NO_PHONE ? 1000 : (s == CALL_RINGING || s == CALL_ANSWERING) ? 100 : 0;
    if (period == 0) {
      gpio_set_level(PIN_LED, s == CALL_ACTIVE ? 0 : 1);
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }
    on = !on;
    gpio_set_level(PIN_LED, on ? 0 : 1);
    vTaskDelay(pdMS_TO_TICKS(period));
  }
}

void app_main(void) {
  esp_err_t err = nvs_flash_init();
  if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
    nvs_flash_erase();
    nvs_flash_init();
  }
  static const char *reasons[] = {"unknown", "power-on", "external pin", "software restart", "CRASH (panic)",
                                  "interrupt watchdog", "task watchdog", "other watchdog", "deep sleep",
                                  "BROWNOUT (power dip)", "SDIO", "USB", "JTAG", "efuse", "power glitch", "CPU lockup"};
  esp_reset_reason_t rr = esp_reset_reason();
  applog("XIAO phone agent starting; PSRAM %u KB; last reset: %s", (unsigned)(esp_psram_get_size() / 1024),
         (unsigned)rr < sizeof reasons / sizeof reasons[0] ? reasons[rr] : "?");
  tune_init();  // runtime audio settings (flash), before the USB headset reads them
  usb_headset_start(agent_send_caller);
  web_start();  // Wi-Fi (home + fallback access point) and status page
  agent_init();
  tune_sync_start();  // keep settings in step with the website while idle
  xTaskCreate(led_task, "led", 2048, NULL, 1, NULL);

  int64_t ring_since = 0, answer_at = 0, call_start = 0, last_voice = 0, mic_since = 0, quiet_until = 0, last_stats = 0, mic_lost = 0;
  int mic_lost_grace = DROP_GRACE_MS;
  bool hangup_pressed = false;

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(50));
    headset_status_t hs = usb_headset_status();
    int64_t t = now_ms();
    if (!hs.mic_open) mic_since = 0;
    else if (!mic_since) mic_since = t;
    // Phones (iPhone especially) reopen the streams briefly for system sounds;
    // only a mic stream that stays open is a call.
    bool call_up = hs.mic_open && t - mic_since >= MIC_CONFIRM_MS && t >= quiet_until;

    if (!hs.mounted) {
      if (agent_state() != AGENT_OFF) agent_stop();
      set_state(CALL_NO_PHONE);
      continue;
    }

    switch (g_state) {
      case CALL_NO_PHONE:
        set_state(CALL_IDLE);
        break;

      case CALL_IDLE:
        if (call_up) goto call_started;  // answered on the phone itself: still hand it to the agent
        if (t < quiet_until) break;
        if (hs.spk_open && hs.phone_peak >= g_call.ring_peak) {
          if (!ring_since) ring_since = t;
          if (t - ring_since >= RING_CONFIRM_MS) {
            set_state(CALL_RINGING);
            answer_at = t + ANSWER_DELAY_MS;
          }
        } else {
          ring_since = 0;
        }
        break;

      case CALL_RINGING:
        if (call_up) goto call_started;
        if (!hs.spk_open) {
          applog("ringing stopped before answering");
          ring_since = 0;
          set_state(CALL_IDLE);
        } else if (g_call.auto_answer && t >= answer_at) {
          usb_headset_press(HS_KEY_PLAY_PAUSE);
          answer_at = t + ANSWER_TIMEOUT_MS;
          set_state(CALL_ANSWERING);
        }
        break;

      case CALL_ANSWERING:
        if (call_up) goto call_started;
        if (t >= answer_at) {
          applog("button did not answer the call");
          ring_since = 0;
          set_state(CALL_IDLE);
        }
        break;

      case CALL_ACTIVE: {
        if (!hs.mic_open) {
          int grace = mic_lost_grace;
          if (!mic_lost) {
            mic_lost = t;
            grace = mic_lost_grace = t - call_start < REROUTE_WINDOW_MS ? DROP_GRACE_MS : HANGUP_DEBOUNCE_MS;
            applog("call audio paused; waiting up to %d ms", grace);
          }
          if (t - mic_lost < grace) break;  // iPhone re-routes audio right after answering
          mic_lost = 0;
          applog("caller hung up after %lld s", (t - call_start) / 1000);
          finish_call_audio(t - call_start);
          agent_stop();
          ring_since = 0;
          quiet_until = t + COOLDOWN_MS;
          set_state(CALL_IDLE);
          break;
        }
        if (mic_lost) {
          applog("call audio back after %lld ms", t - mic_lost);
          mic_lost = 0;
        }
        if (hs.phone_peak >= VOICE_PEAK || hs.agent_peak >= VOICE_PEAK) last_voice = t;
        if (t - last_stats >= 2000) {
          headset_stats_t st;
          usb_headset_stats(&st);
          float secs = (t - last_stats) / 1000.0f;
          last_stats = t;
          add_call_audio(&st);
          // buf in ms (8 samples = 1 ms); agent/caller peak 0 = silent.
          applog("stats %luHz: agent %d/s buf %lu-%lums full %lu | phone %d/s dry %lu trim %lums cut %lu | "
                 "caller %d/s | peak agent %lu caller %lu",
                 (unsigned long)st.rate, (int)(st.agent_in / secs), (unsigned long)st.buf_min / 8,
                 (unsigned long)st.buf_max / 8, (unsigned long)st.agent_drop_full, (int)(st.mic_out / secs),
                 (unsigned long)st.underruns, (unsigned long)st.trimmed / 8, (unsigned long)st.backlog_drops,
                 (int)(st.caller_out / secs), (unsigned long)st.agent_peak, (unsigned long)st.phone_peak);
        }
        const char *why = NULL;
        if (agent_state() == AGENT_FAILED) why = "agent could not start";
        else if (agent_has_left()) why = "agent left";
        else if (t - last_voice >= SILENCE_HANGUP_MS) why = "30 s of silence";
        else if (t - call_start >= MAX_CALL_MS) why = "5 minute limit";
        if (why) {
          applog("hanging up: %s", why);
          usb_headset_press(HS_KEY_PLAY_PAUSE);
          hangup_pressed = true;
          answer_at = t + ANSWER_TIMEOUT_MS;  // reuse as hang-up deadline
          set_state(CALL_HANGING_UP);
        }
        break;
      }

      case CALL_HANGING_UP:
        if (!hs.mic_open) {
          applog("call ended after %lld s", (t - call_start) / 1000);
          finish_call_audio(t - call_start);
          agent_stop();
          ring_since = 0;
          quiet_until = t + COOLDOWN_MS;
          set_state(CALL_IDLE);
        } else if (t >= answer_at && hangup_pressed) {
          applog("call still open; pressing the button again");
          usb_headset_press(HS_KEY_PLAY_PAUSE);
          hangup_pressed = false;
          answer_at = t + ANSWER_TIMEOUT_MS;
        } else if (t >= answer_at) {
          applog("could not hang up from the headset; end the call on the phone");
          answer_at = t + 60000;
        }
        break;
    }
    continue;

  call_started:
    applog("call answered: connecting the agent");
    call_start = last_voice = last_stats = t;
    mic_lost = 0;
    { headset_stats_t junk; usb_headset_stats(&junk); }
    memset(&g_call_audio, 0, sizeof g_call_audio);
    g_call_audio.buf_min = UINT32_MAX;
    hangup_pressed = false;
    set_state(CALL_ACTIVE);
    agent_start();
  }
}
