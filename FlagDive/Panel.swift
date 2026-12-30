import AppKit
import AVFoundation
import SwiftUI

// Only the child created for this dialogue gets the audio frames. Reading and
// writing never block the main thread or the audio callback.
final class VoiceLink {
    private let process = Process()
    private let writer = Pipe()
    private let reader = Pipe()
    private let queue = DispatchQueue(label: "FlagDive.input")
    private let slots = DispatchSemaphore(value: 20)
    private var stopping = false
    func start(demo: String?, receive: @escaping ([String:Any])->Void) throws {
        guard let node=Bundle.main.object(forInfoDictionaryKey:"FlagDiveNode") as? String,
              node.hasPrefix("/"),FileManager.default.isExecutableFile(atPath:node)
        else {throw CocoaError(.fileNoSuchFile)}
        process.executableURL = URL(fileURLWithPath:node)
        guard let script = Bundle.main.path(forResource: "live", ofType: "cjs") else {
            throw CocoaError(.fileNoSuchFile)
        }
        process.arguments = [script] + (demo.map { ["--demo", $0] } ?? [])
        process.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
        process.standardOutput = reader
        process.standardInput = writer
        process.standardError = FileHandle.nullDevice
        try process.run()
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            var bytes = Data()
            let file = reader.fileHandleForReading
            while true {
                let chunk = file.availableData
                if chunk.isEmpty { break }
                bytes.append(chunk)
                while let i = bytes.firstIndex(of: 10) {
                    let line = bytes[..<i]
                    if let m = try? JSONSerialization.jsonObject(with: line) as? [String:Any] {
                        DispatchQueue.main.async { receive(m) }
                    }
                    bytes.removeSubrange(...i)
                }
                if bytes.count > 300000 { break }
            }
            DispatchQueue.main.async { receive(["event":"eof"]) }
        }
    }
    func send(_ type: String, _ value: String = "") {
        var message = ["type":type]
        if type == "mic" { message["data"] = value }
        else if !value.isEmpty { message["id"] = value }
        let payload = message
        queue.async { [self] in
            defer { if type == "mic" { slots.signal() } }
            guard !stopping, var data = try? JSONSerialization.data(withJSONObject: payload) else { return }
            data.append(10)
            try? writer.fileHandleForWriting.write(contentsOf: data)
            if type == "stop" {
                stopping = true
                try? writer.fileHandleForWriting.close()
            }
        }
    }
    func frame(_ data: Data) -> Bool {
        guard slots.wait(timeout: .now()) == .success else { return false }
        send("mic", data.base64EncodedString())
        return true
    }
    func stop() {
        send("stop")
        DispatchQueue.global().asyncAfter(deadline: .now()+3) { [process] in
            if process.isRunning { process.terminate() }
        }
    }
}

