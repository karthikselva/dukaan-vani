idf_component_register(SRCS "main.c" "usb_headset.c" "web.c" "applog.c" "transport_agora.c" "device_api.c" "freertos_shim.c" "tune.c"
                       INCLUDE_DIRS "." "tusb"
                       PRIV_REQUIRES esp_wifi nvs_flash esp_http_server esp_http_client esp-tls json
                                     driver esp_timer usb agora_iot_sdk esp_psram)

# TinyUSB uses our tusb_config.h (UAC2 headset + HID button).
idf_build_get_property(build_components BUILD_COMPONENTS)
if(tinyusb IN_LIST build_components)
  set(tinyusb_name tinyusb)
else()
  set(tinyusb_name espressif__tinyusb)
endif()
idf_component_get_property(tusb_lib ${tinyusb_name} COMPONENT_LIB)
target_include_directories(${tusb_lib} PUBLIC "${COMPONENT_DIR}/tusb")
target_sources(${tusb_lib} PRIVATE "${COMPONENT_DIR}/tusb/usb_descriptors.c")
