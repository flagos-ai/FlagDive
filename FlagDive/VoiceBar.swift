// Non-activating accessory for a single voice session. The host owns the
// transcript, audio levels, operation state and cancellation decisions.
import AppKit

private final class VoicePanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class Control: NSButton {
    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

private final class Waveform: NSView {
    private var samples = [CGFloat](repeating: 0, count: 26)
    var tint = NSColor.white { didSet { needsDisplay = true } }

    // Every column represents a real level update. Don't synthesize motion
    // while awaiting an event or when the remote model is processing.
    func push(_ value: Double) {
        guard value.isFinite else { return }
        samples.removeFirst()
        samples.append(CGFloat(min(1, max(0, value))))
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        let step = bounds.width / CGFloat(samples.count)
        for (index, sample) in samples.enumerated() {
            let h = max(3, bounds.height * sqrt(sample))
            let r = NSRect(x: CGFloat(index) * step, y: bounds.midY - h / 2,
                           width: step * 0.66, height: h)
            tint.withAlphaComponent(sample > 0 ? 0.97 : 0.35).setFill()
            NSBezierPath(roundedRect: r, xRadius: 2, yRadius: 2).fill()
        }
    }
}

private enum Mode: String, Decodable {
    case listening, acting, paused, done, error
    var color: NSColor {
        switch self {
        case .listening: return NSColor(srgbRed: 0.32, green: 0.95, blue: 0.85, alpha: 1)
        case .acting: return NSColor(srgbRed: 0.53, green: 0.80, blue: 1, alpha: 1)
        case .paused: return .systemYellow
        case .done: return .systemMint
        case .error: return NSColor(srgbRed: 1, green: 0.55, blue: 0.53, alpha: 1)
        }
    }
    var title: String {
        switch self {
        case .listening: return "正在听"
        case .acting: return "操作中"
        case .paused: return "已暂停"
        case .done: return "已完成"
        case .error: return "遇到问题"
        }
    }
}

private struct Update: Decodable {
    let mode: Mode?
    let label: String?
    let transcript: String?
    let level: Double?
    let done: Bool?
}

@MainActor private final class VoiceBar: NSObject {
    private let panel: VoicePanel
    private let brand = NSTextField(labelWithString: "FlagDive")
    private let wave = Waveform()
    private let status = NSTextField(labelWithString: "")
    private let caption = NSTextField(labelWithString: "")
    private var buttons: [Control] = []
    private var mode: Mode?
    private var action = ""
    private var text = ""
    private var done = false
    private var requested: String?

    override init() {
        let screen = NSScreen.main?.frame ?? .zero
        let w = min(876, max(640, screen.width - 36))
        panel = VoicePanel(contentRect: NSRect(x: 0, y: 0, width: w, height: 106),
                           styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.setFrameOrigin(NSPoint(x: floor(screen.midX - w / 2), y: screen.minY + 18))
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.appearance = NSAppearance(named: .darkAqua)
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.isMovableByWindowBackground = true
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        guard let view = panel.contentView else { return }
        view.wantsLayer = true
        view.layer?.cornerRadius = 25
        view.layer?.cornerCurve = .continuous
        view.layer?.backgroundColor = NSColor(srgbRed: 0.046, green: 0.074, blue: 0.124, alpha: 0.97).cgColor
        view.layer?.borderWidth = 1
        view.layer?.borderColor = NSColor.white.withAlphaComponent(0.24).cgColor

        let waveWidth: CGFloat = w >= 780 ? 130 : 82
        brand.frame = NSRect(x: 21, y: 62, width: 106, height: 28)
        brand.font = .systemFont(ofSize: 22, weight: .bold)
        wave.frame = NSRect(x: 134, y: 61, width: waveWidth, height: 32)
        status.frame = NSRect(x: 154 + waveWidth, y: 62, width: w - 476 - waveWidth, height: 28)
        status.font = .monospacedDigitSystemFont(ofSize: 20, weight: .semibold)
        status.lineBreakMode = .byTruncatingTail
        caption.frame = NSRect(x: 21, y: 13, width: w - 42, height: 35)
        caption.font = .systemFont(ofSize: 25, weight: .medium)
        caption.textColor = .white
        // Follow the newest words, including corrections to the ASR hypothesis.
        caption.lineBreakMode = .byTruncatingHead
        for item in [brand, wave, status, caption] as [NSView] { view.addSubview(item) }

        func add(_ command: String, _ title: String, _ icon: String, _ offset: CGFloat, _ width: CGFloat) {
            let button = Control(title: title, target: self, action: #selector(send(_:)))
            button.identifier = NSUserInterfaceItemIdentifier(command)
            button.setAccessibilityLabel(title)
            button.frame = NSRect(x: w - offset, y: 57, width: width, height: 40)
            button.isBordered = false
            button.focusRingType = .none
            button.font = .systemFont(ofSize: 16, weight: .semibold)
            button.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
            button.imagePosition = .imageLeading
            button.contentTintColor = command == "stop" ? Mode.error.color : .white
            button.wantsLayer = true
            button.layer?.cornerRadius = 13
            button.layer?.backgroundColor = (command == "stop" ? NSColor.systemRed : .white)
                .withAlphaComponent(command == "stop" ? 0.21 : 0.12).cgColor
            view.addSubview(button)
            buttons.append(button)
        }
        add("pause", "暂停改口", "pause.fill", 308, 112)
        add("takeover", "接管", "hand.raised.fill", 187, 81)
        add("stop", "停止", "stop.fill", 97, 81)
        refresh()
        panel.orderFrontRegardless()
    }

    @objc private func send(_ sender: Control) {
        guard sender.isEnabled, let command = sender.identifier?.rawValue else { return }
        requested = command
        refresh()
        FileHandle.standardOutput.write(Data((command + "\n").utf8))
    }

    private func refresh() {
        let tint = mode?.color ?? .white
        brand.textColor = tint
        wave.tint = tint
        status.textColor = tint
        status.stringValue = !text.isEmpty && !action.isEmpty ? action : mode?.title ?? ""
        caption.stringValue = text.isEmpty ? action : text
        for button in buttons {
            let pause = button.identifier?.rawValue == "pause"
            button.isHidden = done || mode == .done
            button.isEnabled = !button.isHidden && (requested == nil || requested == "pause")
                && !(pause && (mode == .paused || requested == "pause"))
            button.alphaValue = button.isEnabled ? 1 : 0.48
        }
    }

    func apply(_ update: Update) {
        if let level = update.level { wave.push(level) }
        if let value = update.mode {
            mode = value
            if requested == "pause" && value == .paused { requested = nil }
        }
        if let label = update.label { action = label }
        if let transcript = update.transcript {
            text = transcript.split(whereSeparator: \.isNewline).joined(separator: " ")
        }
        if let finished = update.done { done = finished }
        if update.mode != nil || update.label != nil || update.transcript != nil || update.done != nil { refresh() }
    }
}

@main private struct VoiceBarMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let bar = VoiceBar()
        DispatchQueue.global(qos: .userInitiated).async {
            let decoder = JSONDecoder()
            while let line = readLine() {
                guard let update = try? decoder.decode(Update.self, from: Data(line.utf8)) else { continue }
                DispatchQueue.main.async { bar.apply(update) }
            }
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        app.run()
    }
}
