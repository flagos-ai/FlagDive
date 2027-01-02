// Capture and low-level input for an isolated window benchmark. No AX, DOM,
// OCR, pasteboard or file-content access. The manifest is host-only.
import AppKit
import ScreenCaptureKit
import Carbon
import CryptoKit

nonisolated(unsafe) private var interrupted:sig_atomic_t=0

struct PixelWindow: Equatable {
    struct Grant: Decodable {
        let kind: String
        let titleHash: String
        let pid: pid_t
        let number: CGWindowID?
        var inputStamp: String?
    }
    let kind: String, pid: pid_t, number: CGWindowID, frame: CGRect
    static func digest(_ text:String)->String {
        SHA256.hash(data:Data(text.utf8)).map{String(format:"%02x",$0)}.joined()
    }
    // Local only. Capture a generation, not the keys, mouse paths or event
    // stream. Session-tap events from this writer stay out of the HID counts.
    private static func inputStamp() -> String {
        let types:[CGEventType]=[.keyDown,.keyUp,.flagsChanged,.mouseMoved,.scrollWheel,
            .leftMouseDown,.leftMouseUp,.leftMouseDragged,.rightMouseDown,.rightMouseUp,
            .rightMouseDragged,.otherMouseDown,.otherMouseUp,.otherMouseDragged,.tabletPointer]
        return digest(types.map { String(CGEventSource.counterForEventType(.hidSystemState,eventType:$0)) }
            .joined(separator:"/"))
    }
    static func allowed(_ path:String) throws -> [Grant] {
        try JSONDecoder().decode([Grant].self,from:Data(contentsOf:URL(fileURLWithPath:path)))
    }
    static func front(_ permits:[Grant], pinned:Self?=nil) throws -> Self {
        let list: [[String:Any]]?
        if let pinned {
            list=CGWindowListCopyWindowInfo(.optionIncludingWindow,pinned.number) as? [[String:Any]]
        } else {
            list=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]]
        }
        guard let session=CGSessionCopyCurrentDictionary() as? [String:Any],
              session["kCGSSessionOnConsoleKey"] as? Bool==true,
              session["CGSSessionScreenIsLocked"] as? Bool != true,!IsSecureEventInputEnabled(),
              let app=NSWorkspace.shared.frontmostApplication,
              let list,
              let row=list.first(where:{ entry in
                  guard entry["kCGWindowLayer"] as? Int==0 else {return false}
                  // macOS displays a small sharing indicator inside the title
                  // bar. Only skip it if owned by the same app and completely
                  // outside the content rectangle of the granted window.
                  if entry["kCGWindowOwnerPID"] as? pid_t==app.processIdentifier,
                     let b=entry["kCGWindowBounds"] as? [String:Any],
                     let rect=CGRect(dictionaryRepresentation:b as CFDictionary),
                     rect.width<=90,rect.height<=26,
                     let base=list.first(where:{ other in
                         guard other["kCGWindowLayer"] as? Int==0,
                               other["kCGWindowOwnerPID"] as? pid_t==app.processIdentifier,
                               let b=other["kCGWindowBounds"] as? [String:Any],
                               let candidate=CGRect(dictionaryRepresentation:b as CFDictionary) else {return false}
                         return candidate.width>=400 && candidate.height>=250
                     }),
                     let box=base["kCGWindowBounds"] as? [String:Any],
                     let parent=CGRect(dictionaryRepresentation:box as CFDictionary),
                     parent.contains(rect),rect.maxY<=parent.minY+38 {return false}
                  return true
              }),
              row["kCGWindowIsOnscreen"] as? Bool==true,
              let pid=row["kCGWindowOwnerPID"] as? pid_t,app.processIdentifier==pid,
              let id=row["kCGWindowNumber"] as? CGWindowID,
              let title=row["kCGWindowName"] as? String,
              let bounds=row["kCGWindowBounds"] as? [String:Any],
              let frame=CGRect(dictionaryRepresentation:bounds as CFDictionary),
              frame.width>=400,frame.height>=250,CGDisplayBounds(CGMainDisplayID()).contains(frame)
              else {throw GuardError.changed}
        let kinds=["finder":"com.apple.finder","page":"com.apple.Safari",
                   "draft":"com.apple.TextEdit","source":"com.apple.TextEdit"]
        let matches=permits.filter{ grant in
            kinds[grant.kind]==app.bundleIdentifier && grant.pid==pid &&
            (grant.number==id || (grant.kind=="source" && grant.number==nil)) &&
            (grant.titleHash==digest(title) ||
                (grant.kind=="draft" && [" — 已编辑"," — Edited"].contains{title.hasSuffix($0) &&
                    grant.titleHash==digest(String(title.dropLast($0.count)))}))
        }
        guard matches.count==1, matches[0].kind != "page" || (frame.width>=780 && frame.height>=480) else {throw GuardError.wrongDocument}
        return Self(kind:matches[0].kind,pid:pid,number:id,frame:frame)
    }
    // Fixed privacy margins, independent of file and target positions.
    var region:CGRect {
        let left:CGFloat=kind=="finder" ? 170 : kind=="page" ? 340 : 0
        let top:CGFloat=kind=="page" ? 142 : kind=="finder" ? 54 : 26
        return CGRect(x:frame.minX+left,y:frame.minY+top,width:frame.width-left-16,height:frame.height-top-18)
    }
    var stamp:String { Self.digest("\(pid)/\(number)/\(frame)") }
}

