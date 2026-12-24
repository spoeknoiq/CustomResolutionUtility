fn main() {
    println!("elevated: {}", custom_resolution_utility_lib::real::real_is_elevated());
    match custom_resolution_utility_lib::real::real_load_monitors() {
        Ok(list) => {
            println!("monitors: {}", list.len());
            for m in &list {
                println!(
                    "  {}\\{} | name={:?} | active={} | edid={} | override={} | backup={}",
                    m.display_id,
                    m.device_id,
                    m.device_name,
                    m.active,
                    m.edid.as_ref().map(|e| e.len()).unwrap_or(0),
                    m.override_blocks
                        .as_ref()
                        .map(|b| b.iter().filter(|x| x.iter().any(|&v| v != 0)).count())
                        .unwrap_or(0),
                    m.backup.is_some(),
                );
            }
            match serde_json::to_string(&list) {
                Ok(json) => {
                    std::fs::write("probe-output.json", &json).ok();
                    println!("wrote probe-output.json ({} bytes)", json.len());
                }
                Err(e) => println!("json error: {e}"),
            }
        }
        Err(e) => println!("ERROR: {e}"),
    }
}
