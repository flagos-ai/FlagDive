// One SCStream per validated window. Keep one IOSurface, drop intermediate
// updates. All identity checks happen on the main actor before release.
import AppKit
import Vision
import ScreenCaptureKit
import CoreMedia
import CoreVideo

final class LatestFrame: NSObject, SCStreamOutput, SCStreamDelegate {
    private let lock=NSLock()
    private var serial=0, stopped=false
    private var latest:CVPixelBuffer?
    func stream(_ stream:SCStream, didStopWithError error:Error) {
        lock.lock();defer {lock.unlock()}
        stopped=true;latest=nil
    }
    func stream(_ stream:SCStream,didOutputSampleBuffer sample:CMSampleBuffer,of type:SCStreamOutputType) {
        guard type == .screen, sample.isValid,
              let tags=CMSampleBufferGetSampleAttachmentsArray(sample,createIfNecessary:false)
                as? [[SCStreamFrameInfo:Any]],
              let raw=tags.first?[.status] as? Int,let status=SCFrameStatus(rawValue:raw) else{return}
        lock.lock();defer {lock.unlock()}
        if status == .idle || stopped {return}
        guard status == .complete, let buffer=sample.imageBuffer else {latest=nil;return}
        serial+=1;latest=buffer
    }
    func take() throws -> (Int,CVPixelBuffer?) {
        lock.lock();defer {lock.unlock()}
        if stopped {throw GuardError.capture}
        return (serial,latest)
    }
}

