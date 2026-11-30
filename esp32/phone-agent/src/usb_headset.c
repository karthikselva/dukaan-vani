// USB headset for the phone: TinyUSB UAC2 (speaker + mic, 48 kHz 16-bit) and
// a HID headset button. Bridges call audio to/from the agent at 8 kHz.
// Control-request handling follows TinyUSB's uac2_headset example.
#include "usb_headset.h"

#include <string.h>

#include "applog.h"
#include "esp_err.h"
#include "esp_timer.h"
#include "esp_private/usb_phy.h"
#include "freertos/FreeRTOS.h"
#include "freertos/stream_buffer.h"
#include "freertos/task.h"
#include "tune.h"
#include "tusb.h"
#include "usb_descriptors.h"

// Offered rates are all whole multiples of the agent's 8 kHz, so resampling
// stays trivial. Phones differ in what their call path wants: many voice
// paths prefer 16 kHz, media prefers 48 kHz. The phone picks one of the rates
// the "usb_rates" setting offers (read once at boot: the phone only asks at plug-in).
static const uint32_t sample_rates[] = {8000, 16000, 32000, 48000};
#define N_SAMPLE_RATES TU_ARRAY_SIZE(sample_rates)
static uint32_t s_offered[N_SAMPLE_RATES];
static uint8_t s_n_offered;
#define USB_RATE_MAX 48000
// Jitter buffer. Agora delivers the agent's audio in bursts (calls showed the
// queue swinging 0..240 ms every couple of seconds), so a burst is NOT extra
// delay: the gap after it eats it again. Trimming on the instantaneous level
// (what we did before) threw away the cushion right before each gap, which ran
// the buffer dry: dropped words and gaps. Now only the LOWEST level over a
// whole window counts as extra delay, and it is trimmed from silence.
// Buffer sizes are runtime settings (tune.h, ms -> 8 kHz samples): defaults 240 / 200 / 400 / 1500 ms.
#define MS(x) ((uint32_t)(x) * (AGENT_RATE / 1000))
#define JITTER_START MS(g_tune.jitter_start_ms)    // queued before playing, and refill level after running dry
#define JITTER_TARGET MS(g_tune.jitter_target_ms)  // lowest level we want to keep over a window
#define JITTER_WINDOW (AGENT_RATE * 2)             // 2 s of played agent audio per measurement
#define JITTER_FORCE MS(g_tune.jitter_force_ms)    // extra delay this big: also trim 1 in 32 samples of speech
#define JITTER_MAX MS(g_tune.jitter_max_ms)        // emergency only: drop the backlog past this
#define QUIET_LEVEL 400                          // agent samples below this are silence
#define QUIET_HOLD (AGENT_RATE / 1000 * 30)      // ... once 30 ms have passed since the last loud one
#define MIC_FIFO_MS 20                           // keep at most 20 ms queued in TinyUSB
#define GATE_HOLD (AGENT_RATE / 1000 * 250)      // duplex gate: keep the caller muted 250 ms after loud agent audio

static inline int16_t gain(int32_t v, int32_t pct) {
  v = v * pct / 100;
  return (int16_t)(v > 32767 ? 32767 : v < -32768 ? -32768 : v);
}
static volatile uint32_t s_rate = 48000;

static volatile bool s_spk_open, s_mic_open;
static volatile int s_phone_peak, s_agent_peak;
static int8_t s_mute[CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_RX + 1];
static int16_t s_volume[CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_RX + 1];
static caller_frame_cb_t s_on_caller;
static StreamBufferHandle_t s_agent;  // 8 kHz agent audio waiting to go into the call
// Call stats, read and reset by usb_headset_stats().
static volatile uint32_t st_agent_in, st_agent_drop_full, st_mic_out, st_caller_out, st_underruns, st_backlog_drops;
static volatile uint32_t st_trimmed, st_buf_min = UINT32_MAX, st_buf_max, st_agent_peak, st_phone_peak;

// ---- device callbacks -------------------------------------------------------

void tud_mount_cb(void) { applog("phone connected (USB mounted)"); }
void tud_umount_cb(void) {
  s_spk_open = s_mic_open = false;
  applog("phone disconnected");
}

// ---- audio control requests ---------------------------------------------------

