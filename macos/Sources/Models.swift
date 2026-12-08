import Foundation
import SwiftUI

enum AppMode: String, CaseIterable, Identifiable {
    case build
    case plan
    case ssh
    case web

    var id: String { rawValue }

    var label: String {
        switch self {
        case .build: return "Build"
        case .plan: return "Plan"
        case .ssh: return "SSH"
        case .web: return "Web"
        }
    }

    var accentColor: Color {
        switch self {
        case .build: return OpenCodeTheme.primary
        case .plan: return OpenCodeTheme.info
        case .ssh: return OpenCodeTheme.success
        case .web: return OpenCodeTheme.warning
        }
    }

    var next: AppMode {
        switch self {
        case .build: return .plan
        case .plan: return .ssh
        case .ssh: return .web
        case .web: return .build
        }
    }
}

enum ChatRole: String {
    case user
    case assistant
    case tool
    case btw
    case system
}

struct DiffLine: Identifiable, Hashable {
    let id = UUID()
    let type: String
    let text: String
}

struct ChatMessage: Identifiable {
    let id = UUID()
    let role: ChatRole
    var text: String
    var mode: AppMode = .build
    var model: String = ""
    var duration: Double = 0
    var toolAction: String = ""
    var toolDetail: String = ""
    var toolOk: Bool = true
    var added: Int = 0
    var removed: Int = 0
    var diffPreview: [DiffLine] = []
    var attachments: [String] = []
    var timestamp: Date = Date()
}

struct ModifiedFileStat: Identifiable {
    let id: String
    var added: Int
    var removed: Int
}

struct WebPageSnapshot: Identifiable {
    let id = UUID()
    let url: String
    let title: String
    let html: String
}

final class SessionTab: ObservableObject, Identifiable {
    let id = UUID()
    @Published var title: String
    @Published var messages: [ChatMessage] = []
    @Published var busy: Bool = false
    @Published var unread: Bool = false
    @Published var toolCount: Int = 0
    @Published var modifiedFiles: [String: (added: Int, removed: Int)] = [:]
    @Published var contextFiles: Set<String> = []
    @Published var webHistory: [WebPageSnapshot] = []
    @Published var webHistoryIndex: Int = -1

    var currentWebPage: WebPageSnapshot? {
        guard webHistoryIndex >= 0, webHistoryIndex < webHistory.count else { return nil }
        return webHistory[webHistoryIndex]
    }

    init(title: String = "New session") {
        self.title = title
    }

    var estimatedTokens: Int {
        let chars = messages.reduce(0) { $0 + $1.text.count } + contextFiles.count * 600
        return max(0, chars / 4)
    }
}

struct ModelOption: Identifiable, Hashable {
    let id: String
    let label: String
    let provider: String
}

let MODEL_CATALOG: [ModelOption] = [
    ModelOption(id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)", provider: "Google"),
    ModelOption(id: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)", provider: "Google"),
    ModelOption(id: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)", provider: "Google"),
    ModelOption(id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)", provider: "Google"),
    ModelOption(id: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)", provider: "Google"),
    ModelOption(id: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)", provider: "Google"),
    ModelOption(id: "claude-sonnet-5-5-low", label: "Claude Sonnet 5.5 (Low)", provider: "Anthropic"),
    ModelOption(id: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)", provider: "Anthropic"),
    ModelOption(id: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)", provider: "Anthropic"),
    ModelOption(id: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)", provider: "Anthropic"),
    ModelOption(id: "deepseek-flash", label: "DeepSeek V4.1 Flash (Hermes)", provider: "DeepSeek"),
    ModelOption(id: "deepseek-v4-pro", label: "DeepSeek V4 Pro (Hermes)", provider: "DeepSeek")
]

let SSH_HOST_PRESETS: [(id: String, label: String)] = [
    ("t450", "Lenovo T450 (Local PowerShell)"),
    ("t470", "Lenovo T470 (100.77.73.92)"),
    ("mac", "MacBook Air (Local / mac_rpc)")
]

struct SidecarDiffPayload: Decodable {
    let type: String?
    let text: String?
}

struct SidecarEvent: Decodable {
    let type: String
    let id: String?
    let connected: Bool?
    let jid: String?
    let version: String?
    let loggedOut: Bool?
    let note: String?
    let qr: String?
    let action: String?
    let detail: String?
    let ok: Bool?
    let dur: Double?
    let added: Int?
    let removed: Int?
    let diffPreview: [SidecarDiffPayload]?
    let text: String?
    let model: String?
    let ssh_host: String?
    let ssh_cwd: String?
    let html: String?
    let url: String?
    let title: String?
    let received: Int?
    let total: Int?
    let label: String?
    let stage: String?
    let elapsed: Int?
    let message: String?
    let cmd: String?
    let code: Int?
    let out: String?
    let err: String?
}
