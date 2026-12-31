// One request at a time. The host, never the model, supplies the fixture root.
// AX handles remain local. Actions target the same visible window and control
// observed earlier; no global input, clipboard, scripts or permission prompts.
import AppKit
import ApplicationServices
import Carbon

private enum Failure: String, Error {
    case request, path, permission, locked, app, document, hidden, ambiguous, stale, focus, denied, readback, busy
}
private enum Action: String, Decodable { case observe, focus, click, type, readback, replace, save }
private struct Request: Decodable {
    let action: Action, app: String, path: String
    let pid: Int32?
    let window: String?
    let id: String?
    let text: String?
    let find: String?
    let prefix: String?
    let suffix: String?
}
private typealias AX = AXUIElement
private typealias JSON = [String:Any]

private func attr(_ e: AX, _ key: String) -> AnyObject? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, key as CFString, &value) == .success else { return nil }
    return value
}
private func element(_ e: AX, _ key: String) -> AX? {
    guard let v = attr(e, key), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
    return (v as! AX)
}
private func writable(_ e: AX, _ key: String) -> Bool {
    var yes = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(e, key as CFString, &yes) == .success && yes.boolValue
}
private func bounds(_ e: AX) -> CGRect? {
    var point = CGPoint.zero, size = CGSize.zero
    guard let p = attr(e,"AXPosition"), let s = attr(e,"AXSize"),
          CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID(),
          AXValueGetValue(p as! AXValue, .cgPoint, &point),
          AXValueGetValue(s as! AXValue, .cgSize, &size),
          size.width > 0, size.height > 0 else { return nil }
    return CGRect(origin:point,size:size)
}
private func visible(_ e: AX) -> Bool {
    attr(e,"AXHidden") as? Bool != true && attr(e,"AXProtectedContent") as? Bool != true &&
    attr(e,"AXSubrole") as? String != "AXSecureTextField"
}
private func localURL(_ value: AnyObject?) -> URL? {
    let url = (value as? URL) ?? (value as? String).flatMap { URL(string:$0) }
    guard let url, url.isFileURL, ["","localhost"].contains(url.host ?? "") else { return nil }
    return url.standardizedFileURL.resolvingSymlinksInPath()
}
private func document(_ window: AX) -> URL? {
    if let value = attr(window,"AXDocument") { return localURL(value) }
    if let value = attr(window,"AXURL") { return localURL(value) }
    guard let proxy = element(window,"AXProxy") else { return nil }
    return localURL(attr(proxy,"AXURL")) ?? localURL(attr(proxy,"AXDocument"))
}
private func children(_ e: AX, limit: Int=52) -> [AX] {
    var values: CFArray?
    guard AXUIElementCopyAttributeValues(e,"AXChildren" as CFString,0,limit,&values) == .success else { return [] }
    return values as? [AX] ?? []
}
// Some Finder versions omit AXDocument. In list view the file-name editor
// of each content row exposes its exact URL. Sidebar labels never suffice.
private func rowURL(_ row: AX, _ folder: URL) -> URL? {
    guard let cell=children(row,limit:1).first, attr(cell,"AXRole") as? String=="AXCell" else { return nil }
    for child in children(cell,limit:6) where attr(child,"AXRole") as? String=="AXTextField" {
        guard visible(child), let url=localURL(attr(child,"AXURL")), url.deletingLastPathComponent().path==folder.path,
              !url.lastPathComponent.hasPrefix("."), FileManager.default.fileExists(atPath:url.path) else { continue }
        return url
    }
    return nil
}
private func matchesDocument(_ window: AX, _ req: Request, _ url: URL) -> Bool {
    if let doc=document(window) { return doc.path==url.path }
    // Safari can expose the local file URL solely on the active web area.
    // Walk only the content containers. Never consult history or page titles.
    let safari=req.app=="com.apple.Safari"
    guard safari || (req.app=="com.apple.finder" && attr(window,"AXTitle") as? String==url.lastPathComponent)
    else { return false }
    var budget=60
    func contents(_ e: AX, _ depth: Int) -> Bool {
        guard depth<9,budget>0,visible(e),let role=attr(e,"AXRole") as? String else { return false }
        budget-=1
        if safari && role=="AXWebArea" { return localURL(attr(e,"AXURL"))?.path==url.path }
        if !safari && role=="AXRow" { return rowURL(e,url) != nil }
        guard ["AXWindow","AXSplitGroup","AXGroup","AXScrollArea","AXOutline","AXTable","AXTabGroup"].contains(role)
        else { return false }
        let limit=(role=="AXOutline" || role=="AXTable") ? 4 : 10
        return children(e,limit:limit).contains { contents($0,depth+1) }
    }
    return contents(window,0)
}
// DSH uses the HID clock. No event tap, keystrokes or pointer positions.
private func requireQuiet() throws {
    guard let age=SystemInputEvents().idleTime(.all), age>=0.45 else { throw Failure.busy }
}
private func unlocked() throws {
    guard let session = CGSessionCopyCurrentDictionary() as? JSON,
          session["kCGSSessionOnConsoleKey"] as? Bool == true,
          session["CGSSessionScreenIsLocked"] as? Bool != true, !IsSecureEventInputEnabled() else { throw Failure.locked }
}
private func fixture(_ root: String, _ req: Request) throws -> URL {
    guard root.hasPrefix("/"), req.path.hasPrefix("/") else { throw Failure.path }
    let base = URL(fileURLWithPath:root).standardizedFileURL.resolvingSymlinksInPath()
    let path = URL(fileURLWithPath:req.path).standardizedFileURL
    let url = path.resolvingSymlinksInPath()
    let isFinder = req.app == "com.apple.finder"
    guard base.path != "/", base.path != NSHomeDirectory(), path.path == url.path,
          req.app != "com.apple.Safari" || ["html","htm"].contains(url.pathExtension.lowercased()),
          url.path.hasPrefix(base.path+"/") || (isFinder && url.path == base.path),
          (try? base.resourceValues(forKeys:[.isDirectoryKey]))?.isDirectory == true,
          let info = try? url.resourceValues(forKeys:[.isRegularFileKey,.isDirectoryKey,.linkCountKey,.isHiddenKey]),
          info.isHidden != true,
          isFinder ? info.isDirectory == true : (info.isRegularFile == true && info.linkCount == 1)
    else { throw Failure.path }
    return url
}
private func windowID(_ frame: CGRect, _ pid: Int32) throws -> String {
    let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [JSON] ?? []
    let ids = entries.compactMap { entry -> UInt32? in
        guard entry[kCGWindowOwnerPID as String] as? Int32 == pid,
              entry[kCGWindowLayer as String] as? Int == 0,
              let b = entry[kCGWindowBounds as String] as? JSON,
              let other = CGRect(dictionaryRepresentation:b as CFDictionary),
              abs(other.minX-frame.minX)<3, abs(other.minY-frame.minY)<3,
              abs(other.width-frame.width)<3, abs(other.height-frame.height)<3 else { return nil }
        return entry[kCGWindowNumber as String] as? UInt32
    }
    guard ids.count == 1 else { throw ids.isEmpty ? Failure.hidden : Failure.ambiguous }
    return String(ids[0])
}
private enum Click { case focus, select, press }
private struct Node {
    let e: AX, id: String, text: String, edit: Bool, click: Click?, data: JSON
}
// A local stale-observation check, not an authorization token.
private func identity(_ path: String, _ values: [String]) -> String {
    let hash = values.joined(separator:"\u{0}").utf8.reduce(UInt64(14695981039346656037)) { ($0 ^ UInt64($1)) &* 1099511628211 }
    return path+"-"+String(hash,radix:16)
}

