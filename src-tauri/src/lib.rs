#[cfg(windows)]
pub mod real;

#[cfg(windows)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            real::real_is_elevated,
            real::real_elevate,
            real::real_load_monitors,
            real::real_driver_info,
            real::real_apply_plan,
            real::real_restart_driver,
            real::real_open_file_dialog,
            real::real_save_file_dialog,
            real::real_read_file,
            real::real_write_file,
            real::real_version,
        ])
        .run(tauri::generate_context!())
        .expect("failed to launch CustomResolutionUtility");
}

#[cfg(not(windows))]
pub fn run() {
    eprintln!("CustomResolutionUtility is only available on Windows");
}
