use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::Path;
use std::ptr;
use std::sync::Mutex;
use tauri::Emitter;
use windows_sys::core::{GUID, PCWSTR};
use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
    SetupDiCallClassInstaller, SetupDiCreateDeviceInfoList, SetupDiDestroyDeviceInfoList,
    SetupDiEnumDeviceInfo, SetupDiGetClassDevsW, SetupDiGetDeviceInstanceIdW,
    SetupDiGetDevicePropertyW, SetupDiOpenDeviceInfoW, SetupDiSetClassInstallParamsW,
    SetupDiSetDeviceRegistryPropertyW, CM_Get_DevNode_Status, CR_SUCCESS, DICS_DISABLE,
    DICS_ENABLE, DICS_FLAG_GLOBAL, DIF_PROPERTYCHANGE, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
    DN_STARTED, GUID_DEVCLASS_DISPLAY, GUID_DEVCLASS_MONITOR, HDEVINFO, SP_CLASSINSTALL_HEADER,
    SP_DEVINFO_DATA, SP_PROPCHANGE_PARAMS, SPDRP_FRIENDLYNAME,
};
use windows_sys::Win32::Devices::Properties::DEVPKEY_Device_Parent;
use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, HANDLE, HWND, LPARAM, RECT};
use windows_sys::Win32::Security::{
    AdjustTokenPrivileges, AllocateAndInitializeSid, CheckTokenMembership, DuplicateTokenEx,
    FreeSid, LookupPrivilegeValueW, PSID, SE_INCREASE_QUOTA_NAME, SE_PRIVILEGE_ENABLED,
    SID_IDENTIFIER_AUTHORITY, TOKEN_ADJUST_DEFAULT, TOKEN_ADJUST_PRIVILEGES,
    TOKEN_ADJUST_SESSIONID, TOKEN_ASSIGN_PRIMARY, TOKEN_DUPLICATE, TOKEN_PRIVILEGES, TOKEN_QUERY,
    TOKEN_ACCESS_MASK, TokenPrimary, SecurityImpersonation,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegDeleteValueW, RegEnumKeyExW, RegOpenKeyExW,
    RegQueryValueExW, RegSetValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_ENUMERATE_SUB_KEYS, KEY_READ,
    KEY_SET_VALUE, REG_BINARY, REG_SZ, REG_VALUE_TYPE,
};
use windows_sys::Win32::System::Threading::{
    CreateProcessWithTokenW, GetCurrentProcess, GetStartupInfoW, OpenProcess, OpenProcessToken,
    Sleep, TerminateProcess, PROCESS_INFORMATION, PROCESS_QUERY_INFORMATION, PROCESS_TERMINATE,
    STARTUPINFOW,
};
use windows_sys::Win32::UI::Controls::Dialogs::{
    GetOpenFileNameW, GetSaveFileNameW, OPENFILENAMEW, OFN_EXPLORER, OFN_FILEMUSTEXIST,
    OFN_HIDEREADONLY, OFN_NOCHANGEDIR, OFN_OVERWRITEPROMPT, OFN_PATHMUSTEXIST,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetClientRect, GetForegroundWindow, GetShellWindow,
    GetWindowPlacement, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible, PostMessageW,
    SetWindowPlacement, SetWindowPos, ShowWindow, HWND_TOP, SWP_ASYNCWINDOWPOS, SW_SHOWMAXIMIZED,
    SW_SHOWNORMAL, WINDOWPLACEMENT, WM_MOUSEMOVE, WPF_ASYNCWINDOWPLACEMENT,
};

const ENUM_DISPLAY: &str = "SYSTEM\\CurrentControlSet\\Enum\\DISPLAY";
const INVALID_HANDLE_VALUE: isize = -1;
const KEY_WOW64_64KEY: u32 = 0x0100;

const GUID_DEVINTERFACE_MONITOR: GUID = GUID::from_u128(0xe6f07b5f_ee97_4a90_b076_33f57bf4eaa7);

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    OsString::from_wide(&buf[..len]).to_string_lossy().into_owned()
}

struct RegKey(HKEY);

impl Drop for RegKey {
    fn drop(&mut self) {
        unsafe {
            RegCloseKey(self.0);
        }
    }
}

fn open_key(path: &str, access: u32) -> Result<RegKey, u32> {
    let mut key: HKEY = ptr::null_mut();
    let status = unsafe {
        RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            wide(path).as_ptr(),
            0,
            access | KEY_WOW64_64KEY,
            &mut key,
        )
    };
    if status == ERROR_SUCCESS {
        Ok(RegKey(key))
    } else {
        Err(status)
    }
}

fn create_key(path: &str, access: u32) -> Result<RegKey, u32> {
    let mut key: HKEY = ptr::null_mut();
    let status = unsafe {
        RegCreateKeyExW(
            HKEY_LOCAL_MACHINE,
            wide(path).as_ptr(),
            0,
            ptr::null(),
            0,
            access | KEY_WOW64_64KEY,
            ptr::null(),
            &mut key,
            ptr::null_mut(),
        )
    };
    if status == ERROR_SUCCESS {
        Ok(RegKey(key))
    } else {
        Err(status)
    }
}

