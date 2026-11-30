#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// HID consumer usages Android understands for headsets.
#define HS_KEY_PLAY_PAUSE 0x00CD  // answer / end call
#define HS_KEY_VOLUME_UP 0x00E9
#define HS_KEY_VOLUME_DOWN 0x00EA

// Agent-side audio format: 8 kHz, 16-bit mono, 20 ms frames (G.711 on Agora).
#define AGENT_RATE 8000
#define AGENT_FRAME 160

// Called from the USB audio task with each 20 ms frame of caller audio.
typedef void (*caller_frame_cb_t)(const int16_t *pcm, size_t samples);

typedef struct {
  bool mounted;
  bool spk_open;    // phone sends audio to us (ringtone / caller voice)
  bool mic_open;    // phone records from us: a call is active
  int phone_peak;   // loudest phone->us sample in the last ~250 ms (0..32767)
  int agent_peak;   // loudest us->phone sample in the last ~250 ms
} headset_status_t;

void usb_headset_start(caller_frame_cb_t on_caller);
headset_status_t usb_headset_status(void);
void usb_headset_press(uint16_t usage);                    // press + release
void usb_headset_play_agent(const int16_t *pcm, size_t n);  // 8 kHz agent audio into the call
void usb_headset_clear_agent(void);

typedef struct {
  uint32_t rate;             // USB sample rate the phone chose
  uint32_t agent_in;         // 8 kHz agent samples received since last call
  uint32_t agent_drop_full;  // agent samples dropped because the buffer was full
  uint32_t mic_out;          // samples sent to the phone (at `rate`)
  uint32_t caller_out;       // 8 kHz caller samples sent to the agent
  uint32_t underruns;        // jitter buffer ran dry
  uint32_t backlog_drops;    // backlog over 1.5 s was dropped
  uint32_t buffered;         // agent samples waiting now
  uint32_t buf_min, buf_max; // lowest / highest queue level while playing (agent samples)
  uint32_t trimmed;          // agent samples skipped to remove extra delay
  uint32_t agent_peak;       // loudest agent sample played (0 = agent silent)
  uint32_t phone_peak;       // loudest caller sample from the phone
} headset_stats_t;
void usb_headset_stats(headset_stats_t *out);  // read and reset counters
