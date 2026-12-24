// Mac アプリの外側。同梱した dist/index.html を、1つの窓で開くだけ。
// ゲームの中身は src/ にあり、ここには規則も画面も書かない。

import AppKit
import WebKit

let appName = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? ""

final class AppDelegate: NSObject, NSApplicationDelegate {
  private var window: NSWindow?

  func applicationDidFinishLaunching(_ notification: Notification) {
    guard let page = Bundle.main.url(forResource: "index", withExtension: "html") else {
      fatalError("index.html がアプリに入っていません")
    }
    let config = WKWebViewConfiguration()
    // 途中の保存はしないので、ページのデータを残さない
    config.websiteDataStore = .nonPersistent()
    // Tab キーでボタンを選べるようにする
    config.preferences.tabFocusesLinks = true
    let view = WKWebView(frame: .zero, configuration: config)
    view.loadFileURL(page, allowingReadAccessTo: page)

    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.title = appName
    // 画面は幅390pxから遊べる
    window.contentMinSize = NSSize(width: 390, height: 600)
    window.contentView = view
    window.isReleasedWhenClosed = false
    window.center()
    window.makeKeyAndOrderFront(nil)
    window.makeFirstResponder(view)
    self.window = window
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
}

func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
  let menu = NSMenu(title: title)
  items.forEach(menu.addItem)
  let item = NSMenuItem()
  item.submenu = menu
  return item
}

func item(_ title: String, _ action: Selector, _ key: String = "") -> NSMenuItem {
  NSMenuItem(title: title, action: action, keyEquivalent: key)
}

let fullScreen = item("フルスクリーンにする", #selector(NSWindow.toggleFullScreen(_:)), "f")
fullScreen.keyEquivalentModifierMask = [.command, .control]

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.mainMenu = NSMenu()
app.mainMenu?.addItem(
  submenu(appName, [
    item("\(appName)について", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
    .separator(),
    item("\(appName)を隠す", #selector(NSApplication.hide(_:)), "h"),
    .separator(),
    item("\(appName)を終了", #selector(NSApplication.terminate(_:)), "q"),
  ]))
app.mainMenu?.addItem(
  submenu("ウインドウ", [
    item("しまう", #selector(NSWindow.performMiniaturize(_:)), "m"),
    fullScreen,
    .separator(),
    item("閉じる", #selector(NSWindow.performClose(_:)), "w"),
  ]))
app.run()
