import Cocoa

// Tekent het app-icoon (Brecs-groen vlak met een witte klok-ring) en schrijft er een
// .iconset van. Gebruik: swift make-icon.swift <map.iconset>
// (build.sh doet dit en maakt er icon.icns van.)

func render(size: Int) -> Data {
    let s = CGFloat(size)
    let image = NSImage(size: NSSize(width: s, height: s))
    image.lockFocus()

    // Mac-icoonmarge: het vlak is ~82% van het canvas.
    let inset = s * 0.09
    let rect = NSRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
    let radius = rect.width * 0.225
    let body = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)

    let gradient = NSGradient(
        starting: NSColor(calibratedRed: 0.137, green: 0.365, blue: 0.255, alpha: 1),   // #235D41
        ending: NSColor(calibratedRed: 0.008, green: 0.349, blue: 0.184, alpha: 1))!    // #02592F
    gradient.draw(in: body, angle: -90)

    // Witte ring
    let center = NSPoint(x: s / 2, y: s / 2)
    let ringRadius = rect.width * 0.27
    let ring = NSBezierPath(ovalIn: NSRect(
        x: center.x - ringRadius, y: center.y - ringRadius, width: ringRadius * 2, height: ringRadius * 2))
    ring.lineWidth = rect.width * 0.065
    NSColor.white.setStroke()
    ring.stroke()

    // Wijzers
    let hands = NSBezierPath()
    hands.lineWidth = rect.width * 0.055
    hands.lineCapStyle = .round
    hands.lineJoinStyle = .round
    hands.move(to: NSPoint(x: center.x, y: center.y + ringRadius * 0.62))
    hands.line(to: center)
    hands.line(to: NSPoint(x: center.x + ringRadius * 0.48, y: center.y - ringRadius * 0.28))
    NSColor.white.setStroke()
    hands.stroke()

    image.unlockFocus()

    let rep = NSBitmapImageRep(data: image.tiffRepresentation!)!
    return rep.representation(using: .png, properties: [:])!
}

let args = CommandLine.arguments
guard args.count == 2 else {
    FileHandle.standardError.write("Gebruik: swift make-icon.swift <map.iconset>\n".data(using: .utf8)!)
    exit(1)
}
let dir = args[1]
try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)

let sizes: [(String, Int)] = [
    ("icon_16x16", 16), ("icon_16x16@2x", 32),
    ("icon_32x32", 32), ("icon_32x32@2x", 64),
    ("icon_128x128", 128), ("icon_128x128@2x", 256),
    ("icon_256x256", 256), ("icon_256x256@2x", 512),
    ("icon_512x512", 512), ("icon_512x512@2x", 1024),
]
for (name, px) in sizes {
    try! render(size: px).write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
}
