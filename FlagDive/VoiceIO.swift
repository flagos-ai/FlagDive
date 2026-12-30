// Native audio bridge for the experimental real-time client. Never request
// microphone access on startup. Only --mic enables the input graph.
import Foundation

private struct Command: Decodable {
    let play: Data?       // Base64 PCM16-LE mono, 24 kHz
    let generation: Int?
    let flush: Int?       // First generation allowed after interruption
}

// All transport writes, graph changes and generation checks run on the
// same queue. No hardware callback blocks on JSON serialization or pipes.
@main
private final class VoiceIO {
    private let audio = AudioIO()
    private var generation = 0
    private var signals: [DispatchSourceSignal] = []

    private func emit(_ event: [String: Any]) {
        do {
            var data = try JSONSerialization.data(withJSONObject: event)
            data.append(10)
            try FileHandle.standardOutput.write(contentsOf: data)
        } catch {
            finish(1)
        }
    }

    private func finish(_ status: Int32 = 0) -> Never {
        audio.stop()
        exit(status)
    }

    private func fail(_ message: String) -> Never {
        audio.stop()
        emit(["type": "error", "message": message])
        exit(1)
    }

    private func handle(_ line: String) {
        guard line.utf8.count <= 132_000,
              let command = try? JSONDecoder().decode(Command.self, from: Data(line.utf8))
        else { fail("Invalid audio command") }
        if let next = command.flush {
            guard next >= 0, command.play == nil, command.generation == nil
            else { fail("Invalid flush command") }
            guard next >= generation else { return }
            let playing = audio.playing
            generation = next
            audio.interrupt()
            // Time of player.stop() returning, not a claim about speaker latency.
            let now = Int64(Date().timeIntervalSince1970 * 1000)
            emit(["type": "flushed", "generation": next, "unix_ms": now, "playing": playing])
            return
        }
        guard let id = command.generation, id >= 0, let pcm = command.play,
              !pcm.isEmpty, pcm.count <= 96_000, pcm.count.isMultiple(of: 2)
        else { fail("Invalid playback command") }
        guard id >= generation else { return }
        if id > generation {
            generation = id
            audio.interrupt()
        }
        audio.play(pcm)
    }

    private func start() {
        signal(SIGPIPE, SIG_IGN)
        for sig in [SIGINT, SIGTERM, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { self.finish() }
            source.resume()
            signals.append(source)
        }
        let args = Array(CommandLine.arguments.dropFirst())
        guard args.isEmpty || args == ["--mic"] else { fail("Usage: VoiceIO [--mic]") }
        let mic = !args.isEmpty
        audio.useVoiceProcessing = mic
        do {
            try audio.start(microphone: mic, onFrame: { pcm in
                DispatchQueue.main.async {
                    self.emit(["type": "audio", "pcm": pcm.base64EncodedString()])
                }
            }, onError: { self.fail($0) })
        } catch {
            fail(error.localizedDescription)
        }
        emit(["type": "ready", "generation": generation, "mic": mic])
        DispatchQueue.global(qos: .userInteractive).async {
            while let line = readLine() {
                DispatchQueue.main.sync { self.handle(line) }
            }
            DispatchQueue.main.async { self.finish() }
        }
    }

    static func main() {
        VoiceIO().start()
        dispatchMain()
    }
}
