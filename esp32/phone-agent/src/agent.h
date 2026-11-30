#pragma once
// The voice transport interface: everything main.c and the USB headset need from
// "the AI on the other end". transport_agora.c implements it with Agora; another
// platform (LiveKit, Pipecat, a WebSocket to OpenAI Realtime, ...) only needs its own
// transport_<name>.c that does the same: start/stop a session through the server's
// /api/device/start|stop, send 8 kHz caller audio, and hand the agent's 8 kHz audio
// to usb_headset_play_agent().
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef enum {
  AGENT_OFF = 0,   // no session
  AGENT_STARTING,  // asking the app to start the agent, joining Agora
  AGENT_LIVE,      // in the channel, audio flowing
  AGENT_STOPPING,
  AGENT_FAILED,    // could not start; see the log
} agent_state_t;

void agent_init(void);             // once, after Wi-Fi is up
void agent_start(void);            // async: start agent + join channel
void agent_stop(void);             // async: leave channel + stop agent
agent_state_t agent_state(void);
const char *agent_state_name(agent_state_t s);
bool agent_has_left(void);         // the agent left and no new one came back within 15 s (idle timeout, error)
void agent_send_caller(const int16_t *pcm, size_t samples);  // 8 kHz caller audio
