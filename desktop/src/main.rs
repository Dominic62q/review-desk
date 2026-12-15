// Review Desk for macOS: a native window around the app page.
// The page and its guarded way through to the services come from `node src/cli.ts app` (src/gateway.ts),
// which this starts if it isn't running. Reviews keep running in the background service after the window closes.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::OpenOptions;
use std::net::{SocketAddr, TcpStream};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;
use tauri::{LogicalPosition, TitleBarStyle, Url, WebviewUrl, WebviewWindowBuilder};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
const ADDR: &str = "127.0.0.1:5174";
const PAGE: &str = "http://127.0.0.1:5174/";
const UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 ReviewDeskApp/0.1";

fn up() -> bool {
    let addr: SocketAddr = ADDR.parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

// Starts the gateway through a login shell, so node, gh and opencode are on PATH as in Terminal.
fn start_gateway() {
    if up() {
        return;
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let _ = std::fs::create_dir_all(format!("{home}/.review-desk"));
    let log = OpenOptions::new().create(true).append(true).open(format!("{home}/.review-desk/app.log"));
    let (out, err) = match log {
        Ok(f) => (Stdio::from(f.try_clone().unwrap()), Stdio::from(f)),
        Err(_) => (Stdio::null(), Stdio::null()),
    };
    let _ = Command::new("/bin/zsh")
        .args(["-lc", "exec node src/cli.ts app"])
        .current_dir(ROOT)
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(err)
        .spawn();
}

// Only the app's own page loads in the window; any other link opens in the default browser.
fn is_app(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "about" => true,
        "http" => url.host_str() == Some("127.0.0.1") && url.port() == Some(5174),
        _ => false,
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Review Desk")
                .inner_size(1480.0, 920.0)
                .min_inner_size(980.0, 620.0)
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(LogicalPosition::new(18.0, 23.0))
                .user_agent(UA)
                .on_navigation(|url| {
                    if is_app(url) {
                        return true;
                    }
                    if matches!(url.scheme(), "http" | "https" | "mailto") {
                        let _ = Command::new("/usr/bin/open").arg(url.as_str()).spawn();
                    }
                    false
                })
                .build()?;
            thread::spawn(move || {
                start_gateway();
                for _ in 0..150 {
                    if up() {
                        let _ = win.navigate(Url::parse(PAGE).unwrap());
                        return;
                    }
                    thread::sleep(Duration::from_millis(200));
                }
                let _ = win.eval("document.documentElement.dataset.state = 'failed'");
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Review Desk failed to start");
}