@MainActor final class PixelStream {
    private var pin:PixelWindow?, stream:SCStream?, sink:LatestFrame?
    private var epoch=0
    private let grants:[PixelWindow.Grant]
    init(_ path:String){grants=(try? PixelWindow.allowed(path)) ?? []}
    func clear() async {
        let old=stream
        pin=nil;stream=nil;sink=nil
        try? await old?.stopCapture()
    }
    func read() async throws -> ([String:Any],CVPixelBuffer?) {
        let win=try PixelWindow.front(grants,pinned:pin)
        if let pin, ["source","draft"].contains(pin.kind) {
            let above=CGWindowListCopyWindowInfo([.optionOnScreenAboveWindow,.excludeDesktopElements],pin.number) as? [[String:Any]]
            guard let above,!above.contains(where:{ other in
                guard other["kCGWindowLayer"] as? Int==0,
                      let b=other["kCGWindowBounds"] as? [String:Any],
                      let rect=CGRect(dictionaryRepresentation:b as CFDictionary) else {return false}
                return rect.intersects(win.region) || rect.width>=400
            }) else {throw GuardError.changed}
        }
        if win != pin {
            await clear()
            let sc=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
            guard let display=sc.displays.first(where:{$0.displayID==CGMainDisplayID()}),
                  let window=sc.windows.first(where:{$0.windowID==win.number && $0.owningApplication?.processID==win.pid}),
                  window.frame==win.frame,try PixelWindow.front(grants,pinned:win)==win else {throw GuardError.changed}
            let config=SCStreamConfiguration()
            config.width=980;config.height=752
            config.pixelFormat=HardwareVideo.format
            config.minimumFrameInterval=CMTime(value:1,timescale:30)
            config.capturesAudio=false;config.showsCursor=false;config.queueDepth=3
            config.sourceRect=win.region
            config.preservesAspectRatio=false;config.scalesToFit=true
            let filter=SCContentFilter(display:display,including:[window])
            let output=LatestFrame()
            let next=SCStream(filter:filter,configuration:config,delegate:output)
            try next.addStreamOutput(output,type:.screen,sampleHandlerQueue:DispatchQueue(label:"FlagDive.Pixels"))
            try await next.startCapture()
            stream=next;sink=output;pin=win;epoch+=1
        }
        guard let sink else {throw GuardError.capture}
        let (serial,pixel)=try sink.take()
        guard try PixelWindow.front(grants,pinned:win)==win else {throw GuardError.changed}
        guard let pixel else {return (["mask":true,"reason":"warming"],nil)}
        return (["app":win.kind,"epoch":epoch,"serial":serial,"stamp":win.stamp],pixel)
    }
}

