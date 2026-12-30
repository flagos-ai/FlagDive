// Called by watch.py. Poll only while the trial is active.
import AppKit
import Darwin

let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let limit = Int(CommandLine.arguments[2])! * 1000
let start = directory.appendingPathComponent("start").path
let stop = directory.appendingPathComponent("stop").path
let target = directory.appendingPathComponent("Bench.txt").path
let labels = [
    "com.apple.preview": "Preview", "com.apple.calculator": "Calculator",
    "com.apple.textedit": "TextEdit", "com.openai.sky.dive": "Skydive",
    "cn.modelbest.cpm-harness": "CPM-o Desktop"
]
let workspace = NSWorkspace.shared
let files = FileManager.default
func now() -> Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }
func emit(_ event: String, _ ms: Int, _ fields: [String: Any] = [:]) {
    var row = fields
    row["event"] = event
    row["ms"] = ms
    var line = try! JSONSerialization.data(withJSONObject: row, options: .sortedKeys)
    line.append(10)
    FileHandle.standardOutput.write(line)
}
func sample() -> [String: String] {
    // Reopen for each sample so atomic replacements by TextEdit are visible.
    let fd = open(target, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    guard fd >= 0 else { return ["error": "unavailable"] }
    let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? file.close() }
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_nlink == 1
    else { return ["error": "not_regular_or_linked"] }
    do {
        let bytes = try file.read(upToCount: 65537) ?? Data()
        if bytes.count > 65536 { return ["error": "oversize"] }
        if let text = String(data: bytes, encoding: .utf8) { return ["text": text] }
        return ["base64": bytes.base64EncodedString()]
    } catch { return ["error": "read_failed"] }
}
func tick() { RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.02)) }

emit("ready", 0, ["limit_ms": limit, "poll_ms": 20])
while !files.fileExists(atPath: start) {
    if files.fileExists(atPath: stop) { emit("cancelled", 0); exit(0) }
    tick()
}
let detected = now()
let wall = Date()
let signal = (try? files.attributesOfItem(atPath: start)[.modificationDate] as? Date) ?? wall
let lag = max(0, Int(wall.timeIntervalSince(signal) * 1000))
let origin = detected - lag
emit("start", 0, ["unix_ms": Int(signal.timeIntervalSince1970 * 1000), "detected_ms": lag])
var lastApp = ""
var lastFile: [String: String] = [:]
// Count only normal-size windows of the test applications. Some assistants can
// operate while their own panel has keyboard focus. No window titles or images.
let observed = Set(["Preview", "Calculator", "TextEdit", "Skydive"])
var lastVisible: [String]? = nil
var lastCheck = -250
func visibleApps() -> [String] {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                         kCGNullWindowID) as? [[String: Any]] ?? []
    let apps = Dictionary(uniqueKeysWithValues: workspace.runningApplications.compactMap {
        app -> (Int, String)? in
        guard let label = labels[app.bundleIdentifier?.lowercased() ?? ""],
              observed.contains(label) else { return nil }
        return (Int(app.processIdentifier), label)
    })
    var seen = Set<String>()
    return list.compactMap { window in
        guard let pid = window[kCGWindowOwnerPID as String] as? Int, let label = apps[pid],
              let b = window[kCGWindowBounds as String] as? [String: NSNumber],
              (b["Width"]?.intValue ?? 0) > 160, (b["Height"]?.intValue ?? 0) > 80,
              seen.insert(label).inserted else { return nil }
        return label
    }
}
while true {
    let ms = now() - origin
    let app = labels[workspace.frontmostApplication?.bundleIdentifier?.lowercased() ?? ""] ?? "other"
    if app != lastApp { emit("front", ms, ["app": app]); lastApp = app }
    let content = sample()
    if content != lastFile { emit("file", ms, content); lastFile = content }
    if ms >= limit || files.fileExists(atPath: stop) {
        emit("end", ms, ["reason": ms >= limit ? "timeout" : "stop", "final": content])
        break
    }
    if ms - lastCheck >= 250 {
        let visible = visibleApps()
        if visible != lastVisible {
            emit("visible", now() - origin, ["apps": visible])
            lastVisible = visible
        }
        lastCheck = ms
    }
    tick()
}