static bool clock_get(uint8_t rhport, audio_control_request_t const *req) {
  if (req->bControlSelector == AUDIO_CS_CTRL_SAM_FREQ) {
    if (req->bRequest == AUDIO_CS_REQ_CUR) {
      audio_control_cur_4_t cur = {(int32_t)tu_htole32(s_rate)};
      return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &cur, sizeof cur);
    }
    if (req->bRequest == AUDIO_CS_REQ_RANGE) {
      audio_control_range_4_n_t(N_SAMPLE_RATES) range = {.wNumSubRanges = tu_htole16(s_n_offered)};
      for (uint8_t i = 0; i < s_n_offered; i++) {
        range.subrange[i].bMin = (int32_t)s_offered[i];
        range.subrange[i].bMax = (int32_t)s_offered[i];
        range.subrange[i].bRes = 0;
      }
      // Only the offered sub-ranges: 2 bytes count + 12 bytes each.
      return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &range,
                                                        2 + 12 * s_n_offered);
    }
  } else if (req->bControlSelector == AUDIO_CS_CTRL_CLK_VALID && req->bRequest == AUDIO_CS_REQ_CUR) {
    audio_control_cur_1_t valid = {.bCur = 1};
    return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &valid, sizeof valid);
  }
  return false;
}

static bool feature_get(uint8_t rhport, audio_control_request_t const *req) {
  uint8_t ch = req->bChannelNumber;
  if (ch > CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_RX) return false;
  if (req->bControlSelector == AUDIO_FU_CTRL_MUTE && req->bRequest == AUDIO_CS_REQ_CUR) {
    audio_control_cur_1_t m = {.bCur = s_mute[ch]};
    return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &m, sizeof m);
  }
  if (req->bControlSelector == AUDIO_FU_CTRL_VOLUME) {
    if (req->bRequest == AUDIO_CS_REQ_RANGE) {
      audio_control_range_2_n_t(1) r = {.wNumSubRanges = tu_htole16(1),
                                        .subrange[0] = {.bMin = tu_htole16(-12800), .bMax = 0, .bRes = tu_htole16(256)}};
      return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &r, sizeof r);
    }
    if (req->bRequest == AUDIO_CS_REQ_CUR) {
      audio_control_cur_2_t v = {.bCur = tu_htole16(s_volume[ch])};
      return tud_audio_buffer_and_schedule_control_xfer(rhport, (tusb_control_request_t const *)req, &v, sizeof v);
    }
  }
  return false;
}

bool tud_audio_get_req_entity_cb(uint8_t rhport, tusb_control_request_t const *p_request) {
  audio_control_request_t const *req = (audio_control_request_t const *)p_request;
  if (req->bEntityID == UAC2_ENTITY_CLOCK) return clock_get(rhport, req);
  if (req->bEntityID == UAC2_ENTITY_SPK_FEATURE_UNIT) return feature_get(rhport, req);
  return false;
}

bool tud_audio_set_req_entity_cb(uint8_t rhport, tusb_control_request_t const *p_request, uint8_t *buf) {
  (void)rhport;
  audio_control_request_t const *req = (audio_control_request_t const *)p_request;
  if (req->bRequest != AUDIO_CS_REQ_CUR) return false;
  if (req->bEntityID == UAC2_ENTITY_CLOCK && req->bControlSelector == AUDIO_CS_CTRL_SAM_FREQ) {
    if (req->wLength != sizeof(audio_control_cur_4_t)) return false;
    uint32_t r = (uint32_t)((audio_control_cur_4_t const *)buf)->bCur;
    for (uint8_t i = 0; i < s_n_offered; i++) {
      if (s_offered[i] == r) {
        s_rate = r;
        applog("phone chose %lu Hz", (unsigned long)r);
        return true;
      }
    }
    applog("phone asked for unsupported %lu Hz", (unsigned long)r);
    return false;
  }
  if (req->bEntityID == UAC2_ENTITY_SPK_FEATURE_UNIT && req->bChannelNumber <= CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_RX) {
    if (req->bControlSelector == AUDIO_FU_CTRL_MUTE && req->wLength == sizeof(audio_control_cur_1_t)) {
      s_mute[req->bChannelNumber] = ((audio_control_cur_1_t const *)buf)->bCur;
      return true;
    }
    if (req->bControlSelector == AUDIO_FU_CTRL_VOLUME && req->wLength == sizeof(audio_control_cur_2_t)) {
      s_volume[req->bChannelNumber] = ((audio_control_cur_2_t const *)buf)->bCur;
      return true;
    }
  }
  return false;
}

