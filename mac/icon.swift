// アプリのアイコンを図形だけで描き、iconutil に渡す .iconset を作る。画像素材は使わない。
// 使い方: icon <出力する .iconset のフォルダ>

import AppKit

func color(_ hex: Int) -> NSColor {
  NSColor(
    srgbRed: CGFloat(hex >> 16 & 0xff) / 255,
    green: CGFloat(hex >> 8 & 0xff) / 255,
    blue: CGFloat(hex & 0xff) / 255,
    alpha: 1
  )
}

// 色は src/screen/floor.ts の床の絵とそろえる
let ink = color(0x22302f)
let floor = color(0xe9e6db)
let paper = color(0xfffdf6)
let ok = color(0x3f8f6b)
let stuck = color(0xc8402f)
let lamp = color(0xf0a51e)

func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ radius: CGFloat, _ fill: NSColor) {
  fill.setFill()
  NSBezierPath(roundedRect: NSRect(x: x, y: y, width: w, height: h), xRadius: radius, yRadius: radius)
    .fill()
}

func disc(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ fill: NSColor) {
  box(x - radius, y - radius, radius * 2, radius * 2, radius, fill)
}

/** 1024 の座標で描く。左下が原点。かんばんに札が3枚あり、1枚が止まっていて、「！」が出ている */
func drawIcon() {
  box(100, 100, 824, 824, 185, floor)
  box(292, 200, 40, 200, 16, ink)
  box(692, 200, 40, 200, 16, ink)
  box(212, 330, 600, 420, 48, ink)
  box(244, 362, 536, 356, 24, paper)
  for (i, fill) in [ok, stuck, ok].enumerated() {
    box(276 + CGFloat(i) * 164, 398, 144, 284, 20, fill)
  }
  disc(752, 736, 132, ink)
  disc(752, 736, 112, lamp)
  box(734, 722, 36, 82, 18, ink)
  disc(752, 682, 22, ink)
}

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
for points in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let pixels = points * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0
    )!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    NSGraphicsContext.current!.cgContext.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
    drawIcon()
    let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
    try bitmap.representation(using: .png, properties: [:])!.write(to: folder.appendingPathComponent(name))
  }
}
