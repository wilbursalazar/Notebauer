fn main() {
    let platform = std::env::var("CARGO_CFG_TARGET_OS");
    if platform.as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/print_macos.m");
        println!("cargo:rerun-if-changed=src/images_macos.m");
        println!("cargo:rerun-if-changed=src/gray_pdf_macos.m");
        println!("cargo:rerun-if-changed=src/trash_macos.m");
        println!("cargo:rerun-if-changed=src/window_drag_macos.m");
        cc::Build::new()
            .file("src/print_macos.m")
            .file("src/images_macos.m")
            .file("src/gray_pdf_macos.m")
            .file("src/trash_macos.m")
            .file("src/window_drag_macos.m")
            .flag("-fobjc-arc")
            .compile("notebauer_print_macos");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=PDFKit");
        println!("cargo:rustc-link-lib=framework=ImageIO");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        println!("cargo:rustc-link-lib=framework=Quartz");
    }
    if platform.as_deref() == Ok("linux") {
        println!("cargo:rerun-if-changed=src/print_linux.c");
        let mut bridge = cc::Build::new();
        for dependency in ["gtk+-3.0", "poppler-glib"] {
            let library = pkg_config::Config::new()
                .cargo_metadata(false)
                .probe(dependency)
                .unwrap_or_else(|error| {
                    panic!("Missing Linux print dependency {dependency}: {error}")
                });
            bridge.includes(library.include_paths);
        }
        bridge
            .file("src/print_linux.c")
            .compile("notebauer_print_linux");
        pkg_config::probe_library("gtk+-3.0").expect("GTK print support");
        pkg_config::probe_library("poppler-glib").expect("Poppler PDF print support");
    }
    tauri_build::build();
}
