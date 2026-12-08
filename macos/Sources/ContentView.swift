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

    var body: some View {
        VStack(spacing: 0) {
            tabBar
            Divider().background(OpenCodeTheme.borderSubtle)

            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    chatArea
                    composerArea
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                if bridge.showSidebar {
                    Divider().background(OpenCodeTheme.borderSubtle)
                    sidebarArea
                        .frame(width: 260)
                }
            }
            Divider().background(OpenCodeTheme.borderSubtle)
            footerBar
        }
        .background(OpenCodeTheme.bgBase)
        .foregroundColor(OpenCodeTheme.text)
        .sheet(isPresented: Binding(
            get: { bridge.qrString != nil },
            set: { if !$0 { bridge.qrString = nil } }
        )) {
            if let qr = bridge.qrString {
                QRPairingSheet(qrString: qr)
            }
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
                            },
                            onClose: { bridge.closeTab(tab.id) }
                        )
                    }

                    Button(action: { bridge.openNewTab() }) {
                        Image(systemName: "plus")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(OpenCodeTheme.textMuted)
                            .frame(width: 28, height: 32)
                    }
                    .buttonStyle(.plain)
                    .help("New Session Tab (Cmd+T)")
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
                    Text(bridge.connected ? "zero-rate tunnel" : "connecting...")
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
            }
            .padding(.trailing, 12)
        }
        .frame(height: 34)
        .background(OpenCodeTheme.bgRaised)
    }

    // MARK: - Chat / Web Stream
    private var chatArea: some View {
        Group {
            if bridge.mode == .web {
                VStack(spacing: 0) {
                    // Compact Browser Navigation Bar
                    HStack(spacing: 8) {
                        Button(action: { bridge.webBack() }) {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(bridge.activeTab.webHistoryIndex > 0 ? OpenCodeTheme.text : OpenCodeTheme.textSubtle)
                        }
                        .buttonStyle(.plain)
                        .disabled(bridge.activeTab.webHistoryIndex <= 0)

                        Button(action: { bridge.webForward() }) {
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(bridge.activeTab.webHistoryIndex + 1 < bridge.activeTab.webHistory.count ? OpenCodeTheme.text : OpenCodeTheme.textSubtle)
                        }
                        .buttonStyle(.plain)
                        .disabled(bridge.activeTab.webHistoryIndex + 1 >= bridge.activeTab.webHistory.count)

                        Text(bridge.activeTab.currentWebPage?.url ?? "Zero-Rate Web Search · enter query or URL below")
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundColor(OpenCodeTheme.textMuted)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)

                        if bridge.activeTab.busy {
                            ProgressView().scaleEffect(0.55).frame(width: 14, height: 14)
                        }

                        Button(action: {
                            bridge.webRichMode.toggle()
                            if let cur = bridge.activeTab.currentWebPage?.url,
                               cur.hasPrefix("http://") || cur.hasPrefix("https://") {
                                bridge.dispatchPrompt(cur, modeOverride: .web)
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
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(bridge.webRichMode ? OpenCodeTheme.warning.opacity(0.15) : OpenCodeTheme.bgRaisedHigh)
                            .overlay(
                                RoundedRectangle(cornerRadius: 4)
                                    .stroke(bridge.webRichMode ? OpenCodeTheme.warning.opacity(0.6) : OpenCodeTheme.border, lineWidth: 1)
                            )
                            .cornerRadius(4)
                        }
                        .buttonStyle(.plain)
                        .help("Toggle fast Reader mode vs Rich Full HTML+CSS (gzipped over tunnel)")
                    }
                    .padding(.horizontal, 14)
                    .frame(height: 30)
                    .background(OpenCodeTheme.bgRaised)

                    Divider().background(OpenCodeTheme.borderSubtle)

                    if let frac = bridge.progressFraction {
                        VStack(spacing: 2) {
                            ProgressView(value: frac, total: 1.0)
                                .progressViewStyle(.linear)
                                .tint(OpenCodeTheme.warning)
                            if !bridge.progressLabel.isEmpty {
                                HStack {
                                    Text(bridge.progressLabel)
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.textMuted)
                                    Spacer()
                                    Text("\(Int(frac * 100))%")
                                        .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                                        .foregroundColor(OpenCodeTheme.warning)
                                }
                                .padding(.horizontal, 14)
                                .padding(.bottom, 3)
                            }
                        }
                        .background(OpenCodeTheme.bgRaised)
                    } else if bridge.activeTab.busy {
                        ProgressView()
                            .progressViewStyle(.linear)
                            .tint(OpenCodeTheme.primary)
                            .background(OpenCodeTheme.bgRaised)
                    }

                    if let page = bridge.activeTab.currentWebPage {
                        WebEngineView(
                            html: page.html,
                            baseURLString: page.url,
                            onNavigate: { clickedUrl in
                                bridge.dispatchPrompt(clickedUrl, modeOverride: .web)
                            },
                            onInteract: { interactPayload in
                                bridge.interactWebElement(url: page.url, payload: interactPayload)
                            }
                        )
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        VStack(spacing: 12) {
                            Spacer()
                            Image(systemName: "globe")
                                .font(.system(size: 32))
                                .foregroundColor(OpenCodeTheme.warning)
                            Text("Zero-Rate Web Engine (Agent-less)")
                                .font(.system(size: 16, weight: .bold, design: .monospaced))
                                .foregroundColor(OpenCodeTheme.text)
                            Text("Search DuckDuckGo or open any URL via your T450's home Wi-Fi.\nZero LLM cost · Click any link to browse.")
                                .font(.system(size: 12, design: .monospaced))
                                .foregroundColor(OpenCodeTheme.textMuted)
                                .multilineTextAlignment(.center)
                            Spacer()
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
            } else if bridge.activeTab.messages.isEmpty && !bridge.activeTab.busy {
                VStack(spacing: 14) {
                    Spacer()
                    Text("WAHARNESS")
                        .font(.system(size: 32, weight: .bold, design: .monospaced))
                        .tracking(6)
                        .foregroundColor(OpenCodeTheme.text)
                    Text("Native SwiftUI · Zero-Rate WhatsApp Tunnel · Build · Plan · SSH")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                    HStack(spacing: 10) {
                        ForEach(AppMode.allCases) { m in
                            Button(action: { bridge.mode = m }) {
                                Text(m == .ssh ? "SSH [\(bridge.sshHost)]" : m.label)
                                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                    .foregroundColor(bridge.mode == m ? OpenCodeTheme.bgBase : m.accentColor)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(bridge.mode == m ? m.accentColor : OpenCodeTheme.bgRaised)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 6)
                                            .stroke(m.accentColor.opacity(0.45), lineWidth: 1)
                                    )
                                    .cornerRadius(6)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.top, 4)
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

    // MARK: - Composer Card (OpenCode Raised Dark + Mode Border)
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
                        ? "Search the web or enter a URL (e.g. swiftui docs or example.com)..."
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
                    Image(systemName: bridge.mode == .ssh ? "terminal.fill" : "arrow.up.circle.fill")
                        .font(.system(size: 18))
                        .foregroundColor(inputText.trimmingCharacters(in: .whitespaces).isEmpty
                                         ? OpenCodeTheme.textSubtle
                                         : bridge.mode.accentColor)
                }
                .buttonStyle(.plain)
                .disabled(inputText.trimmingCharacters(in: .whitespaces).isEmpty)
            }

            // Bottom Meta Bar inside Composer (Mode + Model OR SSH Host)
            HStack(spacing: 10) {
                // Clickable Mode Switcher
                Menu {
                    ForEach(AppMode.allCases) { m in
                        Button(action: { bridge.mode = m }) {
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

                Text("·")
                    .foregroundColor(OpenCodeTheme.textSubtle)

                if bridge.mode == .web {
                    Text("Agent-less Web Engine · T450 Home Wi-Fi")
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.textMuted)
                } else if bridge.mode == .ssh {
                    // SSH Host selector (hides LLM model name!)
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
                    // Model selector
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

                Button(action: { bridge.mode = bridge.mode.next }) {
                    Text("cycle mode")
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

    // MARK: - Right Sidebar
    private var sidebarArea: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(bridge.activeTab.title)
                        .font(.system(size: 13, weight: .bold, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.text)
                        .lineLimit(2)
                    Text(bridge.mode == .ssh ? "SSH · \(bridge.sshHost)" : "\(bridge.activeModel) · \(bridge.mode.label)")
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

                    Button("Reset WhatsApp Keys") { bridge.clearWhatsAppKeys() }
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(OpenCodeTheme.error)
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
            Text("WaHarness Native · sidecar v\(bridge.sidecarVersion.isEmpty ? "1.2.9" : bridge.sidecarVersion)")
                .font(.system(size: 11, design: .monospaced))
                .foregroundColor(OpenCodeTheme.textSubtle)
        }
        .padding(.horizontal, 14)
        .frame(height: 24)
        .background(OpenCodeTheme.bgBase)
    }

    private func submitInput() {
        let text = inputText
        inputText = ""
        bridge.sendInput(text)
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
            // OpenCode UserMessage Card: bgRaised (#141414) + 3pt left mode accent bar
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
