<div align="center">
  <img src="assets/logo.svg" alt="Custom Resolution Utility logo" width="240" height="240" />

  # Custom Resolution Utility

  **A modern Windows desktop rebuild of CRU by ToastyX.**

  Edit monitor EDID data, manage temporary EDID overrides and restart the display driver through a sleek dark
  interface built with Tauri 2, React and Rust.

  [![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
  [![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=0B1F2A)](https://react.dev)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
  [![Rust](https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white)](https://www.rust-lang.org)
  [![Windows](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011%20x64-0078D4?logo=windows&logoColor=white)](#requirements)
</div>

## Overview

**Custom Resolution Utility** is a single Windows executable, `CustomResolutionUtility.exe`, that brings a modern
interface to classic CRU workflows. It reads and writes real monitor data under
`HKLM\SYSTEM\CurrentControlSet\Enum\DISPLAY`, reports the active GPU and driver, and can restart the Windows display
driver safely from an elevated process.

The interface uses the **Poppins** typeface on a dark theme with cyan (`#4cc2ff`), violet (`#a78bfa`) and fuchsia
(`#e879f9`) accents. All controls, dialogs and labels are designed to feel familiar to CRU users while looking
right at home on modern Windows.

> This is an independent, unofficial rebuild and is not affiliated with ToastyX.

## Highlights

| | |
| --- | --- |
| **Real Windows backend** | Reads monitors directly from `HKLM\SYSTEM\CurrentControlSet\Enum\DISPLAY`, including base EDID data, active overrides and backup values. |
| **Full base EDID editing** | Detailed resolutions, standard resolutions, established-resolution bits, display properties, frequency ranges and pixel clock. |
| **Safe temporary overrides** | Writes overrides under `EDID_OVERRIDE` while leaving the hardware `Device Parameters\EDID` value untouched. Overrides survive normal reboots and are discarded when Windows is reinstalled. |
| **Real display driver restart** | Stops and restarts the display adapter through SetupAPI, with live progress events in the restart dialog. |
| **Import and export** | Imports BIN, DAT, INF and TXT files through a real EDID engine; exports TXT and INF files through the Windows save dialog. |
| **Clean device list** | Keeps a stable hardware Device ID and removes transient Basic Display phantom monitors created during driver restarts. |
| **GPU and driver info** | Reads the active display adapter name and driver version from the Windows registry. |
| **No placeholder monitors** | Only monitors actually present on the system are displayed and applied. |

## Features

### Display data

- Enumerates displays with SetupAPI and reads EDID data from the registry.
- Shows active/inactive state, override state and applied mode for each detected monitor.
- Preserves all extension blocks byte-for-byte; untouched blocks remain exactly as they were read.
- Supports EDID 1.4 extended frequency ranges for the range-limits descriptor.
- Displays the same `PnP ID - EDID name` label format used by CRU.

### Editing

- Add, edit, delete, reset, copy, paste and reorder **detailed resolutions** using CRU timing formulas.
- Add, edit, delete, reset and reorder **standard resolutions**.
- Edit **display properties**: name, serial number, product ID, serial ID, frequency ranges and maximum pixel clock.
- The Device ID is locked to the hardware ID so edits never create a new PnP device instance or phantom monitor.
- Established-resolution bits are preserved and encoded back into the base EDID.
- Extension blocks are read-only for structure but retained exactly on save.

### Saving and restoring

- **Temporary** overrides are written under `EDID_OVERRIDE` and survive normal reboots.
- **Permanent** is visible as a disabled card marked *Coming soon*.
- Original hardware data is backed up before the first override in
  `%ProgramData%\CustomResolutionUtility\hardware-backup.json`.
- Existing backups from `%ProgramData%\CRU Next\hardware-backup.json` are still read as a fallback.
- Delete and Reset restore the original EDID and friendly name instead of deleting the hardware EDID value.

### Driver restart

- Runs the full display-adapter disable and re-enable sequence through `SetupDiSetClassInstallParams` and
  `SetupDiCallClassInstaller`.
- Emits `real-restart-progress` events to drive the progress bar in the restart modal.
- Restores the desktop and restarts vendor utilities after the adapter is re-enabled.
- Cleans up transient Basic Display monitor nodes that are not present after the real driver returns.

### Import and export

- Import accepts `.bin`, `.dat`, `.inf` and `.txt` files, or pasted text.
- Imported monitors that are not present under `Enum\DISPLAY` remain session-only and are never written to the
  registry.
- Export previews are generated from the current draft using the real EDID engine.
- Downloads use the native Windows file dialog.

## Requirements

- Windows 10 or Windows 11, x64.
- A graphics driver installed for your GPU. Install the official AMD, NVIDIA or Intel driver for your graphics card. Do not rely on the driver Windows installs automatically after a clean install, even if it installs one offline (which can happen with some AMD graphics cards).
- Administrator privileges. The executable requests elevation automatically through its manifest.
- [Node.js](https://nodejs.org) 18 or newer for building the frontend.
- [Rust](https://www.rust-lang.org/tools/install) stable with Cargo for building the backend.
- Visual Studio Build Tools with the Desktop development with C++ workload for linking.
- Microsoft Edge WebView2 Runtime, included by default on Windows 11 and modern Windows 10.

## Getting started

### Run the release build

```powershell
x64\Release\CustomResolutionUtility.exe
```

Windows will ask for elevation via UAC when the executable starts.

### Build from source

```powershell
git clone <your-repository-url>
cd CustomResolutionUtility
npm.cmd install
cd src-tauri
cargo fetch
cd ..
npm.cmd run release
```

The release script builds the frontend, builds the Rust binary with the embedded frontend, and copies
`CustomResolutionUtility.exe` to `x64\Release`.

### Build from Visual Studio

Open `CustomResolutionUtility.slnx` in Visual Studio, select the `Release | x64` configuration and build. The NMake
build target invokes `scripts\build-release.mjs` and produces `x64\Release\CustomResolutionUtility.exe`.

## Development

```powershell
npm.cmd run dev
```

Starts the Vite dev server on `http://127.0.0.1:1420`.

```powershell
npm.cmd run app
```

Starts the Tauri development window with the real Windows backend. The app requests elevation because the backend
needs access to `HKLM` and the display driver.

```powershell
npm.cmd run build
```

Type-checks the frontend and builds the production bundle into `dist/`.

```powershell
npm.cmd run check:timing
```

Runs the timing calculation check against CRU timing formulas.

```powershell
cd src-tauri
cargo run --example probe --offline
```

Runs the registry enumeration diagnostic without opening the UI.

## How it works

```text
React UI (src/real/RealApp.tsx)
        │  Tauri invoke commands
        ▼
Rust backend (src-tauri/src/real.rs)
        │  Win32 Registry, SetupAPI, ComDlg32
        ▼
Windows display stack
  HKLM\SYSTEM\CurrentControlSet\Enum\DISPLAY\<id>\<instance>
  HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}
```

- `src/lib/display.ts` and `src/lib/edid.ts` port CRU display, descriptor, save, import and export logic to
  TypeScript.
- `src/lib/realLoad.ts` converts raw registry rows into monitor objects and runtime states.
- `src/lib/realApply.ts` turns pending edits into save plans for the backend.
- `src-tauri/src/real.rs` performs registry writes, file dialogs, elevation checks, GPU detection, phantom monitor
  cleanup and driver restart.

## Project structure

```text
.
├── assets/
│   └── logo.svg                  Application logo
├── public/
│   ├── favicon.svg               Browser favicon
│   └── fonts/                    Poppins webfont files
├── scripts/
│   ├── build-release.mjs         Build frontend + release executable
│   └── timing-check.ts           Timing formula check
├── src/
│   ├── components/               UI components and modals
│   ├── data/blocks.ts            Extension data-block templates
│   ├── lib/                      EDID, timing, registry bridge and state logic
│   ├── real/RealApp.tsx          Main application UI
│   ├── styles/                   Theme, layout, modal and real-mode CSS
│   ├── main.tsx                  Entry point
│   └── types.ts                  Shared TypeScript types
├── src-tauri/
│   ├── capabilities/             Tauri window permissions
│   ├── examples/probe.rs         Registry diagnostic binary
│   ├── icons/                    Application icons
│   ├── src/lib.rs                Tauri command registration
│   ├── src/main.rs               Binary entry point
│   ├── src/real.rs               Windows registry and display backend
│   ├── build.rs                  Build script
│   ├── real.manifest.xml         UAC requireAdministrator manifest
│   ├── tauri.conf.json           Tauri configuration
│   ├── Cargo.toml
│   └── Cargo.lock
├── x64/Release/
│   └── CustomResolutionUtility.exe
├── CustomResolutionUtility.slnx  Visual Studio solution
├── CustomResolutionUtility.vcxproj
├── package.json
└── README.md
```

## Registry notes

| Location | Purpose |
| --- | --- |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID` | Factory EDID value. Never overwritten by the app. |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID_OVERRIDE` | Temporary override blocks stored as values `0` to `7`, plus `CRU_*` backup values. |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID_OVERRIDE\CRU_Name` | Original monitor name backup. |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID_OVERRIDE\CRU_Serial_Number` | Original serial number backup. |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID_OVERRIDE\CRU_Range_Limits` | Original range-limits backup. |
| `Enum\DISPLAY\<id>\<instance>\Device Parameters\EDID_OVERRIDE\CRU_Extensions` | Original extension count backup. |
| `%ProgramData%\CustomResolutionUtility\hardware-backup.json` | Backup of original hardware EDID and friendly name. |

## Notes and limitations

- Structured editing of extension blocks is not implemented in the backend. Existing extension blocks are preserved
  byte-for-byte.
- The `Permanent` save mode is disabled in the UI and marked *Coming soon*.
- Only x64 Windows is supported. Pull requests for x86 or ARM64 builds are welcome.

## Tech stack

- **Frontend:** React 18, TypeScript 5, Vite 6, Lucide icons, Poppins via `@fontsource/poppins`.
- **Desktop shell:** Tauri 2 with the custom protocol enabled for embedded assets.
- **Backend:** Rust with `windows-sys`, `serde` and `serde_json`.
- **Build:** Node.js scripts and a Visual Studio NMake project.

## License

Licensed under the [Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International License](https://creativecommons.org/licenses/by-nc-nd/4.0/) (CC BY-NC-ND 4.0).

Copyright (c) 2026 spoeknoiq.

You may share unmodified copies of the software for non-commercial purposes, provided you credit
spoeknoiq and link to the license. You may not modify the software or use it commercially. See
[LICENSE](LICENSE) for the full terms.

## Credits

- Original **Custom Resolution Utility** by ToastyX.
- **Poppins** typeface by the Indian Type Foundry.
- Icons by Lucide.
