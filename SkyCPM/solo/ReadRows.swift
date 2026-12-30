// One in-memory image from the checked Preview surface. No file paths or network.
import Foundation
import Vision
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans","en-US"]
request.usesLanguageCorrection = false
let data = FileHandle.standardInput.readDataToEndOfFile()
let handler = VNImageRequestHandler(data:data)
try handler.perform([request])
let items:[[String:Any]]=(request.results ?? []).compactMap { r in
    guard let best=r.topCandidates(1).first else {return nil}
    return ["text":best.string, "x":r.boundingBox.midX, "y":1-r.boundingBox.midY,
            "h":r.boundingBox.height, "w":r.boundingBox.width,"confidence":best.confidence]
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:items))
