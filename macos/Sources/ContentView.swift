import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI
import UniformTypeIdentifiers

struct ContentView: View {
    @ObservedObject var bridge: SidecarBridge
    @State private var inputText: String = ""
    @State private var customHostPrompt: Bool = false
    @State private var customHostInput: String = ""
    @State private var btwPromptActive: Bool = false
    @State private var btwText: String = ""
    @State private var isDropTargeted: Bool = false
    @FocusState private var urlFieldFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            tabBar
            Divider().background(OpenCodeTheme.borderSubtle)

            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    if bridge.mode == .web {
                        browserView
                    } else {
                        chatArea
                    }
                    composerArea
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                if bridge.showSidebar {
                    Divider().background(OpenCodeTheme.borderSubtle)
                    sidebarArea
                        .frame(width: 255)
                }
            }
            Divider().background(OpenCodeTheme.borderSubtle)
            footerBar
        }
        .background(OpenCodeTheme.bgBase)
        .foregroundColor(OpenCodeTheme.text)
        .onDisappear {
            // Closing the window immediately aborts any running stream/poll so chunks never reload or reopen!
            bridge.abortAllOnWindowClose()
        }
        .sheet(isPresented: Binding(
            get: { bridge.qrString != nil },
            set: { if !$0 { bridge.qrString = nil } }
        )) {
            if let qr = bridge.qrString {
                QRPairingSheet(qrString: qr)
            }
        }
        .sheet(isPresented: $bridge.showSettingsSheet) {
            SettingsSheetView(bridge: bridge)
        }
        .alert("Custom SSH Host", isPresented: $customHostPrompt) {
            TextField("user@host[:port]", text: $customHostInput)
            Button("Connect") {
                let trimmed = customHostInput.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty {
                    bridge.sshHost = trimmed
                    bridge.sshCwd = ""
                    bridge.mode = .ssh
                }
                customHostInput = ""
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Enter user@ip or user@host:port to route Tunnel SSH commands via T450.")
        }
        .alert("Side Question (/btw)", isPresented: $btwPromptActive) {
            TextField("Ask anything without interrupting main task...", text: $btwText)
            Button("Ask") {
                bridge.sendBtw(btwText)
                btwText = ""
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    // MARK: - Top Tab Bar
    private var tabBar: some View {
        HStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 0) {
                    ForEach(Array(bridge.tabs.enumerated()), id: \.element.id) { idx, tab in
                        TabItemView(
                            index: idx + 1,
                            tab: tab,
                            isActive: tab.id == bridge.activeTabID,
                            canClose: bridge.tabs.count > 1,
                            onSelect: {
                                bridge.activeTabID = tab.id
                                tab.unread = false
                                bridge.syncUrlBarWithActiveTab()
                            },
                            onClose: { bridge.closeTab(tab.id) }
                        )
                    }

                    Button(action: { bridge.openNewTab() }) {
                        Image(systemName: "plus")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(OpenCodeTheme.textMuted)
                            .frame(width: 28, height: 34)
                    }
                    .buttonStyle(.plain)
                    .help("New Tab (Cmd+N / Cmd+T)")
                }
            }

            Spacer(minLength: 8)

            HStack(spacing: 10) {
                if let note = bridge.statusNote {
                    Text(note)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.warning)
                        .lineLimit(1)
                }

                HStack(spacing: 5) {
                    Circle()
                        .fill(bridge.connected ? OpenCodeTheme.success : OpenCodeTheme.warning)
                        .frame(width: 7, height: 7)
                    Text(bridge.connected ? "connected" : "connecting...")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                }

                Button(action: { btwPromptActive = true }) {
                    Text("/btw")
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.accent)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(OpenCodeTheme.bgRaisedHigh)
                        .cornerRadius(4)
                }
                .buttonStyle(.plain)
                .help("Ask an isolated side-question mid-task")

                Button(action: { bridge.showSidebar.toggle() }) {
                    Image(systemName: "sidebar.right")
                        .font(.system(size: 12))
                        .foregroundColor(bridge.showSidebar ? OpenCodeTheme.primary : OpenCodeTheme.textMuted)
                }
                .buttonStyle(.plain)
                .help("Toggle Sidebar (Cmd+B)")

                Button(action: { bridge.showSettingsSheet = true }) {
                    Image(systemName: "gearshape")
                        .font(.system(size: 12.5))
                        .foregroundColor(OpenCodeTheme.textMuted)
                }
                .buttonStyle(.plain)
                .help("Settings (Cmd+,)")
            }
            .padding(.trailing, 12)
        }
        .frame(height: 34)
        .background(OpenCodeTheme.bgRaised)
    }

    // MARK: - Real Browser View (Web Mode)
    private var browserView: some View {
        VStack(spacing: 0) {
            // Browser Navigation & Address Bar (Back, Forward, Home, Editable/Pasteable URL field, Reload/Stop, Rich/Reader toggle)
            HStack(spacing: 8) {
                Button(action: { bridge.webBack() }) {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundColor(bridge.activeTab.webHistoryIndex > 0 ? OpenCodeTheme.text : OpenCodeTheme.textSubtle)
                        .frame(width: 24, height: 26)
                }
                .buttonStyle(.plain)
                .disabled(bridge.activeTab.webHistoryIndex <= 0)
                .help("Back")

                Button(action: { bridge.webForward() }) {
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundColor(bridge.activeTab.webHistoryIndex + 1 < bridge.activeTab.webHistory.count ? OpenCodeTheme.text : OpenCodeTheme.textSubtle)
                        .frame(width: 24, height: 26)
                }
                .buttonStyle(.plain)
                .disabled(bridge.activeTab.webHistoryIndex + 1 >= bridge.activeTab.webHistory.count)
                .help("Forward")

                Button(action: { bridge.webGoHome() }) {
                    Image(systemName: "house")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(OpenCodeTheme.textMuted)
                        .frame(width: 24, height: 26)
                }
                .buttonStyle(.plain)
                .help("Home (Search Main Page)")

                // Editable, Pasteable Address & Search Pill
                HStack(spacing: 6) {
                    Image(systemName: bridge.urlBarText.hasPrefix("https://") ? "lock.fill" : "magnifyingglass")
                        .font(.system(size: 10.5))
                        .foregroundColor(OpenCodeTheme.textSubtle)

                    TextField("Search or enter website address", text: $bridge.urlBarText)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.text)
                        .focused($urlFieldFocused)
                        .onSubmit {
                            urlFieldFocused = false
                            bridge.navigateBrowserBar()
                        }

                    Button(action: {
                        if let clip = NSPasteboard.general.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines),
                           !clip.isEmpty {
                            bridge.urlBarText = clip
                            urlFieldFocused = true
                        }
                    }) {
                        Image(systemName: "doc.on.clipboard")
                            .font(.system(size: 10.5))
                            .foregroundColor(OpenCodeTheme.textSubtle)
                    }
                    .buttonStyle(.plain)
                    .help("Paste URL from clipboard (Cmd+V also works)")

                    if bridge.activeTab.busy {
                        Button(action: { bridge.cancelActiveTurn() }) {
                            Image(systemName: "xmark")
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundColor(OpenCodeTheme.textMuted)
                        }
                        .buttonStyle(.plain)
                        .help("Stop loading")
                    } else if !bridge.urlBarText.isEmpty || bridge.activeTab.currentWebPage != nil {
                        Button(action: { bridge.webReload() }) {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundColor(OpenCodeTheme.textMuted)
                        }
                        .buttonStyle(.plain)
                        .help("Reload")
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(OpenCodeTheme.bgRaisedHigh)
                .overlay(
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(urlFieldFocused ? OpenCodeTheme.warning.opacity(0.75) : OpenCodeTheme.border, lineWidth: 1)
                )
                .cornerRadius(6)

                // Persistent Rich HTML / Reader Toggle
                Button(action: {
                    bridge.webRichMode.toggle()
                    if bridge.activeTab.currentWebPage != nil {
                        bridge.webReload()
                    }
                }) {
                    HStack(spacing: 4) {
                        Circle()
                            .fill(bridge.webRichMode ? OpenCodeTheme.warning : OpenCodeTheme.textSubtle)
                            .frame(width: 6, height: 6)
                        Text(bridge.webRichMode ? "Rich HTML" : "Reader")
                            .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                            .foregroundColor(bridge.webRichMode ? OpenCodeTheme.warning : OpenCodeTheme.textMuted)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(bridge.webRichMode ? OpenCodeTheme.warning.opacity(0.14) : OpenCodeTheme.bgRaisedHigh)
                    .overlay(
                        RoundedRectangle(cornerRadius: 5)
                            .stroke(bridge.webRichMode ? OpenCodeTheme.warning.opacity(0.6) : OpenCodeTheme.border, lineWidth: 1)
                    )
                    .cornerRadius(5)
                }
                .buttonStyle(.plain)
                .help("Toggle Rich HTML vs Reader (remembered automatically)")
            }
            .padding(.horizontal, 12)
            .frame(height: 40)
            .background(OpenCodeTheme.bgRaised)

            Divider().background(OpenCodeTheme.borderSubtle)

            // Subtle progress bar ONLY when actively downloading a page
            if bridge.activeTab.busy {
                if let frac = bridge.progressFraction {
                    ProgressView(value: frac, total: 1.0)
                        .progressViewStyle(.linear)
                        .tint(OpenCodeTheme.warning)
                        .frame(height: 2)
                } else {
                    ProgressView()
                        .progressViewStyle(.linear)
                        .tint(OpenCodeTheme.warning)
                        .frame(height: 2)
                }
            }

            if let toast = bridge.webOverlayToast {
                HStack(alignment: .top, spacing: 10) {
                    Text(toast)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.text)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button(action: { bridge.webOverlayToast = nil }) {
                        Image(systemName: "xmark")
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundColor(OpenCodeTheme.textMuted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(OpenCodeTheme.bgRaisedHigh)
                .overlay(
                    Rectangle()
                        .frame(height: 1)
                        .foregroundColor(OpenCodeTheme.accent.opacity(0.6)),
                    alignment: .bottom
                )
            }

            if let page = bridge.activeTab.currentWebPage {
                WebEngineView(
                    html: page.html,
                    baseURLString: page.url,
                    onNavigate: { clickedUrl in
                        bridge.navigateBrowserBar(clickedUrl)
                    },
                    onInteract: { interactPayload in
                        bridge.interactWebElement(url: page.url, payload: interactPayload)
                    }
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                // Seamless empty state matching Build / Plan / SSH layout!
                VStack(spacing: 12) {
                    Spacer()
                    Text("WAHARNESS")
                        .font(.system(size: 30, weight: .bold, design: .monospaced))
                        .tracking(6)
                        .foregroundColor(OpenCodeTheme.text)
                    Text("Web Mode · \(bridge.webRichMode ? "Rich HTML" : "Reader")")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.warning)
                    Text("Press ⇧Tab to cycle Build · Plan · SSH · Web")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    Spacer()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(OpenCodeTheme.bgBase)
            }
        }
    }

    // MARK: - Chat Stream (Build / Plan / SSH)
    private var chatArea: some View {
        Group {
            if bridge.activeTab.messages.isEmpty && !bridge.activeTab.busy {
                VStack(spacing: 12) {
                    Spacer()
                    Text("WAHARNESS")
                        .font(.system(size: 30, weight: .bold, design: .monospaced))
                        .tracking(6)
                        .foregroundColor(OpenCodeTheme.text)
                    Text(bridge.mode == .ssh
                         ? "Tunnel SSH · \(bridge.sshHost) (\(bridge.sshCwd.isEmpty ? "~" : bridge.sshCwd))"
                         : "\(bridge.mode.label) Mode · \(bridge.activeModel)")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundColor(bridge.mode.accentColor)
                    Text("Press ⇧Tab to cycle Build · Plan · SSH · Web")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    Spacer()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 14) {
                            ForEach(bridge.activeTab.messages) { msg in
                                MessageRowView(message: msg)
                                    .id(msg.id)
                            }

                            if bridge.activeTab.busy {
                                HStack(spacing: 8) {
                                    ProgressView()
                                        .scaleEffect(0.65)
                                        .progressViewStyle(.circular)
                                    Text(!bridge.ackStageText.isEmpty
                                         ? bridge.ackStageText
                                         : (bridge.mode == .ssh
                                            ? "SSH [\(bridge.sshHost)] running..."
                                            : "Thinking (\(bridge.activeModel))..."))
                                        .font(.system(size: 12, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.textMuted)
                                    Spacer()
                                    Button("Stop") { bridge.cancelActiveTurn() }
                                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.error)
                                        .buttonStyle(.plain)
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 10)
                                .background(OpenCodeTheme.bgRaised)
                                .cornerRadius(6)
                                .id("busy_indicator")
                            }
                        }
                        .padding(.horizontal, 20)
                        .padding(.vertical, 16)
                    }
                    .onChange(of: bridge.activeTab.messages.count) { _ in
                        if let last = bridge.activeTab.messages.last {
                            withAnimation(.easeOut(duration: 0.15)) {
                                proxy.scrollTo(last.id, anchor: .bottom)
                            }
                        }
                    }
                }
            }
        }
        .background(OpenCodeTheme.bgBase)
    }

    private var modeMenuButton: some View {
        Menu {
            ForEach(AppMode.allCases) { m in
                Button(action: {
                    bridge.mode = m
                    bridge.syncUrlBarWithActiveTab()
                }) {
                    Label(m.label, systemImage: m == bridge.mode ? "checkmark" : "circle")
                }
            }
        } label: {
            HStack(spacing: 5) {
                Circle()
                    .fill(bridge.mode.accentColor)
                    .frame(width: 7, height: 7)
                Text(bridge.mode == .ssh ? "SSH [\(bridge.sshHost)]" : bridge.mode.label)
                    .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                    .foregroundColor(bridge.mode.accentColor)
            }
        }
        .menuStyle(.borderlessButton)
        .fixedSize()
    }

    // MARK: - Composer Card (Build / Plan / SSH)
    private var composerArea: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !bridge.pendingAttachments.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(bridge.pendingAttachments, id: \.self) { path in
                            HStack(spacing: 4) {
                                Image(systemName: "doc.text")
                                    .font(.system(size: 10))
                                Text(URL(fileURLWithPath: path).lastPathComponent)
                                    .font(.system(size: 11, design: .monospaced))
                                Button(action: {
                                    bridge.pendingAttachments.removeAll { $0 == path }
                                }) {
                                    Image(systemName: "xmark")
                                        .font(.system(size: 9))
                                }
                                .buttonStyle(.plain)
                            }
                            .foregroundColor(OpenCodeTheme.info)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(OpenCodeTheme.bgRaisedHigh)
                            .cornerRadius(4)
                        }
                    }
                }
            }

            HStack(alignment: .center, spacing: 8) {
                TextField(
                    bridge.mode == .web
                        ? "Search the web, paste a URL, or run /btw..."
                        : (bridge.mode == .ssh
                            ? "Run command on \(bridge.sshHost) (\(bridge.sshCwd.isEmpty ? "~" : bridge.sshCwd))..."
                            : "Ask anything... (/btw, /ssh, /web, !local, or drop files)"),
                    text: $inputText
                )
                .textFieldStyle(.plain)
                .font(.system(size: 13.5, design: .monospaced))
                .foregroundColor(OpenCodeTheme.text)
                .onSubmit {
                    submitInput()
                }

                Button(action: submitInput) {
                    Image(systemName: bridge.mode == .web ? "globe" : (bridge.mode == .ssh ? "terminal.fill" : "arrow.up.circle.fill"))
                        .font(.system(size: 18))
                        .foregroundColor(inputText.trimmingCharacters(in: .whitespaces).isEmpty
                                         ? OpenCodeTheme.textSubtle
                                         : bridge.mode.accentColor)
                }
                .buttonStyle(.plain)
                .disabled(inputText.trimmingCharacters(in: .whitespaces).isEmpty)
            }

            HStack(spacing: 10) {
                modeMenuButton

                Text("·")
                    .foregroundColor(OpenCodeTheme.textSubtle)

                if bridge.mode == .web {
                    Button(action: {
                        bridge.webRichMode.toggle()
                        if bridge.activeTab.currentWebPage != nil {
                            bridge.webReload()
                        }
                    }) {
                        Text(bridge.webRichMode ? "Rich HTML · Web Engine" : "Reader · Web Engine")
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textMuted)
                    }
                    .buttonStyle(.plain)
                } else if bridge.mode == .ssh {
                    Menu {
                        ForEach(SSH_HOST_PRESETS, id: \.id) { preset in
                            Button(action: {
                                bridge.sshHost = preset.id
                                bridge.sshCwd = ""
                            }) {
                                Text("\(preset.id) — \(preset.label)")
                            }
                        }
                        Divider()
                        Button("Custom user@host...") {
                            customHostPrompt = true
                        }
                    } label: {
                        Text(bridge.sshCwd.isEmpty ? "Host: \(bridge.sshHost) · Tunnel SSH" : "\(bridge.sshCwd) · Tunnel SSH")
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textMuted)
                            .lineLimit(1)
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                } else {
                    Menu {
                        ForEach(MODEL_CATALOG) { opt in
                            Button(action: { bridge.activeModel = opt.id }) {
                                Text("\(opt.label) (\(opt.provider))")
                            }
                        }
                    } label: {
                        Text(bridge.activeModel)
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textMuted)
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                }

                Spacer()

                Button(action: { bridge.cycleMode() }) {
                    Text("⇧Tab cycle mode")
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(OpenCodeTheme.bgRaised)
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(isDropTargeted ? OpenCodeTheme.info : bridge.mode.accentColor.opacity(0.65), lineWidth: 1.2)
        )
        .cornerRadius(8)
        .padding(.horizontal, 20)
        .padding(.bottom, 14)
        .padding(.top, 6)
        .onDrop(of: [UTType.fileURL], isTargeted: $isDropTargeted) { providers in
            for provider in providers {
                _ = provider.loadObject(ofClass: URL.self) { url, _ in
                    guard let url else { return }
                    DispatchQueue.main.async {
                        if !bridge.pendingAttachments.contains(url.path) {
                            bridge.pendingAttachments.append(url.path)
                        }
                    }
                }
            }
            return true
        }
    }

    // MARK: - Right Sidebar (Clean — Settings moved to SettingsSheet!)
    private var sidebarArea: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(bridge.activeTab.title)
                        .font(.system(size: 13, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.text)
                        .lineLimit(2)
                    Text(bridge.mode == .web
                         ? "Web · \(bridge.webRichMode ? "Rich HTML" : "Reader")"
                         : (bridge.mode == .ssh ? "SSH · \(bridge.sshHost)" : "\(bridge.activeModel) · \(bridge.mode.label)"))
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(bridge.mode.accentColor)
                }

                Divider().background(OpenCodeTheme.borderSubtle)

                VStack(alignment: .leading, spacing: 6) {
                    Text("WORKSPACE")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    Text(bridge.workspacePath.replacingOccurrences(of: FileManager.default.homeDirectoryForCurrentUser.path, with: "~"))
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                        .lineLimit(2)
                    Button("Change Folder...") { bridge.chooseWorkspaceFolder() }
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.primary)
                        .buttonStyle(.plain)
                }

                Divider().background(OpenCodeTheme.borderSubtle)

                VStack(alignment: .leading, spacing: 4) {
                    Text("CONTEXT")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    Text("\(bridge.activeTab.estimatedTokens) est. tokens")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                    Text("\(bridge.activeTab.messages.count) events · \(bridge.activeTab.toolCount) tools")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                }

                Divider().background(OpenCodeTheme.borderSubtle)

                VStack(alignment: .leading, spacing: 6) {
                    Text("MODIFIED FILES (\(bridge.activeTab.modifiedFiles.count))")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    if bridge.activeTab.modifiedFiles.isEmpty {
                        Text("None yet")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textSubtle)
                    } else {
                        ForEach(Array(bridge.activeTab.modifiedFiles.keys.sorted()), id: \.self) { file in
                            if let st = bridge.activeTab.modifiedFiles[file] {
                                HStack {
                                    Text(URL(fileURLWithPath: file).lastPathComponent)
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.text)
                                        .lineLimit(1)
                                    Spacer()
                                    Text("+\(st.added) -\(st.removed)")
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.success)
                                }
                            }
                        }
                    }
                }

                Spacer(minLength: 20)

                Divider().background(OpenCodeTheme.borderSubtle)

                VStack(alignment: .leading, spacing: 8) {
                    Button("New T450 Session (/new)") { bridge.resetWorkspaceSession() }
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                        .buttonStyle(.plain)

                    Button("Settings...") { bridge.showSettingsSheet = true }
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.primary)
                        .buttonStyle(.plain)
                }
            }
            .padding(14)
        }
        .background(OpenCodeTheme.bgRaised)
    }

    // MARK: - Bottom Footer
    private var footerBar: some View {
        HStack {
            Text(bridge.workspacePath.replacingOccurrences(of: FileManager.default.homeDirectoryForCurrentUser.path, with: "~"))
                .font(.system(size: 11, design: .monospaced))
                .foregroundColor(OpenCodeTheme.textMuted)
            Spacer()
            Text("WaHarness Native · v1.3.5")
                .font(.system(size: 11, design: .monospaced))
                .foregroundColor(OpenCodeTheme.textSubtle)
        }
        .padding(.horizontal, 14)
        .frame(height: 22)
        .background(OpenCodeTheme.bgBase)
    }

    private func submitInput() {
        let text = inputText
        inputText = ""
        bridge.sendInput(text)
    }
}

