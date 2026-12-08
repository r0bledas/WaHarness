#!/usr/bin/env node

const readline = require("readline");
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const zlib = require("zlib");
const { executeCommand, readFile, writeFile, editFile, undoLastEdit, listDirectory, globFiles, grepFiles } = require("./tools");
const {
    RESET,
    BOLD,
    THEMES,
    visibleLen,
    clipPlain,
    fitAnsi,
    padVisible,
    padSurface,
    canonicalToolName,
    shouldShowSidebar,
    computeSidebarWidth,
    buildTabBarLine,
    buildSidebarLines
} = require("./layout");

const APP_VERSION = "1.3.5";
const CONFIG_DIR = path.join(os.homedir(), ".waharness");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

function loadUserConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8")) || {};
        }
    } catch (_) {}
    return {};
}

function saveUserConfig(cfg) {
    try {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf-8");
    } catch (_) {}
}

function isNewerVersion(latest, current) {
    const a = String(latest || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    const b = String(current || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] || 0) > (b[i] || 0)) return true;
        if ((a[i] || 0) < (b[i] || 0)) return false;
    }
    return false;
}

function fetchLatestReleaseVersion(timeoutMs = 4000) {
    return new Promise((resolve) => {
        const req = https.get(
            "https://api.github.com/repos/r0bledas/WaHarness/tags?per_page=1",
            { headers: { "User-Agent": `WaHarness/${APP_VERSION}` }, timeout: timeoutMs },
            (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    return resolve(null);
                }
                let data = "";
                res.on("data", (chunk) => (data += chunk));
                res.on("end", () => {
                    try {
                        const tags = JSON.parse(data);
                        if (Array.isArray(tags) && tags[0] && tags[0].name) {
                            return resolve(String(tags[0].name).replace(/^v/i, ""));
                        }
                    } catch (_) {}
                    resolve(null);
                });
            }
        );
        req.on("error", () => resolve(null));
        req.on("timeout", () => {
            req.destroy();
            resolve(null);
        });
    });
}

let qrcode = null;
try {
    qrcode = require("qrcode-terminal");
} catch (_) {}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// Clean 3-row geometric OpenCode-style block wordmark (46 cols exact per row: 10 + 2 + 34)
const LOGO_LINES = [
    ["█   █ ▄▀▀▄", "  ", "█  █ ▄▀▀▄ █▀▀▄ █▄ █ █▀▀▀ █▀▀▀ █▀▀▀"],
    ["█ █ █ █▀▀█", "  ", "█▀▀█ █▀▀█ █▀▀▄ █ ▀█ █▀▀  ▀▀▀█ ▀▀▀█"],
    ["▀▄▀▄▀ ▀  ▀", "  ", "▀  ▀ ▀  ▀ ▀  ▀ ▀  ▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀"]
];

const PLACEHOLDERS = [
    "Fix a TODO in the codebase",
    "What is the tech stack of this project?",
    "Explain @package.json or run !git status"
];

const MODEL_CATALOG = [
    { id: "gemini-4-argon-medium", label: "Gemini 4 Argon (Medium)", provider: "Google AGY" },
    { id: "gemini-4-argon-high", label: "Gemini 4 Argon (High)", provider: "Google AGY" },
    { id: "gemini-4-argon-low", label: "Gemini 4 Argon (Low)", provider: "Google AGY" },
    { id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)", provider: "Google AGY" },
    { id: "gemini-4-neon-xhigh", label: "Gemini 4 Neon (XHigh)", provider: "Google AGY" },
    { id: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)", provider: "Google AGY" },
    { id: "gemini-4-neon-low", label: "Gemini 4 Neon (Low)", provider: "Google AGY" },
    { id: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)", provider: "Google AGY" },
    { id: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)", provider: "Google AGY" },
    { id: "gemini-4-carbon-low", label: "Gemini 4 Carbon (Low)", provider: "Google AGY" },
    { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)", provider: "Google AGY" },
    { id: "gemini-4-hydrogen-xhigh", label: "Gemini 4 Hydrogen (XHigh)", provider: "Google AGY" },
    { id: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)", provider: "Google AGY" },
    { id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)", provider: "Google AGY" },
    { id: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)", provider: "Google AGY" },
    { id: "gemini-pro-orchestrator", label: "Orchestrator (Carbon)", provider: "Google AGY" },
    { id: "gemini-pro-orchestrator-argon", label: "Orchestrator (Argon)", provider: "Google AGY" },
    { id: "gemini-3.8-flash-high", label: "Gemini 3.8 Flash (High)", provider: "Google AGY" },
    { id: "gemini-3.8-flash-medium", label: "Gemini 3.8 Flash (Medium)", provider: "Google AGY" },
    { id: "gemini-3.8-flash-low", label: "Gemini 3.8 Flash (Low)", provider: "Google AGY" },
    { id: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)", provider: "Anthropic AGY" },
    { id: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)", provider: "Anthropic AGY" },
    { id: "claude-opus-5-5-low", label: "Claude Opus 5.5 (Low)", provider: "Anthropic AGY" },
    { id: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)", provider: "Anthropic AGY" },
    { id: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)", provider: "Anthropic AGY" },
    { id: "claude-sonnet-5-5-low", label: "Claude Sonnet 5.5 (Low)", provider: "Anthropic AGY" },
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", provider: "Hermes" },
    { id: "deepseek-flash", label: "DeepSeek V4.1 Flash", provider: "Hermes" },
    { id: "gpt-oss-120b-medium", label: "GPT-OSS 120B (Medium)", provider: "OpenAI OSS" }
];

const SLASH_COMMANDS = [
    { cmd: "/models", title: "Switch model", desc: "Open 29-model selector popup" },
    { cmd: "/mode", title: "Cycle Build / Plan / SSH / Web", desc: "Switch Build <-> Plan <-> SSH <-> Web (Shift+Tab)" },
    { cmd: "/web", title: "Toggle Web mode or search/open URL", desc: "Usage: /web [query or https://url]" },
    { cmd: "/home", title: "Web Home (Bing Search)", desc: "Open main Bing search page in Web mode" },
    { cmd: "/back", title: "Web history Back", desc: "Go back to previous page in Web tab history" },
    { cmd: "/forward", title: "Web history Forward", desc: "Go forward in Web tab history" },
    { cmd: "/browser", title: "Open current Web page locally", desc: "Open zero-rate downloaded HTML snapshot in macOS browser" },
    { cmd: "/ssh", title: "Toggle SSH mode or run cmd", desc: "Usage: /ssh (toggle) or /ssh [t450|t470|user@ip] <cmd>" },
    { cmd: "/host", title: "Switch SSH target host", desc: "Usage: /host t450 | t470 | mac | user@ip" },
    { cmd: "/btw", title: "Isolated side question", desc: "Ask a quick question in any mode without losing context" },
    { cmd: "/settings", title: "WaHarness Settings", desc: "Configure model, SSH host, Web Reader/Rich, & reset auth keys" },
    { cmd: "/sidebar", title: "Toggle right sidebar", desc: "Show/hide context & files sidebar (Ctrl+B)" },
    { cmd: "/tab", title: "Manage session tabs", desc: "Usage: /tab new | close | next | prev (Ctrl+N / Ctrl+W)" },
    { cmd: "/rename", title: "Rename chat tab", desc: "Usage: /rename <title>" },
    { cmd: "/theme", title: "Switch theme", desc: "Open live OpenCode v2 theme selector" },
    { cmd: "/new", title: "New session", desc: "Reset isolated T450 session for this workspace" },
    { cmd: "/cd", title: "Change directory", desc: "Usage: /cd <path>" },
    { cmd: "/undo", title: "Undo last edit", desc: "Revert the last agent file edit" },
    { cmd: "/status", title: "Session status", desc: "Inspect tunnel, JID, model & workspace" },
    { cmd: "/update", title: "Check & install updates", desc: "Check latest release & run brew upgrade waharness" },
    { cmd: "/clear", title: "Clear screen", desc: "Clear current view or Web history" },
    { cmd: "/help", title: "Shortcuts & help", desc: "Show commands, Shift+Tab modes, tabs, !shell & @file" },
    { cmd: "/exit", title: "Exit WaHarness", desc: "Abort active stream & quit WaHarness TUI" }
];

function decodeHtmlEntities(str) {
    return String(str || "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&mdash;/gi, "—")
        .replace(/&ndash;/gi, "–")
        .replace(/&middot;|&bull;/gi, "·")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
            try { return String.fromCodePoint(parseInt(hex, 16)); } catch (_) { return ""; }
        })
        .replace(/&#(\d+);/g, (_, dec) => {
            try { return String.fromCodePoint(parseInt(dec, 10)); } catch (_) { return ""; }
        });
}

function htmlToTerminalView(htmlStr, pageUrl = "", pageTitle = "") {
    const raw = String(htmlStr || "");
    const isRich = raw.includes('class="wah-rich-canvas"') || raw.includes("wah-hb");
    let title = pageTitle || "";
    if (!title) {
        const tm = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (tm) title = decodeHtmlEntities(tm[1].replace(/\s+/g, " ").trim());
    }

    const links = [];
    const seenUrls = new Set();
    const resolveHref = (href) => {
        const h = decodeHtmlEntities(String(href || "").trim());
        if (!h || h.startsWith("#") || /^javascript:/i.test(h) || /^mailto:/i.test(h) || /^data:/i.test(h)) {
            return null;
        }
        try {
            if (/^https?:\/\//i.test(h)) return h;
            if (pageUrl && /^https?:\/\//i.test(pageUrl)) return new URL(h, pageUrl).toString();
        } catch (_) {}
        return null;
    };

    let body = raw
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")
        .replace(/<svg[\s\S]*?<\/svg>/gi, "")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
        .replace(/<head[\s\S]*?<\/head>/gi, "");

    body = body.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs, inner) => {
        const hm = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const href = hm ? (hm[1] || hm[2] || hm[3] || "") : "";
        const titleAttrM = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const titleAttr = titleAttrM ? (titleAttrM[1] || titleAttrM[2] || "") : "";
        const textClean = decodeHtmlEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) || decodeHtmlEntities(titleAttr.trim());
        const fullUrl = resolveHref(href);
        if (!fullUrl) return textClean;
        let idx = links.findIndex((l) => l.url === fullUrl);
        if (idx === -1 && links.length < 45 && !seenUrls.has(fullUrl)) {
            seenUrls.add(fullUrl);
            links.push({ url: fullUrl, label: textClean || fullUrl });
            idx = links.length - 1;
        }
        if (idx !== -1) {
            return textClean ? `${textClean} [${idx + 1}]` : `[${idx + 1}]`;
        }
        return textClean;
    });

    body = body
        .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n")
        .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
        .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
        .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|section|article|tr|header|footer|blockquote|pre)>/gi, "\n")
        .replace(/<[^>]+>/g, " ");

    const lines = decodeHtmlEntities(body)
        .split("\n")
        .map((l) => l.replace(/[ \t]+/g, " ").trim())
        .filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""));

    const out = [];
    if (title) out.push(`# ${title}`);
    if (pageUrl) out.push(`URL: ${pageUrl}`);
    out.push("");

    if (isRich && lines.filter(Boolean).length < 6) {
        out.push("Rich HTML Retina 2x Interactive Page downloaded via zero-rate tunnel.");
        out.push("Run /browser to view the full visual WebP + CSS snapshot locally, or follow a link below:");
        out.push("");
    } else {
        out.push(...lines.slice(0, 260));
    }

    if (links.length > 0) {
        out.push("");
        out.push("## Links (type number 1-" + links.length + " in Web mode to open)");
        for (let i = 0; i < Math.min(25, links.length); i++) {
            const lbl = clipPlain(links[i].label || links[i].url, 48);
            const u = clipPlain(links[i].url, 62);
            out.push(`- [${i + 1}] ${lbl} — ${u}`);
        }
    }
    out.push("");
    out.push("Tip: Type a link number (e.g. 1), a new query/URL, /back, /forward, /home, or /browser.");
    return { title: title || pageUrl || "Web Page", text: out.join("\n").trim(), links };
}

function shortPath(p) {
    const home = os.homedir();
    if (p === home) return "~";
    if (p.startsWith(home + path.sep)) return "~" + p.slice(home.length);
    return p;
}

function wrapText(text, maxWidth) {
    const w = Math.max(20, maxWidth);
    const out = [];
    for (const rawLine of String(text || "").replace(/\r\n/g, "\n").split("\n")) {
        if (rawLine.length <= w) {
            out.push(rawLine);
            continue;
        }
        let rem = rawLine;
        while (rem.length > w) {
            let idx = rem.lastIndexOf(" ", w);
            if (idx <= w * 0.3) idx = w;
            out.push(rem.slice(0, idx));
            rem = rem.slice(idx).trimStart();
        }
        if (rem) out.push(rem);
    }
    return out;
}