final class Session: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published var active = false
    @Published var preview = false
    @Published var listening = false
    @Published var speaking = false
    @Published var phase = "待机"
    @Published var note = ""
    @Published var answer = ""
    @Published var task = ""
    @Published var working = false
    @Published var step = ""
    @Published var trouble = false
    @Published var earlyFocus = false
    @Published var hint = ""
    @Published var demo: String?
    @Published var replayResult = ""
    private var clipStart: TimeInterval?
    private var demoReceived = false
    private let windows = WindowPreview()
    private var predicted: SourceApp?
    private var taskID = ""
    private var turn = -1
    private var link: VoiceLink?
    private var connection = UUID()
    private let audio = AudioIO()
    private var player: AVAudioPlayer?

    func sample() {
        if preview { player?.stop(); player = nil; preview = false; return }
        guard !active, let url = Bundle.main.url(forResource:"listen", withExtension:"wav"),
              let player = try? AVAudioPlayer(contentsOf:url) else { return }
        self.player = player
        player.delegate = self
        preview = player.play()
        if !preview { note = "请检查音频输出设备。"; trouble = true }
    }
    func audioPlayerDidFinishPlaying(_ source: AVAudioPlayer, successfully flag: Bool) {
        if player === source { player = nil; preview = false }
    }
    func start(demo: String? = nil) {
        guard !active else { return }
        if preview { sample() }
        let id = UUID()
        connection = id
        phase = "正在请求麦克风"
        trouble = false; active = true; note = ""; replayResult = ""
        self.demo = demo; demoReceived = false
        if demo != nil { launch(id); return }
        AVCaptureDevice.requestAccess(for: .audio) { [weak self] allowed in
            DispatchQueue.main.async { [weak self] in
                guard let self, self.connection == id, self.active else { return }
                guard allowed else { return self.stop("请在系统设置的“隐私与安全 · 麦克风”中允许 FlagDive。") }
                self.launch(id)
            }
        }
    }
    private func launch(_ id: UUID) {
        let pipe = VoiceLink()
        phase = "连接内网语音服务"
        link = pipe
        do {
            try pipe.start(demo:demo) { [weak self] event in
                guard let self, self.connection == id, self.active else { return }
                self.handle(event)
            }
        } catch { stop("无法启动语音进程，请检查 Node 和应用文件。") }
    }
    private func handle(_ e:[String:Any]) {
        guard let pipe = link, let kind = e["event"] as? String else { return }
        let message = e["message"] as? String ?? ""
        let source = SourceApp(rawValue:e["app"] as? String ?? "")
        let time = String(format:"%.2f 秒", (e["ms"] as? Double ?? 0)/1000)
        switch kind {
        case "ready":
            if demo != nil { phase = "原速回放"; return }
            let id = connection
            do {
                try audio.start(onFrame: { [weak self, weak pipe] frame in
                    guard let pipe, !pipe.frame(frame) else { return }
                    DispatchQueue.main.async {
                        if self?.connection == id { self?.stop("发送积压，已停止收音。") }
                    }
                }, onError: { [weak self] error in self?.stop(error) })
                listening = true
                phase = "正在听"
            } catch { stop(error.localizedDescription) }
        case "clip":
            clipStart = ProcessInfo.processInfo.systemUptime
        case "candidate":
            guard let source, task.isEmpty else { return }
            predicted = source
            hint = "可能要用" + source.name + "，正在核对"
        case "intent":
            guard let source, source == predicted, task.isEmpty else { return }
            hint = "已识别目标 · " + source.name
            if let demo { replayResult = demo + " · 识别" + source.name + " " + time }
        case "window_ready":
            guard earlyFocus, let source, source == predicted, task.isEmpty else { return }
            guard e["ok"] as? Bool == true else { hint = "桌面未就绪，已跳过切窗"; return }
            windows.show(source) { [weak self] text, success in
                guard let self, self.active, self.predicted == source else { return }
                self.hint = text
                if let start = self.clipStart {
                    let elapsed = ProcessInfo.processInfo.systemUptime - start
                    self.replayResult += success ? String(format:" · 切窗 %.2f 秒",elapsed) : " · " + text
                }
            }
        case "withdraw","voice_stop","intent_unavailable":
            windows.release(restore:true); predicted = nil
            hint = kind == "voice_stop" ? "听到停止指令" :
                kind == "withdraw" ? "已撤回预判" : "本地识别不可用，继续等待完整语音"
        case "demo_request":
            if let demo {
                demoReceived = true
                phase = "已收到完整指令"
                replayResult += (replayResult.isEmpty ? demo + " · " : "\n") + "完整委派 " + time + " · 未提交 M4"
                answer = message
            }
        case "speaker":
            if let raw = e["data"] as? String, let data = Data(base64Encoded:raw) {
                if !speaking { speaking = true }
                audio.play(data)
            }
        case "interrupt":
            audio.interrupt()
            speaking = false
        case "speech.confirmed":
            if !working { windows.begin(); predicted = nil; hint = "" }
            phase = "正在听你说"
            answer = ""; turn = -1
        case "speech.end":
            phase = "正在思考"
        case "text":
            if demo != nil { return }
            let t = e["turn"] as? Int ?? -1
            if t != turn { answer = ""; turn = t }
            answer = String((answer + (e["text"] as? String ?? "")).suffix(360))
            phase = "正在回答"
        case "audio.done":
            if demo != nil { return }
            speaking = false; phase = "正在听"
        case "request":
            guard let id = e["id"] as? String, !id.isEmpty else { return }
            if let predicted, !message.contains(predicted.name) { windows.release(restore:true) }
            hint = ""
            taskID = id; task = message; note = ""; trouble = false
        case "executing": step = "正在读取桌面"
        case "action": step = (e["label"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "正在操作"
        case "declined", "cancelled", "result":
            windows.release(restore:!working); hint = ""; predicted = nil
            working = false; taskID = ""; task = ""; step = ""
            if kind == "result" {
                trouble = (e["ok"] as? Bool) != true
                note = (trouble ? "桌面未确认 · " : "桌面报告 · ") + message
            } else {
                let reason = e["reason"] as? String
                note = reason == "too_long" ? "任务过长，请分步说。" :
                    reason == "revised" ? "听到新指令，上次待确认的任务已取消。" :
                    reason == "expired" ? "确认已超时，未执行。" : kind == "cancelled" ? "任务已停止" : "已拒绝操作"
            }
        case "failure": stop(message.isEmpty ? "语音服务出错" : message)
        case "ended" where demo != nil:
            if !demoReceived { replayResult += "  未收到完整委派" }
            stop()
        case "ended", "eof": stop("连接已结束，可以重新开始。")
        default: break
        }
    }
    func approve() {
        guard active, demo == nil, !working, !taskID.isEmpty else { return }
        windows.release(restore:false)
        working = true; step = "正在检查桌面权限"
        link?.send("approve", taskID)
    }
    func reject() {
        if working { link?.send("cancel"); step = "正在停止" }
        else if !taskID.isEmpty { link?.send("decline", taskID); taskID = ""; task = "" }
    }
    func stop(_ reason: String = "") {
        connection = UUID()
        windows.release(restore:!working)
        demo = nil; hint = ""; predicted = nil; clipStart = nil; earlyFocus = false
        if preview { sample() }
        audio.stop()
        link?.stop(); link = nil
        active = false; listening = false; speaking = false; turn = -1
        task = ""; taskID = ""; working = false; answer = ""; step = ""
        trouble = !reason.isEmpty; note = reason; phase = "待机"
    }
}

private let mint = Color(red:0.44,green:0.95,blue:0.82)
private let mist = Color(red:0.70,green:0.77,blue:0.83)
struct Pulse: View {
    let moving: Bool
    var body: some View {
        TimelineView(.animation(minimumInterval: 0.05, paused: !moving)) { timeline in
            let time = moving ? timeline.date.timeIntervalSinceReferenceDate * 5 : 0
            HStack(spacing: 3) {
                ForEach(0..<7, id: \.self) { n in
                    let amp = 5.0 * Double(4 - abs(n - 3))
                    Capsule().fill(mint).frame(width: 3, height: 4 + amp * (0.74 + 0.26 * sin(time + Double(n)*2.2)))
                }
            }.frame(width:40,height:28)
        }.accessibilityHidden(true)
    }
}

struct Pill: ButtonStyle {
    var primary = false
    var danger = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size:13,weight:.semibold))
            .padding(.horizontal,14).frame(height:35)
            .background(primary ? mint : (danger ? Color.red.opacity(0.24) : Color.white.opacity(0.095)), in:Capsule())
            .foregroundStyle(primary ? Color(red:0.04,green:0.13,blue:0.15) : .white)
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Capsule())
    }
}
struct Console: View {
    @ObservedObject var session: Session
    let resize: (CGFloat)->Void
    var title: String {
        if session.preview { return "B2 试听 · 已录制" }
        if let demo = session.demo { return demo + " · " + session.phase }
        if session.working { return "M4 正在操作桌面" }
        if !session.task.isEmpty { return "请确认桌面任务" }
        return session.active ? session.phase : "FlagDive"
    }
    @ViewBuilder var controls: some View {
        if !session.active {
            HStack(spacing:9) {
                Button { session.start() } label: {
                    Label("开始对话", systemImage:"mic.fill").frame(maxWidth:.infinity)
                }.buttonStyle(Pill(primary:true))
                if Bundle.main.url(forResource:"listen",withExtension:"wav") != nil {
                    Button { session.sample() } label: {
                        Label(session.preview ? "停止试听" : "试听示例", systemImage: session.preview ? "stop.fill":"play.fill")
                    }.buttonStyle(Pill())
                }
            }
        } else {
            HStack(spacing:8) {
                if !session.task.isEmpty {
                    if !session.working {
                        Button("允许执行") { session.approve() }.buttonStyle(Pill(primary:true))
                    }
                    Button(session.working ? "取消操作" : "拒绝") { session.reject() }.buttonStyle(Pill())
                }
                Spacer(minLength:0)
                Button(session.demo == nil ? "结束对话" : "结束回放") { session.stop() }.buttonStyle(Pill(danger:true))
            }
        }
    }
    var body: some View {
        VStack(alignment:.leading, spacing:14) {
            HStack(spacing:12) {
                Pulse(moving:session.speaking || session.preview)
                VStack(alignment:.leading,spacing:3) {
                    Text(title).font(.system(size:17,weight:.semibold,design:.rounded))
                    Text(session.demo != nil ? "静音回放   /   不开麦、不执行任务" :
                        session.active ? (session.listening ? "麦克风已开   /   内网双工" : "麦克风未开启") : "MiniCPM-o    ×    MiniMax M4")
                        .font(.system(size:11,weight:.medium)).foregroundStyle(mist)
                }
                Spacer()
                Button { NSApp.terminate(nil) } label: {
                    Image(systemName:"xmark").font(.system(size:11,weight:.semibold))
                        .foregroundStyle(mist).frame(width:26,height:26).background(.white.opacity(0.08),in: Circle())
                }.buttonStyle(.plain).accessibilityLabel("退出 FlagDive").help("退出 FlagDive 并停止收音")
            }
            if session.working {
                Text(session.step).lineLimit(2).foregroundStyle(mint)
            } else if !session.task.isEmpty {
                Text("以下指令将交给 CPM-o Desktop，45 秒内有效。").font(.system(size:12)).foregroundStyle(mist)
                ScrollView { Text(session.task).lineSpacing(4).frame(maxWidth:.infinity,alignment:.leading).fixedSize(horizontal:false,vertical:true) }
                    .frame(height:164).padding(10).background(.white.opacity(0.06),in:RoundedRectangle(cornerRadius:10))
            } else if !session.active {
                Text(session.preview ? "保留原始等待时间。试听只播放录音，麦克风保持关闭。" : "语音发往内网 MiniCPM-o，本机同步识别应用。你确认后，M4 才能查看屏幕和执行任务。")
                    .foregroundStyle(mist).lineSpacing(4).fixedSize(horizontal:false,vertical:true)
                if !session.preview {
                    VStack(alignment:.leading,spacing:6) {
                        Toggle("边听边切窗",isOn:$session.earlyFocus)
                            .toggleStyle(.switch).controlSize(.small).tint(mint).fontWeight(.medium)
                        Text("仅本次，允许切到已运行的预览或计算器。请各留一个窗口。")
                            .foregroundStyle(mist).font(.system(size:12)).fixedSize(horizontal:false,vertical:true)
                    }
                    if Bundle.main.url(forResource:"spoken-A2",withExtension:"wav") != nil {
                        HStack(spacing:8) {
                            Text("静音回放").fontWeight(.medium)
                            Spacer()
                            ForEach(["A2","B2","C3"],id:\.self) { key in
                                if Bundle.main.url(forResource:"spoken-"+key,withExtension:"wav") != nil {
                                    Button(key) { session.start(demo:key) }.buttonStyle(Pill())
                                        .help("原速发给内网模型。不开麦、不提交桌面任务。")
                                }
                            }
                        }
                    }
                }
            } else {
                if !session.hint.isEmpty {
                    Label(session.hint,systemImage:"macwindow").foregroundStyle(mint).lineLimit(2)
                }
                Text(session.answer.isEmpty ? (session.demo == nil ? "可以直接说话，也可以在回答中途打断。" : "正在用原录音测试，等待完整委派。") : session.answer)
                    .foregroundStyle(session.answer.isEmpty ? mist : .white).lineSpacing(4).lineLimit(6).fixedSize(horizontal:false,vertical:true)
            }
            if !session.replayResult.isEmpty && !session.preview {
                Text(session.replayResult).monospacedDigit().lineSpacing(3).foregroundStyle(mint)
                    .fixedSize(horizontal:false,vertical:true)
            }
            if !session.note.isEmpty && !session.working {
                Text(session.note).font(.system(size:12)).foregroundStyle(session.trouble ? .orange : mint)
                    .lineLimit(4).fixedSize(horizontal:false,vertical:true)
            }
            controls
        }
        .font(.system(size:13)).padding(18).frame(width:350).fixedSize(horizontal:true,vertical:true)
        .foregroundStyle(.white)
        .background(LinearGradient(colors:[Color(red:0.085,green:0.165,blue:0.205),Color(red:0.052,green:0.079,blue:0.126)],startPoint:.topLeading,endPoint:.bottomTrailing))
        .clipShape(RoundedRectangle(cornerRadius:21,style:.continuous))
        .overlay(RoundedRectangle(cornerRadius:21,style:.continuous).stroke(.white.opacity(0.17),lineWidth:1))
        .onGeometryChange(for:CGFloat.self) { $0.size.height } action: { resize($0) }
        .preferredColorScheme(.dark)
    }
}

