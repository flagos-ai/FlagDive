// Optional non-activating status display. Reads only live counters, labels
// and the PCM level. It cannot edit, send keys or see presentation content.
import AppKit

@MainActor final class Activity: NSObject {
    let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:246,height:94),
        styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    let status=NSTextField(labelWithString:"准备就绪")
    let meter=NSLevelIndicator(frame:NSRect(x:16,y:12,width:214,height:6))
    let stop=NSButton(title:"停止",target:nil,action:nil)
    func show() {
        guard let screen=NSScreen.main else {return}
        panel.isOpaque=false;panel.backgroundColor = .clear
        panel.hidesOnDeactivate=false;panel.level = .floating
        panel.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.stationary]
        panel.isMovableByWindowBackground=true
        panel.setFrameOrigin(NSPoint(x:screen.frame.maxX-263,y:screen.frame.minY+30))
        let view=panel.contentView!
        view.wantsLayer=true
        view.layer?.cornerRadius=18
        view.layer?.backgroundColor=NSColor(srgbRed:0.06,green:0.11,blue:0.16,alpha:0.97).cgColor
        let name=NSTextField(labelWithString:"FlagDive")
        name.frame=NSRect(x:15,y:56,width:122,height:26)
        name.font = .systemFont(ofSize:20,weight:.semibold)
        let tint=NSColor(srgbRed:0.68,green:1,blue:0.82,alpha:1)
        name.textColor=tint
        status.frame=NSRect(x:15,y:24,width:218,height:26)
        status.font = .monospacedDigitSystemFont(ofSize:16,weight:.medium)
        status.textColor = .white
        stop.frame=NSRect(x:169,y:55,width:64,height:28)
        stop.target=self;stop.action=#selector(cancel)
        meter.levelIndicatorStyle = .continuousCapacity
        meter.minValue=0;meter.maxValue=1;meter.fillColor=tint
        for item in [name,status,stop,meter] as [NSView] {view.addSubview(item)}
        panel.orderFrontRegardless()
    }
    @objc func cancel(){
        stop.isEnabled=false
        FileHandle.standardOutput.write(Data("stop\n".utf8))
    }
    func update(_ line:String) {
        guard let data=try? JSONSerialization.jsonObject(with:Data(line.utf8)) as? [String:Any] else {return}
        if let text=data["label"] as? String {status.stringValue=text}
        if let level=data["level"] as? Double {meter.doubleValue=level}
        if data["done"] as? Bool==true {stop.isHidden=true}
    }
}
@main struct ActivityMain {
    @MainActor static func main(){
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        let hud=Activity()
        hud.show()
        DispatchQueue.global().async {
            while let line=readLine(){
                DispatchQueue.main.async {hud.update(line)}
            }
            DispatchQueue.main.async {NSApp.terminate(nil)}
        }
        app.run()
    }
}