// Stream open/close tells us what the phone is doing:
// speaker open = it plays something to us (ringtone, caller); mic open = a call is active.
bool tud_audio_set_itf_cb(uint8_t rhport, tusb_control_request_t const *p_request) {
  (void)rhport;
  uint8_t itf = tu_u16_low(tu_le16toh(p_request->wIndex));
  uint8_t alt = tu_u16_low(tu_le16toh(p_request->wValue));
  if (itf == ITF_NUM_AUDIO_STREAMING_SPK) {
    s_spk_open = alt != 0;
    applog("phone audio stream %s", alt ? "OPEN" : "closed");
  } else if (itf == ITF_NUM_AUDIO_STREAMING_MIC) {
    s_mic_open = alt != 0;
    applog("call mic stream %s", alt ? "OPEN" : "closed");
  }
  return true;
}

bool tud_audio_set_itf_close_ep_cb(uint8_t rhport, tusb_control_request_t const *p_request) {
  (void)rhport;
  uint8_t itf = tu_u16_low(tu_le16toh(p_request->wIndex));
  if (itf == ITF_NUM_AUDIO_STREAMING_SPK) s_spk_open = false;
  if (itf == ITF_NUM_AUDIO_STREAMING_MIC) s_mic_open = false;
  return true;
}

// ---- HID ------------------------------------------------------------------------

uint16_t tud_hid_get_report_cb(uint8_t instance, uint8_t report_id, hid_report_type_t report_type, uint8_t *buffer,
                               uint16_t reqlen) {
  (void)instance; (void)report_id; (void)report_type; (void)buffer; (void)reqlen;
  return 0;
}
void tud_hid_set_report_cb(uint8_t instance, uint8_t report_id, hid_report_type_t report_type, uint8_t const *buffer,
                           uint16_t bufsize) {
  (void)instance; (void)report_id; (void)report_type; (void)buffer; (void)bufsize;
}

void usb_headset_press(uint16_t usage) {
  if (!tud_mounted()) return;
  if (tud_suspended()) tud_remote_wakeup();
  for (int i = 0; i < 50 && !tud_hid_ready(); i++) vTaskDelay(pdMS_TO_TICKS(2));
  tud_hid_report(0, &usage, sizeof usage);
  vTaskDelay(pdMS_TO_TICKS(120));
  uint16_t none = 0;
  for (int i = 0; i < 50 && !tud_hid_ready(); i++) vTaskDelay(pdMS_TO_TICKS(2));
  tud_hid_report(0, &none, sizeof none);
  applog("pressed headset key 0x%04x", usage);
}

// ---- agent audio in -------------------------------------------------------------

void usb_headset_play_agent(const int16_t *pcm, size_t n) {
  if (!s_agent || !n) return;
  st_agent_in += n;
  size_t sent = xStreamBufferSend(s_agent, pcm, n * sizeof(int16_t), 0) / sizeof(int16_t);
  if (sent < n) st_agent_drop_full += n - sent;
}

void usb_headset_clear_agent(void) {
  if (s_agent) xStreamBufferReset(s_agent);
}

// ---- audio task (every 1 ms) ----------------------------------------------------