@MainActor private struct Target {
    let req: Request, url: URL, app: NSRunningApplication, ax: AX, window: AX, frame: CGRect, number: String
    var front: Bool {
        NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier &&
        element(ax,"AXFocusedWindow").map { CFEqual($0,window) } == true
    }
    init(_ req: Request, _ root: String, beforeFocus: Bool=false) throws {
        let paths = ["com.apple.TextEdit":"/System/Applications/TextEdit.app",
                     "com.apple.finder":"/System/Library/CoreServices/Finder.app",
                     "com.apple.Safari":"/Applications/Safari.app"]
        guard let appPath = paths[req.app] else { throw Failure.app }
        let url = try fixture(root,req)
        guard AXIsProcessTrusted() else { throw Failure.permission }
        try unlocked()
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier:req.app)
        guard apps.count == 1, let app = apps.first,
              app.bundleURL?.resolvingSymlinksInPath().path == URL(fileURLWithPath:appPath).resolvingSymlinksInPath().path,
              req.pid == nil || req.pid == app.processIdentifier else { throw Failure.app }
        guard !app.isHidden else { throw Failure.hidden }
        let ax = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(ax,0.35)
        let candidates:[AX]
        if req.app=="com.apple.Safari" {
            guard let active=element(ax,"AXFocusedWindow") else { throw Failure.document }
            candidates=[active]
        } else {
            candidates=attr(ax,"AXWindows") as? [AX] ?? []
        }
        var windows=candidates.filter { matchesDocument($0,req,url) }
        if req.app=="com.apple.Safari" {
            // WebKit constructs its accessibility subtree asynchronously.
            for _ in 0..<8 where windows.isEmpty {
                RunLoop.main.run(until:Date().addingTimeInterval(0.1))
                windows=candidates.filter { matchesDocument($0,req,url) }
            }
        }
        guard windows.count == 1, let window = windows.first else { throw Failure.document }
        guard attr(window,"AXSubrole") as? String == "AXStandardWindow",
              attr(window,"AXMinimized") as? Bool != true, visible(window),
              (attr(window,"AXSheets") as? [AX] ?? []).isEmpty,
              let frame = bounds(window) else { throw Failure.hidden }
        // Stage Manager removes a background app's windows from the visible
        // CG list. Only focus may proceed from an exact, unique AX document.
        // It must obtain and validate the onscreen CG id after activation.
        let number: String
        do { number = try windowID(frame,app.processIdentifier) }
        catch Failure.hidden where beforeFocus { number="" }
        guard number.isEmpty || req.window == nil || req.window == number else { throw Failure.stale }
        self.req=req; self.url=url; self.app=app; self.ax=ax; self.window=window; self.frame=frame; self.number=number
    }
    func checkFront() throws {
        try unlocked()
        guard front, !app.isHidden, visible(window), attr(window,"AXMinimized") as? Bool != true,
              matchesDocument(window,req,url), bounds(window) == frame,
              try windowID(frame,app.processIdentifier) == number else { throw Failure.focus }
    }
    func focus() throws {
        if !front {
            try requireQuiet()
            _ = app.activate(options:[])
            _ = AXUIElementPerformAction(window,kAXRaiseAction as CFString)
            if writable(window,"AXMain") { _ = AXUIElementSetAttributeValue(window,"AXMain" as CFString,kCFBooleanTrue) }
            for _ in 0..<35 {
                RunLoop.main.run(until:Date().addingTimeInterval(0.04))
                if front, let box=bounds(window), (try? windowID(box,app.processIdentifier)) != nil { break }
            }
        }
        guard front else { throw Failure.focus }
    }
    func nodes() -> [Node] {
        var result=[Node](), budget=220
        // Keep range recovery out of document authorization. Only the already
        // authorized tree can use it. Missing children retain their indices.
        var probes=12
        func observedChildren(_ e: AX) -> [AX?] {
            let key="AXChildren" as CFString
            var items: CFArray?
            let status=AXUIElementCopyAttributeValues(e,key,0,52,&items)
            if status == .success { return (items as? [AX]) ?? [] }
            guard status == .failure, probes>=3 else { return [] }
            probes-=2
            var count=0, finalCount=0
            guard AXUIElementGetAttributeValueCount(e,key,&count) == .success else { return [] }
            let recovered=AXObservedChildren.readRanges(count:count,limit:52,requests:&probes) { range in
                var slice: CFArray?
                let read=AXUIElementCopyAttributeValues(e,key,range.lowerBound,range.count,&slice)
                if read == .failure { return .unreadable }
                guard read == .success, let values=slice as? [AX], values.count==range.count
                    else { return .positionsUnknown }
                return .values(values)
            }
            guard !recovered.parentIncomplete,
                  AXUIElementGetAttributeValueCount(e,key,&finalCount) == .success, count==finalCount else { return [] }
            return recovered.entries
        }
        let finder = req.app=="com.apple.finder"
        let safari = req.app=="com.apple.Safari"
        let views:Set<String>=["图标","列表","分栏","画廊","显示为图标","显示为列表","显示为分栏","显示为画廊",
                               "Icons","List","Columns","Gallery","View as Icons","View as List","View as Columns","View as Gallery"]
        func visit(_ e: AX, _ path: String, _ depth: Int, _ toolbar: Bool, _ entry: URL?, _ web: Bool) {
            guard budget>0, depth<15, result.count<80 else { return }
            budget-=1
            guard visible(e), let role=attr(e,"AXRole") as? String,
                  !["AXMenu","AXSheet","AXDrawer","AXMenuBar","AXPopover"].contains(role),
                  !["AXSourceList","AXSidebar","AXSidebarList"].contains(attr(e,"AXSubrole") as? String ?? "") else { return }
            let tools=toolbar || role=="AXToolbar"
            var localWeb=web
            if role=="AXWebArea" {
                guard safari, !web, localURL(attr(e,"AXURL"))?.path==url.path else { return }
                localWeb=true
            }
            var item=entry
            if finder && role=="AXRow" {
                guard let child=rowURL(e,url) else { return }
                item=child
            }
            if finder, let link=localURL(attr(e,"AXURL")) {
                guard link.path==url.path || link.deletingLastPathComponent().path==url.path else { return }
                if link.path != url.path && !link.lastPathComponent.hasPrefix(".") { item=link }
            }
            let editor = req.app=="com.apple.TextEdit" && !tools && role=="AXTextArea"
            let pageText = localWeb && role=="AXStaticText"
            let viewButton = finder && tools && ["AXButton","AXRadioButton"].contains(role)
            let container = !tools && ["AXScrollArea","AXTable","AXList","AXOutline","AXBrowser","AXWebArea"].contains(role)
            if (editor || viewButton || pageText || item != nil || container || depth==0), let rect=bounds(e), rect.intersects(frame) {
                let label=viewButton ? (attr(e,"AXDescription") as? String) ?? (attr(e,"AXTitle") as? String) ?? "" : ""
                let isView=viewButton && views.contains(label)
                let enabled=attr(e,"AXEnabled") as? Bool != false
                let value=editor || pageText ? attr(e,"AXValue") as? String : item?.lastPathComponent
                let text=String((value ?? "").prefix(editor ? 4096 : 256))
                let edit=editor && enabled && value==text && (writable(e,"AXValue") ||
                    (writable(e,"AXSelectedTextRange") && writable(e,"AXSelectedText")))
                var click: Click?
                if edit && writable(e,"AXFocused") { click = .focus }
                if item != nil && enabled && writable(e,"AXSelected") { click = .select }
                if isView && enabled {
                    var actions: CFArray?
                    if AXUIElementCopyActionNames(e,&actions) == .success,
                       (actions as? [String])?.contains("AXPress")==true { click = .press }
                }
                if !viewButton || isView {
                    let name=depth==0 ? url.lastPathComponent : isView ? label : item?.lastPathComponent ?? (editor ? "Document" : "")
                    let id=identity(path,[role,name,text,NSStringFromRect(rect)])
                    var data:JSON=["id":id,"role":role,"label":name,"text":text,"editable":edit,
                                   "focused":attr(e,"AXFocused") as? Bool == true,
                                   "selected":attr(e,"AXSelected") as? Bool == true || (isView && attr(e,"AXValue") as? Int==1),
                                   "pressable":click != nil,"x":rect.minX,"y":rect.minY,"width":rect.width,"height":rect.height]
                    if edit && writable(e,"AXSelectedTextRange") && writable(e,"AXSelectedText") {
                        data["replaceable"]=true
                    }
                    result.append(Node(e:e,id:id,text:text,edit:edit,click:click,data:data))
                }
            }
            if editor || role=="AXTextField" { return }
            if finder && role=="AXRow" { return }
            for (i,child) in observedChildren(e).enumerated() where budget>0 {
                if let child { visit(child,path+"."+String(i),depth+1,tools,item,localWeb) }
            }
        }
        visit(window,"0",0,false,nil,false)
        return result
    }
    // Only the already named, pinned, host-granted plain text draft.
    // Resolve TextEdit's own Save item, never send a global shortcut.
    func save() throws -> Bool {
        guard req.app=="com.apple.TextEdit", req.pid != nil, req.window != nil,
              url.pathExtension.lowercased()=="txt", let text=req.text, !text.isEmpty,
              text.utf16.count<=4096, let bar=element(ax,"AXMenuBar") else { throw Failure.denied }
        try checkFront()
        let editors=nodes().filter { $0.edit && $0.data["role"] as? String=="AXTextArea" }
        guard editors.count==1, editors[0].text==text else { throw Failure.stale }
        let expected=Data(text.utf8)
        func bytes() throws -> Data {
            guard try fixture(CommandLine.arguments[1],req)==url,
                  let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize, size<=16384
            else { throw Failure.path }
            return try Data(contentsOf:url)
        }
        if try bytes()==expected { return false }
        var matches=[AX]()
        for item in children(bar,limit:16) {
            guard let menu=children(item,limit:1).first else { continue }
            for entry in children(menu) where
                (attr(entry,"AXMenuItemCmdChar") as? String)?.lowercased()=="s" &&
                attr(entry,"AXMenuItemCmdModifiers") as? Int==0 {
                matches.append(entry)
            }
        }
        guard matches.count==1, attr(matches[0],"AXEnabled") as? Bool==true,
              attr(editors[0].e,"AXValue") as? String==text,
              try bytes().isEmpty else { throw Failure.stale }
        try checkFront()
        try requireQuiet()
        guard AXUIElementPerformAction(matches[0],"AXPress" as CFString) == .success else { throw Failure.denied }
        for _ in 0..<40 {
            try checkFront()
            if try bytes()==expected { return true }
            RunLoop.main.run(until:Date().addingTimeInterval(0.035))
        }
        throw Failure.readback
    }
    func act(_ node: Node) throws {
        let e=node.e
        guard req.pid != nil, req.window != nil, let win=element(e,"AXWindow"), CFEqual(win,window),
              visible(e), attr(e,"AXEnabled") as? Bool != false else { throw Failure.denied }
        try checkFront()
        try requireQuiet()
        func set(_ key:String, _ value:CFTypeRef) throws {
            guard AXUIElementSetAttributeValue(e,key as CFString,value) == .success else { throw Failure.denied }
        }
        if req.action == .click {
            switch node.click {
            case .focus: try set("AXFocused",kCFBooleanTrue)
            case .select: try set("AXSelected",kCFBooleanTrue)
            case .press:
                guard AXUIElementPerformAction(e,"AXPress" as CFString) == .success else { throw Failure.denied }
            case nil: throw Failure.denied
            }
        } else {
            guard node.edit,let text=req.text,text.utf16.count<=4096,!text.contains("\0"),
                  attr(e,"AXValue") as? String==node.text else { throw Failure.denied }
            if req.action == .replace {
                guard let find=req.find, !find.isEmpty, find != text,
                      node.data["replaceable"] as? Bool==true else { throw Failure.denied }
                var range: CFRange
                do {
                    range=try TextSelection.range(in:node.text,text:find,prefix:req.prefix,suffix:req.suffix,mode:"text")
                } catch TextSelection.Failure.ambiguous { throw Failure.ambiguous }
                catch { throw Failure.stale }
                let hit=NSRange(location:range.location,length:range.length)
                let expected=(node.text as NSString).replacingCharacters(in:hit,with:text)
                guard expected.utf16.count<=4096 else { throw Failure.denied }
                guard let selection=AXValueCreate(.cfRange,&range) else { throw Failure.denied }
                try set("AXSelectedTextRange",selection)
                try checkFront()
                try requireQuiet()
                var current=CFRange()
                guard let selected=attr(e,"AXSelectedTextRange"),
                      CFGetTypeID(selected)==AXValueGetTypeID(),
                      AXValueGetValue(selected as! AXValue,.cfRange,&current),
                      current.location==range.location, current.length==range.length,
                      attr(e,"AXSelectedText") as? String==find,
                      attr(e,"AXValue") as? String==node.text else { throw Failure.stale }
                try set("AXSelectedText",text as CFString)
                try checkFront()
                guard attr(e,"AXValue") as? String==expected else { throw Failure.readback }
                return
            }
            if writable(e,"AXValue") {
                try set("AXValue",text as CFString)
            } else {
                var range=CFRange(location:0,length:node.text.utf16.count)
                guard let selection=AXValueCreate(.cfRange,&range) else { throw Failure.denied }
                try set("AXSelectedTextRange",selection)
                try checkFront()
                try requireQuiet()
                guard attr(e,"AXValue") as? String==node.text,attr(e,"AXSelectedText") as? String==node.text else { throw Failure.stale }
                try set("AXSelectedText",text as CFString)
            }
            try checkFront()
            guard attr(e,"AXValue") as? String==text else { throw Failure.readback }
        }
    }
}

