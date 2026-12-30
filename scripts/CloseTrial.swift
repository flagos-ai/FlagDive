import AppKit
import ApplicationServices
typealias AX=AXUIElement
func attr(_ e:AX,_ key:String) -> AnyObject? {
  var result:CFTypeRef?
  guard AXUIElementCopyAttributeValue(e,key as CFString,&result) == .success else {return nil}
  return result
}
func children(_ e:AX)->[AX]{attr(e,"AXChildren") as? [AX] ?? []}
func role(_ e:AX)->String{attr(e,"AXRole") as? String ?? ""}
func title(_ e:AX)->String{attr(e,"AXTitle") as? String ?? ""}
func act(_ e:AX,_ action:String)->Bool{AXUIElementPerformAction(e,action as CFString) == .success}

func safe(_ w:AX)->Bool{
    attr(w,"AXEdited") as? Bool != true && (attr(w,"AXSheets") as? [AX] ?? []).isEmpty && !children(w).contains{role($0)=="AXSheet"}
}
func url(_ e:AX)->URL? {
 if let u=attr(e,"AXURL") as? URL, u.isFileURL {return u.standardizedFileURL}
 return nil
}

func document(_ w:AX)->String? {
 guard let raw=attr(w,"AXDocument") as? String, let u=URL(string:raw),u.isFileURL else{return nil}
 return u.standardizedFileURL.path
}
func editorMatches(_ w:AX,_ path:String)->Bool {
 guard safe(w),let text=try? String(contentsOfFile:path,encoding:.utf8) else{return false}
 var bodies=[String]()
 func read(_ node:AX,_ level:Int)->Bool{
    if level>9 || ["AXTabGroup","AXSheet","AXDialog"].contains(role(node)){return false}
    if role(node)=="AXTextArea" {
       guard let value=attr(node,"AXValue") as? String else{return false}
       bodies.append(value)
    }
    if ["AXTextArea","AXToolbar","AXButton","AXList","AXMenu"].contains(role(node)){return true}
    return children(node).allSatisfy{read($0,level+1)}
 }
 return read(w,0) && bodies==[text] && document(w)==path
}
func findFile(_ e:AX,_ depth:Int=0)->URL? {
 if depth>12 || ["AXToolbar","AXMenu","AXBrowser","AXWebArea"].contains(role(e)){return nil}
 if role(e)=="AXTextField",let file=url(e){return file}
 for child in children(e).prefix(18) {if let p=findFile(child,depth+1){return p}}
 return nil
}
func web(_ e:AX,_ depth:Int=0)->URL?{
 if depth>10{return nil}
 if role(e)=="AXWebArea"{return url(e)}
 if ["AXToolbar","AXOpaqueProviderGroup"].contains(role(e)){return nil}
 for child in children(e).prefix(10){if let u=web(child,depth+1){return u}}
 return nil
}
func tabList(_ w:AX)->[AX] {children(w).filter{role($0)=="AXOpaqueProviderGroup"}.flatMap{children($0)}.filter{attr($0,"AXSubrole") as? String=="AXTabButton"}}
func label(_ tab:AX)->String{attr(tab,"AXDescription") as? String ?? ""}
func tabAction(_ tab:AX)->String?{
 var actions:CFArray?
 AXUIElementCopyActionNames(tab,&actions)
 return (actions as? [String] ?? []).first{$0.hasPrefix("Name:关闭标签页\n") || $0.hasPrefix("Name:Close Tab\n")}
}

// This helper only accepts the runner's private, newly created fixture paths.
guard CommandLine.arguments.count==4,AXIsProcessTrusted() else{exit(2)}
let dir=URL(fileURLWithPath:CommandLine.arguments[1]).standardizedFileURL
let tag=CommandLine.arguments[2],sample=CommandLine.arguments[3]
guard tag.range(of:"^[0-9a-f]{10}$",options:.regularExpression) != nil,
      sample.range(of:"^Sample-[0-9]{4}\\.txt$",options:.regularExpression) != nil else{exit(2)}
let folder=dir.appendingPathComponent("Inputs-"+tag)
let page=dir.appendingPathComponent("Web-"+tag+".html")
let key="Web-"+tag
let texts=[dir.appendingPathComponent("Draft-"+tag+".txt"),folder.appendingPathComponent(sample)]
func closeWindow(_ w:AX)->Bool {
 guard safe(w),let b=attr(w,"AXCloseButton"),CFGetTypeID(b)==AXUIElementGetTypeID(),
       attr(b as! AX,"AXEdited") as? Bool != true else{return false}
 return act(b as! AX,"AXPress")
}
func sweep(_ close:Bool)->Int {
 var remaining=0
 for bundle in ["com.apple.TextEdit","com.apple.Safari","com.apple.finder"] {
  guard let app=NSRunningApplication.runningApplications(withBundleIdentifier:bundle).first else{continue}
  let root=AXUIElementCreateApplication(app.processIdentifier)
  guard let windows=attr(root,"AXWindows") as? [AX] else{remaining+=1;continue}
  for w in windows {
    switch bundle {
    case "com.apple.TextEdit":
      guard let path=document(w),texts.contains(where:{$0.path==path}) else{continue}
      remaining+=1
      if close && editorMatches(w,path) {_=closeWindow(w)}
    case "com.apple.finder":
      guard title(w)==folder.lastPathComponent else{continue}
      remaining+=1
      if close && findFile(w)?.path==folder.appendingPathComponent(sample).path &&
          !children(w).contains(where:{role($0)=="AXTabGroup"}) {_=closeWindow(w)}
    default:
      let tabs=tabList(w)
      guard title(w)==key || tabs.contains(where:{label($0)==key}) else{continue}
      remaining+=1
      guard close,safe(w),title(w)==key,web(w)?.path==page.path else{continue}
      if let t=tabs.first(where:{label($0)==key && attr($0,"AXValue") as? Int==1}),
         let action=tabAction(t),web(w)?.path==page.path {_=act(t,action)}
      else if tabs.isEmpty && !children(w).contains(where:{role($0)=="AXOpaqueProviderGroup"}) &&
              web(w)?.path==page.path {_=closeWindow(w)}
    }
  }
 }
 return remaining
}
let before=sweep(true)
usleep(350000)
let remaining=sweep(false)
print("checked",before,"remaining",remaining)
exit(remaining==0 ? 0:1)