static void audio_task(void *arg) {
  static int16_t spk[CFG_TUD_AUDIO_FUNC_1_EP_OUT_SW_BUF_SZ / 2];
  static int16_t caller[AGENT_FRAME];
  static int16_t mic[USB_RATE_MAX / 1000 * MIC_FIFO_MS];
  int caller_n = 0;
  int32_t acc = 0;  // boxcar sum for 48k -> 8k
  int acc_n = 0;
  int phone_peak = 0, agent_peak = 0, peak_ms = 0;
  int16_t prev = 0;  // last agent sample, for interpolation
  bool playing = false;  // jitter buffer: false while (re)filling
  int64_t last_us = 0, owed = 0;  // owed: samples x 1e6 not yet produced
  int sub = 0;                    // position between two agent samples (0..ratio-1)
  int16_t cur = 0;                // agent sample being interpolated towards
  int16_t in[64];                 // agent samples taken from the stream buffer
  int in_n = 0, in_i = 0;
  uint32_t win_min = UINT32_MAX;  // lowest queue level in this window
  int win_n = 0;                  // agent samples played in this window
  int excess = 0;                 // extra delay (samples) still to trim
  int quiet_n = 0;                // agent samples since the last loud one
  int force_n = 0;
  int gate_n = 0;                 // duplex gate: agent samples left to keep the caller muted

  for (;;) {
    vTaskDelay(1);

    const int ratio = (int)(s_rate / AGENT_RATE);  // 1, 2, 4 or 6

    // Phone -> us: stereo at s_rate -> mono 8 kHz, in 20 ms frames for the agent.
    int bytes = tud_audio_read(spk, sizeof spk);
    for (int i = 0; i + 1 < bytes / 2; i += 2) {
      int32_t m = ((int32_t)spk[i] + spk[i + 1]) / 2;
      int a = m < 0 ? -m : m;
      if (a > phone_peak) phone_peak = a;
      if ((uint32_t)a > st_phone_peak) st_phone_peak = a;
      acc += m;
      if (++acc_n >= ratio) {
        // Muted while the agent is loud (duplex gate), so the agent never hears its own echo.
        caller[caller_n++] = gate_n > 0 ? 0 : gain(acc / ratio, g_tune.caller_gain_pct);
        acc = 0;
        acc_n = 0;
        if (caller_n == AGENT_FRAME) {
          if (s_on_caller && s_mic_open) {
            s_on_caller(caller, AGENT_FRAME);
            st_caller_out += AGENT_FRAME;
          }
          caller_n = 0;
        }
      }
    }

    // Us -> phone: exactly s_rate samples per second of wall-clock time
    // (esp_timer, not tick counts), with at most MIC_FIFO_MS queued in
    // TinyUSB. Overfilling the FIFO made TinyUSB send packets sized for its
    // last-known rate (too fast when the phone switched rates for a call);
    // counting ticks under-fed it (too slow).
    int64_t now_us = esp_timer_get_time();
    if (!s_mic_open) {
      last_us = now_us;
      owed = 0;
      sub = 0;
      playing = false;
      in_n = in_i = 0;
      win_min = UINT32_MAX;
      win_n = excess = 0;
    } else {
      owed += (now_us - last_us) * (int64_t)s_rate;
      last_us = now_us;
      int need = (int)(owed / 1000000);
      owed -= (int64_t)need * 1000000;
      int queued = (int)(tu_fifo_count(tud_audio_n_get_ep_in_ff(0)) / sizeof(int16_t));
      int room = (int)(s_rate / 1000) * MIC_FIFO_MS - queued;
      if (need > room) need = room > 0 ? room : 0;  // ahead of the phone: skip
      if (need > (int)(sizeof mic / sizeof mic[0])) need = sizeof mic / sizeof mic[0];
      for (int j = 0; j < need; j++) {
        if (sub == 0) {
          // next 8 kHz agent sample, through the jitter buffer
          if (in_i >= in_n) {
            in_n = in_i = 0;
            size_t avail = xStreamBufferBytesAvailable(s_agent) / sizeof(int16_t);
            if (avail > JITTER_MAX && JITTER_MAX > JITTER_START) {  // fell far behind: drop the backlog
              int16_t junk[64];
              for (size_t drop = avail - JITTER_START; drop;) {
                size_t d = drop > 64 ? 64 : drop;
                xStreamBufferReceive(s_agent, junk, d * sizeof(int16_t), 0);
                drop -= d;
              }
              avail = JITTER_START;
              st_backlog_drops++;
            }
            if (!playing && avail >= JITTER_START) playing = true;
            if (playing) {
              in_n = (int)(xStreamBufferReceive(s_agent, in, sizeof in, 0) / sizeof(int16_t));
              if (in_n == 0) {  // ran dry: refill before resuming
                playing = false;
                st_underruns++;
                win_min = UINT32_MAX;
                win_n = excess = 0;
              }
            }
          }
          if (in_i < in_n) {
            uint32_t queued = (uint32_t)(xStreamBufferBytesAvailable(s_agent) / sizeof(int16_t)) + (uint32_t)(in_n - in_i);
            if (queued < st_buf_min) st_buf_min = queued;
            if (queued > st_buf_max) st_buf_max = queued;
            // Extra delay = the lowest level over the window above the target.
            if (queued < win_min) win_min = queued;
            if (++win_n >= JITTER_WINDOW) {
              excess = win_min > JITTER_TARGET ? (int)(win_min - JITTER_TARGET) : 0;
              win_min = UINT32_MAX;
              win_n = 0;
            }
            // Trim it from silence (the agent streams silence between
            // phrases): play silence at double speed, which nobody hears.
            // Only a large excess also trims speech, 1 sample in 32 (~3%).
            if (excess > 0 && g_tune.trim && in_i + 1 < in_n) {
              bool trim = quiet_n >= QUIET_HOLD && (++force_n & 1);
              if (!trim && excess > JITTER_FORCE && ++force_n % 32 == 0) trim = true;
              if (trim) {
                in_i++;
                excess--;
                st_trimmed++;
              }
            }
          }
          cur = in_i < in_n ? gain(in[in_i++], g_tune.agent_gain_pct) : 0;
          int a = cur < 0 ? -cur : cur;
          if (g_tune.duplex_gate > 0 && a >= g_tune.duplex_gate) gate_n = GATE_HOLD;
          else if (gate_n > 0) gate_n--;
          if (a > agent_peak) agent_peak = a;
          if ((uint32_t)a > st_agent_peak) st_agent_peak = a;
          quiet_n = a >= QUIET_LEVEL ? 0 : quiet_n + 1;
        }
        mic[j] = (int16_t)(prev + (cur - prev) * (sub + 1) / ratio);
        if (++sub >= ratio) {
          sub = 0;
          prev = cur;
        }
      }
      if (need > 0) st_mic_out += tud_audio_write((uint8_t *)mic, (uint16_t)(need * sizeof(int16_t))) / sizeof(int16_t);
    }

    if (++peak_ms >= 250) {
      s_phone_peak = phone_peak;
      s_agent_peak = agent_peak;
      phone_peak = agent_peak = peak_ms = 0;
    }
  }
}

