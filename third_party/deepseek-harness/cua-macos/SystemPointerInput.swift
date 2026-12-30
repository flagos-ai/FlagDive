// Derived from DeepSeek Harness, © 2026 DeepSeek, MIT. See ../LICENSE and ../README.md.
import CoreGraphics

enum SystemPointerInput {
    enum Failure: Error { case event }
    nonisolated static func event(_ type: CGEventType, source: CGEventSource?, at screen: CGPoint, button: CGMouseButton,
                                  group: Int64, flags: CGEventFlags? = nil, clickState: Int64 = 1) throws -> CGEvent {
        guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: screen, mouseButton: button) else {
            throw Failure.event
        }
        event.flags = flags ?? CGEventSource.flagsState(.combinedSessionState)
        event.setIntegerValueField(.mouseEventNumber, value: group)
        event.setIntegerValueField(.mouseEventClickState, value: type == .mouseMoved ? 0 : clickState)
        return event
    }
}