class WaHarnessTUI {
    constructor() {
        const saved = loadUserConfig();
        this.cwd = process.cwd();
        this.activeModel = saved.model || "gemini-4-argon-medium";
        this.mode = "build"; // "build" | "plan" | "ssh" | "web"
        this.sshHost = saved.sshHost || "t450";
        this.sshCwd = "";
        this.webRichMode = Boolean(saved.webRichMode);
        this.themeName = (saved.theme && THEMES[saved.theme]) ? saved.theme : "opencode";
        this.sidebarMode = saved.sidebarMode || "auto"; // "auto" | "show" | "hide"
        this.updateAvailable = null;
        const WhatsAppTransport = require("./transport");
        this.transport = new WhatsAppTransport();

        this.tabs = [this.createTab()];
        this.activeTabIdx = 0;
        this.inFlightTabIdx = -1;
        this.hitboxes = {
            tabs: [],
            addBtns: [],
            metaRow: -1,
            modeBtn: null,
            modelBtn: null,
            paletteBtn: null,
            sidebarBtn: null,
            modalBounds: null
        };

        this.inputBuffer = "";
        this.cursorPos = 0;
        this.slashIdx = 0;
        this.history = [];
        this.historyIdx = -1;
        this.placeholderIdx = 0;

        this.inFlight = false;
        this.activeReq = null;
        this.completedIds = new Set();
        this.abortedIds = new Set();
        this.pollTimer = null;
        this.pollCount = 0;
        this.spinnerTimer = null;
        this.streamTimer = null;
        this.spinnerFrame = 0;
        this.spinnerStart = 0;
        this.spinnerStatus = "Thinking...";

        this.modal = null;
        this.toast = null;
        this.toastTimer = null;
        this.qrLines = null;
    }

    createTab(title = "New session") {
        return {
            id: Math.random().toString(36).substring(2, 10),
            title,
            cwd: this.cwd,
            messages: [],
            scrollOffset: 0,
            modifiedFiles: new Map(),
            contextFiles: new Set(),
            toolCount: 0,
            busy: false,
            unread: false,
            webHistory: [],
            webHistoryIdx: -1,
            lastLinks: []
        };
    }

    cycleMode() {
        const modes = ["build", "plan", "ssh", "web"];
        this.mode = modes[(modes.indexOf(this.mode) + 1) % modes.length];
        const label = this.mode === "ssh"
            ? `SSH [${this.sshHost}]`
            : (this.mode === "web" ? `WEB (${this.webRichMode ? "Rich HTML" : "Reader"})` : this.mode.toUpperCase());
        this.showToast(`Mode: ${label} (Shift+Tab)`);
    }

    get activeTab() {
        if (!this.tabs[this.activeTabIdx]) {
            this.activeTabIdx = 0;
            if (this.tabs.length === 0) this.tabs.push(this.createTab());
        }
        return this.tabs[this.activeTabIdx];
    }

    get messages() {
        return this.activeTab.messages;
    }

    set messages(val) {
        this.activeTab.messages = val;
    }

    get scrollOffset() {
        return this.activeTab.scrollOffset;
    }

    set scrollOffset(val) {
        this.activeTab.scrollOffset = val;
    }

    openNewTab() {
        const tab = this.createTab();
        this.tabs.push(tab);
        this.activeTabIdx = this.tabs.length - 1;
        this.showToast(`Opened tab ${this.activeTabIdx + 1}`);
    }

    closeCurrentTab() {
        if (this.inFlight && this.inFlightTabIdx === this.activeTabIdx) {
            this.cancelInFlight(true);
        }
        if (this.tabs.length <= 1) {
            this.tabs[0] = this.createTab();
            this.activeTabIdx = 0;
            this.showToast("Reset session to Home");
            return;
        }
        if (this.inFlightTabIdx > this.activeTabIdx) {
            this.inFlightTabIdx -= 1;
        } else if (this.inFlightTabIdx === this.activeTabIdx) {
            this.inFlightTabIdx = -1;
        }
        this.tabs.splice(this.activeTabIdx, 1);
        this.activeTabIdx = Math.max(0, Math.min(this.activeTabIdx, this.tabs.length - 1));
        this.activeTab.unread = false;
        this.showToast(`Switched to tab ${this.activeTabIdx + 1}: ${this.activeTab.title}`);
    }

    switchTab(deltaOrIndex, absolute = false) {
        if (this.tabs.length <= 1) return;
        if (absolute) {
            if (deltaOrIndex >= 0 && deltaOrIndex < this.tabs.length) {
                this.activeTabIdx = deltaOrIndex;
            }
        } else {
            this.activeTabIdx = (this.activeTabIdx + deltaOrIndex + this.tabs.length) % this.tabs.length;
        }
        this.activeTab.unread = false;
        this.render();
    }

    toggleSidebar() {
        const currentlyVisible = shouldShowSidebar(this.cols, this.sidebarMode, this.messages.length > 0 || this.inFlight);
        this.sidebarMode = currentlyVisible ? "hide" : "show";
        this.persistPreferences();
        this.showToast(`Sidebar ${currentlyVisible ? "hidden" : "shown"} (Ctrl+B)`);
    }

    get T() {
        return THEMES[this.themeName] || THEMES.opencode;
    }

    get cols() {
        return Math.max(40, process.stdout.columns || 100);
    }

    get rows() {
        return Math.max(16, process.stdout.rows || 30);
    }

    showToast(msg, durationMs = 2600) {
        if (this.toastTimer) clearTimeout(this.toastTimer);
        this.toast = msg;
        this.render();
        this.toastTimer = setTimeout(() => {
            this.toast = null;
            this.render();
        }, durationMs);
    }

    persistPreferences() {
        saveUserConfig({
            model: this.activeModel,
            sshHost: this.sshHost,
            webRichMode: this.webRichMode,
            theme: this.themeName,
            sidebarMode: this.sidebarMode
        });
    }

    async checkForUpdates(verbose = false) {
        const latest = await fetchLatestReleaseVersion(4000);
        if (latest && isNewerVersion(latest, APP_VERSION)) {
            this.updateAvailable = latest;
            if (verbose) {
                this.showToast(`Update available: v${latest} (run /update to install)`);
            } else {
                this.render();
            }
            return latest;
        }
        if (verbose) {
            this.showToast(latest ? `WaHarness v${APP_VERSION} is up to date.` : "Could not reach GitHub (offline / zero-rate).");
        }
        return null;
    }

