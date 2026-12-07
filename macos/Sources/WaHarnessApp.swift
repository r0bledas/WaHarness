import AppKit
import SwiftUI

@main
struct WaHarnessApp: App {
    @StateObject private var bridge = SidecarBridge()

    var body: some Scene {
        WindowGroup("WaHarness") {
            ContentView(bridge: bridge)
                .frame(minWidth: 460, minHeight: 360)
                .preferredColorScheme(.dark)
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
                    bridge.stopSidecar()
                }
        }
        .defaultSize(width: 1020, height: 700)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Session Tab") {
                    bridge.openNewTab()
                }
                .keyboardShortcut("t", modifiers: .command)

                Button("Close Session Tab") {
                    bridge.closeTab(bridge.activeTabID)
                }
                .keyboardShortcut("w", modifiers: .command)
            }
            CommandMenu("WaHarness") {
                Button("Toggle Sidebar") {
                    bridge.showSidebar.toggle()
                }
                .keyboardShortcut("b", modifiers: .command)

                Button("Cycle Mode (Build / Plan / SSH)") {
                    bridge.mode = bridge.mode.next
                }
                .keyboardShortcut("m", modifiers: [.command, .shift])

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
