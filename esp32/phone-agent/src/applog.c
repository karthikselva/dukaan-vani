#include "applog.h"

#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include "esp_attr.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

#define LINES 80
#define LINE_LEN 176

// Kept in RAM that a crash/watchdog restart does not clear (only power loss
// does), so the lines leading up to a crash are still there after it.
#define LOG_MAGIC 0x50484f4eu
static __NOINIT_ATTR struct {
  uint32_t magic;
  uint32_t seq;  // number of lines ever written
  char lines[LINES][LINE_LEN];
} s_log;
#define s_lines s_log.lines
#define s_seq s_log.seq
static SemaphoreHandle_t s_mu;

static void log_init(void) {
  s_mu = xSemaphoreCreateMutex();
  esp_reset_reason_t r = esp_reset_reason();
  bool keep = s_log.magic == LOG_MAGIC && s_log.seq < 1000000 && r != ESP_RST_POWERON &&
              r != ESP_RST_UNKNOWN;
  if (!keep) {
    memset(&s_log, 0, sizeof s_log);
    s_log.magic = LOG_MAGIC;
  } else {
    for (int i = 0; i < LINES; i++) s_log.lines[i][LINE_LEN - 1] = 0;  // never trust stale terminators
    snprintf(s_lines[s_seq % LINES], LINE_LEN, "---- restarted (log before this line is from the previous run) ----");
    s_seq++;
  }
}

void applog(const char *fmt, ...) {
  if (!s_mu) log_init();
  char text[LINE_LEN - 12];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(text, sizeof text, fmt, ap);
  va_end(ap);
  uint32_t t = (uint32_t)(esp_timer_get_time() / 1000000);
  xSemaphoreTake(s_mu, portMAX_DELAY);
  snprintf(s_lines[s_seq % LINES], LINE_LEN, "%5lus %s", (unsigned long)t, text);
  s_seq++;
  xSemaphoreGive(s_mu);
  printf("%5lus %s\n", (unsigned long)t, text);
}

uint32_t applog_since(uint32_t after, char *buf, size_t cap) {
  if (!s_mu) log_init();
  size_t used = 0;
  buf[0] = 0;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  uint32_t first = s_seq > LINES ? s_seq - LINES : 0;
  if (after + 1 > first) first = after;
  for (uint32_t i = first; i < s_seq; i++) {
    int n = snprintf(buf + used, cap - used, "%lu|%s\n", (unsigned long)(i + 1), s_lines[i % LINES]);
    if (n < 0 || (size_t)n >= cap - used) break;
    used += n;
  }
  uint32_t latest = s_seq;
  xSemaphoreGive(s_mu);
  return latest;
}
