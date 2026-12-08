// Headless NDJSON sidecar for WaHarness Native macOS SwiftUI App.
// Reuses the exact same ~/.waharness/auth_info Baileys credentials and local Mac tools.

const _stdoutWrite = process.stdout.write.bind(process.stdout);
// Keep stdout 100% pure NDJSON: route any library console output to stderr.
console.log = (...args) => process.stderr.write(args.join(" ") + "\n");
console.info = (...args) => process.stderr.write(args.join(" ") + "\n");
console.warn = (...args) => process.stderr.write(args.join(" ") + "\n");

const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");
const zlib = require("zlib");
const WhatsAppTransport = require("./transport");
const {
    executeCommand,
    readFile,
    writeFile,
    editFile,
    undoLastEdit,
    listDirectory,
    globFiles,
    grepFiles
} = require("./tools");

const CONFIG_DIR = path.join(os.homedir(), ".waharness");
const LOCK_PATH = path.join(CONFIG_DIR, "sidecar.lock");
const SIDECAR_VERSION = "1.2.9";

function emit(obj) {
    try {
        _stdoutWrite(JSON.stringify(obj) + "\n");
    } catch (_) {}
}

class WaHarnessSidecar {
    constructor() {
        this.transport = new WhatsAppTransport();
        this.activeReq = null;
        this.activeMode = "build";
        this.activeCwd = os.homedir();
        this.pollTimer = null;
        this.pollCount = 0;
        this.chunkBuffers = new Map();
        this.completedIds = new Set();
        this.abortedIds = new Set();
        this.shuttingDown = false;
    }

    acquireLock() {
        try {
            fs.mkdirSync(CONFIG_DIR, { recursive: true });
            fs.writeFileSync(LOCK_PATH, String(process.pid), "utf8");
        } catch (_) {}
    }

    releaseLock() {
        try {
            if (fs.existsSync(LOCK_PATH)) {
                const cur = fs.readFileSync(LOCK_PATH, "utf8").trim();
                if (cur === String(process.pid)) fs.unlinkSync(LOCK_PATH);
            }
        } catch (_) {}
    }