// MARK: - Settings Sheet

private struct SettingsSheetView: View {
    @ObservedObject var bridge: SidecarBridge
    @Environment(\.dismiss) private var dismiss
    @State private var confirmResetKeys = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("WaHarness Settings")
                    .font(.system(size: 16, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.text)
                Spacer()
                Button("Done") { dismiss() }
                    .font(.system(size: 12, weight: .semibold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.primary)
                    .buttonStyle(.plain)
            }

            Divider().background(OpenCodeTheme.borderSubtle)

            VStack(alignment: .leading, spacing: 8) {
                Text("DEFAULT LLM MODEL")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textSubtle)
                Picker("Model", selection: $bridge.activeModel) {
                    ForEach(MODEL_CATALOG) { opt in
                        Text("\(opt.label) (\(opt.provider))").tag(opt.id)
                    }
                }
                .labelsHidden()
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("DEFAULT SSH HOST")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textSubtle)
                TextField("t450 | t470 | mac | user@host", text: $bridge.sshHost)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 12, design: .monospaced))
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("WEB BROWSER RENDERING")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textSubtle)
                Toggle("Use Rich HTML (Retina 2x Interactive Browser) by default", isOn: $bridge.webRichMode)
                    .font(.system(size: 12, design: .monospaced))
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("WORKSPACE FOLDER")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textSubtle)
                HStack {
                    Text(bridge.workspacePath)
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer()
                    Button("Choose...") { bridge.chooseWorkspaceFolder() }
                        .font(.system(size: 11.5, design: .monospaced))
                }
            }

            Divider().background(OpenCodeTheme.borderSubtle)

            VStack(alignment: .leading, spacing: 8) {
                Text("WHATSAPP TUNNEL CREDENTIALS")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textSubtle)
                Text("Status: \(bridge.connected ? "Connected (\(bridge.targetJid))" : "Disconnected") · ~/.waharness/auth_info")
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textMuted)

                if confirmResetKeys {
                    HStack(spacing: 12) {
                        Button("Confirm Wipe & Re-Pair QR") {
                            confirmResetKeys = false
                            dismiss()
                            bridge.clearWhatsAppKeys()
                        }
                        .foregroundColor(OpenCodeTheme.error)
                        Button("Cancel") { confirmResetKeys = false }
                    }
                    .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                } else {
                    Button("Reset WhatsApp Pairing Keys...") {
                        confirmResetKeys = true
                    }
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.error)
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(22)
        .frame(width: 460)
        .background(OpenCodeTheme.bgRaised)
        .preferredColorScheme(.dark)
    }
}

