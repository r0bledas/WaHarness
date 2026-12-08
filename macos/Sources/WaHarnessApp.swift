import AppKit
import SwiftUI

final class WaHarnessAppDelegate: NSObject, NSApplicationDelegate {
    private var observers: [NSObjectProtocol] = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        NSApp.appearance = NSAppearance(named: .darkAqua)
        NSApp.activate(ignoringOtherApps: true)
        installTransparentFieldEditorHook()
    }

    /// Prevents macOS AppKit's shared NSTextView field editor from painting a black (#000000)
    /// background behind typed characters inside .textFieldStyle(.plain) raised (#141414) cards.
    private func installTransparentFieldEditorHook() {
        let names: [Notification.Name] = [
            NSControl.textDidBeginEditingNotification,
            NSControl.textDidChangeNotification,
            NSTextView.didChangeSelectionNotification
        ]
        for name in names {
            let tok = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { note in
                let tv: NSTextView? = (note.object as? NSTextView)
                    ?? ((note.object as? NSTextField)?.currentEditor() as? NSTextView)
                guard let editor = tv else { return }
                if let tf = editor.delegate as? NSTextField {
                    if tf.isBezeled || tf.isBordered { return }
                    tf.drawsBackground = false
                    tf.backgroundColor = .clear
                    tf.cell?.drawsBackground = false
                }
                editor.drawsBackground = false
                editor.backgroundColor = .clear
                editor.typingAttributes.removeValue(forKey: .backgroundColor)
                if let storage = editor.textStorage, storage.length > 0 {
                    storage.removeAttribute(.backgroundColor, range: NSRange(location: 0, length: storage.length))
                }
            }
            observers.append(tok)
        }
    }
}

@main
struct WaHarnessApp: App {
    @NSApplicationDelegateAdaptor(WaHarnessAppDelegate.self) private var appDelegate
    @StateObject private var bridge = SidecarBridge()
    @Environment(\.openWindow) private var openWindow

    var body: some Scene {
        WindowGroup("WaHarness", id: "main") {
            ContentView(bridge: bridge)
                .frame(minWidth: 460, minHeight: 360)
                .preferredColorScheme(.dark)
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
                    bridge.abortAllOnWindowClose()
                    bridge.stopSidecar()
                }
        }
        .defaultSize(width: 1020, height: 700)
        .commands {
            // Enable Edit -> Copy / Paste / Select All inside native macOS TextFields!
            CommandGroup(replacing: .newItem) {
                Button("New Tab") {
                    if NSApp.windows.contains(where: { $0.isVisible }) {
                        bridge.openNewTab()
                    } else {
                        bridge.resetToFreshMainState()
                        openWindow(id: "main")
                    }
                }
                .keyboardShortcut("n", modifiers: .command)

                Button("New Session Tab") {
                    if NSApp.windows.contains(where: { $0.isVisible }) {
                        bridge.openNewTab()
                    } else {
                        bridge.resetToFreshMainState()
                        openWindow(id: "main")
                    }
                }
                .keyboardShortcut("t", modifiers: .command)

                Button("Close Tab or Window") {
                    bridge.closeCurrentTabOrWindow()
                }
                .keyboardShortcut("w", modifiers: .command)
            }
            CommandGroup(replacing: .appSettings) {
                Button("Settings...") {
                    bridge.showSettingsSheet = true
                }
                .keyboardShortcut(",", modifiers: .command)
            }
            CommandMenu("WaHarness") {
                Button("Toggle Sidebar") {
                    bridge.showSidebar.toggle()
                }
                .keyboardShortcut("b", modifiers: .command)

                Button("Cycle Mode (⇧Tab)") {
                    bridge.cycleMode()
                }
                .keyboardShortcut("m", modifiers: [.command, .shift])

                Button("Browser Home") {
                    bridge.webGoHome()
                }
                .keyboardShortcut("h", modifiers: [.command, .shift])

                Button("Clear Chat View") {
                    bridge.activeTab.messages.removeAll()
                }
                .keyboardShortcut("k", modifiers: .command)

                Divider()

                Button("Reset Workspace Session (/new)") {
                    bridge.resetWorkspaceSession()
                }
            }
        }
    }
}