final class FloatingPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}
@main
final class FlagDiveApp: NSObject, NSApplicationDelegate {
    private let session = Session()
    private var panel: FloatingPanel!
    static func main() {
        signal(SIGPIPE, SIG_IGN)
        let app = NSApplication.shared
        let controller = FlagDiveApp()
        app.delegate = controller
        app.setActivationPolicy(.regular)
        withExtendedLifetime(controller) { app.run() }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let appMenu = NSMenu()
        let root = NSMenuItem()
        menu.addItem(root)
        root.submenu = appMenu
        appMenu.addItem(withTitle:"退出 FlagDive",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        NSApp.mainMenu = menu
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1280,height:720)
        let frame = NSRect(x:screen.maxX - 374, y:screen.maxY - 434, width:350, height:200)
        panel = FloatingPanel(contentRect:frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        panel.title = "FlagDive"
        panel.isReleasedWhenClosed = false
        panel.isFloatingPanel = true
        panel.becomesKeyOnlyIfNeeded = true
        panel.isMovableByWindowBackground = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.hasShadow = true
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
        let host = NSHostingView(rootView:Console(session:session,resize:{ [weak self] height in
            DispatchQueue.main.async { self?.resize(height) }
        }))
        host.sizingOptions = []
        panel.contentView = host
        resize(host.fittingSize.height)
        panel.orderFrontRegardless()
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(pauseSession),name:NSWorkspace.willSleepNotification,object:nil)
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(pauseSession),name:NSWorkspace.sessionDidResignActiveNotification,object:nil)
        DistributedNotificationCenter.default().addObserver(self,selector:#selector(pauseSession),name:Notification.Name("com.apple.screenIsLocked"),object:nil)
    }
    private func resize(_ height: CGFloat) {
        guard height > 0 else { return }
        let old = panel.frame
        let f = panel.screen?.visibleFrame ?? old
        let h = ceil(height)
        panel.setFrame(NSRect(x:old.minX,y:max(f.minY,old.maxY-h),width:350,height:h),display:true)
    }
    @objc func pauseSession() {
        DispatchQueue.main.async { [weak self] in self?.session.stop() }
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        panel.orderFrontRegardless()
        return true
    }
    func applicationWillTerminate(_ notification: Notification) { session.stop() }
}