    startPollWatchdog() {
        this.clearPollTimer();
        this.pollCount = 0;
        // Wait 28s before polling (Retina Chromium renders take ~8-14s), max 2 polls total (never infinite!)
        this.pollTimer = setInterval(async () => {
            if (!this.activeReq || !this.transport.connected) return;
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

    clearPollTimer() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    async handleInbound({ text }) {
        if (!text) return;

        // Reassemble chunked packets (only if an active non-aborted request is awaiting a response)
        if (text.startsWith("!WAH_CHUNK:")) {
            if (!this.activeReq) return;
            try {
                const chunk = JSON.parse(text.substring("!WAH_CHUNK:".length).trim());
                const key = chunk.id;
                if (!key || !chunk.total) return;
                if (!this.chunkBuffers.has(key)) {
                    this.chunkBuffers.set(key, {
                        prefix: chunk.prefix || "!WAH_DONE:",
                        total: chunk.total,
                        parts: new Array(chunk.total),
                        received: 0
                    });
                }
                const entry = this.chunkBuffers.get(key);
                if (entry.parts[chunk.idx] === undefined) {
                    entry.parts[chunk.idx] = chunk.data || "";
                    entry.received++;
                }
                if (entry.total > 2) {
                    emit({
                        type: "progress",
                        received: entry.received,
                        total: entry.total,
                        label: `Receiving (${entry.received}/${entry.total})`
                    });
                }
                if (entry.received >= entry.total) {
                    this.chunkBuffers.delete(key);
                    const full = entry.prefix + entry.parts.join("");
                    await this.handleInbound({ text: full });
                }
            } catch (_) {}
            return;
        }

        // Tool execution request from T450 -> run locally on Mac
        if (text.startsWith("!WAH_TOOL_REQ:") || text.startsWith("!CLI_TOOL_REQ:")) {
            const pfx = text.startsWith("!WAH_") ? "!WAH_" : "!CLI_";
            const raw = text.substring(text.indexOf(":") + 1).trim();
            try {
                const req = JSON.parse(raw);
                const cwd = req.cwd || this.activeCwd || os.homedir();
                let result = { error: `Unknown action: ${req.action}` };
                const t0 = Date.now();

                if ((req.action === "write_file" || req.action === "edit_file") && this.activeMode === "plan") {
                    result = { error: "Blocked by PLAN (read-only) mode." };
                } else if (req.action === "bash") {
                    result = await executeCommand(req.cmd || "", cwd, 120);
                } else if (req.action === "read_file") {
                    result = readFile(req.path || "", cwd, req.startLine, req.endLine);
                } else if (req.action === "write_file") {
                    result = writeFile(req.path || "", req.content || "", cwd);
                } else if (req.action === "edit_file") {
                    result = editFile(req.path || "", req.target || "", req.replacement || "", cwd);
                } else if (req.action === "list_dir") {
                    result = listDirectory(req.path || ".", cwd);
                } else if (req.action === "glob") {
                    result = globFiles(req.pattern || "*", cwd);
                } else if (req.action === "grep") {
                    result = grepFiles(req.pattern || "", cwd);
                }

                const dur = parseFloat(((Date.now() - t0) / 1000).toFixed(2));
                emit({
                    type: "tool",
                    id: req.id || "",
                    action: req.action || "tool",
                    detail: req.cmd || req.path || req.pattern || "",
                    ok: !result.error,
                    dur,
                    added: result.added || 0,
                    removed: result.removed || 0,
                    diffPreview: Array.isArray(result.diffPreview) ? result.diffPreview : []
                });

                const replyPkt = `${pfx}TOOL_RES:` + JSON.stringify({ id: req.id, result });
                await this.transport.sendMessage(replyPkt);
            } catch (e) {
                emit({ type: "error", message: `Tool error: ${e.message}` });
            }
            return;
        }

        // Immediate pong-like ACK + heartbeat from T450
        if (text.startsWith("!WAH_ACK:")) {
            try {
                const ack = JSON.parse(text.substring("!WAH_ACK:".length).trim());
                if (ack.id && this.abortedIds.has(ack.id)) return;
                if (!this.activeReq || (ack.id && ack.id !== this.activeReq.id)) return;
                emit({
                    type: "ack",
                    id: ack.id || "",
                    stage: ack.stage || "received",
                    elapsed: ack.elapsed || 0,
                    model: ack.model || ""
                });
            } catch (_) {}
            return;
        }

        // Completed response (normal, SSH, or /btw)
        if (text.startsWith("!WAH_DONE:")) {
            try {
                const data = JSON.parse(text.substring("!WAH_DONE:".length).trim());
                if (data.id && (this.completedIds.has(data.id) || this.abortedIds.has(data.id))) return;
                if (data.id) this.completedIds.add(data.id);

                if (data.btw) {
                    emit({
                        type: "btw_done",
                        id: data.id || "",
                        text: data.text || "",
                        dur: data.dur || 0
                    });
                    return;
                }

                if (this.activeReq && data.id === this.activeReq.id) {
                    this.clearPollTimer();
                    this.activeReq = null;
                }

                let finalHtml = data.html || null;
                if (!finalHtml && data.html_gz) {
                    try {
                        finalHtml = zlib.gunzipSync(Buffer.from(data.html_gz, "base64")).toString("utf8");
                    } catch (gzErr) {
                        finalHtml = `<html><body style="background:#080808;color:#ef6c6c;font-family:monospace;padding:20px">Gunzip error: ${gzErr.message}</body></html>`;
                    }
                }

                emit({
                    type: "done",
                    id: data.id || "",
                    text: data.text || "(Done)",
                    model: data.model || "",
                    dur: data.dur || 0,
                    ssh_host: data.ssh_host || null,
                    ssh_cwd: data.ssh_cwd || null,
                    html: finalHtml,
                    url: data.url || null,
                    title: data.title || null
                });
            } catch (e) {
                emit({ type: "error", message: `Parse DONE error: ${e.message}` });
            }
        }
    }

    async handleCommand(msg) {
        const type = msg.type;
        if (type === "prompt") {
            // If an earlier request was still in flight, abort it cleanly before starting the new one
            if (this.activeReq && this.activeReq.id) {
                const oldId = this.activeReq.id;
                this.abortedIds.add(oldId);
                this.chunkBuffers.clear();
                this.clearPollTimer();
                if (this.transport.connected) {
                    try {
                        await this.transport.sendMessage("!WAH_CMD:" + JSON.stringify({ cmd: "abort", target_id: oldId, cwd: this.activeCwd }));
                    } catch (_) {}
                }
            }
            const reqId = msg.id || Math.random().toString(36).substring(2, 10);
            const mode = msg.mode || "build";
            const cwd = msg.cwd || os.homedir();
            this.activeMode = mode;
            this.activeCwd = cwd;

            const payload = {
                id: reqId,
                prompt: msg.prompt || "",
                cwd,
                model: mode === "web" ? "web" : (mode === "ssh" ? `ssh:${msg.ssh_host || "t450"}` : (msg.model || "gemini-4-hydrogen-low")),
                mode
            };
            if (mode === "ssh") {
                payload.ssh_host = msg.ssh_host || "t450";
            } else if (mode === "web") {
                if (msg.web_rich) payload.web_rich = true;
                if (msg.web_interact && typeof msg.web_interact === "object") {
                    payload.web_interact = msg.web_interact;
                }
            } else if (Array.isArray(msg.files) && msg.files.length > 0) {
                payload.files = msg.files.slice(0, 20);
            }
            if (msg.attachments && Object.keys(msg.attachments).length > 0) {
                payload.attachments = msg.attachments;
            }

            if (!this.transport.connected) {
                emit({ type: "error", id: reqId, message: "Tunnel is offline. Wait for automatic reconnect." });
                return;
            }

            this.activeReq = payload;
            this.startPollWatchdog();
            try {
                await this.transport.sendMessage("!WAH_PROMPT:" + JSON.stringify(payload));
            } catch (e) {
                this.clearPollTimer();
                this.activeReq = null;
                emit({ type: "error", id: reqId, message: `Send failed: ${e.message}` });
            }
            return;
        }

        if (type === "btw") {
            const btwId = msg.id || ("btw_" + Math.random().toString(36).substring(2, 8));
            if (!this.transport.connected) {
                emit({ type: "error", id: btwId, message: "Tunnel offline for /btw." });
                return;
            }
            try {
                await this.transport.sendMessage(
                    "!WAH_CMD:" + JSON.stringify({ cmd: "btw", id: btwId, question: msg.question || "?", cwd: msg.cwd || this.activeCwd })
                );
            } catch (e) {
                emit({ type: "error", id: btwId, message: `/btw failed: ${e.message}` });
            }
            return;
        }

        if (type === "cmd") {
            const cmd = msg.cmd;
            if (cmd === "clear_keys") {
                const authDir = path.join(CONFIG_DIR, "auth_info");
                try {
                    if (fs.existsSync(authDir)) fs.rmSync(authDir, { recursive: true, force: true });
                    emit({ type: "status", connected: false, jid: "", version: SIDECAR_VERSION, note: "Keys cleared. Restarting pairing..." });
                    await this.transport.init();
                } catch (e) {
                    emit({ type: "error", message: `Failed to clear keys: ${e.message}` });
                }
                return;
            }
            if (!this.transport.connected) return;
            try {
                await this.transport.sendMessage(
                    "!WAH_CMD:" + JSON.stringify({ cmd, id: msg.id || ("cmd_" + Date.now()), cwd: msg.cwd || this.activeCwd, host: msg.host })
                );
            } catch (e) {
                emit({ type: "error", message: `Command ${cmd} failed: ${e.message}` });
            }
            return;
        }

        if (type === "local_shell") {
            const res = await executeCommand(msg.cmd || "", msg.cwd || this.activeCwd, 60);
            emit({
                type: "local_shell_done",
                id: msg.id || "",
                cmd: msg.cmd || "",
                code: res.code,
                out: res.out || "",
                err: res.err || "",
                dur: res.dur || 0
            });
            return;
        }

        if (type === "undo") {
            const u = undoLastEdit();
            emit({ type: "done", id: msg.id || "undo", text: u.ok ? u.message : u.error, model: "local", dur: 0 });
            return;
        }

        if (type === "cancel" || type === "abort_all") {
            const targetId = (this.activeReq && this.activeReq.id) || msg.id || "";
            if (targetId) this.abortedIds.add(targetId);
            this.chunkBuffers.clear();
            this.clearPollTimer();
            this.activeReq = null;
            if (this.transport.connected) {
                try {
                    await this.transport.sendMessage(
                        "!WAH_CMD:" + JSON.stringify({
                            cmd: "abort",
                            target_id: type === "abort_all" ? "" : targetId,
                            cwd: this.activeCwd
                        })
                    );
                } catch (_) {}
            }
        }
    }

    async start() {
        this.acquireLock();
        process.on("exit", () => this.releaseLock());
        process.on("SIGTERM", () => { this.releaseLock(); process.exit(0); });
        process.on("SIGINT", () => { this.releaseLock(); process.exit(0); });

        emit({ type: "status", connected: false, jid: "", version: SIDECAR_VERSION });

        this.transport.on("qr", (qr) => {
            emit({ type: "qr", qr });
        });

        this.transport.on("ready", () => {
            emit({
                type: "status",
                connected: true,
                jid: this.transport.targetChat || "self-chat",
                version: SIDECAR_VERSION
            });
            if (this.activeReq) {
                setTimeout(async () => {
                    if (this.activeReq && this.transport.connected) {
                        try {
                            await this.transport.sendMessage("!WAH_POLL:" + JSON.stringify(this.activeReq));
                        } catch (_) {}
                    }
                }, 800);
            }
        });

        this.transport.on("disconnected", ({ shouldReconnect }) => {
            emit({
                type: "status",
                connected: false,
                jid: this.transport.targetChat || "",
                version: SIDECAR_VERSION,
                loggedOut: !shouldReconnect
            });
        });

        this.transport.on("message", (msg) => this.handleInbound(msg));

        this.transport.on("file_start", ({ caption }) => {
            try {
                const meta = JSON.parse(caption.substring("!WAH_FILE:".length).trim());
                if (meta.id && (this.abortedIds.has(meta.id) || this.completedIds.has(meta.id))) return;
                if (!this.activeReq) return;
                const kb = meta.bytes ? ` (${Math.max(1, Math.round(meta.bytes / 1024))} KB)` : "";
                emit({ type: "progress", received: 1, total: 2, label: `Loading${kb}...` });
            } catch (_) {}
        });

        this.transport.on("file", ({ caption, buffer }) => {
            try {
                const meta = JSON.parse(caption.substring("!WAH_FILE:".length).trim());
                if (meta.id && (this.completedIds.has(meta.id) || this.abortedIds.has(meta.id))) return;
                if (!this.activeReq) return;
                if (meta.id) this.completedIds.add(meta.id);
                if (this.activeReq && meta.id === this.activeReq.id) {
                    this.clearPollTimer();
                    this.activeReq = null;
                }
                let htmlStr = "";
                try {
                    htmlStr = zlib.gunzipSync(buffer).toString("utf8");
                } catch (_) {
                    htmlStr = buffer.toString("utf8");
                }
                emit({ type: "progress", received: 2, total: 2, label: "Rendering..." });
                emit({
                    type: "done",
                    id: meta.id || "",
                    text: meta.title || "",
                    model: meta.model || "web",
                    dur: meta.dur || 0,
                    html: htmlStr,
                    url: meta.url || null,
                    title: meta.title || null
                });
            } catch (e) {
                emit({ type: "error", message: `File decode error: ${e.message}` });
            }
        });

        this.transport.on("file_error", ({ error }) => {
            emit({ type: "error", message: `File download error: ${error}` });
        });

        const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
        rl.on("line", (line) => {
            const trimmed = line.trim();
            if (!trimmed) return;
            try {
                const msg = JSON.parse(trimmed);
                this.handleCommand(msg);
            } catch (e) {
                emit({ type: "error", message: `Invalid stdin JSON: ${e.message}` });
            }
        });
        rl.on("close", () => {
            this.releaseLock();
            process.exit(0);
        });

        await this.transport.init();
    }
}

const sidecar = new WaHarnessSidecar();
sidecar.start();
