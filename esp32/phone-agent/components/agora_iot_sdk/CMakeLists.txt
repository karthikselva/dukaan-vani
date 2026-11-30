# Wrapper for Agora's prebuilt IoT SDK (proprietary, not committed).
# Run ../fetch-agora-sdk.sh (or .ps1) first to put include/ and libs/ here.
idf_component_register(INCLUDE_DIRS "include" PRIV_REQUIRES lwip pthread)
add_prebuilt_library(rtsa "${CMAKE_CURRENT_SOURCE_DIR}/libs/librtsa.a" PRIV_REQUIRES lwip pthread)
add_prebuilt_library(ahpl "${CMAKE_CURRENT_SOURCE_DIR}/libs/libahpl.a" PRIV_REQUIRES lwip pthread)
add_prebuilt_library(agora-cjson "${CMAKE_CURRENT_SOURCE_DIR}/libs/libagora-cjson.a")
target_link_libraries(${COMPONENT_LIB} INTERFACE rtsa ahpl agora-cjson)
