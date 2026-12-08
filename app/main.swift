import Cocoa
import WebKit

// Cockpit als gewone Mac-app: een eigen venster (geen browser, geen
// adresbalk) dat de cockpit toont. De app zorgt er ook voor dat de achtergrond-
// dienst draait; sluit je de app, dan blijft die dienst gewoon doorlopen
// (nodig voor het automatisch verplaatsen om 18:00).

let appName = "Cockpit"

// MARK: - Instellingen van deze installatie

/// De map met de cockpit-code; `maak-app.sh` schrijft die in de app.
func readProjectDir() -> String? {
    guard let resources = Bundle.main.resourcePath else { return nil }
    let file = (resources as NSString).appendingPathComponent("project-path")
    guard let text = try? String(contentsOfFile: file, encoding: .utf8) else { return nil }
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? nil : trimmed
}

/// Poort uit .env.local (PORT=...), anders de standaard 4173.
func readPort(projectDir: String) -> Int {
    let envFile = (projectDir as NSString).appendingPathComponent(".env.local")
    if let text = try? String(contentsOfFile: envFile, encoding: .utf8) {
        for line in text.split(separator: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("PORT=") {
                let value = trimmed.dropFirst(5).trimmingCharacters(in: CharacterSet(charactersIn: "\"' "))
                if let port = Int(value), port > 0 { return port }
            }
        }
    }
    return 4173
}

// MARK: - Statuspagina's (laden / fout)

