#pragma once
#include <stdint.h>
#include <stddef.h>

// Small in-memory log shown on the Wi-Fi status page (USB is busy being a
// headset, so there is no serial console). Also printed to UART0.
void applog(const char *fmt, ...) __attribute__((format(printf, 1, 2)));

// Copies lines with sequence number > after into buf as "seq|text\n".
// Returns the latest sequence number.
uint32_t applog_since(uint32_t after, char *buf, size_t cap);
