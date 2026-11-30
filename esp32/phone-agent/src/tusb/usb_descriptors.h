// UAC2 headset + HID consumer control. Derived from TinyUSB's uac2_headset
// example (MIT, Ha Thach), reduced to one 16-bit format and no interrupt EP.
#ifndef _USB_DESCRIPTORS_H_
#define _USB_DESCRIPTORS_H_

#define UAC2_ENTITY_CLOCK 0x04
#define UAC2_ENTITY_SPK_INPUT_TERMINAL 0x01
#define UAC2_ENTITY_SPK_FEATURE_UNIT 0x02
#define UAC2_ENTITY_SPK_OUTPUT_TERMINAL 0x03
#define UAC2_ENTITY_MIC_INPUT_TERMINAL 0x11
#define UAC2_ENTITY_MIC_OUTPUT_TERMINAL 0x13

enum {
  ITF_NUM_AUDIO_CONTROL = 0,
  ITF_NUM_AUDIO_STREAMING_SPK,
  ITF_NUM_AUDIO_STREAMING_MIC,
  ITF_NUM_HID,
  ITF_NUM_TOTAL
};
#define ITF_NUM_AUDIO_TOTAL 3

#define TUD_AUDIO_HEADSET_DESC_LEN                                                                              \
  (TUD_AUDIO_DESC_IAD_LEN + TUD_AUDIO_DESC_STD_AC_LEN + TUD_AUDIO_DESC_CS_AC_LEN + TUD_AUDIO_DESC_CLK_SRC_LEN + \
   TUD_AUDIO_DESC_INPUT_TERM_LEN + TUD_AUDIO_DESC_FEATURE_UNIT_TWO_CHANNEL_LEN + TUD_AUDIO_DESC_OUTPUT_TERM_LEN + \
   TUD_AUDIO_DESC_INPUT_TERM_LEN + TUD_AUDIO_DESC_OUTPUT_TERM_LEN /* speaker AS, alt 0 + alt 1 */                 \
   + TUD_AUDIO_DESC_STD_AS_INT_LEN + TUD_AUDIO_DESC_STD_AS_INT_LEN + TUD_AUDIO_DESC_CS_AS_INT_LEN +               \
   TUD_AUDIO_DESC_TYPE_I_FORMAT_LEN + TUD_AUDIO_DESC_STD_AS_ISO_EP_LEN +                                          \
   TUD_AUDIO_DESC_CS_AS_ISO_EP_LEN /* mic AS, alt 0 + alt 1 */                                                    \
   + TUD_AUDIO_DESC_STD_AS_INT_LEN + TUD_AUDIO_DESC_STD_AS_INT_LEN + TUD_AUDIO_DESC_CS_AS_INT_LEN +               \
   TUD_AUDIO_DESC_TYPE_I_FORMAT_LEN + TUD_AUDIO_DESC_STD_AS_ISO_EP_LEN + TUD_AUDIO_DESC_CS_AS_ISO_EP_LEN)

