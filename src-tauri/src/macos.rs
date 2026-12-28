// 2DCAD - macOS details. The person using 2DCAD on a Mac works with a Windows mouse and
// keyboard and doesn't know macOS, so while 2DCAD is the active app the menu bar and the Dock
// hide themselves (they come back at the screen edge), and the menu bar holds only the app menu
// macOS needs (Hide, Quit). Ctrl-key editing in text boxes works as on Windows (see web/native.js).
// Copyright (C) 2026 the 2DCAD authors. Licensed under the GNU GPL v3 or later; see LICENSE.

use objc2::sel;
use objc2::{MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSApplication, NSApplicationPresentationOptions, NSTextField};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

/// Auto-hide the menu bar and the Dock while 2DCAD is the active app (main thread only).
pub fn apply_presentation() {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let app = NSApplication::sharedApplication(mtm);
    let opts = NSApplicationPresentationOptions::AutoHideDock | NSApplicationPresentationOptions::AutoHideMenuBar;
    if app.presentationOptions() != opts {
        app.setPresentationOptions(opts);
    }
}

/// Sends copy:/cut:/paste:/selectAll:/undo:/redo: to the focused text box, as the Edit menu
/// would; 2DCAD has no Edit menu, so this is how Ctrl+C / Cmd+C reach a text box (main thread).
pub fn edit_action(op: &str) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let action = match op {
        "copy" => sel!(copy:),
        "cut" => sel!(cut:),
        "paste" => sel!(paste:),
        "selectAll" => sel!(selectAll:),
        "undo" => sel!(undo:),
        "redo" => sel!(redo:),
        _ => return,
    };
    let app = NSApplication::sharedApplication(mtm);
    unsafe {
        app.sendAction_to_from(action, None, None);
    }
}

/// window.prompt(): a small box with a text field. None on Cancel (main thread).
pub fn prompt(message: &str, value: &str) -> Option<String> {
    let mtm = MainThreadMarker::new()?;
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str("2DCAD"));
    alert.setInformativeText(&NSString::from_str(message));
    alert.addButtonWithTitle(&NSString::from_str("OK"));
    alert.addButtonWithTitle(&NSString::from_str("Cancel"));
    let field = NSTextField::initWithFrame(
        NSTextField::alloc(mtm),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(320.0, 24.0)),
    );
    field.setStringValue(&NSString::from_str(value));
    alert.setAccessoryView(Some(&field));
    alert.layout();
    alert.window().setInitialFirstResponder(Some(&field));
    let r = alert.runModal();
    (r == NSAlertFirstButtonReturn).then(|| field.stringValue().to_string())
}