// MARK: - Subviews

private struct TabItemView: View {
    let index: Int
    @ObservedObject var tab: SessionTab
    let isActive: Bool
    let canClose: Bool
    let onSelect: () -> Void
    let onClose: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            if tab.busy {
                ProgressView().scaleEffect(0.45).frame(width: 10, height: 10)
            } else {
                Text(tab.unread ? "•" : "\(index)")
                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                    .foregroundColor(isActive || tab.unread ? OpenCodeTheme.primary : OpenCodeTheme.textSubtle)
            }

            Text(tab.title)
                .font(.system(size: 11.5, weight: isActive ? .semibold : .regular, design: .monospaced))
                .foregroundColor(isActive ? OpenCodeTheme.text : OpenCodeTheme.textMuted)
                .lineLimit(1)
                .frame(maxWidth: 145, alignment: .leading)

            if canClose {
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 34)
        .background(isActive ? OpenCodeTheme.bgRaisedHigh : OpenCodeTheme.bgRaised)
        .overlay(
            Rectangle()
                .fill(OpenCodeTheme.borderSubtle)
                .frame(width: 1),
            alignment: .trailing
        )
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
    }
}

private struct MessageRowView: View {
    let message: ChatMessage
    @State private var copied = false

    var body: some View {
        switch message.role {
        case .user:
            HStack(alignment: .top, spacing: 0) {
                Rectangle()
                    .fill(message.mode.accentColor)
                    .frame(width: 3)

                VStack(alignment: .leading, spacing: 6) {
                    Text(message.text)
                        .font(.system(size: 13.5, weight: .medium, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.text)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    if !message.attachments.isEmpty {
                        HStack(spacing: 6) {
                            ForEach(message.attachments, id: \.self) { att in
                                Text("@\(att)")
                                    .font(.system(size: 11, design: .monospaced))
                                    .foregroundColor(OpenCodeTheme.info)
                            }
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
            }
            .background(OpenCodeTheme.bgRaised)
            .cornerRadius(4)

        case .assistant, .btw:
            VStack(alignment: .leading, spacing: 6) {
                if message.role == .btw {
                    Text("💡 [btw]")
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.accent)
                }

                Text(message.text)
                    .font(.system(size: 13, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.text.opacity(0.94))
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)

                HStack(spacing: 10) {
                    Text(message.model.isEmpty ? "assistant" : message.model)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                    if message.duration > 0 {
                        Text(String(format: "%.1fs", message.duration))
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textSubtle)
                    }
                    Spacer()
                    Button(copied ? "Copied" : "Copy") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(message.text, forType: .string)
                        copied = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                    }
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundColor(OpenCodeTheme.textMuted)
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(message.role == .btw ? OpenCodeTheme.bgRaised.opacity(0.75) : Color.clear)
            .overlay(
                message.role == .btw
                    ? RoundedRectangle(cornerRadius: 6).stroke(OpenCodeTheme.accent.opacity(0.35), lineWidth: 1)
                    : nil
            )
            .cornerRadius(6)

        case .tool:
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Image(systemName: message.toolOk ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .font(.system(size: 11))
                        .foregroundColor(message.toolOk ? OpenCodeTheme.success : OpenCodeTheme.error)
                    Text(message.toolAction)
                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.info)
                    Text(message.toolDetail)
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                        .lineLimit(1)
                    Spacer()
                    if message.added > 0 || message.removed > 0 {
                        Text("+\(message.added) -\(message.removed)")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.success)
                    }
                    Text(String(format: "%.2fs", message.duration))
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textSubtle)
                }

                if !message.diffPreview.isEmpty {
                    VStack(alignment: .leading, spacing: 1) {
                        ForEach(message.diffPreview.prefix(8)) { d in
                            Text((d.type == "add" ? "+ " : "- ") + d.text)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundColor(d.type == "add" ? OpenCodeTheme.diffAddFg : OpenCodeTheme.diffDelFg)
                                .padding(.horizontal, 6)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(d.type == "add" ? OpenCodeTheme.diffAddBg : OpenCodeTheme.diffDelBg)
                        }
                    }
                    .cornerRadius(4)
                    .padding(.top, 2)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(OpenCodeTheme.bgRaised.opacity(0.5))
            .cornerRadius(4)

        case .system:
            Text(message.text)
                .font(.system(size: 12, design: .monospaced))
                .foregroundColor(OpenCodeTheme.warning)
                .textSelection(.enabled)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
        }
    }
}

private struct QRPairingSheet: View {
    let qrString: String

    private func makeQRImage(_ string: String) -> NSImage? {
        let context = CIContext()
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(string.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let cgImg = context.createCGImage(scaled, from: scaled.extent) else { return nil }
        return NSImage(cgImage: cgImg, size: NSSize(width: 240, height: 240))
    }

    var body: some View {
        VStack(spacing: 14) {
            Text("Link WhatsApp (Zero-Rate Tunnel)")
                .font(.system(size: 15, weight: .bold, design: .monospaced))
            Text("WhatsApp -> Linked Devices -> Link a Device")
                .font(.system(size: 12, design: .monospaced))
                .foregroundColor(.secondary)
            if let img = makeQRImage(qrString) {
                Image(nsImage: img)
                    .interpolation(.none)
                    .resizable()
                    .frame(width: 240, height: 240)
                    .padding(12)
                    .background(Color.white)
                    .cornerRadius(10)
            }
        }
        .padding(24)
        .frame(width: 340)
        .background(OpenCodeTheme.bgRaised)
    }
}