@MainActor final class WindowStream {
    private let pixels:PixelStream? = Surface.paths[1]=="--pixels" ? PixelStream(Surface.paths[0]) : nil
    private var stream:SCStream?, filter:Surface.Source?, sink:LatestFrame?
    private var epoch=0
    private var pinned:Check?
    private var presentationID:CGWindowID?
    private var emptyFrames=0
    private let w=980,h=752
    private let background=CGColor(gray:0.15,alpha:1)
    private let queue=DispatchQueue(label:"FlagDive.WindowStream",qos:.userInteractive)
    private func clear() async {
        await pixels?.clear()
        let old=stream
        stream=nil;filter=nil;sink=nil;pinned=nil
        emptyFrames=0
        try? await old?.stopCapture()
    }
    private func start(_ c:Check) async throws {
        await clear()
        let src=try await Surface.currentSource(c)
        if Surface.presentation {
            guard presentationID==nil || presentationID==src.id else {throw GuardError.wrongDocument}
            presentationID=src.id
        }
        guard Surface.live(src,try Surface.checked()) else {throw GuardError.changed}
        let config=SCStreamConfiguration()
        config.width=w;config.height=h
        config.pixelFormat=HardwareVideo.format
        config.minimumFrameInterval=CMTime(value:1,timescale:30)
        config.queueDepth=3;config.showsCursor=false;config.capturesAudio=false
        config.ignoreShadowsSingleWindow=true;config.scalesToFit=true;config.preservesAspectRatio=true
        config.backgroundColor=background
        let output=LatestFrame()
        let next=SCStream(filter:src.filter,configuration:config,delegate:output)
        try next.addStreamOutput(output,type:.screen,sampleHandlerQueue:queue)
        try await next.startCapture()
        epoch+=1;stream=next;sink=output;filter=src;pinned=c
    }
    private func read() async throws -> ([String:Any],CVPixelBuffer?) {
        if let pixels {return try await pixels.read()}
        guard AXIsProcessTrusted(),CGPreflightScreenCaptureAccess() else {throw GuardError.permission}
        let c:Check
        if Surface.presentation,let pinned,let filter {
            // Keynote's AX server can block for hundreds of ms during edits.
            // Between AX document checks, keep the SCStream pinned to the
            // exact original window and revalidate it via WindowServer.
            guard let session=CGSessionCopyCurrentDictionary() as? [String:Any],
                  session["kCGSSessionOnConsoleKey"] as? Bool == true,
                  session["CGSSessionScreenIsLocked"] as? Bool != true else {throw GuardError.locked}
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pinned.pid
                else {throw GuardError.changed}
            if Surface.live(filter,pinned,requireTitle:true) {c=pinned}
            else {c=try Surface.checked()}
        }else {c=try Surface.checked()}
        if filter.map({Surface.live($0,c)}) != true {
            try await start(c)
            guard let filter,Surface.live(filter,try Surface.checked()) else {throw GuardError.changed}
        }
        guard let sink else {throw GuardError.capture}
        let (n,pixel)=try sink.take()
        guard let pixel else {
            // A suspended surface can remain blank after a window rebuild.
            // Drop its filter, never the pinned window id or the time budget.
            emptyFrames+=1
            if Surface.presentation && emptyFrames>=3 {
                Surface.source=nil
                await clear()
            }
            return (["mask":true,"reason":"no_pixels"],nil)
        }
        emptyFrames=0
        guard CVPixelBufferGetWidth(pixel)==w,CVPixelBufferGetHeight(pixel)==h,
              CVPixelBufferGetPixelFormatType(pixel)==HardwareVideo.format else {throw GuardError.capture}
        return (["app":c.app,"epoch":epoch,"serial":n],pixel)
    }
    // Optional on-device Vision check for the table benchmark. Neither the
    // cells nor their coordinates are sent to the remote endpoint.
    private final class Results: @unchecked Sendable {
        private let lock=NSLock()
        private var results=[[String:Any]]()
        func push(_ item:[String:Any]) {lock.lock();results.append(item);lock.unlock()}
        func pop()->[String:Any]? {
            lock.lock();defer {lock.unlock()}
            return results.isEmpty ? nil:results.removeFirst()
        }
    }
    private var busy=false
    // Retaining the read-only IOSurface prevents the stream from recycling it
    // while Vision is reading on the background queue.
    private struct HeldPixel: @unchecked Sendable {let value:CVPixelBuffer}
    private func inspect(_ ticket:Request,_ index:Int,_ results:Results) {
        guard let pixel=ticket.pixel,reads<2,!busy else {return}
        busy=true;reads+=1
        let held=HeldPixel(value:pixel)
        DispatchQueue.global(qos:.utility).async {
            let r=VNRecognizeTextRequest()
            r.recognitionLevel = .accurate;r.recognitionLanguages=["zh-Hans","en-US"]
            r.usesLanguageCorrection=false
            try? VNImageRequestHandler(cvPixelBuffer:held.value).perform([r])
            let cells:[[String:Any]]=(r.results ?? []).compactMap { result in
                guard let best=result.topCandidates(1).first else{return nil}
                return ["text":best.string,"x":result.boundingBox.midX,"y":1-result.boundingBox.midY,
                    "h":result.boundingBox.height,"w":result.boundingBox.width,"confidence":best.confidence]
            }
            DispatchQueue.main.async {
                results.push(["id":index,"cells":cells])
                self.busy=false
            }
        }
    }
    // AX and stopCapture can stall during a Stage Manager transition. Keep
    // one request in flight. A missed deadline emits a neutral frame and
    // the late result is discarded, never queued for replay.
    private final class Request: @unchecked Sendable {
        let done=DispatchSemaphore(value:0)
        var header:[String:Any]=["mask":true]
        var pixel:CVPixelBuffer?
    }
    private var reads=0
    private func checkWindow(_ ticket:Request) async {
        do {
            (ticket.header,ticket.pixel)=try await read()
        } catch let e as GuardError {
            ticket.header["reason"]=e.rawValue
            await clear()
            switch e {
            case .changed,.ambiguous,.notFocused,.wrongDocument: break
            // Keynote may rebuild its rendering surface during the first
            // edit. Mask and reacquire the same AX document. The sender
            // enforces its normal 2.7 s limit on consecutive masked frames.
            case .capture where Surface.presentation: break
            default: ticket.header=["error":e.rawValue]
            }
        } catch {await clear();ticket.header=["error":"stream"]}
    }
    func run() async {
        await withCheckedContinuation { promise in
            DispatchQueue(label:"FlagDive.H264",qos:.userInitiated).async {
                self.send()
                promise.resume()
            }
        }
        await clear()
    }
    nonisolated private func send() {
        var lastEpoch = -1,index=0
        let available=DispatchSemaphore(value:1)
        let results=Results()
        guard let video=try? HardwareVideo() else {print("{\"error\":\"hardware_encoder\"}");return}
        while let request=readLine(), ["next","table","test"].contains(request) {
            var header:[String:Any]=["mask":true,"reason":"busy"],pixel:CVPixelBuffer?,packet=Data()
            if request=="test" {
                header=["app":"Test","epoch":1,"serial":1];pixel=video.mask
            } else if available.wait(timeout:.now()) == .success {
                let ticket=Request()
                let frameID=index
                Task { @MainActor in
                    await self.checkWindow(ticket)
                    ticket.done.signal()
                    available.signal()
                }
                if ticket.done.wait(timeout:.now()+0.086) == .success {
                    header=ticket.header;pixel=ticket.pixel
                    if request=="table",header["app"] as? String=="Preview" {
                        if let o=results.pop() {header["vision"]=o}
                        Task { @MainActor in self.inspect(ticket,frameID,results) }
                    }
                } else {
                    header["reason"]="deadline"
                }
            }
            if header["error"]==nil {
                let current=header["epoch"] as? Int ?? 0
                do {
                    packet=try video.encode(pixel ?? video.mask,key:current != lastEpoch)
                    lastEpoch=current
                } catch {header=["error":"encode"]}
            }
            index+=1
            header["bytes"]=packet.count
            var data=try! JSONSerialization.data(withJSONObject:header)
            data.append(10);FileHandle.standardOutput.write(data)
            if !packet.isEmpty {FileHandle.standardOutput.write(packet)}
            if header["error"] != nil {break}
        }
    }
}
