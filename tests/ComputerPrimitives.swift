// macOS offline checks. These use a synthetic input clock and no desktop events.
import ApplicationServices
import Foundation

@main struct ComputerPrimitives {
    static func main() throws {
        let text="📂 左：待定。右：待定！"
        let range=try TextSelection.range(in:text,text:"待定",prefix:"右：",suffix:"！",mode:"text")
        precondition(range.location=="📂 左：待定。右：".utf16.count && range.length==2)
        for (value,needle) in [(text,"待定"),("aaa","aa")] {
            do {
                _=try TextSelection.range(in:value,text:needle,prefix:nil,suffix:nil,mode:"text")
                fatalError("Ambiguous selection")
            } catch TextSelection.Failure.ambiguous {}
        }
        do {
            _=try TextSelection.range(in:text,text:"待定",prefix:"左：",suffix:"！",mode:"text")
            fatalError("Wrong adjacent context")
        } catch TextSelection.Failure.missing {}

        let node=AXUIElementCreateApplication(1)
        var probes=10
        let values=AXObservedChildren.readRanges(count:8,limit:8,requests:&probes){ range in
            range.contains(2) ? .unreadable : .values(Array(repeating:node,count:range.count))
        }
        precondition(values.entries.count==8 && values.entries[2]==nil && values.entries[3] != nil)
        precondition(!values.parentIncomplete && probes==4)
        probes=1
        let truncated=AXObservedChildren.readRanges(count:8,limit:8,requests:&probes){ _ in .unreadable }
        precondition(truncated.parentIncomplete && probes==0)
        probes=3
        let moved=AXObservedChildren.readRanges(count:8,limit:8,requests:&probes){ _ in .positionsUnknown }
        precondition(moved.parentIncomplete && moved.entries.isEmpty)

        let input=SystemInputEvents(now:{100},idleSeconds:{_,_ in 0.125})
        precondition(input.idleTime(.all)==0.125)
        let unavailable=SystemInputEvents(now:{100},idleSeconds:{_,_ in .nan})
        precondition(unavailable.idleTime(.all)==nil)
        print("Computer primitives passed")
    }
}
