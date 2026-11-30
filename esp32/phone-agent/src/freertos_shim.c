// Agora's prebuilt IoT SDK (libahpl.a) calls xTaskCreateRestrictedPinnedToCore,
// which only exists in ESP-IDF after ESP-ADF's FreeRTOS patch
// (idf_v5.2_freertos.patch). Instead of patching the framework, provide it
// here: create the task with the caller's stack buffer (it may live in PSRAM)
// and a TCB in internal RAM.
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

BaseType_t xTaskCreateRestrictedPinnedToCore(const TaskParameters_t *const def, TaskHandle_t *created,
                                             const BaseType_t core) {
  if (!def->puxStackBuffer) {
    return xTaskCreatePinnedToCore(def->pvTaskCode, def->pcName, def->usStackDepth, def->pvParameters,
                                   def->uxPriority, created, core);
  }
  // The TCB is not freed when the task is deleted (a few hundred bytes per
  // SDK thread); fine for this prototype, which creates a handful per call.
  StaticTask_t *tcb = heap_caps_calloc(1, sizeof(StaticTask_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!tcb) return errCOULD_NOT_ALLOCATE_REQUIRED_MEMORY;
  TaskHandle_t h = xTaskCreateStaticPinnedToCore(def->pvTaskCode, def->pcName, def->usStackDepth,
                                                 def->pvParameters, def->uxPriority, def->puxStackBuffer, tcb, core);
  if (!h) {
    heap_caps_free(tcb);
    return errCOULD_NOT_ALLOCATE_REQUIRED_MEMORY;
  }
  if (created) *created = h;
  return pdPASS;
}