    async start() {
        process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[H");
        process.on("exit", () => {
            process.stdout.write("\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l");
        });
        process.on("SIGINT", () => this.cleanupAndExit());
        process.on("SIGTERM", () => this.cleanupAndExit());
        process.on("SIGHUP", () => this.cleanupAndExit());

        this.setupRawInput();
        process.stdout.on("resize", () => this.render());
        this.checkForUpdates(false);

        this.transport.on("qr", (qr) => {
            if (qrcode) {
                qrcode.generate(qr, { small: true }, (str) => {
                    this.qrLines = str.split("\n").filter((l) => l.length > 0);
                    this.render();
                });
            }
        });

        this.transport.on("ready", async ({ isFirst }) => {
            this.qrLines = null;
            if (isFirst) {
                this.render();
            } else if (this.inFlight && this.activeReq) {
                setTimeout(async () => {
                    if (this.inFlight && this.activeReq && this.transport.connected) {
                        try {
                            await this.transport.sendMessage("!WAH_POLL:" + JSON.stringify(this.activeReq));
                        } catch (_) {}
                    }
                }, 800);
            }
        });

        this.transport.on("disconnected", ({ shouldReconnect }) => {
            if (!shouldReconnect) {
                this.showToast("WhatsApp logged out. Run /settings to reset auth keys.", 6000);
            }
            this.render();
        });

        this.transport.on("message", (msg) => this.handleInbound(msg));

        this.transport.on("file_start", ({ caption }) => {
            if (!this.inFlight || !this.activeReq) return;
            try {
                const meta = JSON.parse(caption.substring("!WAH_FILE:".length).trim());
                if (meta.id && (this.abortedIds.has(meta.id) || this.completedIds.has(meta.id))) return;
                const kb = meta.bytes ? ` (${Math.max(1, Math.round(meta.bytes / 1024))} KB)` : "";
                this.updateSpinner(`Downloading zero-rate page${kb}...`);
            } catch (_) {}
        });

        this.transport.on("file", ({ caption, buffer }) => {
            if (!this.inFlight || !this.activeReq) return;
            try {
                const meta = JSON.parse(caption.substring("!WAH_FILE:".length).trim());
                if (meta.id && (this.abortedIds.has(meta.id) || this.completedIds.has(meta.id))) return;
                if (meta.id) this.completedIds.add(meta.id);
                let htmlStr = "";
                try {
                    htmlStr = zlib.gunzipSync(buffer).toString("utf8");
                } catch (_) {
                    htmlStr = buffer.toString("utf8");
                }
                const targetTab = this.tabs[this.inFlightTabIdx] || this.activeTab;
                targetTab.busy = false;
                if (this.inFlightTabIdx !== -1 && this.inFlightTabIdx !== this.activeTabIdx) {
                    targetTab.unread = true;
                }
                this.clearPollTimer();
                this.stopSpinner();
                this.activeReq = null;
                this.inFlight = false;

                const finalUrl = meta.url || "";
                const parsed = htmlToTerminalView(htmlStr, finalUrl, (meta.title || "").replace(/^\[Rich\]\s*/i, ""));
                const snap = {
                    url: finalUrl,
                    title: parsed.title,
                    html: htmlStr,
                    text: parsed.text,
                    links: parsed.links,
                    dur: meta.dur || 0
                };
                if (targetTab.webHistoryIdx < targetTab.webHistory.length - 1) {
                    targetTab.webHistory = targetTab.webHistory.slice(0, targetTab.webHistoryIdx + 1);
                }
                targetTab.webHistory.push(snap);
                targetTab.webHistoryIdx = targetTab.webHistory.length - 1;
                targetTab.lastLinks = parsed.links;
                targetTab.title = clipPlain(parsed.title, 28);
                targetTab.messages.push({
                    role: "assistant",
                    text: parsed.text,
                    model: this.webRichMode ? "web:rich" : "web:reader",
                    dur: meta.dur || 0
                });
                this.render();
            } catch (e) {
                this.clearPollTimer();
                this.stopSpinner();
                this.activeReq = null;
                this.inFlight = false;
                this.messages.push({ role: "system", text: `✗ Web file decode error: ${e.message}` });
                this.render();
            }
        });

        this.transport.on("file_error", ({ error }) => {
            if (!this.inFlight) return;
            this.clearPollTimer();
            this.stopSpinner();
            this.activeReq = null;
            this.inFlight = false;
            this.messages.push({ role: "system", text: `✗ Web download error: ${error}` });
            this.render();
        });

        this.render();
        await this.transport.init();
    }

    cleanupAndExit() {
        const oldId = this.activeReq && this.activeReq.id ? this.activeReq.id : "";
        if (this.spinnerTimer) clearInterval(this.spinnerTimer);
        if (this.pollTimer) clearInterval(this.pollTimer);
        if (this.streamTimer) clearInterval(this.streamTimer);
        const finishExit = () => {
            process.stdout.write("\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l");
            process.exit(0);
        };
        if (oldId && this.transport && this.transport.connected) {
            this.transport
                .sendMessage("!WAH_CMD:" + JSON.stringify({ cmd: "abort", target_id: oldId, cwd: this.cwd }))
                .catch(() => {})
                .finally(() => setTimeout(finishExit, 60));
        } else {
            finishExit();
        }
    }

    getSlashSuggestions() {
        if (!this.inputBuffer.startsWith("/") || this.inputBuffer.includes(" ")) return [];
        const q = this.inputBuffer.toLowerCase();
        return SLASH_COMMANDS.filter(
            (c) => c.cmd.startsWith(q) || c.title.toLowerCase().includes(q.slice(1))
        );
    }

    async handleMouseEvent(btn, x, y, isRelease) {
        if (isRelease) return;

        // Scroll wheel up (64) / down (65)
        if (btn === 64) {
            if (this.modal) {
                await this.handleModalKey("", { name: "up" });
            } else {
                this.scrollOffset += 3;
                this.render();
            }
            return;
        }
        if (btn === 65) {
            if (this.modal) {
                await this.handleModalKey("", { name: "down" });
            } else {
                this.scrollOffset = Math.max(0, this.scrollOffset - 3);
                this.render();
            }
            return;
        }

        // Modal click handling (click outside closes; click inside list selects)
        if (this.modal && btn === 0) {
            const b = this.hitboxes.modalBounds;
            if (b && (x < b.x1 || x > b.x2 || y < b.y1 || y > b.y2)) {
                if (this.modal.type === "theme" && this.modal.prevTheme) {
                    this.themeName = this.modal.prevTheme;
                }
                this.modal = null;
                this.render();
                return;
            }
            if (b && b.listStartRow && y >= b.listStartRow && y < b.listStartRow + b.listVisibleCount) {
                const clickedRel = y - b.listStartRow;
                this.modal.cursor = (b.listStartIdx || 0) + clickedRel;
                await this.handleModalKey("", { name: "return" });
                return;
            }
            return;
        }

        // Row 1: Top Session Tab Bar
        if (y === 1) {
            for (const t of this.hitboxes.tabs || []) {
                if (x >= t.x1 && x <= t.x2) {
                    if (btn === 1 || (btn === 0 && t.closeX > 0 && Math.abs(x - t.closeX) <= 1)) {
                        this.activeTabIdx = t.idx;
                        this.closeCurrentTab();
                    } else if (btn === 0) {
                        this.switchTab(t.idx, true);
                    }
                    return;
                }
            }
            if (btn === 0) {
                for (const a of this.hitboxes.addBtns || []) {
                    if (x >= a.x1 && x <= a.x2) {
                        this.openNewTab();
                        return;
                    }
                }
            }
            return;
        }

        if (btn !== 0) return;

        // Composer Meta Bar (mode / model / ctrl+p commands)
        if (y === this.hitboxes.metaRow) {
            const mBtn = this.hitboxes.modeBtn;
            const modBtn = this.hitboxes.modelBtn;
            const palBtn = this.hitboxes.paletteBtn;
            if (mBtn && x >= mBtn.x1 && x <= mBtn.x2) {
                this.cycleMode();
                return;
            }
            if (modBtn && x >= modBtn.x1 && x <= modBtn.x2) {
                if (this.mode === "web") {
                    this.webRichMode = !this.webRichMode;
                    this.persistPreferences();
                    this.showToast(`Web Engine: ${this.webRichMode ? "Rich HTML (Retina 2x)" : "Reader (Fast Text + Links)"}`);
                } else if (this.mode === "ssh") {
                    const presets = ["t450", "t470", "mac"];
                    this.sshHost = presets[(presets.indexOf(this.sshHost) + 1) % presets.length];
                    this.sshCwd = "";
                    this.persistPreferences();
                    this.showToast(`SSH target set to ${this.sshHost}`);
                } else {
                    this.openModelModal();
                }
                return;
            }
            if (palBtn && x >= palBtn.x1 && x <= palBtn.x2) {
                this.openCommandPaletteModal();
                return;
            }
        }

        // Bottom Footer Bar (sidebar toggle)
        if (y === this.rows && this.hitboxes.sidebarBtn) {
            const sb = this.hitboxes.sidebarBtn;
            if (x >= sb.x1 && x <= sb.x2) {
                this.toggleSidebar();
                return;
            }
        }
    }

    setupRawInput() {
        readline.emitKeypressEvents(process.stdin);
        if (process.stdin.isTTY) {
            process.stdin.setRawMode(true);
        }
        process.stdin.resume();

        // Parse SGR 1006 mouse events (\x1b[<btn;x;yM or m)
        process.stdin.on("data", (chunk) => {
            const s = chunk.toString("utf8");
            if (!s.includes("\x1b[<")) return;
            const re = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
            let m;
            while ((m = re.exec(s)) !== null) {
                const btn = parseInt(m[1], 10);
                const x = parseInt(m[2], 10);
                const y = parseInt(m[3], 10);
                const isRelease = m[4] === "m";
                this.handleMouseEvent(btn, x, y, isRelease);
            }
        });

        process.stdin.on("keypress", async (str, key = {}) => {
            if (key.sequence && key.sequence.startsWith("\x1b[<")) return;
            // Global Ctrl+C
            if (key.ctrl && key.name === "c") {
                if (this.modal) {
                    if (this.modal.type === "theme" && this.modal.prevTheme) {
                        this.themeName = this.modal.prevTheme;
                    }
                    this.modal = null;
                    this.render();
                    return;
                }
                if (this.inFlight) {
                    this.cancelInFlight();
                    return;
                }
                this.cleanupAndExit();
                return;
            }

            // Global Ctrl+P -> Open Centered Command Palette Popup
            if (key.ctrl && key.name === "p") {
                this.openCommandPaletteModal();
                return;
            }

            // Global Ctrl+B -> Toggle Right Sidebar
            if (key.ctrl && key.name === "b") {
                this.toggleSidebar();
                return;
            }

            // Global Ctrl+T or Ctrl+N (when modal closed) -> Open New Session Tab
            if (key.ctrl && (key.name === "t" || (!this.modal && key.name === "n"))) {
                this.openNewTab();
                return;
            }

            // Global Ctrl+W -> Close Current Session Tab (or abort & reset to Home if 1 tab)
            if (key.ctrl && key.name === "w") {
                this.closeCurrentTab();
                return;
            }

            // Global Shift+Tab (\x1b[Z) -> Cycle Build -> Plan -> SSH -> Web seamlessly
            if (!this.modal && (key.sequence === "\x1b[Z" || (key.name === "tab" && key.shift))) {
                this.cycleMode();
                return;
            }

            // Alt+Left / Alt+Right -> Switch Session Tabs
            if (key.meta && key.name === "left") {
                this.switchTab(-1);
                return;
            }
            if (key.meta && key.name === "right") {
                this.switchTab(1);
                return;
            }

            // 1. Centered Modal Popup active
            if (this.modal) {
                await this.handleModalKey(str, key);
                return;
            }

            // 2. Turn in-flight
            if (this.inFlight) {
                if (key.name === "escape") {
                    this.cancelInFlight();
                } else if (key.name === "pageup") {
                    this.scrollOffset += 6;
                    this.render();
                } else if (key.name === "pagedown") {
                    this.scrollOffset = Math.max(0, this.scrollOffset - 6);
                    this.render();
                }
                return;
            }

            // 3. Inline slash autocomplete navigation
            const slashMatches = this.getSlashSuggestions();

            if (key.name === "tab") {
                if (slashMatches.length > 0) {
                    const pick = slashMatches[this.slashIdx % slashMatches.length];
                    this.inputBuffer = ["/cd", "/web", "/ssh", "/host", "/btw", "/rename"].includes(pick.cmd) ? `${pick.cmd} ` : pick.cmd;
                    this.cursorPos = this.inputBuffer.length;
                    this.slashIdx = 0;
                    this.render();
                    return;
                }
                this.cycleMode();
                return;
            }

            if (key.name === "escape") {
                if (this.inputBuffer.length > 0) {
                    this.inputBuffer = "";
                    this.cursorPos = 0;
                    this.slashIdx = 0;
                    this.render();
                }
                return;
            }

            if (key.name === "pageup") {
                this.scrollOffset += 6;
                this.render();
                return;
            }
            if (key.name === "pagedown") {
                this.scrollOffset = Math.max(0, this.scrollOffset - 6);
                this.render();
                return;
            }

            if (key.name === "up") {
                if (slashMatches.length > 0) {
                    this.slashIdx = (this.slashIdx - 1 + slashMatches.length) % slashMatches.length;
                    this.render();
                    return;
                }
                if (this.history.length > 0 && this.historyIdx < this.history.length - 1) {
                    this.historyIdx++;
                    this.inputBuffer = this.history[this.history.length - 1 - this.historyIdx];
                    this.cursorPos = this.inputBuffer.length;
                    this.render();
                }
                return;
            }

            if (key.name === "down") {
                if (slashMatches.length > 0) {
                    this.slashIdx = (this.slashIdx + 1) % slashMatches.length;
                    this.render();
                    return;
                }
                if (this.historyIdx > 0) {
                    this.historyIdx--;
                    this.inputBuffer = this.history[this.history.length - 1 - this.historyIdx];
                    this.cursorPos = this.inputBuffer.length;
                    this.render();
                } else if (this.historyIdx === 0) {
                    this.historyIdx = -1;
                    this.inputBuffer = "";
                    this.cursorPos = 0;
                    this.render();
                }
                return;
            }

            if (key.name === "left") {
                if (this.cursorPos > 0) {
                    this.cursorPos--;
                    this.render();
                }
                return;
            }

            if (key.name === "right") {
                if (this.cursorPos < this.inputBuffer.length) {
                    this.cursorPos++;
                    this.render();
                }
                return;
            }

            if (key.ctrl && key.name === "a") {
                this.cursorPos = 0;
                this.render();
                return;
            }

            if (key.ctrl && key.name === "e") {
                this.cursorPos = this.inputBuffer.length;
                this.render();
                return;
            }

            if (key.ctrl && key.name === "u") {
                this.inputBuffer = "";
                this.cursorPos = 0;
                this.slashIdx = 0;
                this.render();
                return;
            }

            if (key.name === "backspace") {
                if (this.cursorPos > 0) {
                    this.inputBuffer =
                        this.inputBuffer.slice(0, this.cursorPos - 1) +
                        this.inputBuffer.slice(this.cursorPos);
                    this.cursorPos--;
                    this.slashIdx = 0;
                    this.render();
                }
                return;
            }

            if (key.name === "delete") {
                if (this.cursorPos < this.inputBuffer.length) {
                    this.inputBuffer =
                        this.inputBuffer.slice(0, this.cursorPos) +
                        this.inputBuffer.slice(this.cursorPos + 1);
                    this.slashIdx = 0;
                    this.render();
                }
                return;
            }

            if (key.name === "return" || key.name === "enter") {
                let submitted = this.inputBuffer.trim();
                if (slashMatches.length > 0 && !submitted.includes(" ")) {
                    const pick = slashMatches[this.slashIdx % slashMatches.length];
                    if (pick.cmd === "/cd") {
                        this.inputBuffer = "/cd ";
                        this.cursorPos = this.inputBuffer.length;
                        this.slashIdx = 0;
                        this.render();
                        return;
                    }
                    submitted = pick.cmd;
                }

                this.inputBuffer = "";
                this.cursorPos = 0;
                this.slashIdx = 0;
                this.historyIdx = -1;
                if (!submitted) {
                    this.render();
                    return;
                }
                this.history.push(submitted);
                this.scrollOffset = 0;

                if (submitted.startsWith("!") && submitted.length > 1) {
                    await this.runLocalShell(submitted.slice(1).trim());
                    return;
                }

                if (submitted.startsWith("/")) {
                    const firstTok = submitted.split(/\s+/)[0];
                    const isUnixPathInSsh = this.mode === "ssh" && firstTok.split("/").length > 2;
                    if (!isUnixPathInSsh) {
                        await this.handleSlashCommand(submitted);
                        return;
                    }
                }

                // In Web mode, typing a link number (e.g. "1" or "12") opens that numbered link directly
                if (this.mode === "web" && /^\d+$/.test(submitted)) {
                    const linkIdx = parseInt(submitted, 10) - 1;
                    const links = this.activeTab.lastLinks || [];
                    if (linkIdx >= 0 && linkIdx < links.length) {
                        await this.dispatchPrompt(links[linkIdx].url, { mode: "web" });
                        return;
                    }
                }

                await this.dispatchPrompt(submitted);
                return;
            }

            if (str && !key.ctrl && !key.meta) {
                const clean = str.replace(/[\r\n\t]/g, " ");
                if (clean) {
                    this.inputBuffer =
                        this.inputBuffer.slice(0, this.cursorPos) +
                        clean +
                        this.inputBuffer.slice(this.cursorPos);
                    this.cursorPos += clean.length;
                    this.slashIdx = 0;
                    this.render();
                }
            }
        });
    }

    // ──────────────────────────────────────────────────────────────────────────
    // CENTERED POPUP MODALS
    // ──────────────────────────────────────────────────────────────────────────

    openModelModal() {
        const idx = Math.max(0, MODEL_CATALOG.findIndex((m) => m.id === this.activeModel));
        this.modal = {
            type: "model",
            title: "Select Model",
            subtitle: `${MODEL_CATALOG.length} live T450 models`,
            query: "",
            cursor: idx
        };
        this.render();
    }

    openCommandPaletteModal() {
        this.modal = {
            type: "command",
            title: "Command Palette",
            subtitle: "WaHarness",
            query: "",
            cursor: 0
        };
        this.render();
    }

    openThemeModal() {
        const keys = Object.keys(THEMES);
        const idx = Math.max(0, keys.indexOf(this.themeName));
        this.modal = {
            type: "theme",
            title: "Select Theme",
            subtitle: "Live preview",
            query: "",
            cursor: idx,
            prevTheme: this.themeName
        };
        this.render();
    }

    openSettingsModal(cursor = 0, confirmReset = false) {
        this.modal = {
            type: "settings",
            title: "WaHarness Settings",
            subtitle: "Saved in ~/.waharness/config.json",
            query: "",
            cursor,
            confirmReset
        };
        this.render();
    }

    openInfoModal(title, lines) {
        this.modal = {
            type: "info",
            title,
            lines
        };
        this.render();
    }

    getModalItems() {
        if (!this.modal) return [];
        const q = (this.modal.query || "").toLowerCase().trim();
        if (this.modal.type === "model") {
            const list = MODEL_CATALOG.map((m) => ({
                id: m.id,
                title: m.id,
                desc: m.label,
                badge: m.provider,
                active: m.id === this.activeModel
            }));
            if (!q) return list;
            return list.filter(
                (it) =>
                    it.title.toLowerCase().includes(q) ||
                    it.desc.toLowerCase().includes(q) ||
                    it.badge.toLowerCase().includes(q)
            );
        }
        if (this.modal.type === "command") {
            const list = SLASH_COMMANDS.map((c) => ({
                id: c.cmd,
                title: c.cmd,
                desc: c.desc,
                badge: "",
                active: false
            }));
            if (!q) return list;
            return list.filter(
                (it) => it.title.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q)
            );
        }
        if (this.modal.type === "theme") {
            const list = Object.entries(THEMES).map(([k, v]) => ({
                id: k,
                title: k,
                desc: v.name,
                badge: "",
                active: k === this.themeName
            }));
            if (!q) return list;
            return list.filter(
                (it) => it.title.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q)
            );
        }
        if (this.modal.type === "settings") {
            const list = [
                {
                    id: "model",
                    title: "Default LLM Model",
                    desc: `${this.activeModel} (Enter to pick)`,
                    active: true
                },
                {
                    id: "ssh_host",
                    title: "Default SSH Host",
                    desc: `${this.sshHost} (Enter to cycle t450 / t470 / mac)`,
                    active: true
                },
                {
                    id: "web_rich",
                    title: "Web Engine Mode",
                    desc: this.webRichMode ? "Rich HTML (Retina 2x Snapshot)" : "Reader (Fast Text + Numbered Links)",
                    active: this.webRichMode
                },
                {
                    id: "sidebar",
                    title: "Right Sidebar",
                    desc: `Mode: ${this.sidebarMode.toUpperCase()} (Enter to cycle auto / show / hide)`,
                    active: this.sidebarMode !== "hide"
                },
                {
                    id: "theme",
                    title: "Color Theme",
                    desc: `${this.T.name} (Enter to pick)`,
                    active: true
                },
                {
                    id: "reset_keys",
                    title: this.modal.confirmReset ? "CONFIRM RESET KEYS?" : "Reset WhatsApp Auth Keys",
                    desc: this.modal.confirmReset
                        ? "Press Enter again to wipe ~/.waharness/auth_info & re-pair"
                        : "Clear Baileys session keys and display fresh QR",
                    active: false
                }
            ];
            if (!q) return list;
            return list.filter(
                (it) => it.title.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q)
            );
        }
        return [];
    }

    async handleModalKey(str, key) {
        if (!this.modal) return;

        if (this.modal.type === "info") {
            if (key.name === "escape" || key.name === "return" || key.name === "enter" || key.name === "space") {
                this.modal = null;
                this.render();
            }
            return;
        }

        const items = this.getModalItems();

        if (key.name === "escape") {
            if (this.modal.type === "theme" && this.modal.prevTheme) {
                this.themeName = this.modal.prevTheme;
            }
            this.modal = null;
            this.render();
            return;
        }

        if (key.name === "up" || (key.ctrl && key.name === "p")) {
            if (items.length > 0) {
                this.modal.cursor = (this.modal.cursor - 1 + items.length) % items.length;
                if (this.modal.type === "theme" && items[this.modal.cursor]) {
                    this.themeName = items[this.modal.cursor].id;
                }
                this.render();
            }
            return;
        }

        if (key.name === "down" || (key.ctrl && key.name === "n")) {
            if (items.length > 0) {
                this.modal.cursor = (this.modal.cursor + 1) % items.length;
                if (this.modal.type === "theme" && items[this.modal.cursor]) {
                    this.themeName = items[this.modal.cursor].id;
                }
                this.render();
            }
            return;
        }

        if (key.name === "pageup" || key.name === "left") {
            if (items.length > 0) {
                this.modal.cursor = Math.max(0, this.modal.cursor - 8);
                this.render();
            }
            return;
        }

        if (key.name === "pagedown" || key.name === "right") {
            if (items.length > 0) {
                this.modal.cursor = Math.min(items.length - 1, this.modal.cursor + 8);
                this.render();
            }
            return;
        }

        if (key.name === "return" || key.name === "enter") {
            const picked = items[this.modal.cursor];
            const type = this.modal.type;
            const confirmWasSet = Boolean(this.modal.confirmReset);
            this.modal = null;
            if (picked) {
                if (type === "model") {
                    this.activeModel = picked.id;
                    this.persistPreferences();
                    this.showToast(`Model switched to ${picked.id}`);
                } else if (type === "theme") {
                    this.themeName = picked.id;
                    this.persistPreferences();
                    this.showToast(`Theme set to ${THEMES[picked.id].name}`);
                } else if (type === "command") {
                    if (picked.id === "/cd") {
                        this.inputBuffer = "/cd ";
                        this.cursorPos = this.inputBuffer.length;
                        this.render();
                        return;
                    }
                    await this.handleSlashCommand(picked.id);
                    return;
                } else if (type === "settings") {
                    const curIdx = items.indexOf(picked);
                    if (picked.id === "model") {
                        this.openModelModal();
                        return;
                    } else if (picked.id === "theme") {
                        this.openThemeModal();
                        return;
                    } else if (picked.id === "ssh_host") {
                        const hosts = ["t450", "t470", "mac"];
                        this.sshHost = hosts[(hosts.indexOf(this.sshHost) + 1) % hosts.length];
                        this.sshCwd = "";
                        this.persistPreferences();
                        this.openSettingsModal(curIdx, false);
                        return;
                    } else if (picked.id === "web_rich") {
                        this.webRichMode = !this.webRichMode;
                        this.persistPreferences();
                        this.openSettingsModal(curIdx, false);
                        return;
                    } else if (picked.id === "sidebar") {
                        const modes = ["auto", "show", "hide"];
                        this.sidebarMode = modes[(modes.indexOf(this.sidebarMode) + 1) % modes.length];
                        this.persistPreferences();
                        this.openSettingsModal(curIdx, false);
                        return;
                    } else if (picked.id === "reset_keys") {
                        if (!confirmWasSet) {
                            this.openSettingsModal(curIdx, true);
                            return;
                        }
                        try {
                            const authDir = path.join(CONFIG_DIR, "auth_info");
                            if (fs.existsSync(authDir)) {
                                fs.rmSync(authDir, { recursive: true, force: true });
                            }
                            this.showToast("Auth keys cleared. Generating fresh WhatsApp QR...", 5000);
                            await this.transport.init();
                        } catch (e) {
                            this.showToast(`Failed to clear keys: ${e.message}`, 5000);
                        }
                        this.render();
                        return;
                    }
                }
            }
            this.render();
            return;
        }

        if (key.name === "backspace") {
            if (this.modal.query.length > 0) {
                this.modal.query = this.modal.query.slice(0, -1);
                this.modal.cursor = 0;
                this.render();
            }
            return;
        }

        if (str && !key.ctrl && !key.meta && /^[\x20-\x7E]$/.test(str)) {
            this.modal.query += str;
            this.modal.cursor = 0;
            this.render();
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // PSEUDO-STREAMING & SPINNER ENGINE
    // ──────────────────────────────────────────────────────────────────────────

    startSpinner(statusText = "Thinking...") {
        this.stopSpinner();
        this.spinnerStatus = statusText;
        this.spinnerStart = Date.now();
        this.spinnerFrame = 0;
        this.spinnerTimer = setInterval(() => {
            this.spinnerFrame++;
            this.render();
        }, 90);
        this.render();
    }

    updateSpinner(statusText) {
        this.spinnerStatus = statusText;
        this.render();
    }

    stopSpinner() {
        if (this.spinnerTimer) {
            clearInterval(this.spinnerTimer);
            this.spinnerTimer = null;
        }
    }

    cancelInFlight(silent = false) {
        if (!this.inFlight) return;
        this.clearPollTimer();
        this.stopSpinner();
        const oldId = this.activeReq && this.activeReq.id ? this.activeReq.id : "";
        if (oldId) {
            this.completedIds.add(oldId);
            this.abortedIds.add(oldId);
        }
        if (this.chunkBuffers) this.chunkBuffers.clear();
        this.activeReq = null;
        this.inFlight = false;
        const tab = this.tabs[this.inFlightTabIdx] || this.activeTab;
        tab.busy = false;
        if (oldId && this.transport && this.transport.connected) {
            this.transport
                .sendMessage("!WAH_CMD:" + JSON.stringify({ cmd: "abort", target_id: oldId, cwd: this.cwd }))
                .catch(() => {});
        }
        if (!silent) {
            this.messages.push({ role: "system", text: "✗ Turn cancelled by user." });
            this.render();
        }
    }

    clearPollTimer() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    startPollWatchdog() {
        this.clearPollTimer();
        this.pollCount = 0;
        this.pollTimer = setInterval(async () => {
            if (!this.inFlight || !this.activeReq || !this.transport.connected) return;
            this.pollCount += 1;
            if (this.pollCount > 2) {
                this.clearPollTimer();
                return;
            }
            try {
                await this.transport.sendMessage("!WAH_POLL:" + JSON.stringify(this.activeReq));
            } catch (_) {}
        }, 28000);
    }

    pseudoStreamAssistantMessage(fullText, model, dur) {
        if (this.streamTimer) clearInterval(this.streamTimer);
        const text = String(fullText || "").trim();
        const msgObj = {
            role: "assistant",
            text: "",
            model: model || this.activeModel,
            dur: dur || 0,
            streaming: true
        };
        this.messages.push(msgObj);

        if (text.length <= 40) {
            msgObj.text = text;
            msgObj.streaming = false;
            this.inFlight = false;
            this.render();
            return;
        }

        const totalFrames = 26;
        const step = Math.max(12, Math.ceil(text.length / totalFrames));
        let pos = 0;

        this.streamTimer = setInterval(() => {
            pos = Math.min(text.length, pos + step);
            msgObj.text = text.slice(0, pos);
            this.scrollOffset = 0;
            if (pos >= text.length) {
                clearInterval(this.streamTimer);
                this.streamTimer = null;
                msgObj.streaming = false;
                this.inFlight = false;
            }
            this.render();
        }, 26);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SLASH COMMANDS & AGENT DISPATCH
    // ──────────────────────────────────────────────────────────────────────────

    findModelByQuery(query) {
        const q = String(query || "").trim().toLowerCase();
        if (!q) return null;
        if (q === "agy" || q === "default") return MODEL_CATALOG[0];
        if (q === "hermes" || q === "deepseek") return MODEL_CATALOG.find((m) => m.id === "deepseek-v4-pro");
        if (/^\d+$/.test(q)) {
            const idx = parseInt(q, 10) - 1;
            if (idx >= 0 && idx < MODEL_CATALOG.length) return MODEL_CATALOG[idx];
        }
        const exact = MODEL_CATALOG.find((m) => m.id.toLowerCase() === q);
        if (exact) return exact;
        return MODEL_CATALOG.find(
            (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)
        );
    }

    async handleSlashCommand(cmd) {
        const parts = cmd.trim().split(/\s+/);
        const action = parts[0].toLowerCase().replace(/\.+$/, "");
        const arg = parts.slice(1).join(" ").trim();

        switch (action) {
            case "/model":
            case "/models":
                if (arg) {
                    const matched = this.findModelByQuery(arg);
                    if (matched) {
                        this.activeModel = matched.id;
                        this.persistPreferences();
                        this.showToast(`Switched model to ${matched.id}`);
                    } else {
                        this.activeModel = arg;
                        this.persistPreferences();
                        this.showToast(`Switched model to ${arg}`);
                    }
                } else {
                    this.openModelModal();
                }
                break;

            case "/theme":
            case "/themes":
                if (arg && THEMES[arg.toLowerCase()]) {
                    this.themeName = arg.toLowerCase();
                    this.persistPreferences();
                    this.showToast(`Theme switched to ${this.T.name}`);
                } else {
                    this.openThemeModal();
                }
                break;

            case "/update":
                if (arg.toLowerCase() === "check") {
                    this.showToast("Checking GitHub for updates...");
                    await this.checkForUpdates(true);
                    return;
                }
                this.inFlight = true;
                this.startSpinner("Updating WaHarness via Homebrew (brew update && brew upgrade waharness)...");
                const updRes = await executeCommand("brew update && brew upgrade waharness", this.cwd, 180);
                this.stopSpinner();
                this.inFlight = false;
                if (updRes.code === 0) {
                    this.updateAvailable = null;
                    this.showToast("Upgrade complete! Run /exit then waharness to use the new version.", 5000);
                } else {
                    const errMsg = (updRes.err || updRes.out || "Upgrade failed").split("\n")[0];
                    this.showToast(`Update failed: ${clipPlain(errMsg, 55)}`, 5000);
                }
                this.render();
                break;

            case "/settings":
            case "/setting":
            case "/config":
                this.openSettingsModal();
                break;

            case "/mode":
            case "/plan":
            case "/build":
                if (action === "/plan" || arg.toLowerCase() === "plan") {
                    this.mode = "plan";
                    if (action === "/plan" && arg && arg.toLowerCase() !== "plan") {
                        await this.dispatchPrompt(arg, { mode: "plan" });
                        return;
                    }
                } else if (action === "/build" || arg.toLowerCase() === "build") {
                    this.mode = "build";
                    if (action === "/build" && arg && arg.toLowerCase() !== "build") {
                        await this.dispatchPrompt(arg, { mode: "build" });
                        return;
                    }
                } else if (arg.toLowerCase() === "ssh") {
                    this.mode = "ssh";
                } else if (arg.toLowerCase() === "web") {
                    this.mode = "web";
                } else {
                    this.cycleMode();
                    return;
                }
                this.showToast(`Mode: ${this.mode === "ssh" ? `SSH [${this.sshHost}]` : (this.mode === "web" ? `WEB (${this.webRichMode ? "Rich HTML" : "Reader"})` : this.mode.toUpperCase())}`);
                break;

            case "/web":
                if (!arg) {
                    this.mode = this.mode === "web" ? "build" : "web";
                    this.showToast(
                        this.mode === "web"
                            ? `WEB mode ON (${this.webRichMode ? "Rich HTML" : "Reader"}) — enter a search query or URL`
                            : "Switched mode back to BUILD"
                    );
                } else {
                    this.mode = "web";
                    await this.dispatchPrompt(arg, { mode: "web" });
                }
                break;

            case "/home":
                this.mode = "web";
                await this.dispatchPrompt("https://www.bing.com", { mode: "web" });
                break;

            case "/back": {
                const tab = this.activeTab;
                if (tab.webHistoryIdx > 0) {
                    tab.webHistoryIdx -= 1;
                    const snap = tab.webHistory[tab.webHistoryIdx];
                    tab.lastLinks = snap.links || [];
                    tab.title = clipPlain(snap.title, 28);
                    tab.messages.push({ role: "assistant", text: snap.text, model: "web:history", dur: 0 });
                    this.scrollOffset = 0;
                    this.render();
                } else {
                    this.showToast("No earlier Web history in this tab.");
                }
                break;
            }

            case "/forward": {
                const tab = this.activeTab;
                if (tab.webHistoryIdx + 1 < tab.webHistory.length) {
                    tab.webHistoryIdx += 1;
                    const snap = tab.webHistory[tab.webHistoryIdx];
                    tab.lastLinks = snap.links || [];
                    tab.title = clipPlain(snap.title, 28);
                    tab.messages.push({ role: "assistant", text: snap.text, model: "web:history", dur: 0 });
                    this.scrollOffset = 0;
                    this.render();
                } else {
                    this.showToast("No forward Web history in this tab.");
                }
                break;
            }

            case "/browser":
            case "/open": {
                if (action === "/open" && /^\d+$/.test(arg)) {
                    const lIdx = parseInt(arg, 10) - 1;
                    const links = this.activeTab.lastLinks || [];
                    if (lIdx >= 0 && lIdx < links.length) {
                        this.mode = "web";
                        await this.dispatchPrompt(links[lIdx].url, { mode: "web" });
                        return;
                    }
                }
                const tab = this.activeTab;
                const snap = tab.webHistory[tab.webHistoryIdx];
                if (!snap || !snap.html) {
                    this.showToast("No downloaded Web snapshot in this tab yet. Run /web <query> first.");
                    break;
                }
                const tmpHtml = path.join(os.tmpdir(), "waharness_page.html");
                try {
                    fs.writeFileSync(tmpHtml, snap.html, "utf8");
                    const opener = process.platform === "darwin" ? `open "${tmpHtml}"` : (process.platform === "win32" ? `start "" "${tmpHtml}"` : `xdg-open "${tmpHtml}"`);
                    await executeCommand(opener, this.cwd, 10);
                    this.showToast(`Opened offline zero-rate snapshot: ${tmpHtml}`);
                } catch (e) {
                    this.showToast(`Failed to open snapshot: ${e.message}`);
                }
                break;
            }

            case "/ssh":
                if (!arg) {
                    this.mode = this.mode === "ssh" ? "build" : "ssh";
                    this.showToast(
                        this.mode === "ssh"
                            ? `SSH mode ON [${this.sshHost}] — type commands directly (/host to switch)`
                            : "Switched mode back to BUILD"
                    );
                } else {
                    const sshParts = arg.split(/\s+/);
                    let targetHost = this.sshHost;
                    let sshCmd = arg;
                    if (
                        sshParts.length > 1 &&
                        (["t450", "t470", "mac"].includes(sshParts[0].toLowerCase()) || sshParts[0].includes("@"))
                    ) {
                        targetHost = sshParts[0];
                        sshCmd = arg.slice(sshParts[0].length).trim();
                    }
                    await this.dispatchPrompt(sshCmd, { mode: "ssh", sshHost: targetHost });
                }
                break;

            case "/host":
            case "/hosts":
                if (!arg) {
                    this.showToast(`SSH host: ${this.sshHost} (${this.sshCwd || "~"}) — /host t450 | t470 | mac | user@ip`, 4500);
                } else {
                    this.sshHost = arg.trim();
                    this.sshCwd = "";
                    this.persistPreferences();
                    this.showToast(`SSH target set to ${this.sshHost}`);
                }
                break;

            case "/btw": {
                const btwId = "btw_" + Math.random().toString(36).substring(2, 8);
                const q = arg || "?";
                this.activeTab.messages.push({
                    role: "user",
                    text: `/btw ${q}`,
                    mode: "plan",
                    attachments: []
                });
                this.showToast("Asking /btw in background...");
                this.render();
                try {
                    if (await this.waitForConnection(5000)) {
                        await this.transport.sendMessage(
                            "!WAH_CMD:" + JSON.stringify({ cmd: "btw", id: btwId, question: q, cwd: this.cwd })
                        );
                    } else {
                        this.activeTab.messages.push({ role: "system", text: "✗ Tunnel offline for /btw." });
                        this.render();
                    }
                } catch (e) {
                    this.activeTab.messages.push({ role: "system", text: `✗ /btw failed: ${e.message}` });
                    this.render();
                }
                break;
            }

            case "/sidebar":
                if (arg.toLowerCase() === "auto") {
                    this.sidebarMode = "auto";
                    this.persistPreferences();
                    this.showToast("Sidebar set to AUTO (visible > 120 cols)");
                } else {
                    this.toggleSidebar();
                }
                break;

            case "/tab": {
                const sub = (arg || "").trim().toLowerCase();
                if (!sub || sub === "new") {
                    this.openNewTab();
                } else if (sub === "close") {
                    this.closeCurrentTab();
                } else if (sub === "next") {
                    this.switchTab(1);
                } else if (sub === "prev" || sub === "previous") {
                    this.switchTab(-1);
                } else if (/^\d+$/.test(sub)) {
                    const idx = parseInt(sub, 10) - 1;
                    this.switchTab(idx, true);
                } else {
                    this.showToast("Usage: /tab new | close | next | prev | <number>");
                }
                break;
            }

            case "/rename":
                if (!arg) {
                    this.showToast(`Current tab: "${this.activeTab.title}" (Usage: /rename <title>)`);
                } else {
                    this.activeTab.title = arg.trim();
                    this.showToast(`Renamed tab to "${this.activeTab.title}"`);
                }
                break;

            case "/cd":
                if (!arg) {
                    this.showToast(`Workspace: ${shortPath(this.cwd)} (Usage: /cd <path>)`);
                    return;
                }
                const expanded = arg.startsWith("~") ? path.join(os.homedir(), arg.slice(1)) : arg;
                const targetDir = path.isAbsolute(expanded) ? expanded : path.resolve(this.cwd, expanded);
                if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
                    this.showToast(`Directory not found: ${targetDir}`);
                    return;
                }
                this.cwd = targetDir;
                process.chdir(targetDir);
                this.showToast(`Workspace changed to ${shortPath(this.cwd)}`);
                break;

            case "/undo":
                const undoRes = undoLastEdit();
                this.showToast(undoRes.ok ? undoRes.message : undoRes.error);
                break;

            case "/status":
                this.openInfoModal("Session Status", [
                    `Tunnel     : ${this.transport.connected ? "Connected (Zero-Rate WhatsApp)" : "Reconnecting..."}`,
                    `Target JID : ${this.transport.targetChat || "self-chat"} (!WAH_ isolated)`,
                    this.mode === "ssh"
                        ? `SSH Target : ${this.sshHost} (${this.sshCwd || "~"})`
                        : `Model      : ${this.activeModel}`,
                    `Mode       : ${this.mode.toUpperCase()} (${this.mode === "ssh" ? `Tunnel SSH -> ${this.sshHost} ${this.sshCwd || "~"}` : (this.mode === "plan" ? "Read-only" : "Read/Write")})`,
                    `Theme      : ${this.T.name}`,
                    `Workspace  : ${this.cwd}`,
                    `Auth Path  : ${this.transport.authDir}`,
                    `Messages   : ${this.messages.length} in current view`
                ]);
                break;

            case "/help":
                this.openInfoModal("OpenCode Shortcuts & Commands", [
                    "Shift+Tab / Tab: Cycle Build -> Plan -> SSH -> Web mode",
                    "Ctrl+P         : Open centered Command Palette popup",
                    "Ctrl+B         : Toggle right sidebar (seamless across all 4 modes)",
                    "Ctrl+N / T / W : Open new session tab / close tab (or reset Home)",
                    "Alt+Left/Right : Switch between open session tabs",
                    "/settings      : Configure model, SSH host, Web Reader/Rich, & auth keys",
                    "/web [query]   : Zero-rate Bing/Wikipedia search & web reader (/home /back /browser)",
                    "/ssh [cmd]     : Toggle Tunnel SSH mode or run cmd on T450/T470/Mac",
                    "/btw <question>: Isolated side question in any mode (including Web & SSH)",
                    "!<command>     : Execute local shell command (!git status)",
                    "@<filepath>    : Attach local file into prompt (@app.js)",
                    "PgUp / PgDn    : Scroll conversation history (or mouse wheel)",
                    "Esc            : Dismiss popup or abort active remote stream"
                ]);
                break;

            case "/clear":
                this.messages = [];
                if (this.mode === "web") {
                    this.activeTab.webHistory = [];
                    this.activeTab.webHistoryIdx = -1;
                    this.activeTab.lastLinks = [];
                }
                this.scrollOffset = 0;
                this.render();
                break;

            case "/new":
                this.messages = [];
                this.scrollOffset = 0;
                if (!this.transport.connected) {
                    this.showToast("Cleared local view (tunnel offline).");
                    return;
                }
                const reqId = Math.random().toString(36).substring(2, 10);
                this.inFlight = true;
                this.activeReq = { id: reqId, cmd: "new", cwd: this.cwd };
                this.startSpinner("Resetting isolated T450 workspace session...");
                await this.transport.sendMessage("!WAH_CMD:" + JSON.stringify(this.activeReq));
                break;

            case "/exec":
                if (arg) await this.runLocalShell(arg);
                break;

            case "/exit":
            case "/quit":
                this.cleanupAndExit();
                break;

            default:
                this.openCommandPaletteModal();
                break;
        }
    }

    async runLocalShell(localCmd) {
        this.messages.push({ role: "user", text: `!${localCmd}`, mode: "shell" });
        this.inFlight = true;
        this.startSpinner(`Running local shell: ${localCmd}`);
        const res = await executeCommand(localCmd, this.cwd);
        this.stopSpinner();
        this.inFlight = false;
        const out = [res.out ? res.out.trimEnd() : "", res.err ? res.err.trimEnd() : ""].filter(Boolean).join("\n");
        this.messages.push({
            role: "tool",
            action: "shell",
            detail: localCmd,
            dur: res.dur,
            ok: res.code === 0,
            output: out ? out.split("\n").slice(0, 18) : []
        });
        this.render();
    }

    getTopLevelFiles() {
        try {
            return fs.readdirSync(this.cwd).slice(0, 40);
        } catch (_) {
            return [];
        }
    }

    resolveInlineMentions(promptText) {
        const attachments = {};
        const regex = /(?:^|\s)@([A-Za-z0-9_./-]+)/g;
        let match;
        while ((match = regex.exec(promptText)) !== null) {
            const rel = match[1];
            const full = path.isAbsolute(rel) ? rel : path.join(this.cwd, rel);
            try {
                if (fs.existsSync(full) && fs.statSync(full).isFile()) {
                    const content = fs.readFileSync(full, "utf-8");
                    attachments[rel] = content.length > 8000
                        ? content.slice(0, 8000) + "\n...[truncated]..."
                        : content;
                }
            } catch (_) {}
        }
        return attachments;
    }

    async waitForConnection(maxWaitMs = 8000) {
        const start = Date.now();
        while (!this.transport.connected && Date.now() - start < maxWaitMs) {
            await new Promise((r) => setTimeout(r, 250));
        }
        return this.transport.connected;
    }

    async dispatchPrompt(userPrompt, overrideOpts = null) {
        const effectiveMode = (overrideOpts && overrideOpts.mode) || this.mode;
        const effectiveHost = (overrideOpts && overrideOpts.sshHost) || this.sshHost;
        const attachments = (effectiveMode === "ssh" || effectiveMode === "web") ? {} : this.resolveInlineMentions(userPrompt);
        const tab = this.activeTab;
        if (tab.title === "New session" && userPrompt.trim() && effectiveMode !== "web") {
            tab.title = clipPlain(userPrompt.trim().replace(/\s+/g, " "), 32);
        }
        for (const att of Object.keys(attachments)) {
            tab.contextFiles.add(att);
        }
        const displayPrompt = effectiveMode === "ssh"
            ? `[${effectiveHost}] $ ${userPrompt}`
            : (effectiveMode === "web" ? `[Web] ${userPrompt}` : userPrompt);
        tab.messages.push({
            role: "user",
            text: displayPrompt,
            mode: effectiveMode,
            attachments: Object.keys(attachments)
        });

        this.inFlight = true;
        this.inFlightTabIdx = this.activeTabIdx;
        tab.busy = true;
        this.startSpinner(
            effectiveMode === "web"
                ? `Fetching via T450 Web Engine (${this.webRichMode ? "Rich HTML" : "Reader"})...`
                : (effectiveMode === "ssh"
                    ? `SSH [${effectiveHost}] running...`
                    : `Sending over WhatsApp (${this.activeModel})...`)
        );

        if (!(await this.waitForConnection(8000))) {
            this.stopSpinner();
            this.inFlight = false;
            tab.busy = false;
            tab.messages.push({
                role: "system",
                text: "✗ Tunnel is currently offline. Wait a moment for automatic reconnect."
            });
            this.render();
            return;
        }

        const reqId = Math.random().toString(36).substring(2, 10);
        this.activeReq = {
            id: reqId,
            prompt: userPrompt,
            cwd: this.cwd,
            model: effectiveMode === "web" ? "web" : (effectiveMode === "ssh" ? `ssh:${effectiveHost}` : this.activeModel),
            mode: effectiveMode
        };
        if (effectiveMode === "ssh") {
            this.activeReq.ssh_host = effectiveHost;
        } else if (effectiveMode === "web") {
            if (this.webRichMode) this.activeReq.web_rich = true;
        } else if (tab.messages.length <= 1) {
            const visibleFiles = this.getTopLevelFiles().filter((f) => !f.startsWith(".")).slice(0, 20);
            if (visibleFiles.length > 0) this.activeReq.files = visibleFiles;
        }
        if (Object.keys(attachments).length > 0) {
            this.activeReq.attachments = attachments;
        }

        this.startPollWatchdog();

        try {
            await this.transport.sendMessage("!WAH_PROMPT:" + JSON.stringify(this.activeReq));
        } catch (e) {
            this.clearPollTimer();
            this.stopSpinner();
            this.inFlight = false;
            this.messages.push({ role: "system", text: `✗ Send failed: ${e.message}` });
            this.render();
        }
    }

    async handleInbound({ text }) {
        if (text.startsWith("!WAH_ACK:")) {
            if (!this.inFlight || !this.activeReq) return;
            try {
                const ack = JSON.parse(text.substring("!WAH_ACK:".length).trim());
                if (ack.id && this.abortedIds.has(ack.id)) return;
                if (ack.stage === "working" && ack.elapsed) {
                    this.updateSpinner(`✓ Received by T450 · Working (${ack.elapsed}s)...`);
                } else {
                    this.updateSpinner("✓ Received by T450 · Inference started...");
                }
            } catch (_) {}
            return;
        }

        if (text.startsWith("!WAH_CHUNK:")) {
            if (!this.inFlight || !this.activeReq) return;
            try {
                const chunk = JSON.parse(text.substring("!WAH_CHUNK:".length).trim());
                if (!this.chunkBuffers) this.chunkBuffers = new Map();
                const key = chunk.id;
                if (!key || !chunk.total || this.abortedIds.has(key)) return;
                if (!this.chunkBuffers.has(key)) {
                    this.chunkBuffers.set(key, {
                        prefix: chunk.prefix || "!WAH_DONE:",
                        total: chunk.total,
                        parts: new Array(chunk.total),
                        received: 0
                    });
                }
                const buf = this.chunkBuffers.get(key);
                if (buf.parts[chunk.idx] === undefined) {
                    buf.parts[chunk.idx] = chunk.data || "";
                    buf.received++;
                }
                if (buf.total > 1) {
                    this.updateSpinner(`Receiving response (${buf.received}/${buf.total})...`);
                }
                if (buf.received >= buf.total) {
                    this.chunkBuffers.delete(key);
                    const reassembled = `${buf.prefix}${buf.parts.join("")}`;
                    return await this.handleInbound({ text: reassembled });
                }
            } catch (_) {}
            return;
        }

        if (text.startsWith("!WAH_TOOL_REQ:") || text.startsWith("!CLI_TOOL_REQ:")) {
            const pfx = text.startsWith("!WAH_") ? "!WAH_" : "!CLI_";
            const rawJson = text.split(/:(.+)/s)[1] || "{}";
            try {
                const req = JSON.parse(rawJson.trim());
                if (this.completedIds.has(`tool_${req.id}`)) return;
                this.completedIds.add(`tool_${req.id}`);

                const detail = req.cmd || req.pattern || req.path || ".";
                this.updateSpinner(`Running ${req.action}: ${detail}`);

                let result = {};
                if ((req.action === "write_file" || req.action === "edit_file") && this.mode === "plan") {
                    result = { error: "Blocked: WaHarness is currently in read-only PLAN mode." };
                } else if (req.action === "bash" || req.action === "exec") {
                    result = await executeCommand(req.cmd, req.cwd || this.cwd, req.timeout || 180);
                } else if (req.action === "read_file") {
                    const startLine = req.startLine ?? req.start_line ?? null;
                    const endLine = req.endLine ?? req.end_line ?? null;
                    result = readFile(req.path, req.cwd || this.cwd, startLine, endLine);
                } else if (req.action === "write_file") {
                    result = writeFile(req.path, req.content, req.cwd || this.cwd);
                } else if (req.action === "edit_file") {
                    result = editFile(req.path, req.target, req.replacement, req.cwd || this.cwd);
                } else if (req.action === "list_dir") {
                    result = listDirectory(req.path || ".", req.cwd || this.cwd);
                } else if (req.action === "grep" || req.action === "search") {
                    result = grepFiles(req.pattern, req.path || ".", req.cwd || this.cwd, {
                        maxResults: req.maxResults || 100,
                        ignoreCase: Boolean(req.ignoreCase)
                    });
                } else if (req.action === "glob" || req.action === "find") {
                    result = globFiles(req.pattern || "**/*", req.path || ".", req.cwd || this.cwd, {
                        maxResults: req.maxResults || 200
                    });
                } else {
                    result = { error: `Unknown tool action: ${req.action}` };
                }

                const useChunked = process.env.WAHARNESS_CHUNKED_RES === "1";
                if (!useChunked) {
                    if (result.out && result.out.length > 12000) {
                        result.out = result.out.slice(0, 12000) + "\n...[truncated]...";
                    }
                    if (result.content && result.content.length > 12000) {
                        result.content = result.content.slice(0, 12000) + "\n...[truncated]...";
                    }
                }

                const tab = this.tabs[this.inFlightTabIdx] || this.activeTab;
                tab.toolCount = (tab.toolCount || 0) + 1;
                if ((req.action === "read_file" || req.action === "grep" || req.action === "search" || req.action === "glob") && req.path) {
                    tab.contextFiles.add(req.path);
                }
                if ((req.action === "write_file" || req.action === "edit_file") && !result.error && req.path) {
                    const prev = tab.modifiedFiles.get(req.path) || { added: 0, removed: 0 };
                    tab.modifiedFiles.set(req.path, {
                        added: prev.added + (result.added || 0),
                        removed: prev.removed + (result.removed || 0)
                    });
                }

                tab.messages.push({
                    role: "tool",
                    action: canonicalToolName(req.action),
                    detail,
                    dur: result.dur,
                    ok: !result.error,
                    added: result.added,
                    removed: result.removed,
                    diffPreview: result.diffPreview
                });
                this.updateSpinner(`Thinking (${this.activeModel})...`);

                if (useChunked) {
                    await this.transport.sendChunkedPacket(`${pfx}TOOL_RES:`, { id: req.id, result });
                } else {
                    const replyPkt = `${pfx}TOOL_RES:` + JSON.stringify({ id: req.id, result });
                    await this.transport.sendMessage(replyPkt);
                }
            } catch (e) {
                this.messages.push({ role: "system", text: `✗ Tool error: ${e.message}` });
                this.render();
            }
            return;
        }

        if (text.startsWith("!WAH_DONE:")) {
            try {
                const data = JSON.parse(text.substring("!WAH_DONE:".length).trim());
                if (data.id && this.completedIds.has(data.id)) return;
                if (data.id) this.completedIds.add(data.id);

                if (data.btw) {
                    this.activeTab.messages.push({
                        role: "assistant",
                        text: `💡 [btw]\n${data.text || "(Done)"}`,
                        model: "btw",
                        dur: data.dur || 0
                    });
                    this.render();
                    return;
                }

                const targetTab = this.tabs[this.inFlightTabIdx] || this.activeTab;
                targetTab.busy = false;
                if (this.inFlightTabIdx !== -1 && this.inFlightTabIdx !== this.activeTabIdx) {
                    targetTab.unread = true;
                }

                this.clearPollTimer();
                this.stopSpinner();
                this.activeReq = null;

                if (data.ssh_host) this.sshHost = data.ssh_host;
                if (data.ssh_cwd) this.sshCwd = data.ssh_cwd;

                this.pseudoStreamAssistantMessage(
                    data.text || "(Done)",
                    data.model || this.activeModel,
                    data.dur || 0
                );
            } catch (e) {
                const targetTab = this.tabs[this.inFlightTabIdx] || this.activeTab;
                targetTab.busy = false;
                this.clearPollTimer();
                this.stopSpinner();
                this.activeReq = null;
                this.inFlight = false;
                targetTab.messages.push({
                    role: "assistant",
                    text: text.substring("!WAH_DONE:".length),
                    model: this.activeModel,
                    dur: 0
                });
                this.render();
            }
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // FULL-SCREEN CENTERED OPENCODE COMPOSITOR & RENDERER
    // ──────────────────────────────────────────────────────────────────────────

    buildPromptBoxLines(boxWidth) {
        const T = this.T;
        const innerW = boxWidth - 4;
        const borderCol = this.mode === "web"
            ? T.warning
            : (this.mode === "ssh" ? T.success : (this.mode === "plan" ? T.info : T.primary));
        const modeTitle = this.mode === "web"
            ? "Web"
            : (this.mode === "ssh" ? `SSH [${this.sshHost}]` : (this.mode === "plan" ? "Plan" : "Build"));
        const placeholder = this.mode === "web"
            ? "Search the web, paste a URL, enter link #, or run /btw..."
            : (this.mode === "ssh"
                ? `Run on ${this.sshHost} (${this.sshCwd || "~"}) — /host to switch, Shift+Tab to cycle mode`
                : PLACEHOLDERS[this.placeholderIdx % PLACEHOLDERS.length]);

        let inputLine;
        if (this.inputBuffer.length > 0) {
            const before = this.inputBuffer.slice(0, this.cursorPos);
            const at = this.inputBuffer[this.cursorPos] || " ";
            const after = this.inputBuffer.slice(this.cursorPos + 1);
            const combined = `${T.text}${before}${T.selectBg}${at}${RESET}${T.text}${after}${RESET}`;
            if (this.inputBuffer.length + 1 > innerW) {
                const start = Math.max(0, this.cursorPos - (innerW - 6));
                const slice = this.inputBuffer.slice(start, start + innerW - 3);
                const relCur = this.cursorPos - start;
                const b = slice.slice(0, relCur);
                const c = slice[relCur] || " ";
                const a = slice.slice(relCur + 1);
                inputLine = `${T.muted}…${T.text}${b}${T.selectBg}${c}${RESET}${T.text}${a}${RESET}`;
            } else {
                inputLine = combined;
            }
        } else {
            inputLine = `${T.selectBg} ${RESET} ${T.muted}${clipPlain(placeholder, innerW - 3)}${RESET}`;
        }

        const modelObj = MODEL_CATALOG.find((m) => m.id === this.activeModel);
        const providerName = modelObj ? modelObj.provider : "T450";
        const webEngineLabel = this.webRichMode ? "Rich HTML" : "Reader";
        const metaLeft = this.mode === "web"
            ? `${borderCol}${BOLD}${modeTitle}${RESET} ${T.muted}·${RESET} ${T.text}${webEngineLabel}${RESET} ${T.muted}· Web Engine${RESET}`
            : (this.mode === "ssh"
                ? `${borderCol}${BOLD}${modeTitle}${RESET} ${T.muted}·${RESET} ${T.text}${clipPlain(this.sshCwd || "~", 28)}${RESET} ${T.muted}· Tunnel SSH${RESET}`
                : `${borderCol}${BOLD}${modeTitle}${RESET} ${T.muted}·${RESET} ${T.text}${this.activeModel}${RESET} ${T.muted}· ${providerName}${RESET}`);
        const metaRight = `${T.muted}shift+tab${RESET} ${T.subtle}mode${RESET}  ${T.muted}ctrl+p${RESET} ${T.subtle}commands${RESET}`;
        const gap = Math.max(1, innerW - visibleLen(metaLeft) - visibleLen(metaRight));
        const metaLine = visibleLen(metaLeft) + visibleLen(metaRight) + 1 <= innerW
            ? metaLeft + " ".repeat(gap) + metaRight
            : fitAnsi(metaLeft, innerW);

        const bgCard = T.bgRaised || "";
        const padCard = (content) => padSurface(content, innerW, bgCard);

        const lines = [];
        // Optional inline slash autocomplete dropdown right above the composer box
        const suggestions = this.getSlashSuggestions();
        if (suggestions.length > 0 && !this.modal && !this.inFlight) {
            const maxShow = Math.min(6, suggestions.length);
            lines.push(`${T.subtle}${bgCard}╭${"─".repeat(boxWidth - 2)}╮${RESET}`);
            for (let i = 0; i < maxShow; i++) {
                const s = suggestions[i];
                const isSel = i === (this.slashIdx % suggestions.length);
                const plainRow = ` ${s.cmd.padEnd(11)} ${clipPlain(s.desc, innerW - 14)}`.slice(0, innerW).padEnd(innerW, " ");
                if (isSel) {
                    lines.push(`${T.subtle}${bgCard}│${RESET}${bgCard} ${T.selectBg}${BOLD}${plainRow}${RESET}${bgCard} ${T.subtle}│${RESET}`);
                } else {
                    const rowStr = ` ${T.primary}${s.cmd.padEnd(11)}${RESET} ${T.muted}${clipPlain(s.desc, innerW - 14)}${RESET}`;
                    lines.push(`${T.subtle}${bgCard}│${RESET}${bgCard} ${padCard(rowStr)}${bgCard} ${T.subtle}│${RESET}`);
                }
            }
        }

        lines.push(
            `${borderCol}${bgCard}╭${"─".repeat(boxWidth - 2)}╮${RESET}`,
            `${borderCol}${bgCard}│${RESET}${bgCard} ${padCard(inputLine)}${bgCard} ${borderCol}│${RESET}`,
            `${borderCol}${bgCard}│${RESET}${bgCard} ${" ".repeat(innerW)} ${borderCol}│${RESET}`,
            `${borderCol}${bgCard}│${RESET}${bgCard} ${padCard(metaLine)}${bgCard} ${borderCol}│${RESET}`,
            `${borderCol}${bgCard}╰${"─".repeat(boxWidth - 2)}╯${RESET}`
        );
        this._lastComposerMeta = {
            boxWidth,
            innerW,
            modeLen: visibleLen(modeTitle),
            modelStart: visibleLen(modeTitle) + 3,
            modelLen: this.mode === "web"
                ? visibleLen(webEngineLabel)
                : (this.mode === "ssh"
                    ? visibleLen(clipPlain(this.sshCwd || "~", 28))
                    : visibleLen(this.activeModel)),
            paletteLen: visibleLen("ctrl+p commands")
        };
        return lines;
    }

    buildConversationLines(colWidth) {
        const T = this.T;
        const textWidth = colWidth - 6;
        const lines = [];

        for (const m of this.messages) {
            if (m.role === "user") {
                // OpenCode UserMessage card: bgRaised surface + OpenCode mode color left bar (┃)
                const bar = m.mode === "web"
                    ? T.warning
                    : (m.mode === "ssh" ? T.success : (m.mode === "plan" ? T.info : T.primary));
                const bg = T.bgRaised || "";
                const cardW = Math.max(20, colWidth - 3);
                const cardRow = (inner) => `${bar}${bg}┃${RESET}${bg}  ${padSurface(inner, cardW - 3, bg)}${RESET}`;
                lines.push(cardRow(""));
                for (const wLine of wrapText(m.text, Math.max(16, cardW - 5))) {
                    lines.push(cardRow(`${bg}${T.text}${BOLD}${wLine}`));
                }
                if (m.attachments && m.attachments.length > 0) {
                    lines.push(cardRow(`${bg}${T.info}@ ${m.attachments.join("  @")}`));
                }
                lines.push(cardRow(""));
                lines.push("");
            } else if (m.role === "tool") {
                const icon = m.ok ? `${T.success}✓${RESET}` : `${T.error}✗${RESET}`;
                const diffInfo = (m.added !== undefined || m.removed !== undefined)
                    ? ` ${T.success}+${m.added || 0}${RESET} ${T.error}-${m.removed || 0}${RESET}`
                    : "";
                const durInfo = m.dur !== undefined ? ` ${T.muted}(${m.dur}s)${RESET}` : "";
                const clipped = clipPlain(String(m.detail || "").replace(/\s+/g, " "), Math.max(16, textWidth - 24));
                lines.push(`   ${icon} ${T.info}${m.action}${RESET} ${T.muted}${clipped}${RESET}${diffInfo}${durInfo}`);

                if (Array.isArray(m.diffPreview)) {
                    for (const d of m.diffPreview) {
                        const sign = d.type === "add" ? "+" : "-";
                        const style = d.type === "add" ? (T.diffAdd || T.success) : (T.diffDel || T.error);
                        lines.push(`     ${style} ${sign} ${clipPlain(d.text, Math.max(12, textWidth - 10))} ${RESET}`);
                    }
                }
                if (Array.isArray(m.output) && m.output.length > 0) {
                    for (const oLine of m.output) {
                        lines.push(`     ${T.subtle}│${RESET} ${T.muted}${clipPlain(oLine, textWidth - 8)}${RESET}`);
                    }
                }
            } else if (m.role === "assistant") {
                lines.push("");
                let inCode = false;
                for (const rawLine of String(m.text || "").replace(/\r\n/g, "\n").split("\n")) {
                    const trimmed = rawLine.trim();
                    if (trimmed.startsWith("```")) {
                        if (!inCode) {
                            inCode = true;
                            const lang = trimmed.slice(3).trim() || "code";
                            lines.push(`   ${T.subtle}┌── ${T.info}${lang}${T.subtle} ${"─".repeat(Math.max(4, textWidth - lang.length - 8))}${RESET}`);
                        } else {
                            inCode = false;
                            lines.push(`   ${T.subtle}└${"─".repeat(Math.max(4, textWidth - 2))}${RESET}`);
                        }
                        continue;
                    }
                    if (inCode) {
                        lines.push(`   ${T.subtle}│${RESET} ${T.info}${clipPlain(rawLine, textWidth - 4)}${RESET}`);
                        continue;
                    }
                    for (const wLine of wrapText(rawLine, textWidth)) {
                        let fmt = wLine;
                        if (/^#{1,3}\s+/.test(fmt)) {
                            fmt = `${T.primary}${BOLD}${fmt.replace(/^#{1,3}\s+/, "")}${RESET}`;
                        } else {
                            fmt = fmt.replace(/\*\*([^*]+)\*\*/g, `${T.text}${BOLD}$1${RESET}`);
                            fmt = fmt.replace(/`([^`]+)`/g, `${T.info}$1${RESET}`);
                            if (/^\s*[-*]\s+/.test(fmt)) {
                                fmt = fmt.replace(/^(\s*)[-*]\s+/, `$1${T.primary}•${RESET} `);
                            }
                        }
                        lines.push(`   ${T.text}${fmt}${RESET}`);
                    }
                }
                const cursorTail = m.streaming ? ` ${T.primary}▋${RESET}` : "";
                lines.push(`   ${T.primary}▣${RESET} ${T.muted}${m.model} · ${m.dur}s${RESET}${cursorTail}`);
                lines.push("");
            } else if (m.role === "system") {
                lines.push(`   ${T.muted}${m.text}${RESET}`);
                lines.push("");
            }
        }

        if (this.inFlight) {
            const frame = SPINNER_FRAMES[this.spinnerFrame % SPINNER_FRAMES.length];
            const elapsed = ((Date.now() - this.spinnerStart) / 1000).toFixed(1);
            const st = clipPlain(this.spinnerStatus, Math.max(18, textWidth - 28));
            lines.push(`   ${T.primary}${frame}${RESET} ${T.text}${st}${RESET} ${T.muted}(${elapsed}s · esc to cancel)${RESET}`);
            lines.push("");
        }

        return lines;
    }

    buildModalBox() {
        if (!this.modal) return null;
        const T = this.T;
        const bgM = T.bgRaised || "";
        const modalW = Math.min(72, this.cols - 4);
        const innerW = modalW - 4;
        const mRow = (content) => `${T.primary}${bgM}│${RESET}${bgM} ${padSurface(content, innerW, bgM)}${bgM} ${T.primary}│${RESET}`;

        const headerRow = (titleText, subText) => {
            const left = `${T.text}${BOLD}${titleText}${RESET}${subText ? `  ${T.muted}${subText}${RESET}` : ""}`;
            const right = `${T.muted}esc${RESET}`;
            const leftFitted = fitAnsi(left, Math.max(10, innerW - 4));
            const gap = Math.max(1, innerW - visibleLen(leftFitted) - 3);
            return mRow(`${leftFitted}${" ".repeat(gap)}${right}`);
        };

        if (this.modal.type === "info") {
            const box = [
                `${T.primary}${bgM}╭${"─".repeat(modalW - 2)}╮${RESET}`,
                headerRow(this.modal.title, ""),
                `${T.primary}${bgM}├${"─".repeat(modalW - 2)}┤${RESET}`
            ];
            for (const l of this.modal.lines || []) {
                box.push(mRow(`${T.text}${clipPlain(l, innerW)}${RESET}`));
            }
            box.push(`${T.primary}${bgM}╰${"─".repeat(modalW - 2)}╯${RESET}`);
            return { width: modalW, lines: box, startIdx: 0 };
        }

        const items = this.getModalItems();
        if (this.modal.cursor >= items.length) {
            this.modal.cursor = Math.max(0, items.length - 1);
        }
        const pageSize = Math.min(10, Math.max(5, this.rows - 12));
        const start = Math.max(0, Math.min(this.modal.cursor - Math.floor(pageSize / 2), Math.max(0, items.length - pageSize)));
        const end = Math.min(items.length, start + pageSize);

        const searchStr = this.modal.query
            ? `${T.text}${BOLD}${clipPlain(this.modal.query, innerW - 5)}${T.primary}█${RESET}`
            : `${T.muted}Type to filter or use ↑/↓ arrows...${RESET}`;

        const box = [
            `${T.primary}${bgM}╭${"─".repeat(modalW - 2)}╮${RESET}`,
            headerRow(this.modal.title, this.modal.subtitle || ""),
            mRow(`${T.info}❯${RESET} ${searchStr}`),
            `${T.primary}${bgM}├${"─".repeat(modalW - 2)}┤${RESET}`
        ];

        if (items.length === 0) {
            box.push(mRow(`${T.error}No matches for "${clipPlain(this.modal.query, innerW - 20)}"${RESET}`));
        } else {
            const titleColW = Math.min(28, Math.floor(innerW * 0.48));
            const descColW = Math.max(10, innerW - titleColW - 6);
            for (let i = start; i < end; i++) {
                const it = items[i];
                const isSel = i === this.modal.cursor;
                const dot = it.active ? "●" : " ";
                const tPlain = clipPlain(it.title, titleColW).padEnd(titleColW, " ");
                const dPlain = clipPlain(it.desc, descColW).padEnd(descColW, " ");

                if (isSel) {
                    const rowPlain = `▌ ${dot} ${tPlain} ${dPlain}`.slice(0, innerW).padEnd(innerW, " ");
                    box.push(`${T.primary}${bgM}│${RESET}${bgM} ${T.selectBg}${BOLD}${rowPlain}${RESET}${bgM} ${T.primary}│${RESET}`);
                } else {
                    const dotCol = it.active ? `${T.success}●${RESET}` : " ";
                    const tCol = it.active ? `${T.primary}${BOLD}${tPlain}${RESET}` : `${T.text}${tPlain}${RESET}`;
                    const dCol = `${T.muted}${dPlain}${RESET}`;
                    const rowStr = `  ${dotCol} ${tCol} ${dCol}`;
                    box.push(mRow(rowStr));
                }
            }
        }

        const footerLeft = items.length > 0 ? `${start + 1}-${end} of ${items.length}` : "0 items";
        const footerRight = "↑/↓ move · enter select · esc close";
        const fGap = Math.max(1, innerW - footerLeft.length - footerRight.length);
        const footerContent = footerLeft.length + footerRight.length + 1 <= innerW
            ? `${T.muted}${footerLeft}${" ".repeat(fGap)}${footerRight}${RESET}`
            : `${T.muted}${clipPlain(footerLeft, innerW)}${RESET}`;

        box.push(
            `${T.primary}${bgM}├${"─".repeat(modalW - 2)}┤${RESET}`,
            mRow(footerContent),
            `${T.primary}${bgM}╰${"─".repeat(modalW - 2)}╯${RESET}`
        );

        return { width: modalW, lines: box, startIdx: start };
    }

    render() {
        const T = this.T;
        const W = this.cols;
        const H = this.rows;
        const screen = new Array(H).fill("");

        const centerLine = (lineStr, widthHint = null) => {
            const vLen = widthHint !== null ? widthHint : visibleLen(lineStr);
            const padLeft = Math.max(0, Math.floor((W - vLen) / 2));
            return fitAnsi(" ".repeat(padLeft) + lineStr, W - 1);
        };

        // 0. TOP OPENCODE SESSION TAB BAR (Row 0)
        const spinnerChar = SPINNER_FRAMES[this.spinnerFrame % SPINNER_FRAMES.length];
        screen[0] = buildTabBarLine({
            tabs: this.tabs,
            activeTabIdx: this.activeTabIdx,
            width: W,
            theme: T,
            spinnerChar,
            toast: this.toast,
            hitboxes: this.hitboxes
        });

        const isHome = this.messages.length === 0 && !this.inFlight;
        const showHomeSidebar = isHome && shouldShowSidebar(W, this.sidebarMode, false) && !(this.qrLines && this.qrLines.length > 0);

        // 1. CENTERED HOME ROUTE (OpenCode home.tsx: centered Logo + maxWidth=75 Prompt)
        if (isHome) {
            const homeSidebarW = showHomeSidebar ? computeSidebarWidth(W) : 0;
            const homeAreaW = showHomeSidebar ? Math.max(36, W - 1 - homeSidebarW) : W;
            const centerHome = (lineStr, widthHint = null) => {
                const vLen = widthHint !== null ? widthHint : visibleLen(lineStr);
                const padLeft = Math.max(0, Math.floor((homeAreaW - vLen) / 2));
                return fitAnsi(" ".repeat(padLeft) + lineStr, homeAreaW - (showHomeSidebar ? 0 : 1));
            };
            const boxWidth = Math.min(75, homeAreaW - 4);
            const promptBox = this.buildPromptBoxLines(boxWidth);
            const block = [];

            if (this.qrLines && this.qrLines.length > 0) {
                block.push(centerHome(`${T.primary}${BOLD}Scan QR in WhatsApp -> Linked Devices${RESET}`));
                block.push("");
                for (const ql of this.qrLines) {
                    block.push(centerHome(ql));
                }
            } else {
                for (const [leftPart, gapPart, rightPart] of LOGO_LINES) {
                    const logoRow = `${T.muted}${leftPart}${RESET}${gapPart}${T.text}${BOLD}${rightPart}${RESET}`;
                    block.push(centerHome(logoRow, 46));
                }
                if (this.updateAvailable) {
                    block.push(centerHome(`${T.primary}/update${RESET} ${T.muted}to install v${this.updateAvailable} (current v${APP_VERSION})${RESET}`));
                } else {
                    block.push("");
                }
                for (const pLine of promptBox) {
                    block.push(centerHome(pLine, boxWidth));
                }
                block.push("");
                const tip = `${T.muted}Type ${T.text}/${T.muted} commands · ${T.text}shift+tab${T.muted} build/plan/ssh/web · ${T.text}ctrl+n${T.muted} tab · ${T.text}ctrl+b${T.muted} sidebar · ${T.text}/settings${RESET}`;
                block.push(centerHome(tip));
            }

            const bodyHeight = Math.max(6, H - 2);
            const leftHomeRows = new Array(bodyHeight).fill("");
            const startRel = Math.max(1, Math.floor((bodyHeight - block.length) / 2));
            for (let i = 0; i < block.length && startRel + i < bodyHeight; i++) {
                leftHomeRows[startRel + i] = block[i];
            }

            if (showHomeSidebar) {
                const sidebarModelBadge = this.mode === "web"
                    ? (this.webRichMode ? "Rich HTML" : "Reader")
                    : (this.mode === "ssh" ? `ssh:${this.sshHost}` : this.activeModel);
                const homeSbRows = buildSidebarLines({
                    tab: this.activeTab,
                    width: homeSidebarW,
                    height: bodyHeight,
                    theme: T,
                    activeModel: sidebarModelBadge,
                    mode: this.mode,
                    connected: this.transport.connected,
                    shortCwd: shortPath(this.cwd)
                });
                for (let i = 0; i < bodyHeight; i++) {
                    screen[1 + i] = fitAnsi(padVisible(leftHomeRows[i], homeAreaW) + homeSbRows[i], W - 1);
                }
            } else {
                for (let i = 0; i < bodyHeight; i++) {
                    screen[1 + i] = leftHomeRows[i];
                }
            }

            if (!(this.qrLines && this.qrLines.length > 0) && this._lastComposerMeta) {
                const cm = this._lastComposerMeta;
                const metaRowIdx = 1 + startRel + LOGO_LINES.length + 1 + promptBox.length - 2;
                const boxLeftCol = Math.max(0, Math.floor((homeAreaW - boxWidth) / 2)) + 1;
                this.hitboxes.metaRow = metaRowIdx + 1;
                this.hitboxes.modeBtn = { x1: boxLeftCol + 2, x2: boxLeftCol + 2 + cm.modeLen };
                this.hitboxes.modelBtn = { x1: boxLeftCol + 2 + cm.modelStart, x2: boxLeftCol + 2 + cm.modelStart + cm.modelLen };
                this.hitboxes.paletteBtn = { x1: boxLeftCol + cm.boxWidth - 2 - cm.paletteLen, x2: boxLeftCol + cm.boxWidth - 2 };
            }
        } else {
            // 2. SESSION / CHAT ROUTE (OpenCode session/index.tsx + session-frame.tsx)
            //    Left-padded full-width stream + bottom-left docked composer + optional 42-col right sidebar
            const showSidebar = shouldShowSidebar(W, this.sidebarMode, true);
            const sidebarW = showSidebar ? computeSidebarWidth(W) : 0;
            const chatW = Math.max(32, W - 1 - sidebarW);
            const padCols = chatW < 44 ? 1 : 2;
            const leftPad = " ".repeat(padCols);
            const innerChatW = Math.max(24, chatW - padCols * 2);

            const bodyStartRow = 1;
            const bodyHeight = Math.max(6, H - 2); // rows 1 .. H-2

            const promptBox = this.buildPromptBoxLines(innerChatW);
            const convLines = this.buildConversationLines(innerChatW);
            // Reserve 1 row between stream and composer for "Jump to latest ↓" indicator
            const streamRows = Math.max(2, bodyHeight - promptBox.length - 1);
            const maxOffset = Math.max(0, convLines.length - streamRows);
            if (this.scrollOffset > maxOffset) this.scrollOffset = maxOffset;

            const endIdx = convLines.length - this.scrollOffset;
            const startIdx = Math.max(0, endIdx - streamRows);
            const visibleConv = convLines.slice(startIdx, endIdx);

            // Build left chat column lines (pinned bottom-left like stickyStart="bottom")
            const leftRows = new Array(bodyHeight).fill("");
            const topBlank = Math.max(0, streamRows - visibleConv.length);
            for (let i = 0; i < visibleConv.length; i++) {
                leftRows[topBlank + i] = leftPad + visibleConv[i];
            }

            // "Jump to latest ↓" hint row when scrolled up
            if (this.scrollOffset > 0) {
                const jumpLabel = `${T.info}Jump to latest ↓ (PgDn)${RESET}`;
                const jGap = Math.max(0, innerChatW - visibleLen(jumpLabel));
                leftRows[streamRows] = leftPad + " ".repeat(jGap) + jumpLabel;
            }

            // Bottom-left docked composer
            const promptOffset = bodyHeight - promptBox.length;
            for (let i = 0; i < promptBox.length; i++) {
                if (promptOffset + i >= 0 && promptOffset + i < bodyHeight) {
                    leftRows[promptOffset + i] = leftPad + promptBox[i];
                }
            }
            const metaRowIdx = bodyStartRow + promptOffset + promptBox.length - 2;
            const boxLeftCol = leftPad.length + 1;
            if (this._lastComposerMeta) {
                const cm = this._lastComposerMeta;
                this.hitboxes.metaRow = metaRowIdx + 1;
                this.hitboxes.modeBtn = { x1: boxLeftCol + 2, x2: boxLeftCol + 2 + cm.modeLen };
                this.hitboxes.modelBtn = { x1: boxLeftCol + 2 + cm.modelStart, x2: boxLeftCol + 2 + cm.modelStart + cm.modelLen };
                this.hitboxes.paletteBtn = { x1: boxLeftCol + cm.boxWidth - 2 - cm.paletteLen, x2: boxLeftCol + cm.boxWidth - 2 };
            }

            // Optional 42-col right sidebar (chat title, context tokens, modified files, context files)
            const sidebarModelBadge = this.mode === "web"
                ? (this.webRichMode ? "Rich HTML" : "Reader")
                : (this.mode === "ssh" ? `ssh:${this.sshHost}` : this.activeModel);
            const sidebarRows = showSidebar
                ? buildSidebarLines({
                      tab: this.activeTab,
                      width: sidebarW,
                      height: bodyHeight,
                      theme: T,
                      activeModel: sidebarModelBadge,
                      mode: this.mode,
                      connected: this.transport.connected,
                      shortCwd: shortPath(this.cwd)
                  })
                : null;

            for (let i = 0; i < bodyHeight; i++) {
                if (showSidebar && sidebarRows) {
                    const leftCell = padVisible(leftRows[i], chatW);
                    screen[bodyStartRow + i] = fitAnsi(leftCell + sidebarRows[i], W - 1);
                } else {
                    screen[bodyStartRow + i] = fitAnsi(leftRows[i], W - 1);
                }
            }
        }

        // 3. BOTTOM FOOTER BAR
        const connBadge = this.transport.connected
            ? `${T.success}●${RESET} ${T.muted}zero-rate tunnel${RESET}`
            : `${T.warning || T.primary}◌${RESET} ${T.muted}connecting...${RESET}`;
        const sidebarHint = ` ${T.subtle}·${RESET} ${T.muted}ctrl+b sidebar${RESET}`;
        const footLeft = `  ${T.muted}${shortPath(this.cwd)}${RESET}${sidebarHint}`;
        const cwdEnd = 2 + visibleLen(shortPath(this.cwd)) + 3;
        this.hitboxes.sidebarBtn = { x1: cwdEnd, x2: cwdEnd + 15 };
        const verTag = this.updateAvailable
            ? `${T.primary}v${APP_VERSION} -> v${this.updateAvailable} (/update)${RESET}`
            : `${T.muted}v${APP_VERSION}${RESET}`;
        const footRight = `${connBadge} ${T.subtle}·${RESET} ${verTag}  `;
        const footGap = Math.max(1, W - 1 - visibleLen(footLeft) - visibleLen(footRight));
        screen[H - 1] = fitAnsi(footLeft + " ".repeat(footGap) + footRight, W - 1);

        // 4. CENTERED FLOATING MODAL POPUP OVERLAY
        this.hitboxes.modalBounds = null;
        if (this.modal) {
            const modalObj = this.buildModalBox();
            if (modalObj) {
                const mTop = Math.max(1, Math.floor((H - modalObj.lines.length) / 2));
                const mLeft = Math.max(1, Math.floor((W - modalObj.width) / 2) + 1);
                this.hitboxes.modalBounds = {
                    x1: mLeft,
                    x2: mLeft + modalObj.width - 1,
                    y1: mTop + 1,
                    y2: mTop + modalObj.lines.length,
                    listStartRow: this.modal.type !== "info" ? (mTop + 5) : 0,
                    listVisibleCount: Math.max(0, modalObj.lines.length - 6),
                    listStartIdx: modalObj.startIdx || 0
                };
                for (let i = 0; i < modalObj.lines.length && mTop + i < H - 1; i++) {
                    screen[mTop + i] = centerLine(modalObj.lines[i], modalObj.width);
                }
            }
        }

        // Atomic absolute-row flush with full-dark OpenCode canvas background (T.bgBase)
        const baseBg = T.bgBase || "";
        let buf = "";
        for (let r = 0; r < H; r++) {
            const rawLine = screen[r] || "";
            if (baseBg) {
                const vLen = visibleLen(rawLine);
                const trail = Math.max(0, W - 1 - vLen);
                const painted = `${baseBg}${rawLine.split(RESET).join(RESET + baseBg)}${baseBg}${" ".repeat(trail)}${RESET}`;
                buf += `\x1b[${r + 1};1H${painted}`;
            } else {
                buf += `\x1b[${r + 1};1H\x1b[2K${rawLine}`;
            }
        }
        process.stdout.write(buf);
    }
}

if (process.argv.includes("--version") || process.argv.includes("-v")) {
    console.log(`waharness ${APP_VERSION}`);
    process.exit(0);
}

if (
    process.argv.includes("--reset-auth") ||
    process.argv.includes("--clear-keys") ||
    process.argv.includes("--logout")
) {
    const fs = require("fs");
    const authDir = path.join(CONFIG_DIR, "auth_info");
    try {
        if (fs.existsSync(authDir)) {
            fs.rmSync(authDir, { recursive: true, force: true });
            console.log(`Cleared WaHarness auth keys at ${authDir}`);
        } else {
            console.log(`No auth keys found at ${authDir}`);
        }
    } catch (e) {
        console.error(`Failed to clear auth keys: ${e.message}`);
        process.exit(1);
    }
    if (process.argv.includes("--only") || process.argv.includes("--exit")) {
        process.exit(0);
    }
}

const app = new WaHarnessTUI();
app.start();
