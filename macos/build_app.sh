#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="WaHarness"
APP_BUNDLE="/Applications/${APP_NAME}.app"
BREW_CLI="/opt/homebrew/opt/waharness/libexec/cli"

# 0. Stop any running WaHarnessApp / sidecar.js instances cleanly before upgrading
pkill -f "WaHarness.app/Contents/MacOS/WaHarnessApp" 2>/dev/null || true
pkill -f "libexec/cli/sidecar.js" 2>/dev/null || true

# 1. Install/update CLI TUI + sidecar modules into Homebrew WaHarness
for jsf in tui.js layout.js sidecar.js transport.js; do
    if [ -f "${SCRIPT_DIR}/../cli/${jsf}" ] && [ -d "${BREW_CLI}" ]; then
        cp -f "${SCRIPT_DIR}/../cli/${jsf}" "${BREW_CLI}/${jsf}"
        chmod +x "${BREW_CLI}/tui.js" 2>/dev/null || true
        echo "[OK] Installed ${jsf} -> ${BREW_CLI}/${jsf}"
    elif [ -f "${SCRIPT_DIR}/${jsf}" ] && [ -d "${BREW_CLI}" ]; then
        cp -f "${SCRIPT_DIR}/${jsf}" "${BREW_CLI}/${jsf}"
        chmod +x "${BREW_CLI}/tui.js" 2>/dev/null || true
        echo "[OK] Installed ${jsf} -> ${BREW_CLI}/${jsf}"
    fi
done

# 2. Build native SwiftUI release binary completely offline
echo "[Build] Compiling ${APP_NAME} (SwiftUI release, zero external deps)..."
cd "${SCRIPT_DIR}"
swift build -c release

BIN_PATH="${SCRIPT_DIR}/.build/release/WaHarnessApp"
if [ ! -f "${BIN_PATH}" ]; then
    echo "[ERROR] Binary not found at ${BIN_PATH}"
    exit 1
fi

# 3. Assemble /Applications/WaHarness.app
rm -rf "${APP_BUNDLE}"
mkdir -p "${APP_BUNDLE}/Contents/MacOS" "${APP_BUNDLE}/Contents/Resources"
cp "${BIN_PATH}" "${APP_BUNDLE}/Contents/MacOS/WaHarnessApp"
chmod +x "${APP_BUNDLE}/Contents/MacOS/WaHarnessApp"

cat > "${APP_BUNDLE}/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key>
    <string>WaHarness</string>
    <key>CFBundleDisplayName</key>
    <string>WaHarness</string>
    <key>CFBundleIdentifier</key>
    <string>lat.raudel.waharness</string>
    <key>CFBundleVersion</key>
    <string>1.3.5</string>
    <key>CFBundleShortVersionString</key>
    <string>1.3.5</string>
    <key>CFBundleExecutable</key>
    <string>WaHarnessApp</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
EOF

echo "[OK] Built ${APP_BUNDLE}"
echo "Launching ${APP_NAME}.app (reusing ~/.waharness/auth_info)..."
open "${APP_BUNDLE}"
