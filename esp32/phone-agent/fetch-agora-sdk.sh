#!/usr/bin/env sh
# Downloads Agora's IoT SDK (the same archive Agora's esp32-client README uses)
# into components/agora_iot_sdk/. Keeps our CMakeLists.txt.
set -e
cd "$(dirname "$0")/components/agora_iot_sdk"
tmp=$(mktemp -d)
curl -fsSL -o "$tmp/sdk.tar" https://rte-store.s3.amazonaws.com/agora_iot_sdk.tar
tar -xf "$tmp/sdk.tar" -C "$tmp" --exclude='._*' 2>/dev/null || true
rm -rf include libs
cp -r "$tmp/include" "$tmp/libs" .
rm -rf "$tmp"
echo "Agora SDK ready: $(ls libs)"
