import AppKit

// Voluntary, short-lived focus changes only. No screen images, event synthesis,
// AX input, user-supplied URLs, or document opens.
enum SourceApp: String {
    case preview, calculator
    var name: String { self == .preview ? "预览" : "计算器" }
    var bundle: String { self == .preview ? "com.apple.Preview" : "com.apple.calculator" }
}

final class WindowPreview {
    private var origin: NSRunningApplication?
    private var target: NSRunningApplication?
    private var generation = 0
    private var attempted = false
    private let workspace = NSWorkspace.shared

    // This is a nonactivating panel. Prefer a cooperative request, then use
    // Launch Services only for these already-running, built-in applications.
    // Do not reopen an arbitrary app from the user's previous foreground.
    private func focus(_ app: NSRunningApplication) -> Bool {
        guard app.isFinishedLaunching, !app.isTerminated, !app.isHidden else { return false }
        if app.activate(options: []) { return true }
        guard let url = app.bundleURL, let id = app.bundleIdentifier?.lowercased(),
              let name = ["com.apple.preview":"Preview", "com.apple.calculator":"Calculator",
                          "com.apple.textedit":"TextEdit"][id],
              url.path == "/System/Applications/" + name + ".app", !app.isTerminated else { return false }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        config.promptsUserIfNeeded = false
        config.addsToRecentItems = false
        config.createsNewApplicationInstance = false
        config.allowsRunningApplicationSubstitution = false
        workspace.openApplication(at:url,configuration:config,completionHandler:nil)
        return true
    }

    func begin() {
        release(restore: true)
        attempted = false
        origin = workspace.frontmostApplication
    }

    private func visibleWindowCount(_ app: NSRunningApplication) -> Int {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],
                                                  kCGNullWindowID) as? [[String:Any]] ?? []
        return windows.filter {
            guard ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier,
                  ($0[kCGWindowLayer as String] as? Int) == 0,
                  let bounds = $0[kCGWindowBounds as String] as? [String:NSNumber]
            else { return false }
            return (bounds["Width"]?.intValue ?? 0) >= 160 && (bounds["Height"]?.intValue ?? 0) >= 80
        }.count
    }

    func show(_ source: SourceApp, report: @escaping (String,Bool)->Void) {
        guard !attempted else { report("已改口，等待完整任务",false); return }
        attempted = true
        let matches = workspace.runningApplications.filter {
            $0.bundleIdentifier?.lowercased() == source.bundle.lowercased() &&
            $0.bundleURL?.path.hasPrefix("/System/Applications/") == true && !$0.isTerminated
        }
        // Under Stage Manager a running application can have *zero* windows
        // in the active set. Check again after activation before reporting it.
        guard matches.count == 1, let app = matches.first, !app.isHidden else {
            report("请先打开\(source.name)",false); return
        }
        guard visibleWindowCount(app) <= 1 else {
            report("\(source.name)有多个窗口，已跳过",false); return
        }
        guard let origin, origin.isActive, origin.bundleIdentifier != "com.apple.loginwindow" else {
            report("前台已变化，跳过切窗",false); return
        }
        if app.isActive { report("\(source.name)原本就在前台",false);return }
        guard focus(app) else { report("系统未允许切到\(source.name)",false);return }
        target = app
        let token = generation
        let until = ProcessInfo.processInfo.systemUptime + 1.5
        func check() {
            guard token == self.generation else { return }
            if app.isActive && self.workspace.frontmostApplication?.processIdentifier == app.processIdentifier
                && self.visibleWindowCount(app) == 1 {
                report("已切到\(source.name)",true)
            } else if ProcessInfo.processInfo.systemUptime < until {
                DispatchQueue.main.asyncAfter(deadline:.now() + 0.02) { check() }
            } else {
                self.release(restore:true)
                report("没有确认唯一的\(source.name)窗口",false)
            }
        }
        check()
    }

    func release(restore: Bool) {
        generation += 1
        if restore, let target, target.isActive, let origin, !origin.isTerminated, !origin.isHidden {
            _ = focus(origin)
        }
        target = nil
        origin = nil
    }
}
