// Read-only device boundary for the MiniCPM-only test driver.
// Accept only a visible, unambiguous fixture window. Never send the desktop,
// the menu bar, the clipboard, other applications, AX text, or window paths.
import Foundation
import AppKit
import ApplicationServices
import ScreenCaptureKit
import CoreGraphics
import ImageIO

enum GuardError: String, Error {
    case permission, locked, foreignWindow, wrongDocument, ambiguous, notFocused, changed, capture
}
func attr(_ e:AXUIElement,_ k:String)->AnyObject? {
    var out:CFTypeRef?
    guard AXUIElementCopyAttributeValue(e,k as CFString,&out) == .success else {return nil}
    return out
}
func element(_ e:AXUIElement,_ k:String)->AXUIElement? {
    guard let v=attr(e,k),CFGetTypeID(v)==AXUIElementGetTypeID() else{return nil}
    return (v as! AXUIElement)
}
struct Check {
    let app:String, pid:pid_t, window:AXUIElement, editor:AXUIElement?, frame:CGRect
}
@main struct Surface {
    static let paths = Array(CommandLine.arguments.dropFirst())
    static let apps = ["com.apple.textedit":"TextEdit","com.apple.preview":"Preview","com.apple.calculator":"Calculator"]
    @MainActor static func checked(_ name:String? = nil) throws -> Check {
        guard let session=CGSessionCopyCurrentDictionary() as? [String:Any],
              session["kCGSSessionOnConsoleKey"] as? Bool == true,
              session["CGSSessionScreenIsLocked"] as? Bool != true else {throw GuardError.locked}
        let workspace=NSWorkspace.shared
        let app:NSRunningApplication
        if let name {
            let matches=workspace.runningApplications.filter{apps[$0.bundleIdentifier?.lowercased() ?? ""]==name}
            guard matches.count==1 else{throw GuardError.ambiguous}
            app=matches[0]
        } else {
            guard let current=workspace.frontmostApplication else{throw GuardError.foreignWindow}
            app=current
        }
        guard let kind=apps[app.bundleIdentifier?.lowercased() ?? ""],
              app.bundleURL?.path=="/System/Applications/"+kind+".app" else{throw GuardError.foreignWindow}
        let root=AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root,0.3)
        let windows=((attr(root,"AXWindows") as? [AXUIElement]) ?? []).filter { w in
            if kind=="Calculator"{return attr(w,"AXSubrole") as? String=="AXStandardWindow"}
            guard let s=attr(w,"AXDocument") as? String,let url=URL(string:s),url.isFileURL else{return false}
            return url.standardizedFileURL.path == paths[kind=="TextEdit" ? 0 : 1]
        }
        guard windows.count==1,let window=windows.first,attr(window,"AXSubrole") as? String=="AXStandardWindow",
              attr(window,"AXMinimized") as? Bool != true else{throw GuardError.ambiguous}
        if name==nil {
            guard let focused=element(root,"AXFocusedWindow"), CFEqual(focused,window) else{throw GuardError.wrongDocument}
        }
        if kind=="Calculator" && !["计算器","Calculator"].contains(attr(window,"AXTitle") as? String ?? ""){throw GuardError.wrongDocument}
        var pt=CGPoint.zero,sz=CGSize.zero
        guard let p=attr(window,"AXPosition"),let s=attr(window,"AXSize"),
              AXValueGetValue(p as! AXValue,.cgPoint,&pt), AXValueGetValue(s as! AXValue,.cgSize,&sz) else {throw GuardError.ambiguous}
        let editor=element(root,"AXFocusedUIElement")
        if kind=="TextEdit" && name==nil && (editor.flatMap{attr($0,"AXRole") as? String} != "AXTextArea") {throw GuardError.notFocused}
        return Check(app:kind,pid:app.processIdentifier,window:window,editor:editor,frame:CGRect(origin:pt,size:sz))
    }
    // Cache only the single-window filter here. Verify the current
    // AX identity, owner, window number, visibility and bounds on every use.
    struct Source {
        let window:AXUIElement, id:CGWindowID, frame:CGRect, filter:SCContentFilter
    }
    @MainActor static var source:Source?
    @MainActor static func live(_ item:Source,_ c:Check)->Bool {
        guard CFEqual(c.window,item.window),
              let list=CGWindowListCopyWindowInfo(.optionIncludingWindow,item.id) as? [[String:Any]],
              list.count==1,let entry=list.first,
              entry[kCGWindowOwnerPID as String] as? pid_t == c.pid,
              entry[kCGWindowNumber as String] as? UInt32 == item.id,
              entry[kCGWindowIsOnscreen as String] as? Bool == true,
              entry[kCGWindowLayer as String] as? Int == 0,
              let bounds=entry[kCGWindowBounds as String] as? [String:Any],
              let rect=CGRect(dictionaryRepresentation:bounds as CFDictionary) else {return false}
        return item.frame==rect && abs(rect.width-c.frame.width)<3 && abs(rect.height-c.frame.height)<3 &&
            abs(rect.minX-c.frame.minX)<3 && abs(rect.minY-c.frame.minY)<3
    }
    @MainActor static func currentSource(_ c:Check) async throws -> Source {
        if let cached=source,live(cached,c) {return cached}
        source=nil
        let content=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
        let wins=content.windows.filter{$0.owningApplication?.processID==c.pid && $0.windowLayer==0 &&
            $0.frame.width >= 160 && $0.frame.height >= 80 && $0.isOnScreen &&
            abs($0.frame.width-c.frame.width)<3 && abs($0.frame.height-c.frame.height)<3 &&
            abs($0.frame.minX-c.frame.minX)<3 && abs($0.frame.minY-c.frame.minY)<3}
        guard wins.count==1, let win=wins.first else{throw GuardError.ambiguous}
        let fresh=Source(window:c.window,id:win.windowID,frame:win.frame,filter:SCContentFilter(desktopIndependentWindow:win))
        source=fresh
        return fresh
    }
    @MainActor static func capture(_ c:Check, png:Bool) async throws -> [String:Any] {
        let item=try await currentSource(c)
        let width=item.frame.width,height=item.frame.height
        // fl-duplex rejects changes to the video size within one session.
        let w=980,h=752
        let scale=min(CGFloat(w)/width,CGFloat(h)/height)
        let iw=Int(width*scale),ih=Int(height*scale)
        guard min(iw,ih)>0 else{throw GuardError.capture}
        let config=SCStreamConfiguration()
        config.width=iw;config.height=ih;config.showsCursor=false;config.ignoreShadowsSingleWindow=true
        let img:CGImage
        do{img=try await SCScreenshotManager.captureImage(contentFilter:item.filter,configuration:config)}
        catch{source=nil;throw GuardError.capture}
        let after=try checked()
        guard after.pid==c.pid,CFEqual(c.window,after.window) else{throw GuardError.changed}
        guard let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,
                 space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue|CGBitmapInfo.byteOrder32Big.rawValue),
              let bytes=ctx.data?.assumingMemoryBound(to:UInt8.self) else{throw GuardError.capture}
        ctx.interpolationQuality = .high
        ctx.setFillColor(gray:0.15,alpha:1)
        ctx.fill(CGRect(x:0,y:0,width:w,height:h))
        ctx.draw(img,in:CGRect(x:(w-iw)/2,y:(h-ih)/2,width:iw,height:ih))
        if png {
            let data=NSMutableData()
            guard let snapshot=ctx.makeImage(),
                  let out=CGImageDestinationCreateWithData(data,"public.png" as CFString,1,nil)
            else {throw GuardError.capture}
            CGImageDestinationAddImage(out,snapshot,nil)
            guard CGImageDestinationFinalize(out), data.length <= 524288 else {throw GuardError.capture}
            return ["app":c.app,"width":w,"height":h,"png":data.base64EncodedString(options:[])]
        }
        var rgb=Data(count:w*h*3)
        rgb.withUnsafeMutableBytes { (dst:UnsafeMutableRawBufferPointer) in
            for i in 0..<(w*h) {
                dst[i*3]=bytes[i*4]; dst[i*3+1]=bytes[i*4+1]; dst[i*3+2]=bytes[i*4+2]
            }
        }
        return ["app":c.app,"width":w,"height":h,"rgb":rgb.base64EncodedString()]
    }
    @MainActor static func run(_ cmd:String) async throws -> [String:Any] {
        guard paths.count==2,AXIsProcessTrusted(),CGPreflightScreenCaptureAccess() else{throw GuardError.permission}
        if apps.values.contains(cmd){return ["app":try checked(cmd).app]}
        let c=try checked()
        if cmd=="capture" || cmd=="png" {return try await capture(c,png:cmd=="png")}
        var info:[String:Any]=["app":c.app]
        // AX is used locally for focus, write verification and input safety.
        if c.app=="TextEdit", let editor=c.editor,let t=attr(editor,"AXValue") as? String {
            info["text"]=String(t.prefix(100))
            if let v=attr(editor,"AXSelectedText") as? String {info["selectedAll"]=v==t}
            var range=CFRange()
            if let v=attr(editor,"AXSelectedTextRange"),CFGetTypeID(v)==AXValueGetTypeID(),
               AXValueGetValue(v as! AXValue,.cfRange,&range) {
                info["caretAtEnd"]=range.length==0 && range.location==t.utf16.count
            }
        }
        if c.app=="Calculator" {
            func find(_ el:AXUIElement, _ depth:Int) {
                guard depth>0 else{return}
                if let label=attr(el,"AXDescription") as? String,let value=attr(el,"AXValue") as? String {
                    if ["编辑字段","Input","Display"].contains(label) {info["display"]=String(value.prefix(45))}
                    if ["上个表达式","Last Expression"].contains(label){info["expression"]=String(value.prefix(45))}
                }
                for child in (attr(el,"AXChildren") as? [AXUIElement] ?? []).prefix(40){find(child,depth-1)}
            }
            find(c.window,9)
        }
        return info
    }
    static func main() async {
        _ = CGMainDisplayID()
        _ = NSApplication.shared
        #if RTC
        if paths.count==3 && paths[2]=="--rtc" {
            await WindowStream().run()
            return
        }
        #endif
        while let cmd=await Task.detached(operation:{readLine()}).value {
            var msg:[String:Any]
            do{msg=try await run(cmd)}catch let e as GuardError {msg=["error":e.rawValue]}catch {msg=["error":"capture"]}
            var bytes=try! JSONSerialization.data(withJSONObject:msg)
            bytes.append(10);FileHandle.standardOutput.write(bytes)
        }
    }
}