// Used by the test fixture creator *before* the model is connected. Only
// return a matching front window identity, never the rest of the window list.
extension PixelWindow {
    static func bind(_ kind:String,_ expected:String) throws -> [String:Any] {
        guard let app=NSWorkspace.shared.frontmostApplication,
              let list=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]],
              let row=list.first(where:{$0["kCGWindowLayer"] as? Int==0}),
              let id=row["kCGWindowNumber"] as? CGWindowID else {throw GuardError.changed}
        let hash=digest(expected)
        let g=Grant(kind:kind,titleHash:hash,pid:app.processIdentifier,number:id)
        _=try front([g])
        return ["kind":kind,"pid":g.pid,"number":id,"titleHash":hash,"inputStamp":inputStamp()]
    }
}

extension PixelWindow {
    // Only report a policy refusal before the first event. Losing focus,
    // cancellation and partially posted sequences remain terminal.
    struct DeniedBeforeInput: Error {}
    enum InputStop: Error { case inputChanged, modifierHeld, missingBinding }
    struct Input: Decodable {
        var stamp:String, action:String
        var x:Int?, y:Int?, lines:Int?, text:String?, key:String?
    }
    // A stamp is generated locally when a frame is released. Never accept
    // window IDs, paths or absolute display coordinates from the model.
    @MainActor static func perform(_ path:String) throws {
        let grants=try allowed(path)
        let data=FileHandle.standardInput.readDataToEndOfFile()
        guard data.count<4096 else {throw GuardError.changed}
        let cmd=try JSONDecoder().decode(Input.self,from:data)
        let win=try front(grants)
        guard win.stamp==cmd.stamp else {throw GuardError.wrongDocument}
        guard CGPreflightPostEventAccess() else {throw GuardError.permission}
        let stop=URL(fileURLWithPath:path).deletingLastPathComponent().appendingPathComponent("stop")
        func cancelled() -> Bool {interrupted != 0 || FileManager.default.fileExists(atPath:stop.path)}
        // A not-yet-opened source can have a title-only grant. It cannot
        // establish or refresh permission for the rest of this session.
        let bound=grants.filter{$0.number != nil}
        guard !bound.isEmpty,bound.allSatisfy({$0.inputStamp != nil}) else {throw InputStop.missingBinding}
        func checkGeneration() throws {
            guard !cancelled() else {throw GuardError.changed}
            let current=inputStamp()
            guard bound.allSatisfy({$0.inputStamp==current}) else {throw InputStop.inputChanged}
        }
        func checkInput() throws {
            try checkGeneration()
            guard (SystemInputEvents().idleTime(.all) ?? 0)>0.45 else {throw GuardError.notFocused}
            guard CGEventSource.flagsState(.combinedSessionState)
                .intersection([.maskCommand,.maskControl,.maskAlternate,.maskShift]).isEmpty
                else {throw InputStop.modifierHeld}
        }
        try checkInput()
        guard let source=CGEventSource(stateID:.combinedSessionState) else {throw GuardError.capture}
        // A signal can interrupt a chord. Always balance down/up and never
        // start another key or mouse pair once cancellation is observed.
        let previous=signal(SIGTERM,{ _ in interrupted=1 })
        defer {signal(SIGTERM,previous)}
        func key(_ code:CGKeyCode,_ flags:CGEventFlags=[],_ value:String?=nil) throws {
            guard let down=CGEvent(keyboardEventSource:source,virtualKey:code,keyDown:true),
                  let up=CGEvent(keyboardEventSource:source,virtualKey:code,keyDown:false) else {throw GuardError.capture}
            for event in [down,up] {
                event.flags=flags
                if let value {
                    let units=Array(value.utf16)
                    event.keyboardSetUnicodeString(stringLength:units.count,unicodeString:units)
                }
                if event === down {try checkGeneration()}
                event.timestamp=DispatchTime.now().uptimeNanoseconds
                event.post(tap:.cgSessionEventTap)
                Thread.sleep(forTimeInterval:0.035)
            }
        }
        // Flags on a synthesized key alone can leave Command latched.
        // Balance every chord, including intra-app window switching.
        func chord(_ code:CGKeyCode,count:Int=1) throws {
            guard let command=CGEvent(keyboardEventSource:source,virtualKey:55,keyDown:true),
                  let release=CGEvent(keyboardEventSource:source,virtualKey:55,keyDown:false)
                else {throw GuardError.changed}
            command.flags = .maskCommand
            release.flags=[]
            guard !CGEventSource.keyState(.combinedSessionState,key:55),
                  !CGEventSource.keyState(.combinedSessionState,key:code) else {throw GuardError.notFocused}
            try checkInput()
            func held() -> Bool {
                CGEventSource.keyState(.combinedSessionState,key:55) ||
                CGEventSource.flagsState(.combinedSessionState).contains(.maskCommand)
            }
            func lift() {
                // A prebuilt key-up predates the intervening key events.
                // Give it a fresh Quartz timestamp at the point of posting.
                release.timestamp=DispatchTime.now().uptimeNanoseconds
                release.flags=[]
                release.post(tap:.cgSessionEventTap)
                Thread.sleep(forTimeInterval:0.08)
            }
            do {
                command.timestamp=DispatchTime.now().uptimeNanoseconds
                command.post(tap:.cgSessionEventTap)
                defer {
                    lift()
                    if held(), (try? checkGeneration()) != nil {lift()}
                }
                Thread.sleep(forTimeInterval:0.035)
                for _ in 0..<count {try key(code,.maskCommand)}
            }
            guard !held() else {throw GuardError.notFocused}
        }
        switch cmd.action {
        case "preflight": return
        case "type":
            guard win.kind=="draft",let text=cmd.text,!text.isEmpty,text.utf16.count<=64,
                  !text.unicodeScalars.contains(where:CharacterSet.controlCharacters.contains) else {throw DeniedBeforeInput()}
            guard try front(grants)==win else {throw GuardError.changed}
            try checkInput()
            try key(0,[],text)
        case "key":
            guard try front(grants)==win else {throw GuardError.changed}
            switch cmd.key {
            case "cmd+tab", "cmd+tab+tab":
                // Only a standard system application-switch shortcut. Never
                // enumerate or choose an application on behalf of the model.
                let count=cmd.key=="cmd+tab" ? 1 : 2
                guard Set(grants.map(\.pid)).count>count else {throw DeniedBeforeInput()}
                try chord(48,count:count)
            case "cmd+backtick" where ["source","draft"].contains(win.kind):
                try chord(50)
            case "cmd+a" where win.kind=="draft":try chord(0)
            case "backspace" where win.kind=="draft":try key(51)
            case "cmd+z" where win.kind=="draft":try chord(6)
            default:throw DeniedBeforeInput()
            }
        case "click","double_click","scroll":
            guard let x=cmd.x,let y=cmd.y,(0...1000).contains(x),(0...1000).contains(y)
                else {throw DeniedBeforeInput()}
            let rect=win.region
            let point=CGPoint(x:rect.minX+CGFloat(x)*(rect.width-1)/1000,y:rect.minY+CGFloat(y)*(rect.height-1)/1000)
            let hit=CGPoint(x:point.x,y:CGDisplayBounds(CGMainDisplayID()).height-point.y)
            func checkPoint() throws {
                try checkGeneration()
                guard NSWindow.windowNumber(at:hit,belowWindowWithWindowNumber:0)==Int(win.number),
                      try front(grants,pinned:win)==win else {throw GuardError.foreignWindow}
            }
            if cmd.action=="scroll" {
                guard let lines=cmd.lines,(-5...5).contains(lines),lines != 0,
                      let e=CGEvent(scrollWheelEvent2Source:nil,units:.line,wheelCount:1,
                                    wheel1:Int32(lines),wheel2:0,wheel3:0) else {throw GuardError.changed}
                e.location=point
                try checkPoint()
                e.post(tap:.cgSessionEventTap)
            } else {
                let group=Int64.random(in:1...30000)
                for index in 1...(cmd.action=="click" ? 1 : 2) {
                    let down=try SystemPointerInput.event(.leftMouseDown,source:nil,at:point,button:.left,
                        group:group,flags:[],clickState:Int64(index))
                    let up=try SystemPointerInput.event(.leftMouseUp,source:nil,at:point,button:.left,
                        group:group,flags:[],clickState:Int64(index))
                    try checkPoint()
                    down.post(tap:.cgSessionEventTap)
                    up.post(tap:.cgSessionEventTap)
                }
            }
        default:throw GuardError.changed
        }
        try checkGeneration()
    }
}
