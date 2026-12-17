// Nasconde la finestra del terminale su Windows in versione release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    rilevazioni_lib::run()
}
