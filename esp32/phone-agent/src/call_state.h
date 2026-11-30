#pragma once
#include <stdbool.h>

typedef enum {
  CALL_NO_PHONE = 0,
  CALL_IDLE,
  CALL_RINGING,
  CALL_ANSWERING,
  CALL_ACTIVE,
  CALL_HANGING_UP,
} call_state_t;

typedef struct {
  bool auto_answer;
  int ring_peak;  // phone audio level that counts as a ringtone
} call_settings_t;

extern call_settings_t g_call;
extern volatile call_state_t g_state;
const char *call_state_name(call_state_t s);
