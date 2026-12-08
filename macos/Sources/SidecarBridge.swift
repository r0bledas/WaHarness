import AppKit
import Foundation
import SwiftUI

@MainActor
final class SidecarBridge: ObservableObject {
    @Published var connected: Bool = false
    @Published var targetJid: String = "self-chat"
    @Published var sidecarVersion: String = ""
    @Published var qrString: String? = nil
    @Published var statusNote: String? = nil

    @Published var tabs: [SessionTab] = [SessionTab()]
    @Published var activeTabID: UUID
    @Published var mode: AppMode = .build
    @Published var activeModel: String = "gemini-4-hydrogen-low" {
        didSet { UserDefaults.standard.set(activeModel, forKey: "wah_active_model") }
    }
    @Published var sshHost: String = "t450" {
        didSet { UserDefaults.standard.set(sshHost, forKey: "wah_ssh_host") }
    }
    @Published var sshCwd: String = ""
    @Published var webRichMode: Bool = true {
        didSet { UserDefaults.standard.set(webRichMode, forKey: "wah_web_rich_mode") }
    }
    @Published var urlBarText: String = ""
    @Published var workspacePath: String = FileManager.default.homeDirectoryForCurrentUser.path {
        didSet { UserDefaults.standard.set(workspacePath, forKey: "wah_workspace_path") }
    }
    @Published var pendingAttachments: [String] = []
    @Published var showSidebar: Bool = true
    @Published var showSettingsSheet: Bool = false
    @Published var inFlight: Bool = false
    @Published var progressFraction: Double? = nil
    @Published var progressLabel: String = ""
    @Published var ackStageText: String = ""
    @Published var webOverlayToast: String? = nil

    private var process: Process?
    private var stdinPipe: Pipe?
    private var stdoutPipe: Pipe?
    private var stderrPipe: Pipe?
    private var inFlightTabID: UUID?
    private var lineBuffer = Data()
    private var isStopping = false
    private var keyMonitor: Any?

    init() {
        let initial = SessionTab()
        self.tabs = [initial]
        self.activeTabID = initial.id
        loadSavedPreferences()
        installShiftTabMonitor()
        startSidecar()
    }

    var activeTab: SessionTab {
        tabs.first(where: { $0.id == activeTabID }) ?? tabs[0]
    }

    private func loadSavedPreferences() {
        let defaults = UserDefaults.standard
        if let m = defaults.string(forKey: "wah_active_model"), !m.isEmpty {
            self.activeModel = m
        } else {
            let cfgPath = FileManager.default.homeDirectoryForCurrentUser
                .appendingPathComponent(".waharness/config.json")
            if let data = try? Data(contentsOf: cfgPath),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let savedModel = obj["model"] as? String, !savedModel.isEmpty {
                self.activeModel = savedModel
            }
        }
        if let h = defaults.string(forKey: "wah_ssh_host"), !h.isEmpty {
            self.sshHost = h
        }
        if defaults.object(forKey: "wah_web_rich_mode") != nil {
            self.webRichMode = defaults.bool(forKey: "wah_web_rich_mode")
        }
        if let wp = defaults.string(forKey: "wah_workspace_path"),
           !wp.isEmpty,
           FileManager.default.fileExists(atPath: wp) {
            self.workspacePath = wp
        }
    }

