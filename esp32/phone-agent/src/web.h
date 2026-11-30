#pragma once
#include <stdbool.h>

// Joins home Wi-Fi (from .env) and keeps a fallback access point
// "xiao-phone-test" / "agora1234" (http://192.168.4.1). Blocks until the home
// Wi-Fi is up or 20 s pass. Serves the status page on both, plus
// http://xiao-phone.local on the home network.
void web_start(void);
bool web_wifi_up(void);
