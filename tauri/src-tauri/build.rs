fn main() {
    println!("cargo:rerun-if-changed=capabilities/desktop-window.json");
    println!("cargo:rerun-if-changed=capabilities/mobile-window.json");
    let platform = std::env::var("CARGO_CFG_TARGET_OS");
    if platform.as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/print_macos.m");
        println!("cargo:rerun-if-changed=src/images_macos.m");
        println!("cargo:rerun-if-changed=src/gray_pdf_macos.m");
        println!("cargo:rerun-if-changed=src/trash_macos.m");
        println!("cargo:rerun-if-changed=src/titlebar_macos.m");
        println!("cargo:rerun-if-changed=src/manuscript_scroll_macos.m");
        println!("cargo:rerun-if-changed=src/capture_macos.m");
        cc::Build::new()
            .file("src/print_macos.m")
            .file("src/images_macos.m")
            .file("src/gray_pdf_macos.m")
            .file("src/trash_macos.m")
            .file("src/titlebar_macos.m")
            .file("src/manuscript_scroll_macos.m")
            .file("src/capture_macos.m")
            .flag("-fobjc-arc")
            .compile("notebauer_print_macos");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=PDFKit");
        println!("cargo:rustc-link-lib=framework=ImageIO");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        println!("cargo:rustc-link-lib=framework=Quartz");
        println!("cargo:rustc-link-lib=framework=Carbon");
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
    if platform.as_deref() == Ok("ios") {
        println!("cargo:rerun-if-changed=src/vault_access_ios.m");
        println!("cargo:rerun-if-changed=src/pdf_output_ios.m");
        cc::Build::new()
            .file("src/vault_access_ios.m")
            .file("src/pdf_output_ios.m")
            .flag("-fobjc-arc")
            .compile("notebauer_vault_access_ios");
        println!("cargo:rustc-link-lib=framework=UIKit");
        println!("cargo:rustc-link-lib=framework=PDFKit");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        println!("cargo:rustc-link-lib=framework=UniformTypeIdentifiers");
    }
    tauri_build::build();
}