    private func installShiftTabMonitor() {
        if keyMonitor != nil { return }
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            // keyCode 48 = Tab; Shift+Tab (or Backtab char 25) cycles Build -> Plan -> SSH -> Web
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            let isShiftOnly = flags.contains(.shift) && !flags.contains(.command) && !flags.contains(.control) && !flags.contains(.option)
            if event.keyCode == 48 && isShiftOnly {
                Task { @MainActor [weak self] in
                    self?.cycleMode()
                }
                return nil
            }
            return event
        }
    }

    func cycleMode() {
        mode = mode.next
        syncUrlBarWithActiveTab()
    }

    func syncUrlBarWithActiveTab() {
        if let page = activeTab.currentWebPage {
            if page.url.hasPrefix("search://") {
                let decoded = page.url.replacingOccurrences(of: "search://", with: "").removingPercentEncoding ?? ""
                urlBarText = decoded
            } else {
                urlBarText = page.url
            }
        } else if mode != .web {
            // Leave current urlBarText untouched
        }
    }

    private func resolveNodeExecutable() -> String? {
        for path in ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
            where FileManager.default.isExecutableFile(atPath: path) {
            return path
        }
        return nil
    }

    private func resolveSidecarScript() -> String? {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let candidates = [
            "/opt/homebrew/opt/waharness/libexec/cli/sidecar.js",
            "/usr/local/opt/waharness/libexec/cli/sidecar.js",
            Bundle.main.bundlePath + "/Contents/Resources/sidecar.js",
            home + "/WaHarness/cli/sidecar.js"
        ]
        for path in candidates where FileManager.default.fileExists(atPath: path) {
            return path
        }
        return nil
    }

    func startSidecar() {
        stopSidecar()
        isStopping = false

        guard let nodePath = resolveNodeExecutable() else {
            statusNote = "Node.js not found (/opt/homebrew/bin/node)."
            return
        }
        guard let scriptPath = resolveSidecarScript() else {
            statusNote = "sidecar.js not found in /opt/homebrew/opt/waharness/libexec/cli/"
            return
        }

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = [scriptPath]

        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:" + (env["PATH"] ?? "")
        proc.environment = env

        let inPipe = Pipe()
        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardInput = inPipe
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        self.process = proc
        self.stdinPipe = inPipe
        self.stdoutPipe = outPipe
        self.stderrPipe = errPipe

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let chunk = handle.availableData
            if chunk.isEmpty { return }
            Task { @MainActor [weak self] in
                self?.consumeStdout(chunk)
            }
        }

        proc.terminationHandler = { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.connected = false
                if !self.isStopping {
                    self.statusNote = "Sidecar stopped. Reconnecting in 2s..."
                    try? await Task.sleep(nanoseconds: 2_000_000_000)
                    if !self.isStopping {
                        self.startSidecar()
                    }
                }
            }
        }

        do {
            try proc.run()
            statusNote = "Connecting..."
        } catch {
            statusNote = "Failed to launch sidecar: \(error.localizedDescription)"
        }
    }

    func stopSidecar() {
        isStopping = true
        stdoutPipe?.fileHandleForReading.readabilityHandler = nil
        if let proc = process, proc.isRunning {
            proc.terminate()
        }
        process = nil
        stdinPipe = nil
        stdoutPipe = nil
        stderrPipe = nil
    }

    private func consumeStdout(_ data: Data) {
        lineBuffer.append(data)
        while let newlineIdx = lineBuffer.firstIndex(of: 0x0A) {
            let lineData = lineBuffer.subdata(in: 0..<newlineIdx)
            lineBuffer.removeSubrange(0...newlineIdx)
            guard !lineData.isEmpty else { continue }
            if let ev = try? JSONDecoder().decode(SidecarEvent.self, from: lineData) {
                handleEvent(ev)
            }
        }
    }

    private func handleEvent(_ ev: SidecarEvent) {
        switch ev.type {
        case "status":
            self.connected = ev.connected ?? false
            if let jid = ev.jid, !jid.isEmpty { self.targetJid = jid }
            if let v = ev.version, !v.isEmpty { self.sidecarVersion = v }
            if self.connected {
                self.qrString = nil
                self.statusNote = nil
            } else if ev.loggedOut == true {
                self.statusNote = "WhatsApp logged out. Open Settings to reset keys."
            } else if let note = ev.note {
                self.statusNote = note
            }

        case "qr":
            self.qrString = ev.qr
            self.connected = false
            self.statusNote = "Scan QR in WhatsApp -> Linked Devices"

        case "tool":
            guard inFlight else { return }
            let tab = tabs.first(where: { $0.id == inFlightTabID }) ?? activeTab
            tab.toolCount += 1
            let diffs = (ev.diffPreview ?? []).map { DiffLine(type: $0.type ?? "ctx", text: $0.text ?? "") }
            tab.messages.append(ChatMessage(
                role: .tool,
                text: "",
                toolAction: ev.action ?? "tool",
                toolDetail: ev.detail ?? "",
                toolOk: ev.ok ?? true,
                added: ev.added ?? 0,
                removed: ev.removed ?? 0,
                diffPreview: diffs
            ))
            if let detail = ev.detail, !detail.isEmpty,
               (ev.action == "write_file" || ev.action == "edit_file"), (ev.ok ?? true) {
                let prev = tab.modifiedFiles[detail] ?? (0, 0)
                tab.modifiedFiles[detail] = (prev.added + (ev.added ?? 0), prev.removed + (ev.removed ?? 0))
            }

        case "ack":
            guard inFlight else { return }
            if ev.stage == "working", let sec = ev.elapsed, sec > 0 {
                self.ackStageText = "✓ Received by T450 · Working (\(sec)s)..."
            } else {
                self.ackStageText = "✓ Received by T450 · Inference started..."
            }

        case "progress":
            guard inFlight else { return }
            let rec = Double(ev.received ?? 0)
            let tot = Double(max(1, ev.total ?? 1))
            self.progressFraction = min(1.0, max(0.05, rec / tot))
            self.progressLabel = ev.label ?? "Loading..."

        case "done":
            guard inFlight else { return }
            let tab = tabs.first(where: { $0.id == inFlightTabID }) ?? activeTab
            tab.busy = false
            if tab.id != activeTabID { tab.unread = true }
            self.inFlight = false
            self.inFlightTabID = nil
            self.progressFraction = nil
            self.progressLabel = ""
            self.ackStageText = ""
            if let h = ev.ssh_host, !h.isEmpty { self.sshHost = h }
            if let c = ev.ssh_cwd, !c.isEmpty { self.sshCwd = c }
            if let pageHtml = ev.html, !pageHtml.isEmpty {
                let finalUrl = ev.url ?? urlBarText
                let snap = WebPageSnapshot(
                    url: finalUrl,
                    title: (ev.title ?? "Web").replacingOccurrences(of: "[Rich] ", with: ""),
                    html: pageHtml
                )
                if tab.webHistoryIndex < tab.webHistory.count - 1 {
                    tab.webHistory = Array(tab.webHistory.prefix(tab.webHistoryIndex + 1))
                }
                tab.webHistory.append(snap)
                tab.webHistoryIndex = tab.webHistory.count - 1
                tab.title = String(snap.title.prefix(26))
                self.mode = .web
                if tab.id == activeTabID {
                    syncUrlBarWithActiveTab()
                }
            } else {
                tab.messages.append(ChatMessage(
                    role: .assistant,
                    text: ev.text ?? "(Done)",
                    mode: (ev.ssh_host != nil) ? .ssh : self.mode,
                    model: ev.model ?? self.activeModel,
                    duration: ev.dur ?? 0
                ))
            }

        case "btw_done":
            let ans = ev.text ?? "(Done)"
            activeTab.messages.append(ChatMessage(
                role: .btw,
                text: ans,
                model: "btw",
                duration: ev.dur ?? 0
            ))
            if self.mode == .web {
                self.webOverlayToast = String(format: "/btw (%.1fs)\n%@", ev.dur ?? 0, ans)
            }

        case "local_shell_done":
            let combined = [ev.out, ev.err].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
            let header = "$ \(ev.cmd ?? "") (exit \(ev.code ?? 0), \(String(format: "%.2f", ev.dur ?? 0))s)"
            let outText = combined.isEmpty ? header : "\(header)\n\(combined)"
            activeTab.messages.append(ChatMessage(
                role: .system,
                text: outText
            ))
            if self.mode == .web {
                self.webOverlayToast = outText
            }

        case "error":
            if let tab = tabs.first(where: { $0.id == inFlightTabID }) {
                tab.busy = false
            }
            self.inFlight = false
            self.inFlightTabID = nil
            self.progressFraction = nil
            self.progressLabel = ""
            self.ackStageText = ""
            activeTab.messages.append(ChatMessage(
                role: .system,
                text: "Error: \(ev.message ?? "Unknown error")"
            ))

        default:
            break
        }
        objectWillChange.send()
    }

    private func sendJSON(_ dict: [String: Any]) {
        guard let pipe = stdinPipe,
              let data = try? JSONSerialization.data(withJSONObject: dict) else { return }
        var payload = data
        payload.append(0x0A)
        pipe.fileHandleForWriting.write(payload)
    }

    func navigateBrowserBar(_ customQuery: String? = nil) {
        let q = (customQuery ?? urlBarText).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        if q.hasPrefix("/") || q.hasPrefix("!") {
            syncUrlBarWithActiveTab()
            if activeTab.currentWebPage == nil { urlBarText = "" }
            sendInput(q)
            return
        }
        urlBarText = q
        dispatchPrompt(q, modeOverride: .web)
    }

    func webGoHome() {
        mode = .web
        urlBarText = "https://www.bing.com"
        dispatchPrompt("https://www.bing.com", modeOverride: .web)
    }

    func webReload() {
        if let cur = activeTab.currentWebPage?.url, !cur.isEmpty {
            if cur.hasPrefix("search://") {
                let q = cur.replacingOccurrences(of: "search://", with: "").removingPercentEncoding ?? cur
                dispatchPrompt(q, modeOverride: .web)
            } else {
                dispatchPrompt(cur, modeOverride: .web)
            }
        } else if !urlBarText.trimmingCharacters(in: .whitespaces).isEmpty {
            navigateBrowserBar()
        }
    }

    func sendInput(_ rawText: String) {
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        if trimmed.hasPrefix("!") && trimmed.count > 1 {
            let cmd = String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces)
            sendJSON(["type": "local_shell", "id": UUID().uuidString, "cmd": cmd, "cwd": workspacePath])
            return
        }

        if trimmed.lowercased() == "/btw" || trimmed.lowercased().hasPrefix("/btw ") {
            let q = trimmed.count > 4 ? String(trimmed.dropFirst(4)).trimmingCharacters(in: .whitespaces) : "?"
            sendBtw(q)
            return
        }

        if trimmed.lowercased().hasPrefix("/host ") {
            let newHost = String(trimmed.dropFirst(6)).trimmingCharacters(in: .whitespaces)
            if !newHost.isEmpty {
                sshHost = newHost
                sshCwd = ""
                statusNote = "SSH target set to \(newHost)"
            }
            return
        }

        if trimmed.lowercased().hasPrefix("/ssh ") {
            let rest = String(trimmed.dropFirst(5)).trimmingCharacters(in: .whitespaces)
            let parts = rest.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
            var targetHost = sshHost
            var cmd = rest
            if parts.count == 2 {
                let first = String(parts[0])
                if ["t450", "t470", "mac"].contains(first.lowercased()) || first.contains("@") {
                    targetHost = first
                    cmd = String(parts[1])
                }
            }
            dispatchPrompt(cmd, modeOverride: .ssh, hostOverride: targetHost)
            return
        }

        if trimmed.lowercased() == "/ssh" {
            mode = (mode == .ssh) ? .build : .ssh
            return
        }

        if trimmed.lowercased().hasPrefix("/web ") {
            let q = String(trimmed.dropFirst(5)).trimmingCharacters(in: .whitespaces)
            if !q.isEmpty {
                mode = .web
                navigateBrowserBar(q)
            }
            return
        }

        if trimmed.lowercased() == "/web" {
            mode = (mode == .web) ? .build : .web
            return
        }

        if trimmed.lowercased() == "/build" {
            mode = .build
            return
        }

        if trimmed.lowercased().hasPrefix("/build ") {
            let p = String(trimmed.dropFirst(7)).trimmingCharacters(in: .whitespaces)
            mode = .build
            if !p.isEmpty { dispatchPrompt(p, modeOverride: .build) }
            return
        }

        if trimmed.lowercased() == "/plan" {
            mode = .plan
            return
        }

        if trimmed.lowercased().hasPrefix("/plan ") {
            let p = String(trimmed.dropFirst(6)).trimmingCharacters(in: .whitespaces)
            mode = .plan
            if !p.isEmpty { dispatchPrompt(p, modeOverride: .plan) }
            return
        }

        if trimmed.lowercased() == "/new" {
            resetWorkspaceSession()
            return
        }

        if trimmed.lowercased() == "/clear" {
            if mode == .web {
                activeTab.webHistory.removeAll()
                activeTab.webHistoryIndex = -1
                urlBarText = ""
                webOverlayToast = nil
            } else {
                activeTab.messages.removeAll()
            }
            objectWillChange.send()
            return
        }

        dispatchPrompt(trimmed)
    }

    func sendBtw(_ question: String) {
        let q = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        activeTab.messages.append(ChatMessage(role: .user, text: "/btw \(q)", mode: .plan))
        if mode == .web {
            webOverlayToast = "Asking /btw: \(q)..."
        }
        objectWillChange.send()
        sendJSON([
            "type": "btw",
            "id": "btw_" + String(UUID().uuidString.prefix(8)),
            "question": q,
            "cwd": workspacePath
        ])
    }

    func dispatchPrompt(_ prompt: String, modeOverride: AppMode? = nil, hostOverride: String? = nil) {
        let effMode = modeOverride ?? mode
        let effHost = hostOverride ?? sshHost
        let tab = activeTab

        if tab.title == "New session" && effMode != .web {
            tab.title = String(prompt.prefix(28))
        }

        var attachDict: [String: String] = [:]
        var attachNames: [String] = []
        if effMode != .ssh && effMode != .web {
            for path in pendingAttachments {
                if let content = try? String(contentsOfFile: path, encoding: .utf8) {
                    let name = URL(fileURLWithPath: path).lastPathComponent
                    attachDict[name] = String(content.prefix(24000))
                    attachNames.append(name)
                    tab.contextFiles.insert(name)
                }
            }
        }
        pendingAttachments.removeAll()

        if effMode != .web {
            let displayPrompt = (effMode == .ssh) ? "[\(effHost)] $ \(prompt)" : prompt
            tab.messages.append(ChatMessage(
                role: .user,
                text: displayPrompt,
                mode: effMode,
                attachments: attachNames
            ))
        } else {
            urlBarText = prompt
        }

        let reqId = String(UUID().uuidString.prefix(8)).lowercased()
        tab.busy = true
        self.inFlight = true
        self.inFlightTabID = tab.id
        self.progressFraction = nil
        self.progressLabel = ""
        self.ackStageText = effMode == .web ? "Loading..." : "Sending over WhatsApp..."

        var payload: [String: Any] = [
            "type": "prompt",
            "id": reqId,
            "prompt": prompt,
            "cwd": workspacePath,
            "model": effMode == .web ? "web" : (effMode == .ssh ? "ssh:\(effHost)" : activeModel),
            "mode": effMode.rawValue
        ]
        if effMode == .ssh {
            payload["ssh_host"] = effHost
        } else if effMode == .web {
            if webRichMode { payload["web_rich"] = true }
        } else if tab.messages.count <= 1 {
            if let items = try? FileManager.default.contentsOfDirectory(atPath: workspacePath) {
                let visible = items.filter { !$0.hasPrefix(".") }.prefix(20)
                if !visible.isEmpty { payload["files"] = Array(visible) }
            }
        }
        if !attachDict.isEmpty {
            payload["attachments"] = attachDict
        }
        objectWillChange.send()
        sendJSON(payload)
    }

    func interactWebElement(url: String, payload: WebInteractPayload) {
        let tab = activeTab
        let reqId = String(UUID().uuidString.prefix(8)).lowercased()
        tab.busy = true
        self.inFlight = true
        self.inFlightTabID = tab.id
        self.progressFraction = nil
        self.progressLabel = ""
        self.ackStageText = "Interacting..."

        let msg: [String: Any] = [
            "type": "prompt",
            "id": reqId,
            "prompt": url,
            "cwd": workspacePath,
            "model": "web",
            "mode": "web",
            "web_rich": webRichMode,
            "web_interact": [
                "url": url,
                "action": payload.action,
                "selector": payload.selector,
                "text": payload.text,
                "form_inputs": payload.formInputs
            ]
        ]
        objectWillChange.send()
        sendJSON(msg)
    }

    func cancelActiveTurn() {
        sendJSON(["type": "cancel"])
        for t in tabs { t.busy = false }
        inFlight = false
        inFlightTabID = nil
        progressFraction = nil
        progressLabel = ""
        ackStageText = ""
        objectWillChange.send()
    }

    /// Called whenever the user closes the window (red X or Cmd+W on last tab):
    /// stops all remote work/polling immediately so chunks NEVER reload or reopen the window!
    func abortAllOnWindowClose() {
        sendJSON(["type": "abort_all"])
        for t in tabs { t.busy = false }
        inFlight = false
        inFlightTabID = nil
        progressFraction = nil
        progressLabel = ""
        ackStageText = ""
        objectWillChange.send()
    }

    func resetToFreshMainState() {
        abortAllOnWindowClose()
        let fresh = SessionTab()
        tabs = [fresh]
        activeTabID = fresh.id
        urlBarText = ""
        mode = .build
        objectWillChange.send()
    }

    func resetWorkspaceSession() {
        sendJSON(["type": "cmd", "cmd": "new", "cwd": workspacePath])
        activeTab.messages.removeAll()
        activeTab.title = "New session"
        activeTab.modifiedFiles.removeAll()
        activeTab.contextFiles.removeAll()
        webOverlayToast = nil
        objectWillChange.send()
    }

    func clearWhatsAppKeys() {
        sendJSON(["type": "cmd", "cmd": "clear_keys"])
    }

    func openNewTab() {
        let t = SessionTab()
        tabs.append(t)
        activeTabID = t.id
        urlBarText = ""
        objectWillChange.send()
    }

    func closeTab(_ id: UUID) {
        if inFlightTabID == id {
            cancelActiveTurn()
        }
        guard tabs.count > 1, let idx = tabs.firstIndex(where: { $0.id == id }) else { return }
        tabs.remove(at: idx)
        if activeTabID == id {
            let nextIdx = max(0, min(idx, tabs.count - 1))
            activeTabID = tabs[nextIdx].id
            syncUrlBarWithActiveTab()
        }
        objectWillChange.send()
    }

    /// Cmd+W handler: closes active tab if 2+ tabs exist; if only 1 tab exists,
    /// aborts any active stream, resets to fresh main view, and closes the window cleanly!
    func closeCurrentTabOrWindow() {
        if tabs.count > 1 {
            closeTab(activeTabID)
        } else {
            resetToFreshMainState()
            NSApp.keyWindow?.close()
        }
    }

    func webBack() {
        let tab = activeTab
        if tab.webHistoryIndex > 0 {
            tab.webHistoryIndex -= 1
            syncUrlBarWithActiveTab()
            objectWillChange.send()
        }
    }

    func webForward() {
        let tab = activeTab
        if tab.webHistoryIndex + 1 < tab.webHistory.count {
            tab.webHistoryIndex += 1
            syncUrlBarWithActiveTab()
            objectWillChange.send()
        }
    }

    func chooseWorkspaceFolder() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.directoryURL = URL(fileURLWithPath: workspacePath)
        if panel.runModal() == .OK, let url = panel.url {
            workspacePath = url.path
        }
    }
}