func statusPage(title: String, detail: String, spinner: Bool) -> String {
    let spin = spinner ? "<div class=\"spin\"></div>" : ""
    return """
    <!doctype html><html lang="nl"><head><meta charset="utf-8">
    <style>
      :root { color-scheme: light dark; }
      body { margin:0; height:100vh; display:flex; align-items:center; justify-content:center;
             font-family:-apple-system,BlinkMacSystemFont,sans-serif; background:#fff; color:#14161a; }
      @media (prefers-color-scheme: dark) { body { background:#16171b; color:#e8e9ec; } }
      .box { text-align:center; max-width:420px; padding:24px; }
      h1 { font-size:18px; font-weight:600; margin:16px 0 8px; }
      p { font-size:14px; line-height:1.5; opacity:.7; margin:0; }
      .spin { width:28px; height:28px; margin:0 auto; border-radius:50%;
              border:3px solid rgba(35,93,65,.2); border-top-color:#235d41; animation:s 0.9s linear infinite; }
      @keyframes s { to { transform:rotate(360deg); } }
    </style></head><body><div class="box">\(spin)<h1>\(title)</h1><p>\(detail)</p></div></body></html>
    """
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var projectDir: String?
    var port = 4173
    var attempts = 0
    var connecting = false
    var loaded = false
    var backgroundMode = false

    var serverURL: URL { URL(string: "http://localhost:\(port)/")! }

    func applicationDidFinishLaunching(_ notification: Notification) {
        projectDir = readProjectDir()
        if let dir = projectDir { port = readPort(projectDir: dir) }

        // Achtergrondmodus (gebruikt door de autostart bij het inloggen): zonder
        // venster of Dock-icoon alleen zorgen dat de dienst draait, en dan weer
        // afsluiten. De dienst start hierdoor vanuit deze app, en die heeft van
        // macOS toegang tot de cockpit-map (ook Bureaublad/Documenten); een
        // gewoon launchd-script krijgt die toegang niet.
        if CommandLine.arguments.contains("--background") {
            backgroundMode = true
            NSApp.setActivationPolicy(.accessory)
            backgroundCheck()
            return
        }
        showMainWindow()
    }

    /// Het gewone venster met menu. Ook gebruikt als iemand de app opent terwijl
    /// hij net op de achtergrond bezig is (bv. vlak na het inloggen).
    func showMainWindow() {
        backgroundMode = false
        NSApp.setActivationPolicy(.regular)
        buildMenu()
        buildWindow()

        NSWorkspace.shared.notificationCenter.addObserver(
            self, selector: #selector(ensureAlive), name: NSWorkspace.didWakeNotification, object: nil)

        NSApp.activate(ignoringOtherApps: true)
        connect()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !backgroundMode }

    func applicationDidBecomeActive(_ notification: Notification) {
        if backgroundMode { showMainWindow() } else { ensureAlive() }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if backgroundMode { showMainWindow() }
        return true
    }

    /// Staat de cockpit-map nog waar maak-app.sh hem vond (en mag de app erbij)?
    var projectDirReachable: Bool {
        guard let dir = projectDir else { return false }
        // Echt lezen (niet alleen kijken): zo vraagt macOS zo nodig meteen om toestemming.
        let url = URL(fileURLWithPath: (dir as NSString).appendingPathComponent("start.sh"))
        return (try? Data(contentsOf: url)) != nil
    }

    // MARK: Venster

    func buildWindow() {
        let config = WKWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let zoom = UserDefaults.standard.double(forKey: "pageZoom")
        if zoom > 0 { webView.pageZoom = CGFloat(zoom) }

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = appName
        window.minSize = NSSize(width: 760, height: 520)
        window.contentView = webView
        window.delegate = self
        if !window.setFrameUsingName("PlanningCockpitMain") { window.center() }
        window.setFrameAutosaveName("PlanningCockpitMain")
        window.makeKeyAndOrderFront(nil)
    }

    // MARK: Verbinden met de dienst

    func serverIsUp(_ completion: @escaping (Bool) -> Void) {
        var request = URLRequest(url: serverURL, timeoutInterval: 1.5)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: request) { _, response, _ in
            completion((response as? HTTPURLResponse)?.statusCode == 200)
        }.resume()
    }

    func startServer() {
        guard let dir = projectDir else { return }
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/bin/bash")
        // Losgekoppeld starten: de dienst blijft draaien als de app sluit.
        task.arguments = ["-c", "cd \"$0\" && mkdir -p logs && nohup ./start.sh >> logs/app-start.log 2>&1 &", dir]
        try? task.run()
    }

    func showStatus(_ title: String, _ detail: String, spinner: Bool) {
        loaded = false
        webView.loadHTMLString(statusPage(title: title, detail: detail, spinner: spinner), baseURL: nil)
    }

    /// Wacht tot de dienst antwoordt (en start hem zo nodig), laadt dan de cockpit.
    @objc func connect() {
        guard projectDir != nil else {
            showStatus("App niet goed ingesteld",
                       "Draai ./maak-app.sh opnieuw in de map van de cockpit.", spinner: false)
            return
        }
        if !projectDirReachable {
            showStatus("De cockpit-map is niet gevonden",
                       "Is de map verplaatst of hernoemd? Open Terminal in de nieuwe map en typ ./maak-app.sh. "
                       + "Staat hij er nog? Kijk dan in Systeeminstellingen › Privacy en beveiliging › "
                       + "Bestanden en mappen of Cockpit toegang heeft.", spinner: false)
            return
        }
        if connecting { return }
        connecting = true
        attempts = 0
        showStatus("Cockpit wordt gestart…", "Een ogenblik geduld.", spinner: true)
        tick()
    }

    func tick() {
        serverIsUp { [weak self] up in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if up {
                    self.connecting = false
                    self.loaded = true
                    self.webView.load(URLRequest(url: self.serverURL))
                    return
                }
                if self.attempts == 0 { self.startServer() }
                self.attempts += 1
                if self.attempts > 90 {
                    self.connecting = false
                    self.showStatus(
                        "De cockpit start niet",
                        "Kies Beeld › Opnieuw laden om het nog eens te proberen. Lukt het dan nog niet, "
                        + "stuur Martijn het bestand logs/app-start.log uit de cockpit-map.",
                        spinner: false)
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.tick() }
                }
            }
        }
    }

    func backgroundCheck() {
        guard projectDir != nil else { NSApp.terminate(nil); return }
        serverIsUp { [weak self] up in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if !self.backgroundMode { return }
                if up { NSApp.terminate(nil); return }
                self.startServer()
                self.attempts = 1
                self.waitThenQuit()
            }
        }
    }

    func waitThenQuit() {
        serverIsUp { [weak self] up in
            DispatchQueue.main.async {
                guard let self = self, self.backgroundMode else { return }
                self.attempts += 1
                if up || self.attempts > 90 { NSApp.terminate(nil); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.waitThenQuit() }
            }
        }
    }

    /// Na wakker worden of terugkeren naar de app: staat de dienst nog aan?
    @objc func ensureAlive() {
        guard loaded, !connecting else { return }
        serverIsUp { [weak self] up in
            DispatchQueue.main.async {
                if !up { self?.connect() }
            }
        }
    }

    // MARK: Navigatie

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.allow) }
        let scheme = url.scheme ?? ""
        if scheme == "about" || scheme == "data" { return decisionHandler(.allow) }
        let host = url.host ?? ""
        if (host == "localhost" || host == "127.0.0.1") && navigationAction.targetFrame != nil {
            return decisionHandler(.allow)
        }
        // Externe links en nieuwe vensters openen in de gewone browser.
        if scheme == "http" || scheme == "https" || scheme == "mailto" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if loaded && !connecting { connect() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        connect()
    }

    // MARK: JavaScript-meldingen

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Annuleer")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    // MARK: Acties

    @objc func reload() { connect() }

    @objc func zoomIn() { setZoom(webView.pageZoom + 0.1) }
    @objc func zoomOut() { setZoom(webView.pageZoom - 0.1) }
    @objc func zoomReset() { setZoom(1.0) }

    func setZoom(_ value: CGFloat) {
        let clamped = min(2.0, max(0.5, value))
        webView.pageZoom = clamped
        UserDefaults.standard.set(Double(clamped), forKey: "pageZoom")
    }

    // MARK: Menu

    func buildMenu() {
        let mainMenu = NSMenu()

        func addMenu(_ title: String, _ build: (NSMenu) -> Void) -> NSMenu {
            let item = NSMenuItem()
            let menu = NSMenu(title: title)
            item.submenu = menu
            mainMenu.addItem(item)
            build(menu)
            return menu
        }

        _ = addMenu(appName) { m in
            m.addItem(withTitle: "Over \(appName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Verberg \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
            let others = m.addItem(withTitle: "Verberg andere", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
            others.keyEquivalentModifierMask = [.command, .option]
            m.addItem(withTitle: "Toon alles", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Stop \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }

        _ = addMenu("Bewerk") { m in
            m.addItem(withTitle: "Maak ongedaan", action: Selector(("undo:")), keyEquivalent: "z")
            let redo = m.addItem(withTitle: "Opnieuw", action: Selector(("redo:")), keyEquivalent: "z")
            redo.keyEquivalentModifierMask = [.command, .shift]
            m.addItem(.separator())
            m.addItem(withTitle: "Knip", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            m.addItem(withTitle: "Kopieer", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: "Plak", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            m.addItem(withTitle: "Selecteer alles", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }

        _ = addMenu("Beeld") { m in
            m.addItem(withTitle: "Opnieuw laden", action: #selector(reload), keyEquivalent: "r")
            m.addItem(.separator())
            m.addItem(withTitle: "Inzoomen", action: #selector(zoomIn), keyEquivalent: "=")
            m.addItem(withTitle: "Uitzoomen", action: #selector(zoomOut), keyEquivalent: "-")
            m.addItem(withTitle: "Standaardgrootte", action: #selector(zoomReset), keyEquivalent: "0")
            m.addItem(.separator())
            let full = m.addItem(withTitle: "Volledig scherm", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
            full.keyEquivalentModifierMask = [.command, .control]
        }

        let windowMenu = addMenu("Venster") { m in
            m.addItem(withTitle: "Minimaliseer", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            m.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
            m.addItem(withTitle: "Sluit venster", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = windowMenu
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
