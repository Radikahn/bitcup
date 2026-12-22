# Builds, signs and installs BitCup on a connected iPhone or iPad.
#
#   just install                    release build, runs without Metro
#   just config=Debug install       dev client, needs `bun start`
#   TEAM_ID=ABCDE12345 just install when you belong to more than one team
#   DEVICE=<udid> just install      when more than one device is connected

set shell := ["bash", "-euo", "pipefail", "-c"]

export LANG := "en_US.UTF-8"

config := "Release"
team := env("TEAM_ID", "")
device := env("DEVICE", "")
bundle_id := "com.radikahn.bitcup"

# Apart from build/derived, which the simulator dev client uses.
derived := "build/derived-device"
app := derived / "Build/Products" / (config + "-iphoneos") / "BitCup.app"

# List recipes
default:
    @just --list

# Check that everything needed to install on a device is in place
doctor:
    #!/usr/bin/env bash
    set -uo pipefail
    failed=0
    check() {
      if "${@:2}" >/dev/null 2>&1; then echo "ok       $1"; else echo "missing  $1"; failed=1; fi
    }
    check "bun" command -v bun
    check "node" command -v node
    check "CocoaPods (brew install cocoapods)" command -v pod
    check "Xcode" xcodebuild -version
    check "node_modules (bun install)" test -d node_modules
    if id=$(just device="{{ device }}" _device); then echo "ok       device $id"; else failed=1; fi
    if id=$(just team="{{ team }}" _team); then echo "ok       signing team $id"; else failed=1; fi
    exit $failed

# Build, sign, install and open the app on the connected device
install: build
    #!/usr/bin/env bash
    set -euo pipefail
    udid=$(just device="{{ device }}" _device)
    xcrun devicectl device install app --device "$udid" "{{ app }}"
    echo "Installed BitCup."
    # Launching fails while the phone is locked or the developer isn't trusted yet; the install still counts.
    if ! xcrun devicectl device process launch --device "$udid" {{ bundle_id }}; then
      echo "Couldn't open it. Unlock the device; on a first install, also trust the developer in" >&2
      echo "Settings > General > VPN & Device Management. Then open BitCup by hand." >&2
    fi

# Build and sign the app without installing it
build:
    #!/usr/bin/env bash
    set -euo pipefail
    # Look these up first so a missing one fails now, not after a long build.
    udid=$(just device="{{ device }}" _device)
    team=$(just team="{{ team }}" _team)
    bunx expo prebuild -p ios --no-install
    (cd ios && pod install)
    xcodebuild -workspace ios/BitCup.xcworkspace -scheme BitCup \
      -configuration {{ config }} -destination "id=$udid" \
      -derivedDataPath {{ derived }} \
      -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
      CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM="$team" -quiet build
    codesign --verify --deep --strict "{{ app }}"
    echo "Built and signed {{ app }}"

# Print the UDID of the connected device
_device:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ -n "{{ device }}" ]]; then echo "{{ device }}"; exit; fi
    json=$(mktemp)
    trap 'rm -f "$json"' EXIT
    xcrun devicectl list devices --json-output "$json" >/dev/null
    found=$(jq -r '.result.devices[]
      | select(.hardwareProperties.reality == "physical" and .hardwareProperties.platform == "iOS"
          and .connectionProperties.pairingState == "paired"
          and .connectionProperties.transportType == "wired")
      | [.hardwareProperties.udid, .deviceProperties.developerModeStatus, .deviceProperties.name] | @tsv' "$json")
    if [[ -z "$found" ]]; then
      echo "No device found. Plug it in, unlock it and tap Trust." >&2; exit 1
    elif [[ $(wc -l <<<"$found") -gt 1 ]]; then
      echo "Several devices are connected. Pick one with DEVICE=<udid>:" >&2; echo "$found" >&2; exit 1
    fi
    IFS=$'\t' read -r udid mode name <<<"$found"
    if [[ "$mode" != enabled ]]; then
      echo "Turn on Developer Mode on $name: Settings > Privacy & Security > Developer Mode." >&2; exit 1
    fi
    echo "$udid"

# Print the signing team, read from the Apple Development certificate
_team:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ -n "{{ team }}" ]]; then echo "{{ team }}"; exit; fi
    teams=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Apple Development: .*\)"/\1/p' | sort -u |
      while IFS= read -r name; do
        security find-certificate -c "$name" -p | openssl x509 -noout -subject -nameopt multiline |
          sed -n 's/^ *organizationalUnitName *= //p'
      done | sort -u)
    if [[ -z "$teams" ]] && security find-identity -p codesigning | grep -q '"Apple Development: '; then
      echo "There is an Apple Development certificate, but macOS doesn't accept it. It may have expired, or" >&2
      echo "Apple's intermediate certificate is missing: install the Worldwide Developer Relations one whose" >&2
      echo "name (G3, G4...) matches the issuer, from https://www.apple.com/certificateauthority/" >&2; exit 1
    elif [[ -z "$teams" ]]; then
      echo "No Apple Development certificate. In Xcode > Settings > Accounts, add your Apple ID, then" >&2
      echo "Manage Certificates > + > Apple Development." >&2; exit 1
    elif [[ $(wc -l <<<"$teams") -gt 1 ]]; then
      echo "Several teams can sign. Pick one with TEAM_ID=<id>:" >&2; echo "$teams" >&2; exit 1
    fi
    echo "$teams"
