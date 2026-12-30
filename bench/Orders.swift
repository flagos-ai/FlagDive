// Stand-alone, fabricated table for new checkouts. No screenshots required.
import AppKit
let rows=[
    ["行号", "编号", "项目", "数量"],
    ["A1", "LA245", "映月", "32"],
    ["A2", "RF391", "白石", "63"],
    ["A3", "GM912", "春林", "96"],
    ["B1", "PK186", "南桥", "48"],
    ["B2", "TX276", "青山", "75"],
    ["B3", "JQ657", "红叶", "19"]
]
let dest=URL(fileURLWithPath:CommandLine.arguments[1])
let image=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:1120,pixelsHigh:760,
    bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:image)
NSColor.white.setFill()
NSRect(x:0,y:0,width:1120,height:760).fill()
let center=NSMutableParagraphStyle()
center.alignment = .center
for (i,row) in rows.enumerated() {
    let y=CGFloat(605-i*90)
    let header=i==0
    let bg=header ? NSColor(red:0.12,green:0.22,blue:0.34,alpha:1)
                  : NSColor(white:i%2==0 ? 0.95:1,alpha:1)
    bg.setFill()
    NSRect(x:40,y:y,width:1040,height:90).fill()
    let style:[NSAttributedString.Key:Any]=[
        .paragraphStyle:center,.font:NSFont.systemFont(ofSize:36,weight:header ? .bold:.medium),
        .foregroundColor:header ? NSColor.white:NSColor.black]
    for (j,item) in row.enumerated() {
        (item as NSString).draw(in:NSRect(x:CGFloat(40+j*260),y:y+17,width:260,height:54),withAttributes:style)
    }
}
NSGraphicsContext.current=nil
try image.representation(using:.png,properties:[:])!.write(to:dest,options:.withoutOverwriting)
