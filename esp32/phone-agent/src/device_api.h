#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct {
  char transport[16];  // which voice platform the server chose ("agora")
  char app_id[40];
  char channel[64];
  char token[512];
  char agent_id[64];
  uint32_t uid;
} device_session_t;

// POST {APP_BASE_URL}/api/device/start. Fills `out`. Returns true on success.
bool device_api_start(device_session_t *out);

// POST {APP_BASE_URL}/api/device/stop for the given agent, with the call's audio stats. Best effort.
void device_api_stop(const char *agent_id);

// POST a JSON body to {APP_BASE_URL}<path> with the device secret. Returns the HTTP status (-1 on error).
int device_api_post(const char *path, const char *body, char *resp, int cap);
