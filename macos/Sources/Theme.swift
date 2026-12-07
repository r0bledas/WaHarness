import SwiftUI

enum OpenCodeTheme {
    // Exact OpenCode v2 Dark palette
    static let bgBase = Color(hex: 0x080808)
    static let bgRaised = Color(hex: 0x141414)
    static let bgRaisedHigh = Color(hex: 0x202020)
    static let border = Color(hex: 0x2A2A2A)
    static let borderSubtle = Color(hex: 0x1E1E1E)

    static let primary = Color(hex: 0x7699FE)   // Build blue
    static let info = Color(hex: 0x56B6C2)      // Plan teal
    static let success = Color(hex: 0x9EE77A)   // SSH green / connected
    static let warning = Color(hex: 0xF5A742)   // Amber
    static let error = Color(hex: 0xEF6C6C)     // Red
    static let accent = Color(hex: 0xA383E2)    // Purple (/btw)

    static let text = Color.white
    static let textMuted = Color(hex: 0x8E8E93)
    static let textSubtle = Color(hex: 0x525252)

    static let diffAddBg = Color(hex: 0x20303B)
    static let diffAddFg = Color(hex: 0x4FD6BE)
    static let diffDelBg = Color(hex: 0x37222C)
    static let diffDelFg = Color(hex: 0xC53B53)
}

extension Color {
    init(hex: UInt32, alpha: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: alpha)
    }
}
