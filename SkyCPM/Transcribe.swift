// One local recognizer per conversation. The parent owns audio input.
// stdin is 16 kHz mono PCM16. stdout contains only ephemeral JSONL updates.
import Foundation
import AVFAudio
import Speech

@main
struct LocalSpeech {
    static func emit(_ value: [String:Any]) throws {
        var data = try JSONSerialization.data(withJSONObject: value)
        data.append(10)
        try FileHandle.standardOutput.write(contentsOf: data)
    }

    static func main() async {
        do {
            guard #available(macOS 26, *) else { throw CocoaError(.featureUnsupported) }
            try await recognize()
        } catch {
            // No automatic downloads, remote fallback or diagnostics with audio.
            try? emit(["event":"unavailable"])
            exit(1)
        }
    }

    @available(macOS 26, *)
    static func recognize() async throws {
        guard SpeechTranscriber.isAvailable,
              let locale = await SpeechTranscriber.installedLocales.first(where: { $0.identifier == "zh_CN" })
        else { throw CocoaError(.featureUnsupported) }
        let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
        guard let format = await transcriber.availableCompatibleAudioFormats.first(where: {
            $0.sampleRate == 16000 && $0.channelCount == 1 && $0.commonFormat == .pcmFormatInt16
        }) else { throw CocoaError(.featureUnsupported) }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        try await analyzer.prepareToAnalyze(in: format)
        let (stream, input) = AsyncStream.makeStream(of: AnalyzerInput.self, bufferingPolicy: .bufferingOldest(100))
        let output = Task {
            for try await result in transcriber.results {
                try emit(["event":"segment","final":result.isFinal,
                          "start":Int((result.range.start.seconds * 1000).rounded()),
                          "end":Int((result.range.end.seconds * 1000).rounded()),
                          "text":String(result.text.characters.suffix(512))])
            }
        }
        try await analyzer.start(inputSequence: stream)
        try emit(["event":"ready"])
        try await Task.detached(priority: .userInitiated) {
            var pending = Data()
            while true {
                let data = FileHandle.standardInput.availableData
                if data.isEmpty { break }
                pending.append(data)
                while pending.count >= 640 {
                    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 320),
                          let samples = buffer.int16ChannelData?[0] else { throw CocoaError(.coderInvalidValue) }
                    buffer.frameLength = 320
                    _ = pending.copyBytes(to: UnsafeMutableRawBufferPointer(start: samples, count: 640), count: 640)
                    pending.removeFirst(640)
                    guard case .enqueued = input.yield(AnalyzerInput(buffer: buffer)) else {
                        throw CocoaError(.fileReadTooLarge)
                    }
                }
            }
            input.finish()
        }.value
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        try await output.value
    }
}
