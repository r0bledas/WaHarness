import AppKit
import SwiftUI

final class WaHarnessAppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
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
