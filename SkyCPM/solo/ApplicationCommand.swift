// A fixed application command receives strings as Apple event arguments.
// No interpolation of model output into source, shell commands or filenames.
import Foundation
import AppKit
import Carbon

@main struct ApplicationCommand {
    static func fail(_ text:String) -> Never {
        FileHandle.standardError.write(Data((text+"\n").utf8));exit(1)
    }
    @MainActor static func main() throws {
        guard CommandLine.arguments.count==2 else {fail("missing application command")}
        let args=try JSONDecoder().decode([String].self,from:FileHandle.standardInput.readDataToEndOfFile())
        var error:NSDictionary?
        let url=URL(fileURLWithPath:CommandLine.arguments[1])
        let script=NSAppleScript(source:try String(contentsOf:url,encoding:.utf8))
        guard let script,script.compileAndReturnError(&error) else {fail(String(describing:error))}
        let event=NSAppleEventDescriptor(eventClass:AEEventClass(kASAppleScriptSuite),
          eventID:AEEventID(kASSubroutineEvent),targetDescriptor:nil,
          returnID:AEReturnID(kAutoGenerateReturnID),transactionID:AETransactionID(kAnyTransactionID))
        event.setParam(NSAppleEventDescriptor(string:"operate"),forKeyword:AEKeyword(keyASSubroutineName))
        let items=NSAppleEventDescriptor.list()
        for (i,value) in args.enumerated() {items.insert(NSAppleEventDescriptor(string:value),at:i+1)}
        let parameters=NSAppleEventDescriptor.list()
        parameters.insert(items,at:1)
        event.setParam(parameters,forKeyword:AEKeyword(keyDirectObject))
        let result=script.executeAppleEvent(event,error:&error)
        if let error {fail(String(describing:error))}
        var strings=[String]()
        if result.numberOfItems>0 {
            for i in 1...result.numberOfItems {
                guard let s=result.atIndex(i)?.stringValue else {fail("invalid application reply")}
                strings.append(s)
            }
        }else if let s=result.stringValue {strings.append(s)}
        FileHandle.standardOutput.write(try JSONEncoder().encode(strings))
    }
}