static void usb_task(void *arg) {
  for (;;) tud_task();
}

void usb_headset_start(caller_frame_cb_t on_caller) {
  s_on_caller = on_caller;
  // Rates offered to the phone, from the settings (at least one; highest is the default).
  for (uint8_t i = 0; i < N_SAMPLE_RATES; i++)
    if (g_tune.usb_rates & (1 << i)) s_offered[s_n_offered++] = sample_rates[i];
  if (!s_n_offered) s_offered[s_n_offered++] = 48000;
  s_rate = s_offered[s_n_offered - 1];
  applog("USB audio: offering %u rate(s), up to %lu Hz", s_n_offered, (unsigned long)s_rate);
  s_agent = xStreamBufferCreate(AGENT_RATE * 2 * 2, 2);  // 2 s of agent audio
  usb_phy_config_t phy = {
      .controller = USB_PHY_CTRL_OTG,
      .otg_mode = USB_OTG_MODE_DEVICE,
      .target = USB_PHY_TARGET_INT,
  };
  usb_phy_handle_t phy_hdl;
  ESP_ERROR_CHECK(usb_new_phy(&phy, &phy_hdl));
  if (!tusb_init()) {
    applog("tusb_init failed");
    return;
  }
  // Above Agora's SDK threads: a late audio task means stutter. Both block
  // or yield every millisecond, so they never starve anything for long.
  xTaskCreatePinnedToCore(usb_task, "tusb", 4096, NULL, 19, NULL, 1);
  xTaskCreatePinnedToCore(audio_task, "uac", 6144, NULL, 20, NULL, 1);
}

headset_status_t usb_headset_status(void) {
  headset_status_t s = {
      .mounted = tud_mounted(),
      .spk_open = s_spk_open,
      .mic_open = s_mic_open,
      .phone_peak = s_phone_peak,
      .agent_peak = s_agent_peak,
  };
  return s;
}

void usb_headset_stats(headset_stats_t *out) {
  out->rate = s_rate;
  out->agent_in = st_agent_in;
  out->agent_drop_full = st_agent_drop_full;
  out->mic_out = st_mic_out;
  out->caller_out = st_caller_out;
  out->underruns = st_underruns;
  out->backlog_drops = st_backlog_drops;
  out->buffered = s_agent ? xStreamBufferBytesAvailable(s_agent) / sizeof(int16_t) : 0;
  out->buf_min = st_buf_min == UINT32_MAX ? 0 : st_buf_min;
  out->buf_max = st_buf_max;
  out->trimmed = st_trimmed;
  out->agent_peak = st_agent_peak;
  out->phone_peak = st_phone_peak;
  st_agent_in = st_agent_drop_full = st_mic_out = st_caller_out = st_underruns = st_backlog_drops = 0;
  st_trimmed = st_buf_max = st_agent_peak = st_phone_peak = 0;
  st_buf_min = UINT32_MAX;
}
