fn main() {
    // The application must request elevation, but test binaries run from ordinary
    // developer shells. Set CRU_NO_ADMIN_MANIFEST=1 when running `cargo test`;
    // never set it for release or packaging builds.
    let windows = if std::env::var_os("CRU_NO_ADMIN_MANIFEST").is_some() {
        tauri_build::WindowsAttributes::new()
    } else {
        tauri_build::WindowsAttributes::new().app_manifest(include_str!("real.manifest.xml"))
    };
    let attrs = tauri_build::Attributes::new().windows_attributes(windows);
    tauri_build::try_build(attrs).expect("failed to run tauri-build");
}
