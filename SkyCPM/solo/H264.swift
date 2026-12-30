// ScreenCaptureKit hands its NV12 pixel buffer directly to VideoToolbox.
// Only the compressed Annex B access unit crosses the local process boundary.
import Foundation
import VideoToolbox

final class HardwareVideo {
    private let encoder:VTCompressionSession
    private var index:Int64=0
    let mask:CVPixelBuffer
    static let format=kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    init() throws {
        let spec=[kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder:true] as CFDictionary
        var session:VTCompressionSession?
        guard VTCompressionSessionCreate(allocator:nil,width:980,height:752,codecType:kCMVideoCodecType_H264,
            encoderSpecification:spec,imageBufferAttributes:nil,compressedDataAllocator:nil,
            outputCallback:nil,refcon:nil,compressionSessionOut:&session)==noErr,let session else {throw GuardError.capture}
        encoder=session
        let options:[CFString:Any]=[
            kVTCompressionPropertyKey_RealTime:true,
            kVTCompressionPropertyKey_ProfileLevel:kVTProfileLevel_H264_Baseline_3_1,
            kVTCompressionPropertyKey_AllowFrameReordering:false,
            kVTCompressionPropertyKey_ExpectedFrameRate:10,
            kVTCompressionPropertyKey_MaxKeyFrameInterval:10,
            kVTCompressionPropertyKey_AverageBitRate:3_000_000]
        var hw:CFTypeRef?
        guard VTSessionSetProperties(session,propertyDictionary:options as CFDictionary)==noErr,
              VTCompressionSessionPrepareToEncodeFrames(session)==noErr,
              withUnsafeMutablePointer(to:&hw, {ptr in
                  VTSessionCopyProperty(session,key:kVTCompressionPropertyKey_UsingHardwareAcceleratedVideoEncoder,
                      allocator:nil,valueOut:ptr)
              })==noErr,hw as? Bool == true else {throw GuardError.capture}
        var pixel:CVPixelBuffer?
        let props=[kCVPixelBufferIOSurfacePropertiesKey:[:]] as CFDictionary
        guard CVPixelBufferCreate(nil,980,752,Self.format,props,&pixel)==kCVReturnSuccess,
              let pixel, CVPixelBufferLockBaseAddress(pixel,[])==kCVReturnSuccess else {throw GuardError.capture}
        defer {CVPixelBufferUnlockBaseAddress(pixel,[])}
        for plane in 0...1 {
            guard let p=CVPixelBufferGetBaseAddressOfPlane(pixel,plane) else {throw GuardError.capture}
            memset(p,plane==0 ? 32:128,CVPixelBufferGetBytesPerRowOfPlane(pixel,plane)*CVPixelBufferGetHeightOfPlane(pixel,plane))
        }
        mask=pixel
    }
    deinit {VTCompressionSessionInvalidate(encoder)}
    private static func annexB(_ sample:CMSampleBuffer) throws -> Data {
        guard let format=sample.formatDescription,let block=sample.dataBuffer else {throw GuardError.capture}
        let prefix:[UInt8]=[0,0,0,1]
        var out=Data()
        let tags=CMSampleBufferGetSampleAttachmentsArray(sample,createIfNecessary:false) as? [[CFString:Any]]
        if tags?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true {
            for i in 0...1 {
                var src:UnsafePointer<UInt8>?,len=0
                guard CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format,parameterSetIndex:i,
                    parameterSetPointerOut:&src,parameterSetSizeOut:&len,parameterSetCountOut:nil,
                    nalUnitHeaderLengthOut:nil)==noErr,let src else {throw GuardError.capture}
                out.append(contentsOf:prefix);out.append(src,count:len)
            }
        }
        let size=CMBlockBufferGetDataLength(block)
        var p=0
        while p+4<=size {
            var len:UInt32=0
            guard CMBlockBufferCopyDataBytes(block,atOffset:p,dataLength:4,destination:&len)==noErr else {throw GuardError.capture}
            p+=4
            let count=Int(UInt32(bigEndian:len))
            guard count>0,p+count<=size else {throw GuardError.capture}
            out.append(contentsOf:prefix)
            let begin=out.count
            out.count+=count
            let result=out.withUnsafeMutableBytes { (raw:UnsafeMutableRawBufferPointer) in
                CMBlockBufferCopyDataBytes(block,atOffset:p,dataLength:count,destination:raw.baseAddress!.advanced(by:begin))
            }
            guard result==noErr else {throw GuardError.capture}
            p+=count
        }
        guard p==size,!out.isEmpty else {throw GuardError.capture}
        return out
    }
    private final class Output: @unchecked Sendable {
        var packet:Data?
        let done=DispatchSemaphore(value:0)
    }
    func encode(_ image:CVPixelBuffer,key:Bool) throws -> Data {
        let t=CMTime(value:index,timescale:10)
        let properties=key ? [kVTEncodeFrameOptionKey_ForceKeyFrame:true] as CFDictionary : nil
        let output=Output()
        let status=VTCompressionSessionEncodeFrame(encoder,imageBuffer:image,presentationTimeStamp:t,
            duration:CMTime(value:1,timescale:10),frameProperties:properties,infoFlagsOut:nil) { status,_,sample in
            defer {output.done.signal()}
            if status==noErr, let sample {output.packet=try? Self.annexB(sample)}
        }
        guard status==noErr,VTCompressionSessionCompleteFrames(encoder,untilPresentationTimeStamp:t)==noErr,
              output.done.wait(timeout:.now()+0.4) == .success,let packet=output.packet else {throw GuardError.capture}
        index+=1
        return packet
    }
}