@main private struct Accessibility {
    // One opaque handle retained only in this trial's native AX session.
    // A background Safari window may leave the CG list under Stage Manager.
    // Only a read may match the exact previously foregrounded AX window.
    @MainActor static var page: (pid:Int32, number:String, url:URL, window:AX)?
    @MainActor static func run(_ input:Data) throws -> JSON {
        let root=CommandLine.arguments[1]
        guard input.count<=65536 else { throw Failure.request }
        let req=try JSONDecoder().decode(Request.self,from:input)
        let recheck = req.action == .readback && req.app=="com.apple.Safari" &&
            req.pid != nil && req.window != nil && page != nil
        let target=try Target(req,root,beforeFocus:req.action == .focus || recheck)
        if req.action == .focus { try target.focus() }
        if req.action == .click || req.action == .type || req.action == .replace {
            guard let id=req.id, let node=target.nodes().first(where:{$0.id==id}) else { throw Failure.stale }
            try target.act(node)
        }
        let pressed = req.action == .save ? try target.save() : nil
        let final=try Target(req,root,beforeFocus:recheck)
        var number=final.number
        if recheck {
            guard let pin=page, pin.pid==req.pid, pin.number==req.window,
                  pin.url==final.url, CFEqual(pin.window,final.window) else { throw Failure.stale }
            if number.isEmpty {
                guard !final.front else { throw Failure.hidden }
                number=pin.number
            }
        }
        guard (target.number.isEmpty || final.number==target.number),CFEqual(final.window,target.window) else { throw Failure.stale }
        if req.action == .focus { try final.checkFront() }
        let nodes=final.nodes()
        guard matchesDocument(final.window,req,final.url) else { throw Failure.stale }
        var info:JSON=["ok":true,"app":req.app,"path":req.path,"pid":final.app.processIdentifier,
                       "window":number,"front":final.front,"elements":nodes.map(\.data)]
        let editors=nodes.filter{$0.data["role"] as? String=="AXTextArea"}
        if editors.count==1 { info["text"]=editors[0].text }
        if req.app=="com.apple.Safari" {
            guard nodes.contains(where:{$0.data["role"] as? String=="AXWebArea"}) else { throw Failure.document }
            if final.front && !final.number.isEmpty {
                page=(final.app.processIdentifier,final.number,final.url,final.window)
            }
            info["text"]=String(nodes.map(\.text).filter{!$0.isEmpty}.joined(separator:"\n").prefix(4096))
        }
        if req.action == .type,info["text"] as? String != req.text { throw Failure.readback }
        if let pressed {
            try final.checkFront()
            guard info["text"] as? String == req.text else { throw Failure.readback }
            info["saved"]=true
            info["pressed"]=pressed
        }
        return info
    }
    @MainActor static func main(){
        let argv=CommandLine.arguments
        let stream=argv.count==3 && argv[2]=="--session"
        guard stream || argv.count==2 else { exit(2) }
        repeat {
            let input: Data
            if stream {
                guard let line=readLine() else { return }
                input=Data(line.utf8)
                RunLoop.main.run(until:Date().addingTimeInterval(0.005))
            } else { input=FileHandle.standardInput.readDataToEndOfFile() }
            let response: JSON
            do { response=try autoreleasepool { try run(input) } }
            catch { response=["ok":false,"error":(error as? Failure)?.rawValue ?? "request"] }
            guard var data=try? JSONSerialization.data(withJSONObject:response) else { exit(1) }
            data.append(10)
            FileHandle.standardOutput.write(data)
            if !stream && response["ok"] as? Bool != true { exit(1) }
        } while stream
    }
}