#define TUD_AUDIO_HEADSET_DESCRIPTOR(_stridx, _epout, _epin)                                                             \
  TUD_AUDIO_DESC_IAD(ITF_NUM_AUDIO_CONTROL, ITF_NUM_AUDIO_TOTAL, 0x00),                                                  \
  TUD_AUDIO_DESC_STD_AC(ITF_NUM_AUDIO_CONTROL, 0x00, _stridx),                                                           \
  TUD_AUDIO_DESC_CS_AC(0x0200, AUDIO_FUNC_HEADSET,                                                                       \
                       TUD_AUDIO_DESC_CLK_SRC_LEN + TUD_AUDIO_DESC_FEATURE_UNIT_TWO_CHANNEL_LEN +                        \
                           TUD_AUDIO_DESC_INPUT_TERM_LEN + TUD_AUDIO_DESC_OUTPUT_TERM_LEN +                              \
                           TUD_AUDIO_DESC_INPUT_TERM_LEN + TUD_AUDIO_DESC_OUTPUT_TERM_LEN,                               \
                       AUDIO_CS_AS_INTERFACE_CTRL_LATENCY_POS),                                                          \
  TUD_AUDIO_DESC_CLK_SRC(UAC2_ENTITY_CLOCK, 3, 7, 0x00, 0x00),                                                           \
  TUD_AUDIO_DESC_INPUT_TERM(UAC2_ENTITY_SPK_INPUT_TERMINAL, AUDIO_TERM_TYPE_USB_STREAMING, 0x00, UAC2_ENTITY_CLOCK,      \
                            0x02, AUDIO_CHANNEL_CONFIG_NON_PREDEFINED, 0x00, 0, 0x00),                                   \
  TUD_AUDIO_DESC_FEATURE_UNIT_TWO_CHANNEL(                                                                               \
      UAC2_ENTITY_SPK_FEATURE_UNIT, UAC2_ENTITY_SPK_INPUT_TERMINAL,                                                      \
      (AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_MUTE_POS | AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_VOLUME_POS),         \
      (AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_MUTE_POS | AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_VOLUME_POS),         \
      (AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_MUTE_POS | AUDIO_CTRL_RW << AUDIO_FEATURE_UNIT_CTRL_VOLUME_POS), 0x00),  \
  TUD_AUDIO_DESC_OUTPUT_TERM(UAC2_ENTITY_SPK_OUTPUT_TERMINAL, AUDIO_TERM_TYPE_OUT_HEADPHONES, 0x00,                      \
                             UAC2_ENTITY_SPK_FEATURE_UNIT, UAC2_ENTITY_CLOCK, 0x0000, 0x00),                             \
  TUD_AUDIO_DESC_INPUT_TERM(UAC2_ENTITY_MIC_INPUT_TERMINAL, AUDIO_TERM_TYPE_IN_GENERIC_MIC, 0x00, UAC2_ENTITY_CLOCK,     \
                            0x01, AUDIO_CHANNEL_CONFIG_NON_PREDEFINED, 0x00, 0, 0x00),                                   \
  TUD_AUDIO_DESC_OUTPUT_TERM(UAC2_ENTITY_MIC_OUTPUT_TERMINAL, AUDIO_TERM_TYPE_USB_STREAMING, 0x00,                       \
                             UAC2_ENTITY_MIC_INPUT_TERMINAL, UAC2_ENTITY_CLOCK, 0x0000, 0x00),                           \
  /* Speaker streaming: alt 0 (idle), alt 1 (16-bit stereo) */                                                           \
  TUD_AUDIO_DESC_STD_AS_INT((uint8_t)(ITF_NUM_AUDIO_STREAMING_SPK), 0x00, 0x00, 0x05),                                   \
  TUD_AUDIO_DESC_STD_AS_INT((uint8_t)(ITF_NUM_AUDIO_STREAMING_SPK), 0x01, 0x01, 0x05),                                   \
  TUD_AUDIO_DESC_CS_AS_INT(UAC2_ENTITY_SPK_INPUT_TERMINAL, AUDIO_CTRL_NONE, AUDIO_FORMAT_TYPE_I,                         \
                           AUDIO_DATA_FORMAT_TYPE_I_PCM, CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_RX,                             \
                           AUDIO_CHANNEL_CONFIG_NON_PREDEFINED, 0x00),                                                   \
  TUD_AUDIO_DESC_TYPE_I_FORMAT(CFG_TUD_AUDIO_FUNC_1_FORMAT_1_N_BYTES_PER_SAMPLE_RX,                                      \
                               CFG_TUD_AUDIO_FUNC_1_FORMAT_1_RESOLUTION_RX),                                             \
  TUD_AUDIO_DESC_STD_AS_ISO_EP(_epout,                                                                                   \
                               (uint8_t)((uint8_t)TUSB_XFER_ISOCHRONOUS | (uint8_t)TUSB_ISO_EP_ATT_ADAPTIVE |            \
                                         (uint8_t)TUSB_ISO_EP_ATT_DATA),                                                 \
                               CFG_TUD_AUDIO_FUNC_1_FORMAT_1_EP_SZ_OUT, 0x01),                                           \
  TUD_AUDIO_DESC_CS_AS_ISO_EP(AUDIO_CS_AS_ISO_DATA_EP_ATT_NON_MAX_PACKETS_OK, AUDIO_CTRL_NONE,                           \
                              AUDIO_CS_AS_ISO_DATA_EP_LOCK_DELAY_UNIT_MILLISEC, 0x0001),                                 \
  /* Mic streaming: alt 0 (idle), alt 1 (16-bit mono) */                                                                 \
  TUD_AUDIO_DESC_STD_AS_INT((uint8_t)(ITF_NUM_AUDIO_STREAMING_MIC), 0x00, 0x00, 0x04),                                   \
  TUD_AUDIO_DESC_STD_AS_INT((uint8_t)(ITF_NUM_AUDIO_STREAMING_MIC), 0x01, 0x01, 0x04),                                   \
  TUD_AUDIO_DESC_CS_AS_INT(UAC2_ENTITY_MIC_OUTPUT_TERMINAL, AUDIO_CTRL_NONE, AUDIO_FORMAT_TYPE_I,                        \
                           AUDIO_DATA_FORMAT_TYPE_I_PCM, CFG_TUD_AUDIO_FUNC_1_N_CHANNELS_TX,                             \
                           AUDIO_CHANNEL_CONFIG_NON_PREDEFINED, 0x00),                                                   \
  TUD_AUDIO_DESC_TYPE_I_FORMAT(CFG_TUD_AUDIO_FUNC_1_FORMAT_1_N_BYTES_PER_SAMPLE_TX,                                      \
                               CFG_TUD_AUDIO_FUNC_1_FORMAT_1_RESOLUTION_TX),                                             \
  TUD_AUDIO_DESC_STD_AS_ISO_EP(_epin,                                                                                    \
                               (uint8_t)((uint8_t)TUSB_XFER_ISOCHRONOUS | (uint8_t)TUSB_ISO_EP_ATT_ASYNCHRONOUS |        \
                                         (uint8_t)TUSB_ISO_EP_ATT_DATA),                                                 \
                               CFG_TUD_AUDIO_FUNC_1_FORMAT_1_EP_SZ_IN, 0x01),                                            \
  TUD_AUDIO_DESC_CS_AS_ISO_EP(AUDIO_CS_AS_ISO_DATA_EP_ATT_NON_MAX_PACKETS_OK, AUDIO_CTRL_NONE,                           \
                              AUDIO_CS_AS_ISO_DATA_EP_LOCK_DELAY_UNIT_UNDEFINED, 0x0000)

#endif
