// Device, configuration, HID report and string descriptors.
#include <string.h>

#include "tusb.h"
#include "usb_descriptors.h"

#define EPNUM_AUDIO 0x01  // ISO OUT 0x01 (speaker) and ISO IN 0x81 (mic)
#define EPNUM_HID 0x02    // interrupt IN 0x82 (headset button)

tusb_desc_device_t const desc_device = {
    .bLength = sizeof(tusb_desc_device_t),
    .bDescriptorType = TUSB_DESC_DEVICE,
    .bcdUSB = 0x0200,
    // IAD is used for the audio function
    .bDeviceClass = TUSB_CLASS_MISC,
    .bDeviceSubClass = MISC_SUBCLASS_COMMON,
    .bDeviceProtocol = MISC_PROTOCOL_IAD,
    .bMaxPacketSize0 = CFG_TUD_ENDPOINT0_SIZE,
    .idVendor = 0x303A,   // Espressif
    .idProduct = 0x8155,  // test PID; change if it clashes with another device
    .bcdDevice = 0x0100,
    .iManufacturer = 0x01,
    .iProduct = 0x02,
    .iSerialNumber = 0x03,
    .bNumConfigurations = 0x01,
};

uint8_t const *tud_descriptor_device_cb(void) { return (uint8_t const *)&desc_device; }

// Consumer control: one 16-bit usage per report (0 = released).
// Android maps Play/Pause (0xCD) to the headset button: answer / end call.
uint8_t const desc_hid_report[] = {TUD_HID_REPORT_DESC_CONSUMER()};

uint8_t const *tud_hid_descriptor_report_cb(uint8_t instance) {
  (void)instance;
  return desc_hid_report;
}

#define CONFIG_TOTAL_LEN (TUD_CONFIG_DESC_LEN + TUD_AUDIO_HEADSET_DESC_LEN + TUD_HID_DESC_LEN)

uint8_t const desc_configuration[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, CONFIG_TOTAL_LEN, 0x00, 100),
    TUD_AUDIO_HEADSET_DESCRIPTOR(2, EPNUM_AUDIO, 0x80 | EPNUM_AUDIO),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 6, HID_ITF_PROTOCOL_NONE, sizeof(desc_hid_report), 0x80 | EPNUM_HID,
                       CFG_TUD_HID_EP_BUFSIZE, 10),
};

uint8_t const *tud_descriptor_configuration_cb(uint8_t index) {
  (void)index;
  return desc_configuration;
}

static char const *string_desc_arr[] = {
    (const char[]){0x09, 0x04},  // 0: English
    "XIAO AI",                   // 1: Manufacturer
    "XIAO AI Phone Agent",       // 2: Product
    "000001",                    // 3: Serial
    "Agent Microphone",          // 4: mic streaming interface
    "Agent Speaker",             // 5: speaker streaming interface
    "Headset Button",            // 6: HID
};

static uint16_t _desc_str[32 + 1];

uint16_t const *tud_descriptor_string_cb(uint8_t index, uint16_t langid) {
  (void)langid;
  size_t n;
  if (index == 0) {
    memcpy(&_desc_str[1], string_desc_arr[0], 2);
    n = 1;
  } else {
    if (index >= sizeof(string_desc_arr) / sizeof(string_desc_arr[0])) return NULL;
    const char *s = string_desc_arr[index];
    n = strlen(s);
    if (n > 32) n = 32;
    for (size_t i = 0; i < n; i++) _desc_str[1 + i] = s[i];
  }
  _desc_str[0] = (uint16_t)((TUSB_DESC_STRING << 8) | (2 * n + 2));
  return _desc_str;
}
