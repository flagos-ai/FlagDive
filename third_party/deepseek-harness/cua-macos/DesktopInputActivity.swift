// Derived from DeepSeek Harness, © 2026 DeepSeek, MIT. See ../LICENSE and ../README.md.
// Quartz HID activity is desktop-wide. Agent window activity is tracked separately by the shared helper.
import CoreGraphics
import Foundation

// AX-only adapter. No posting, simulated inputs or connection registry.
final class SystemInputEvents {
    // The C constant kCGAnyInputEventType is the all-ones value for this Quartz query.
    private static let anyInput = CGEventType(rawValue: UInt32.max)!
    enum Scope: String, Sendable { case all, keyboard }
    private static let keyboardTypes: [CGEventType] = [.keyDown, .keyUp, .flagsChanged]
    private let now: () -> Double
    private let idleSeconds: (CGEventSourceStateID, CGEventType) -> Double

    init(now: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime },
         idleSeconds: @escaping (CGEventSourceStateID, CGEventType) -> Double = CGEventSource.secondsSinceLastEventType(_:eventType:)) {
        self.now = now
        self.idleSeconds = idleSeconds
    }

    private func userInputTime(_ type: CGEventType) -> Double? {
        let start = now()
        let age = idleSeconds(.hidSystemState, type)
        guard age.isFinite, age >= 0 else { return nil }
        // Sampling the clock before the query gives a lower bound on when the input occurred.
        let occurredAt = start - age
        return occurredAt
    }

    func idleTime(_ scope: Scope) -> Double? {
        var last: Double?
        switch scope {
        case .all: last = userInputTime(Self.anyInput)
        case .keyboard: last = Self.keyboardTypes.compactMap(userInputTime).max()
        }
        guard let time = last else { return nil }
        return now() - time
    }
}