fn query_raw(key: HKEY, name: &str) -> Option<(u32, Vec<u8>)> {
    let name_w = wide(name);
    let mut kind: REG_VALUE_TYPE = 0;
    let mut size: u32 = 0;
    let status = unsafe {
        RegQueryValueExW(
            key,
            name_w.as_ptr(),
            ptr::null(),
            &mut kind,
            ptr::null_mut(),
            &mut size,
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let mut buf = vec![0u8; size as usize + 2];
    let mut size2 = buf.len() as u32;
    let status = unsafe {
        RegQueryValueExW(
            key,
            name_w.as_ptr(),
            ptr::null(),
            &mut kind,
            buf.as_mut_ptr(),
            &mut size2,
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    buf.truncate(size2 as usize);
    Some((kind, buf))
}

fn query_string(key: HKEY, name: &str) -> Option<String> {
    let (kind, data) = query_raw(key, name)?;
    if data.is_empty() {
        return None;
    }
    let text = if kind == REG_SZ || kind == 1 || kind == 2 {
        let units: Vec<u16> = data
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(&data)
            .trim_end_matches('\0')
            .to_string()
    };
    Some(text)
}

fn set_raw(key: HKEY, name: &str, kind: REG_VALUE_TYPE, data: &[u8]) -> Result<(), u32> {
    let name_w = wide(name);
    let status = unsafe {
        RegSetValueExW(
            key,
            name_w.as_ptr(),
            0,
            kind,
            data.as_ptr(),
            data.len() as u32,
        )
    };
    if status == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(status)
    }
}

fn delete_value(key: HKEY, name: &str) -> Result<(), u32> {
    let name_w = wide(name);
    let status = unsafe { RegDeleteValueW(key, name_w.as_ptr()) };
    if status == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(status)
    }
}

fn enum_subkeys(key: HKEY) -> Vec<String> {
    let mut out = Vec::new();
    let mut index = 0u32;
    loop {
        let mut buf = vec![0u16; 512];
        let mut size = buf.len() as u32;
        let status = unsafe {
            RegEnumKeyExW(
                key,
                index,
                buf.as_mut_ptr(),
                &mut size,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
            )
        };
        if status != ERROR_SUCCESS {
            break;
        }
        out.push(from_wide(&buf));
        index += 1;
    }
    out
}

fn delete_subtree(parent: HKEY, leaf: &str) -> Result<(), u32> {
    let status = unsafe { RegDeleteTreeW(parent, wide(leaf).as_ptr()) };
    if status == ERROR_SUCCESS || status == 2 || status == 3 {
        Ok(())
    } else {
        Err(status)
    }
}

fn device_parameters_path(display_id: &str, device_id: &str) -> String {
    format!("{ENUM_DISPLAY}\\{display_id}\\{device_id}\\Device Parameters")
}

const DISPLAY_CLASS: &str =
    "SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriverInfoDto {
    vendor: String,
    gpu: String,
    version: String,
}

fn vendor_label(provider: &str, desc: &str) -> String {
    let haystack = format!("{provider} {desc}").to_lowercase();
    if haystack.contains("nvidia") {
        "NVIDIA".into()
    } else if haystack.contains("advanced micro devices")
        || haystack.contains("amd")
        || haystack.contains("radeon")
        || haystack.contains(" ati ")
    {
        "AMD".into()
    } else if haystack.contains("intel") {
        "Intel".into()
    } else {
        let trimmed = provider.trim();
        if trimmed.is_empty() {
            "Display".into()
        } else {
            trimmed.to_string()
        }
    }
}

#[tauri::command]
pub fn real_driver_info() -> DriverInfoDto {
    let fallback = || DriverInfoDto {
        vendor: "Display".into(),
        gpu: "Display adapter".into(),
        version: "unknown".into(),
    };
    let class = match open_key(DISPLAY_CLASS, KEY_READ | KEY_ENUMERATE_SUB_KEYS) {
        Ok(key) => key,
        Err(_) => return fallback(),
    };
    let mut best: Option<(u32, DriverInfoDto)> = None;
    for sub in enum_subkeys(class.0) {
        if sub.len() != 4 || !sub.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let path = format!("{DISPLAY_CLASS}\\{sub}");
        let key = match open_key(&path, KEY_READ) {
            Ok(key) => key,
            Err(_) => continue,
        };
        let desc = query_string(key.0, "DriverDesc").unwrap_or_default();
        if desc.trim().is_empty() {
            continue;
        }
        let provider = query_string(key.0, "ProviderName").unwrap_or_default();
        let version = query_string(key.0, "DriverVersion").unwrap_or_default();
        let haystack = format!("{provider} {desc}").to_lowercase();
        let score = if haystack.contains("advanced micro devices")
            || haystack.contains("nvidia")
            || haystack.contains("intel corporation")
        {
            2
        } else if haystack.contains("amd")
            || haystack.contains("radeon")
            || haystack.contains("intel")
        {
            1
        } else {
            0
        };
        let info = DriverInfoDto {
            vendor: vendor_label(&provider, &desc),
            gpu: desc.trim().to_string(),
            version: if version.trim().is_empty() {
                "unknown".into()
            } else {
                version.trim().to_string()
            },
        };
        if best.as_ref().map_or(true, |(best_score, _)| score > *best_score) {
            best = Some((score, info));
        }
    }
    best.map(|(_, info)| info).unwrap_or_else(fallback)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawRegistryMonitor {
    pub display_id: String,
    pub device_id: String,
    pub device_name: String,
    pub active: bool,
    pub edid: Option<Vec<u8>>,
    pub hardware_edid: Option<Vec<u8>>,
    pub override_blocks: Option<Vec<Vec<u8>>>,
    pub backup: Option<BackupData>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupRange {
    pub include: bool,
    pub v_min: i32,
    pub v_max: i32,
    pub h_min: i32,
    pub h_max: i32,
    pub max_pixel_clock: i32,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupNamed {
    pub include: bool,
    pub value: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupData {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<BackupNamed>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serial: Option<BackupNamed>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<BackupRange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extensions: Option<i32>,
}

fn text_from_bytes(bytes: &[u8]) -> String {
    let mut out = String::new();
    for &b in bytes {
        if b == 0 || b == 0x0a {
            break;
        }
        out.push(b as char);
    }
    out
}

fn text_from_backup_sz(data: &[u8]) -> String {
    let pairs = data.len() / 2;
    let wide_like = pairs > 0 && data.chunks_exact(2).filter(|c| c[1] == 0).count() * 2 >= pairs;
    if wide_like {
        let units: Vec<u16> = data
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        text_from_bytes(data)
    }
}

fn read_backup(override_key: HKEY) -> BackupData {
    let mut backup = BackupData::default();

    if let Some((_, data)) = query_raw(override_key, "") {
        backup.old_name = Some(text_from_backup_sz(&data).chars().take(13).collect());
    }

    if let Some((_, data)) = query_raw(override_key, "CRU_Name") {
        if !data.is_empty() {
            backup.name = Some(BackupNamed {
                include: data[0] != 0,
                value: text_from_bytes(&data[1..]).chars().take(13).collect(),
            });
        }
    }
    if let Some((_, data)) = query_raw(override_key, "CRU_Serial_Number") {
        if !data.is_empty() {
            backup.serial = Some(BackupNamed {
                include: data[0] != 0,
                value: text_from_bytes(&data[1..]).chars().take(13).collect(),
            });
        }
    }
    if let Some((_, data)) = query_raw(override_key, "CRU_Range_Limits") {
        if !data.is_empty() {
            if data.len() >= 11 {
                backup.range = Some(BackupRange {
                    include: data[0] != 0,
                    v_min: ((data[1] as i32) << 8) + data[2] as i32,
                    v_max: ((data[3] as i32) << 8) + data[4] as i32,
                    h_min: ((data[5] as i32) << 8) + data[6] as i32,
                    h_max: ((data[7] as i32) << 8) + data[8] as i32,
                    max_pixel_clock: ((data[9] as i32) << 8) + data[10] as i32,
                });
            } else {
                backup.range = Some(BackupRange {
                    include: data[0] != 0,
                    v_min: -1,
                    v_max: -1,
                    h_min: -1,
                    h_max: -1,
                    max_pixel_clock: -1,
                });
            }
        }
    }
    if let Some((_, data)) = query_raw(override_key, "CRU_Extensions") {
        if !data.is_empty() {
            backup.extensions = Some(data[0] as i32);
        }
    }

    backup
}

fn basic_display_monitor_children() -> Vec<(String, bool)> {
    let mut children = Vec::new();
    unsafe {
        let devices = SetupDiGetClassDevsW(&GUID_DEVCLASS_MONITOR, ptr::null(), ptr::null_mut(), 0);
        if devices == INVALID_HANDLE_VALUE || devices == 0 {
            return children;
        }
        let mut index = 0u32;
        loop {
            let mut info: SP_DEVINFO_DATA = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
            if SetupDiEnumDeviceInfo(devices, index, &mut info) == 0 {
                break;
            }
            index += 1;

            let mut id_buf = [0u16; 512];
            let mut id_needed = 0u32;
            let id_ok = SetupDiGetDeviceInstanceIdW(
                devices,
                &info,
                id_buf.as_mut_ptr(),
                id_buf.len() as u32,
                &mut id_needed,
            );
            let instance = from_wide(&id_buf);
            if id_ok == 0 || !instance.to_ascii_uppercase().starts_with("DISPLAY\\") {
                continue;
            }

            let mut prop_type: u32 = 0;
            let mut prop_size = 0u32;
            let mut prop_buf = [0u8; 512];
            let prop_ok = SetupDiGetDevicePropertyW(
                devices,
                &info,
                &DEVPKEY_Device_Parent,
                &mut prop_type,
                prop_buf.as_mut_ptr(),
                prop_buf.len() as u32,
                &mut prop_size,
                0,
            );
            if prop_ok == 0 {
                continue;
            }
            let units_len = (prop_size as usize / 2).min(prop_buf.len() / 2);
            let units: Vec<u16> = (0..units_len)
                .map(|i| u16::from_le_bytes([prop_buf[i * 2], prop_buf[i * 2 + 1]]))
                .collect();
            if !from_wide(&units).eq_ignore_ascii_case("ROOT\\BasicDisplay\\0000") {
                continue;
            }

            let mut status: u32 = 0;
            let mut problem: u32 = 0;
            let started = CM_Get_DevNode_Status(&mut status, &mut problem, info.DevInst, 0)
                == CR_SUCCESS
                && (status & DN_STARTED) != 0;
            children.push((instance, started));
        }
        SetupDiDestroyDeviceInfoList(devices);
    }
    children
}

fn remove_device_instance(instance: &str) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let pnputil = std::env::var("SystemRoot")
        .map(|root| format!("{root}\\System32\\pnputil.exe"))
        .unwrap_or_else(|_| "pnputil.exe".to_string());
    match std::process::Command::new(&pnputil)
        .args(["/remove-device", instance])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        Ok(output) => output.status.success(),
        Err(_) => false,
    }
}

fn cleanup_basic_display_monitors(max_wait_ms: u64) -> u32 {
    let mut removed = 0u32;
    let started = std::time::Instant::now();
    loop {
        let mut present = 0u32;
        let mut failed = 0u32;
        for (instance, is_started) in basic_display_monitor_children() {
            if is_started {
                present += 1;
            } else if remove_device_instance(&instance) {
                removed += 1;
            } else {
                failed += 1;
            }
        }
        if present == 0 && failed == 0 {
            break;
        }
        if started.elapsed().as_millis() as u64 >= max_wait_ms {
            break;
        }
        unsafe {
            Sleep(250);
        }
    }
    removed
}

fn hardware_backup_path() -> Option<std::path::PathBuf> {
    std::env::var_os("ProgramData")
        .map(|root| std::path::PathBuf::from(root).join("CustomResolutionUtility").join("hardware-backup.json"))
}

fn legacy_hardware_backup_path() -> Option<std::path::PathBuf> {
    std::env::var_os("ProgramData")
        .map(|root| std::path::PathBuf::from(root).join("CRU Next").join("hardware-backup.json"))
}

#[derive(Serialize, Deserialize, Clone)]
struct HardwareBackup {
    #[serde(default)]
    edid: Vec<u8>,
    #[serde(default)]
    friendly_name: Option<String>,
}

fn hardware_backup_key(display_id: &str, device_id: &str) -> String {
    format!("{}\\{}", display_id, device_id).to_uppercase()
}

fn load_hardware_backups() -> std::collections::HashMap<String, HardwareBackup> {
    let read = |path: Option<std::path::PathBuf>| {
        path.and_then(|path| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
    };
    read(hardware_backup_path())
        .or_else(|| read(legacy_hardware_backup_path()))
        .unwrap_or_default()
}

fn save_hardware_backups(backups: &std::collections::HashMap<String, HardwareBackup>) {
    let Some(path) = hardware_backup_path() else { return };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(json) = serde_json::to_vec_pretty(backups) {
        let _ = std::fs::write(path, json);
    }
}

fn ensure_hardware_backup(display_id: &str, device_id: &str) {
    if display_id == "Default_Monitor" || device_id == "Default_Monitor" {
        return;
    }
    let key = hardware_backup_key(display_id, device_id);
    let mut backups = load_hardware_backups();
    if backups.contains_key(&key) {
        return;
    }
    let dev_path = format!("{ENUM_DISPLAY}\\{display_id}\\{device_id}");
    let params_path = device_parameters_path(display_id, device_id);
    let friendly_name = open_key(&dev_path, KEY_READ)
        .ok()
        .and_then(|k| query_string(k.0, "FriendlyName"));
    let edid = open_key(&params_path, KEY_READ)
        .ok()
        .and_then(|k| query_raw(k.0, "EDID").map(|(_, data)| data))
        .unwrap_or_default();
    if edid.is_empty() && friendly_name.is_none() {
        return;
    }
    backups.insert(key, HardwareBackup { edid, friendly_name });
    save_hardware_backups(&backups);
}

fn edid_device_id(block: &[u8]) -> Option<String> {
    if block.len() < 128 {
        return None;
    }
    let mfg = ((block[8] as u16) << 8) | block[9] as u16;
    if mfg & 0x8000 != 0 {
        return None;
    }
    let letters = [
        ((mfg >> 10) & 0x1f) as u8,
        ((mfg >> 5) & 0x1f) as u8,
        (mfg & 0x1f) as u8,
    ];
    if letters.iter().any(|&value| !(1..=26).contains(&value)) {
        return None;
    }
    let manufacturer: String = letters
        .iter()
        .map(|&value| (b'A' + value - 1) as char)
        .collect();
    let product = u16::from_le_bytes([block[10], block[11]]);
    Some(format!("{manufacturer}{product:04X}"))
}

fn sync_cru_device_id(key: HKEY, block: &[u8]) -> Result<(), u32> {
    match edid_device_id(block) {
        Some(effective_id) => {
            if query_string(key, "CRU_DeviceId").as_deref() == Some(effective_id.as_str()) {
                return Ok(());
            }
            set_raw(key, "CRU_DeviceId", REG_SZ, &registry_sz_bytes(&effective_id))
        }
        None => match delete_value(key, "CRU_DeviceId") {
            Ok(()) => Ok(()),
            Err(code) if code == 2 || code == 3 => Ok(()),
            Err(code) => Err(code),
        },
    }
}

fn edid_monitor_name(block: &[u8]) -> Option<String> {
    if block.len() < 128 {
        return None;
    }
    for slot in 0..4usize {
        let off = 54 + slot * 18;
        if block[off] == 0 && block[off + 1] == 0 && block[off + 2] == 0 && block[off + 3] == 0xfc {
            let mut text = String::new();
            for i in 0..13usize {
                let c = block[off + 5 + i];
                if c == 0 || c == 0x0a {
                    break;
                }
                text.push(c as char);
            }
            let trimmed = text.trim_end().to_string();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}

fn friendly_name_with(original: &str, name: &str) -> String {
    if let Some(pos) = original.rfind(";(") {
        if original.ends_with(')') {
            return format!("{}{})", &original[..pos + 2], name);
        }
    }
    if let Some(pos) = original.rfind('(') {
        if original.ends_with(')') {
            return format!("{}{})", &original[..pos], name);
        }
    }
    format!("@System32\\drivers\\dxgkrnl.sys,#303;Generic Monitor (%1);({name})")
}

fn registry_sz_bytes(text: &str) -> Vec<u8> {
    wide(text).into_iter().flat_map(|unit| unit.to_le_bytes()).collect()
}

fn set_friendly_name_raw(display_id: &str, device_id: &str, value: &str) -> bool {
    let instance = format!("DISPLAY\\{display_id}\\{device_id}");
    let mut written = false;
    unsafe {
        let list = SetupDiCreateDeviceInfoList(&GUID_DEVCLASS_MONITOR, ptr::null_mut());
        if list != INVALID_HANDLE_VALUE && list != 0 {
            let mut info: SP_DEVINFO_DATA = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
            let instance_w = wide(&instance);
            if SetupDiOpenDeviceInfoW(list, instance_w.as_ptr(), ptr::null_mut(), 0, &mut info) != 0 {
                let data = registry_sz_bytes(value);
                written = SetupDiSetDeviceRegistryPropertyW(
                    list,
                    &mut info,
                    SPDRP_FRIENDLYNAME,
                    data.as_ptr(),
                    data.len() as u32,
                ) != 0;
            }
            SetupDiDestroyDeviceInfoList(list);
        }
    }
    if !written {
        let dev_path = format!("{ENUM_DISPLAY}\\{display_id}\\{device_id}");
        if let Ok(key) = open_key(&dev_path, KEY_SET_VALUE) {
            let data = registry_sz_bytes(value);
            written = set_raw(key.0, "FriendlyName", REG_SZ, &data).is_ok();
        }
    }
    written
}

fn sync_friendly_name(display_id: &str, device_id: &str, name: &str) {
    if display_id == "Default_Monitor" || device_id == "Default_Monitor" || name.is_empty() {
        return;
    }
    let dev_path = format!("{ENUM_DISPLAY}\\{display_id}\\{device_id}");
    let Some(current) = open_key(&dev_path, KEY_READ)
        .ok()
        .and_then(|key| query_string(key.0, "FriendlyName"))
    else {
        return;
    };
    let target = friendly_name_with(&current, name);
    if current == target {
        return;
    }
    if set_friendly_name_raw(display_id, device_id, &target) {
        let after = open_key(&dev_path, KEY_READ)
            .ok()
            .and_then(|key| query_string(key.0, "FriendlyName"));
        if after.as_deref() != Some(target.as_str()) {
            if let Ok(key) = open_key(&dev_path, KEY_SET_VALUE) {
                let data = registry_sz_bytes(&target);
                let _ = set_raw(key.0, "FriendlyName", REG_SZ, &data);
            }
        }
    }
}

fn restore_hardware_after_delete(display_id: &str, device_id: &str) {
    let backups = load_hardware_backups();
    let key = hardware_backup_key(display_id, device_id);
    if let Some(entry) = backups.get(&key) {
        if entry.edid.len() >= 128 {
            let params_path = device_parameters_path(display_id, device_id);
            if let Ok(params) = open_key(&params_path, KEY_SET_VALUE) {
                let _ = set_raw(params.0, "EDID", REG_BINARY, &entry.edid);
            }
        }
        if let Some(raw) = &entry.friendly_name {
            set_friendly_name_raw(display_id, device_id, raw);
        } else if let Some(name) = edid_monitor_name(&entry.edid) {
            sync_friendly_name(display_id, device_id, &name);
        }
        return;
    }
    let params_path = device_parameters_path(display_id, device_id);
    if let Some((_, edid)) = open_key(&params_path, KEY_READ)
        .ok()
        .and_then(|params| query_raw(params.0, "EDID"))
    {
        if let Some(name) = edid_monitor_name(&edid) {
            sync_friendly_name(display_id, device_id, &name);
        }
    }
}

fn active_display_ids() -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    unsafe {
        let devices: HDEVINFO = SetupDiGetClassDevsW(
            &GUID_DEVINTERFACE_MONITOR,
            ptr::null(),
            ptr::null_mut(),
            DIGCF_DEVICEINTERFACE | DIGCF_PRESENT,
        );
        if devices == INVALID_HANDLE_VALUE || devices == 0 {
            return ids;
        }
        let mut index = 0u32;
        loop {
            let mut data: SP_DEVINFO_DATA = std::mem::zeroed();
            data.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
            if SetupDiEnumDeviceInfo(devices, index, &mut data) == 0 {
                break;
            }
            let mut instance = [0u16; 512];
            let mut needed = 0u32;
            let ok = SetupDiGetDeviceInstanceIdW(
                devices,
                &data,
                instance.as_mut_ptr(),
                instance.len() as u32,
                &mut needed,
            );
            if ok != 0 {
                let full = from_wide(&instance);
                let parts: Vec<&str> = full.split('\\').collect();
                if parts.len() >= 3 {
                    ids.push(format!("{}\\{}", parts[1], parts[2]).to_lowercase());
                }
            }
            index += 1;
        }
        SetupDiDestroyDeviceInfoList(devices);
    }
    ids
}

fn device_display_name(dev_key: HKEY) -> String {
    let desc = query_raw(dev_key, "DeviceDesc")
        .or_else(|| query_raw(dev_key, "FriendlyName"))
        .map(|(kind, data)| {
            if kind == REG_SZ || kind == 1 || kind == 2 {
                let units: Vec<u16> = data
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .take_while(|&c| c != 0)
                    .collect();
                String::from_utf16_lossy(&units)
            } else {
                text_from_bytes(&data)
            }
        })
        .unwrap_or_default();

    let source = match desc.find(';') {
        Some(pos) => &desc[pos + 1..],
        None => desc.as_str(),
    };
    let chars: Vec<char> = source.chars().take(29).collect();
    if chars.len() == 29 {
        let mut out: String = chars[..26].iter().collect();
        out.push_str("...");
        out
    } else {
        chars.iter().collect()
    }
}

#[tauri::command]
pub fn real_load_monitors() -> Result<Vec<RawRegistryMonitor>, String> {
    if real_is_elevated() {
        cleanup_basic_display_monitors(0);
    }
    let root = open_key(ENUM_DISPLAY, KEY_READ | KEY_ENUMERATE_SUB_KEYS)
        .map_err(|code| format!("Cannot open HKLM\\{ENUM_DISPLAY} (error {code})."))?;
    let active = active_display_ids();
    let hardware_backups = load_hardware_backups();
    let mut out = Vec::new();

    for display_id in enum_subkeys(root.0) {
        let display_path = format!("{ENUM_DISPLAY}\\{display_id}");
        let display_key = match open_key(&display_path, KEY_READ | KEY_ENUMERATE_SUB_KEYS) {
            Ok(k) => k,
            Err(_) => continue,
        };
        for device_id in enum_subkeys(display_key.0) {
            let dev_path = format!("{display_path}\\{device_id}");
            let dev_key = match open_key(&dev_path, KEY_READ) {
                Ok(k) => k,
                Err(_) => continue,
            };
            let params_path = format!("{dev_path}\\Device Parameters");
            let params_key = match open_key(&params_path, KEY_READ) {
                Ok(k) => k,
                Err(_) => continue,
            };

            let edid = query_raw(params_key.0, "EDID")
                .map(|(_, data)| data)
                .filter(|data| data.len() >= 128);
            let device_name = device_display_name(dev_key.0);

            let mut override_blocks: Option<Vec<Vec<u8>>> = None;
            let mut backup: Option<BackupData> = None;
            let override_path = format!("{params_path}\\EDID_OVERRIDE");
            if let Ok(ov_key) = open_key(&override_path, KEY_READ) {
                if let Some((_, base)) = query_raw(ov_key.0, "0") {
                    if base.len() >= 128 {
                        let mut blocks: Vec<Vec<u8>> = Vec::with_capacity(8);
                        blocks.push(base[..128].to_vec());
                        for n in 1..8 {
                            let mut block = vec![0u8; 128];
                            if let Some((_, data)) = query_raw(ov_key.0, &n.to_string()) {
                                if data.len() >= 128 {
                                    block.copy_from_slice(&data[..128]);
                                }
                            }
                            blocks.push(block);
                        }
                        override_blocks = Some(blocks);
                    }
                }
                if let Some(blocks) = &override_blocks {
                    if let Ok(write_key) = open_key(&override_path, KEY_READ | KEY_SET_VALUE) {
                        let _ = sync_cru_device_id(write_key.0, &blocks[0]);
                    }
                }
                backup = Some(read_backup(ov_key.0));
            }

            let key = format!("{}\\{}", display_id, device_id).to_lowercase();
            let hardware_edid = hardware_backups
                .get(&hardware_backup_key(&display_id, &device_id))
                .map(|entry| entry.edid.clone())
                .filter(|edid| edid.len() >= 128);
            out.push(RawRegistryMonitor {
                display_id: display_id.clone(),
                device_id: device_id.clone(),
                device_name,
                active: active.contains(&key),
                edid,
                hardware_edid,
                override_blocks,
                backup,
            });
        }
    }

    for monitor in &out {
        if let Some(blocks) = &monitor.override_blocks {
            if let Some(base) = blocks.first() {
                if let Some(name) = edid_monitor_name(base) {
                    sync_friendly_name(&monitor.display_id, &monitor.device_id, &name);
                }
            }
        }
    }

    if out.is_empty() {
        out.push(RawRegistryMonitor {
            display_id: "Default_Monitor".into(),
            device_id: "Default_Monitor".into(),
            device_name: "Default Monitor".into(),
            active: false,
            edid: None,
            hardware_edid: None,
            override_blocks: None,
            backup: None,
        });
    }

    Ok(out)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePlanDto {
    pub display_id: String,
    pub device_id: String,
    pub delete: bool,
    pub blocks: Vec<Vec<u8>>,
    pub backup: Option<BackupData>,
    #[serde(default)]
    pub permanent: bool,
}

fn write_backup(key: HKEY, backup: &BackupData) -> Result<(), u32> {
    match &backup.old_name {
        Some(name) => {
            let trimmed: String = name.chars().take(13).collect();
            let data = registry_sz_bytes(&trimmed);
            set_raw(key, "", REG_SZ, &data)?;
        }
        None => {
            let _ = delete_value(key, "");
        }
    }
    if let Some(name) = &backup.name {
        let mut data = vec![u8::from(name.include)];
        let bytes = name.value.as_bytes();
        data.extend_from_slice(&bytes[..bytes.len().min(13)]);
        set_raw(key, "CRU_Name", REG_BINARY, &data)?;
    }
    if let Some(serial) = &backup.serial {
        let mut data = vec![u8::from(serial.include)];
        let bytes = serial.value.as_bytes();
        data.extend_from_slice(&bytes[..bytes.len().min(13)]);
        set_raw(key, "CRU_Serial_Number", REG_BINARY, &data)?;
    }
    if let Some(range) = &backup.range {
        let blank = range.v_min < 0 || range.v_max < 0 || range.h_min < 0 || range.h_max < 0 || range.max_pixel_clock < 0;
        if blank || range.v_min > 510 || range.v_max > 510 || range.h_min > 510 || range.h_max > 510 || range.max_pixel_clock > 2550 {
            set_raw(key, "CRU_Range_Limits", REG_BINARY, &[u8::from(range.include)])?;
        } else {
            let mut data = vec![u8::from(range.include)];
            for value in [range.v_min, range.v_max, range.h_min, range.h_max, range.max_pixel_clock] {
                data.push(((value >> 8) & 0xff) as u8);
                data.push((value & 0xff) as u8);
            }
            set_raw(key, "CRU_Range_Limits", REG_BINARY, &data)?;
        }
    }
    if let Some(ext) = backup.extensions {
        set_raw(key, "CRU_Extensions", REG_BINARY, &[ext as u8])?;
    }
    Ok(())
}

#[tauri::command]
pub fn real_apply_plan(plan: SavePlanDto) -> Result<String, String> {
    let display_id = plan.display_id.trim();
    let device_id = plan.device_id.trim();
    let valid_component = |value: &str| {
        !value.is_empty()
            && !value.contains('\\')
            && !value.contains('/')
            && !value.contains('\0')
            && value != "."
            && value != ".."
    };
    if !valid_component(display_id) || !valid_component(device_id) {
        return Err("Invalid monitor registry path.".into());
    }
    let params_path = device_parameters_path(display_id, device_id);

    if plan.delete {
        let key = match open_key(&params_path, KEY_SET_VALUE) {
            Ok(key) => key,
            Err(code) if code == 2 || code == 3 => return Ok("deleted".into()),
            Err(code) => {
                return Err(format!(
                    "Cannot open Device Parameters for delete (error {code}). Run as administrator."
                ))
            }
        };
        delete_subtree(key.0, "EDID_OVERRIDE")
            .map_err(|code| format!("Cannot delete EDID_OVERRIDE (error {code}). Run as administrator."))?;
        drop(key);
        restore_hardware_after_delete(display_id, device_id);
        return Ok("deleted".into());
    }

    if plan.blocks.is_empty() || plan.blocks.len() > 8 || plan.blocks.iter().any(|b| b.len() != 128) {
        return Err("Invalid EDID block list.".into());
    }

    let override_path = format!("{params_path}\\EDID_OVERRIDE");
    let had_override = open_key(&override_path, KEY_READ)
        .ok()
        .and_then(|ov| query_raw(ov.0, "0"))
        .is_some();
    if !had_override {
        ensure_hardware_backup(display_id, device_id);
    }
    let key = create_key(&override_path, KEY_SET_VALUE | KEY_READ)
        .map_err(|code| format!("Cannot write EDID_OVERRIDE (error {code}). Run as administrator."))?;

    set_raw(key.0, "0", REG_BINARY, &plan.blocks[0])
        .map_err(|code| format!("Cannot write EDID_OVERRIDE value 0 (error {code}). Run as administrator."))?;
    for index in 1..8usize {
        let name = index.to_string();
        match plan.blocks.get(index).filter(|block| block.iter().any(|&b| b != 0)) {
            Some(block) => {
                set_raw(key.0, &name, REG_BINARY, block)
                    .map_err(|code| format!("Cannot write EDID_OVERRIDE value {index} (error {code})."))?;
            }
            None => match delete_value(key.0, &name) {
                Ok(()) => {}
                Err(code) if code == 2 || code == 3 => {}
                Err(code) => return Err(format!("Cannot delete EDID_OVERRIDE value {index} (error {code}).")),
            },
        }
    }
    if let Some(backup) = &plan.backup {
        write_backup(key.0, backup).map_err(|code| format!("Cannot write CRU backup values (error {code})."))?;
    }
    sync_cru_device_id(key.0, &plan.blocks[0])
        .map_err(|code| format!("Cannot update CRU_DeviceId (error {code})."))?;
    if plan.permanent {
        set_raw(key.0, "CRU_ApplyMode", REG_BINARY, &[1])
            .map_err(|code| format!("Cannot write CRU_ApplyMode (error {code})."))?;
    } else {
        match delete_value(key.0, "CRU_ApplyMode") {
            Ok(()) => {}
            Err(code) if code == 2 || code == 3 => {}
            Err(code) => return Err(format!("Cannot clear CRU_ApplyMode (error {code}).")),
        }
    }
    drop(key);

    if let Some(name) = edid_monitor_name(&plan.blocks[0]) {
        sync_friendly_name(display_id, device_id, &name);
    }

    Ok("saved".into())
}

#[tauri::command]
pub fn real_is_elevated() -> bool {
    unsafe {
        let authority = SID_IDENTIFIER_AUTHORITY { Value: [0, 0, 0, 0, 0, 5] };
        let mut sid: PSID = ptr::null_mut();
        if AllocateAndInitializeSid(
            &authority,
            2,
            0x20,
            0x220,
            0,
            0,
            0,
            0,
            0,
            0,
            &mut sid,
        ) == 0
        {
            return false;
        }
        let mut is_admin = 0i32;
        let ok = CheckTokenMembership(ptr::null_mut(), sid, &mut is_admin);
        FreeSid(sid);
        ok != 0 && is_admin != 0
    }
}

#[tauri::command]
pub fn real_elevate() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_w = wide(&exe.to_string_lossy());
    let verb_w = wide("runas");
    let result = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            verb_w.as_ptr(),
            exe_w.as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize > 32 {
        Ok(())
    } else {
        Err("Elevation was cancelled or failed.".into())
    }
}

fn set_driver_state(state: u32) -> u32 {
    let mut count = 0u32;
    unsafe {
        let devices = SetupDiGetClassDevsW(
            &GUID_DEVCLASS_DISPLAY,
            ptr::null(),
            ptr::null_mut(),
            DIGCF_PRESENT,
        );
        if devices == INVALID_HANDLE_VALUE || devices == 0 {
            return 0;
        }
        let mut index = 0u32;
        loop {
            let mut device: SP_DEVINFO_DATA = std::mem::zeroed();
            device.cbSize = std::mem::size_of::<SP_DEVINFO_DATA>() as u32;
            if SetupDiEnumDeviceInfo(devices, index, &mut device) == 0 {
                break;
            }
            let mut params: SP_PROPCHANGE_PARAMS = std::mem::zeroed();
            params.ClassInstallHeader.cbSize = std::mem::size_of::<SP_CLASSINSTALL_HEADER>() as u32;
            params.ClassInstallHeader.InstallFunction = DIF_PROPERTYCHANGE;
            params.StateChange = state;
            params.Scope = DICS_FLAG_GLOBAL;
            params.HwProfile = 0;
            let set_ok = SetupDiSetClassInstallParamsW(
                devices,
                &device,
                &params.ClassInstallHeader as *const SP_CLASSINSTALL_HEADER,
                std::mem::size_of::<SP_PROPCHANGE_PARAMS>() as u32,
            );
            if set_ok != 0
                && SetupDiCallClassInstaller(DIF_PROPERTYCHANGE, devices, &device) != 0
            {
                count += 1;
            }
            index += 1;
        }
        SetupDiDestroyDeviceInfoList(devices);
    }
    count
}

static SAVED_WINDOWS: Mutex<Vec<(isize, WINDOWPLACEMENT)>> = Mutex::new(Vec::new());
const MAX_WINDOWS: usize = 10000;

unsafe extern "system" fn enum_windows_proc(window: HWND, _lparam: LPARAM) -> i32 {
    if IsWindowVisible(window) == 0 {
        return 1;
    }
    let mut saved = SAVED_WINDOWS.lock().unwrap();
    if saved.len() >= MAX_WINDOWS {
        return 0;
    }
    let mut placement: WINDOWPLACEMENT = std::mem::zeroed();
    placement.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
    if GetWindowPlacement(window, &mut placement) == 0 {
        return 1;
    }
    if placement.showCmd == SW_SHOWNORMAL as u32 {
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(window, &mut rect) != 0 {
            placement.rcNormalPosition = rect;
        }
    } else if placement.showCmd == SW_SHOWMAXIMIZED as u32 {
        ShowWindow(window, SW_SHOWNORMAL);
    }
    placement.flags |= WPF_ASYNCWINDOWPLACEMENT;
    saved.push((window as isize, placement));
    1
}

fn save_windows() {
    if let Ok(mut saved) = SAVED_WINDOWS.lock() {
        saved.clear();
    }
    unsafe {
        EnumWindows(Some(enum_windows_proc), 0);
    }
}

fn restore_windows() {
    let saved: Vec<(isize, WINDOWPLACEMENT)> = match SAVED_WINDOWS.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };
    for (raw, placement) in saved {
        let window = raw as HWND;
        if placement.showCmd == SW_SHOWNORMAL as u32 {
            let rect = placement.rcNormalPosition;
            unsafe {
                SetWindowPos(
                    window,
                    HWND_TOP,
                    rect.left,
                    rect.top,
                    rect.right - rect.left,
                    rect.bottom - rect.top,
                    SWP_ASYNCWINDOWPOS,
                );
            }
        } else {
            unsafe {
                SetWindowPlacement(window, &placement);
            }
        }
    }
}

fn kill_process(name: &str) -> u32 {
    let mut result = 0u32;
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot as isize == INVALID_HANDLE_VALUE || snapshot.is_null() {
            return 0;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let exe = String::from_utf16_lossy(&entry.szExeFile[..end]);
                if exe.eq_ignore_ascii_case(name) {
                    let process = OpenProcess(PROCESS_TERMINATE, 0, entry.th32ProcessID);
                    if !process.is_null() {
                        TerminateProcess(process, 0);
                        CloseHandle(process);
                        result += 1;
                    }
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
    }
    result
}

unsafe fn refresh_notify_window(window: HWND) {
    let mut rect: RECT = std::mem::zeroed();
    GetClientRect(window, &mut rect);
    let mut y = 0i32;
    while y < rect.bottom {
        let mut x = 0i32;
        while x < rect.right {
            let lparam = (((y << 16) | (x & 65535)) as isize) as LPARAM;
            PostMessageW(window, WM_MOUSEMOVE, 0, lparam);
            x += 4;
        }
        y += 4;
    }
}

fn refresh_notify_icons() -> bool {
    unsafe {
        let tray = wide("Shell_TrayWnd");
        let mut parent = FindWindowW(tray.as_ptr(), ptr::null());
        if parent.is_null() {
            return false;
        }
        let notify = wide("TrayNotifyWnd");
        parent = FindWindowExW(parent, ptr::null_mut(), notify.as_ptr(), ptr::null());
        if parent.is_null() {
            return false;
        }
        let pager = wide("SysPager");
        parent = FindWindowExW(parent, ptr::null_mut(), pager.as_ptr(), ptr::null());
        if parent.is_null() {
            return false;
        }
        let toolbar = wide("ToolbarWindow32");
        let area = wide("Notification Area");
        let window = FindWindowExW(parent, ptr::null_mut(), toolbar.as_ptr(), area.as_ptr());
        if !window.is_null() {
            refresh_notify_window(window);
        }
        let promoted = wide("User Promoted Notification Area");
        let window = FindWindowExW(parent, ptr::null_mut(), toolbar.as_ptr(), promoted.as_ptr());
        if !window.is_null() {
            refresh_notify_window(window);
        }
        let overflow = wide("NotifyIconOverflowWindow");
        let parent = FindWindowW(overflow.as_ptr(), ptr::null());
        if !parent.is_null() {
            let overflow_area = wide("Overflow Notification Area");
            let window = FindWindowExW(parent, ptr::null_mut(), toolbar.as_ptr(), overflow_area.as_ptr());
            if !window.is_null() {
                refresh_notify_window(window);
            }
        }
        true
    }
}

fn set_process_token_privilege(name: PCWSTR, attributes: u32) -> bool {
    unsafe {
        let mut privileges: TOKEN_PRIVILEGES = std::mem::zeroed();
        privileges.PrivilegeCount = 1;
        privileges.Privileges[0].Attributes = attributes;
        if LookupPrivilegeValueW(ptr::null(), name, &mut privileges.Privileges[0].Luid) == 0 {
            return false;
        }
        let mut process_token: HANDLE = ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES, &mut process_token) == 0 {
            return false;
        }
        let ok = AdjustTokenPrivileges(
            process_token,
            0,
            &privileges,
            0,
            ptr::null_mut(),
            ptr::null_mut(),
        );
        CloseHandle(process_token);
        ok != 0
    }
}

fn get_user_token() -> HANDLE {
    unsafe {
        if !set_process_token_privilege(SE_INCREASE_QUOTA_NAME, SE_PRIVILEGE_ENABLED) {
            return ptr::null_mut();
        }
        let shell_window = GetShellWindow();
        if shell_window.is_null() {
            return ptr::null_mut();
        }
        let mut process_id = 0u32;
        GetWindowThreadProcessId(shell_window, &mut process_id);
        if process_id == 0 {
            return ptr::null_mut();
        }
        let process = OpenProcess(PROCESS_QUERY_INFORMATION, 0, process_id);
        if process.is_null() {
            return ptr::null_mut();
        }
        let mut process_token: HANDLE = ptr::null_mut();
        if OpenProcessToken(process, TOKEN_DUPLICATE, &mut process_token) == 0 {
            CloseHandle(process);
            return ptr::null_mut();
        }
        let access: TOKEN_ACCESS_MASK = TOKEN_QUERY
            | TOKEN_DUPLICATE
            | TOKEN_ASSIGN_PRIMARY
            | TOKEN_ADJUST_DEFAULT
            | TOKEN_ADJUST_SESSIONID;
        let mut user_token: HANDLE = ptr::null_mut();
        if DuplicateTokenEx(
            process_token,
            access,
            ptr::null(),
            SecurityImpersonation,
            TokenPrimary,
            &mut user_token,
        ) == 0
        {
            user_token = ptr::null_mut();
        }
        CloseHandle(process);
        CloseHandle(process_token);
        user_token
    }
}

fn run_as_user(command: &str) -> bool {
    unsafe {
        let token = get_user_token();
        if token.is_null() {
            return false;
        }
        let mut startup: STARTUPINFOW = std::mem::zeroed();
        GetStartupInfoW(&mut startup);
        let mut cmd: Vec<u16> = command.encode_utf16().chain(std::iter::once(0)).collect();
        let mut info: PROCESS_INFORMATION = std::mem::zeroed();
        let ok = CreateProcessWithTokenW(
            token,
            0,
            ptr::null(),
            cmd.as_mut_ptr(),
            0,
            ptr::null(),
            ptr::null(),
            &startup,
            &mut info,
        );
        CloseHandle(token);
        if ok == 0 {
            return false;
        }
        CloseHandle(info.hProcess);
        CloseHandle(info.hThread);
        true
    }
}

fn stop_ccc() {
    kill_process("MOM.exe");
    kill_process("CCC.exe");
}

fn stop_radeon_settings() {
    kill_process("RadeonSettings.exe");
    kill_process("cnext.exe");
}

fn start_radeon_settings() -> bool {
    let Some(program_files) = std::env::var_os("ProgramFiles") else {
        return false;
    };
    let dir = Path::new(&program_files).join("AMD").join("CNext").join("CNext");
    let previous = std::env::current_dir().ok();
    if std::env::set_current_dir(&dir).is_err() {
        return false;
    }
    let ok = run_as_user("cncmd.exe restart");
    if let Some(previous) = previous {
        let _ = std::env::set_current_dir(previous);
    }
    ok
}

fn fix_taskbar() {
    kill_process("ShellExperienceHost.exe");
    kill_process("SearchUI.exe");
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RestartProgress {
    step: u8,
}

fn emit_restart_progress(app: &tauri::AppHandle, step: u8) {
    let _ = app.emit("real-restart-progress", RestartProgress { step });
}

fn restart_driver_sequence(app: &tauri::AppHandle) -> Result<(), String> {
    emit_restart_progress(app, 0);
    save_windows();
    if set_driver_state(DICS_DISABLE) == 0 {
        restore_windows();
        return Err(
            "Failed to stop the display driver. Make sure the application is running as administrator."
                .into(),
        );
    }
    emit_restart_progress(app, 1);
    stop_ccc();
    stop_radeon_settings();
    unsafe {
        Sleep(100);
    }
    refresh_notify_icons();
    unsafe {
        Sleep(2500);
    }
    if set_driver_state(DICS_ENABLE) == 0 {
        restore_windows();
        return Err("Failed to restart the display driver (DICS_ENABLE did not succeed).".into());
    }
    emit_restart_progress(app, 2);
    fix_taskbar();
    emit_restart_progress(app, 3);
    unsafe {
        Sleep(3000);
    }
    cleanup_basic_display_monitors(6000);
    restore_windows();
    let _ = start_radeon_settings();
    unsafe {
        Sleep(100);
    }
    emit_restart_progress(app, 4);
    Ok(())
}

#[tauri::command]
pub async fn real_restart_driver(app: tauri::AppHandle) -> Result<String, String> {
    if !real_is_elevated() {
        return Err("Administrator privileges are required to restart the display driver.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        restart_driver_sequence(&app)?;
        Ok("The display driver was restarted.".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn dialog_filter(kind: &str) -> (String, &'static str) {
    match kind {
        "bin" => (
            "BIN File (*.bin)\0*.bin\0All Files (*.*)\0*.*\0\0".into(),
            "bin",
        ),
        "dat" => (
            "DAT File (*.dat)\0*.dat\0All Files (*.*)\0*.*\0\0".into(),
            "dat",
        ),
        "inf" => (
            "INF File (*.inf)\0*.inf\0All Files (*.*)\0*.*\0\0".into(),
            "inf",
        ),
        "txt" => (
            "TXT File (*.txt)\0*.txt\0All Files (*.*)\0*.*\0\0".into(),
            "txt",
        ),
        _ => (
            "EDID Files (*.bin;*.dat;*.inf;*.txt)\0*.bin;*.dat;*.inf;*.txt\0All Files (*.*)\0*.*\0\0".into(),
            "",
        ),
    }
}

fn wide_from_units(units: &[u16]) -> Vec<u16> {
    units.iter().copied().chain(std::iter::once(0)).collect()
}

fn run_file_dialog(save: bool, kind: &str, default_name: &str) -> Result<Option<String>, String> {
    let (filter, default_ext) = dialog_filter(kind);
    let filter_w = wide_from_units(&filter.encode_utf16().collect::<Vec<u16>>());
    let ext_w = wide(default_ext);
    let title_w = wide(if save { "Export EDID" } else { "Import EDID" });

    let mut file_buf: Vec<u16> = vec![0u16; 4096];
    if !default_name.is_empty() {
        for (i, u) in default_name.encode_utf16().take(4000).enumerate() {
            file_buf[i] = u;
        }
    }

    let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    ofn.hwndOwner = unsafe { GetForegroundWindow() };
    ofn.lpstrFilter = filter_w.as_ptr();
    ofn.nFilterIndex = 1;
    ofn.lpstrFile = file_buf.as_mut_ptr();
    ofn.nMaxFile = file_buf.len() as u32;
    ofn.lpstrTitle = title_w.as_ptr();
    ofn.lpstrDefExt = if default_ext.is_empty() { ptr::null() } else { ext_w.as_ptr() };
    ofn.lpstrInitialDir = ptr::null();
    ofn.Flags = OFN_EXPLORER
        | OFN_HIDEREADONLY
        | OFN_NOCHANGEDIR
        | OFN_PATHMUSTEXIST
        | if save { OFN_OVERWRITEPROMPT } else { OFN_FILEMUSTEXIST };

    let ok = unsafe {
        if save {
            GetSaveFileNameW(&mut ofn)
        } else {
            GetOpenFileNameW(&mut ofn)
        }
    };
    if ok == 0 {
        return Ok(None);
    }
    Ok(Some(from_wide(&file_buf)))
}

#[tauri::command]
pub fn real_open_file_dialog() -> Result<Option<String>, String> {
    run_file_dialog(false, "any", "")
}

#[tauri::command]
pub fn real_save_file_dialog(kind: String, default_name: String) -> Result<Option<String>, String> {
    let kind = kind.to_lowercase();
    let name = if default_name.is_empty() {
        format!("monitor.{kind}")
    } else {
        default_name
    };
    run_file_dialog(true, &kind, &name)
}

#[tauri::command]
pub fn real_read_file(path: String) -> Result<Vec<u8>, String> {
    let p = Path::new(&path);
    let metadata = std::fs::metadata(p).map_err(|e| format!("Cannot read file: {e}"))?;
    if metadata.len() > 16 * 1024 * 1024 {
        return Err("The file is too large.".into());
    }
    std::fs::read(p).map_err(|e| format!("Cannot read file: {e}"))
}

#[tauri::command]
pub fn real_write_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    std::fs::write(Path::new(&path), bytes).map_err(|e| format!("Cannot write file: {e}"))
}

#[tauri::command]
pub fn real_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(test)]
mod tests {
    use super::edid_device_id;

    #[test]
    fn decodes_edid_device_id() {
        let mut block = vec![0u8; 128];
        block[8] = 0x4c;
        block[9] = 0x2d;
        block[10] = 0x67;
        block[11] = 0x67;
        assert_eq!(edid_device_id(&block).as_deref(), Some("SAM6767"));
    }

    #[test]
    fn rejects_invalid_edid_device_id() {
        assert_eq!(edid_device_id(&[0u8; 128]), None);
        assert_eq!(edid_device_id(&[0u8; 4]), None);
    }
}
