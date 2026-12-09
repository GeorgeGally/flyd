import AppKit
import WebKit

/// Where a navigation inside the Conversation window may go: the view's own
/// pages stay inside, web links open in the default browser, anything else
/// (a dropped file, an unknown scheme) goes nowhere. A frame inside the page
/// (the right column's live preview) loads its web page in place and never
/// opens the browser: sent outside, it was a blank box and a browser window
/// on every redraw.
enum ConversationLinkPolicy: Equatable {
    case allow
    case openExternally
    case download
    case block

    static func isOwnPage(_ url: URL?, serverOrigin: URL?) -> Bool {
        guard let url, let origin = serverOrigin else { return false }
        return url.scheme?.lowercased() == "http" && url.host == origin.host && url.port == origin.port
    }

    static func decide(_ url: URL?, serverOrigin: URL?, inFrame: Bool = false, isDownload: Bool = false) -> ConversationLinkPolicy {
        guard let url, let scheme = url.scheme?.lowercased() else { return .block }
        if isDownload, !inFrame, scheme == "blob",
           isOwnPage(URL(string: String(url.absoluteString.dropFirst("blob:".count))), serverOrigin: serverOrigin) { return .download }
        if scheme == "about" { return .allow }
        if inFrame { return ["http", "https"].contains(scheme) ? .allow : .block }
        if isOwnPage(url, serverOrigin: serverOrigin) { return .allow }
        if ["http", "https", "mailto"].contains(scheme) { return .openExternally }
        return .block
    }
}

/// Breaks the WKUserContentController → handler retain cycle.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

/// The Conversation window: the captain's conversation with firstmate (later
/// Flyd), rendered by the view server in a native window. While it is open
/// Flyd is a regular Dock app with menus; closed, it is back to the menu bar.
final class ConversationWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    static let shared = ConversationWindow()

    private var window: NSWindow?
    private var webView: WKWebView?
    private var serverURL: URL?
    private var failure: String?
    /// The page has loaded the view; scripts queued before then run on load.
    private var pageReady = false
    private var pendingScripts: [(script: String, completion: ((Any?) -> Void)?)] = []
    private var voiceActive = false

    /// Push-to-talk (Fn+Control) as the page sees it.
    enum VoiceEvent {
        case start
        case draft(String)
        case transcribing
        case send(String)
        case cancel
        case fail(String)
    }

    private static let darkBackground = NSColor(srgbRed: 0x10 / 255, green: 0x11 / 255, blue: 0x13 / 255, alpha: 1)
    private static let lightBackground = NSColor(srgbRed: 0xf6 / 255, green: 0xf5 / 255, blue: 0xf1 / 255, alpha: 1)

    var isVisible: Bool { window?.isVisible ?? false }
    /// The captain is reading the conversation right now.
    var isKeyAndVisible: Bool { (window?.isVisible ?? false) && (window?.isKeyWindow ?? false) && NSApp.isActive }

    func show() {
        let window = self.window ?? makeWindow()
        keepOnScreen(window)
        NSApp.setActivationPolicy(.regular)
        ConversationMenu.install()
        window.makeKeyAndOrderFront(nil)
        window.orderFrontRegardless()
        NSApp.activate(ignoringOtherApps: true)
        // An accessory app that has just become a regular one is not always
        // allowed to take focus in the same pass; ask again a moment later.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            NSApp.activate(ignoringOtherApps: true)
            window.makeKeyAndOrderFront(nil)
        }
    }

    /// Opens the window at one item, in place in the timeline; with none, as it was.
    func show(item: String?) {
        show()
        guard let item, !item.isEmpty else { return }
        _ = window ?? makeWindow()
        run("window.flydOpen && window.flydOpen(\(Self.jsString(item)))")
    }

    /// A remembered frame from a screen that is gone (or bigger than this one) comes back into view.
    private func keepOnScreen(_ window: NSWindow) {
        guard let visible = (window.screen ?? NSScreen.main)?.visibleFrame else { return }
        var frame = window.frame
        frame.size.width = min(frame.width, visible.width)
        frame.size.height = min(frame.height, visible.height)
        if !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(frame) }) {
            frame.origin = NSPoint(x: visible.midX - frame.width / 2, y: visible.midY - frame.height / 2)
        }
        frame.origin.y = max(frame.origin.y, visible.minY)
        frame.origin.y = min(frame.origin.y, visible.maxY - frame.height)
        if frame != window.frame { window.setFrame(frame, display: false) }
    }

    func close() {
        window?.performClose(nil)
    }

    func toggle() {
        if let window, window.isVisible, window.isKeyWindow { window.performClose(nil) } else { show() }
    }

    /// The server is up (again) at `url`. Each call is a freshly started server
    /// process, so the page is reloaded even at the same URL: the old page's
    /// connections died with the process it was served by.
    func serverReady(_ url: URL) {
        failure = nil
        serverURL = url
        load()
    }

    func serverFailed(_ message: String) {
        failure = message
        if serverURL == nil { load() }
    }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 960, height: 1040),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Conversation"
        window.titlebarAppearsTransparent = true
        // Follows the Mac until the page says which theme it shows.
        let systemDark = NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        window.backgroundColor = systemDark ? Self.darkBackground : Self.lightBackground
        window.appearance = nil
        window.minSize = NSSize(width: 420, height: 480)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.delegate = self
        window.center()
        // Remembers size and position across launches.
        window.setFrameAutosaveName("FlydConversationWindow")

        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(WeakScriptHandler(self), name: "flyd")
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let webView = WKWebView(frame: window.contentLayoutRect, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.allowsMagnification = true
        webView.autoresizingMask = [.width, .height]
        window.contentView = webView

        self.window = window
        self.webView = webView
        load()
        return window
    }

    /// Drives the message box from push-to-talk, in the background: the
    /// window is never raised or focused (the captain is looking at what he
    /// is talking about). The words go into the box as they are heard and
    /// are sent on release; an open window shows them, a closed one has the
    /// message waiting in the conversation.
    func voice(_ event: VoiceEvent) {
        switch event {
        case .start:
            voiceActive = true
            _ = window ?? makeWindow()
            run("window.flydVoice && window.flydVoice.start()")
        case .draft(let text):
            guard voiceActive else { return }
            run("window.flydVoice && window.flydVoice.draft(\(Self.jsString(text)))")
        case .transcribing:
            guard voiceActive else { return }
            run("window.flydVoice && window.flydVoice.transcribing()")
        case .send(let text):
            guard voiceActive else { return }
            voiceActive = false
            run("window.flydVoice && window.flydVoice.send(\(Self.jsString(text)))")
        case .cancel:
            guard voiceActive else { return }
            voiceActive = false
            run("window.flydVoice && window.flydVoice.cancel()")
        case .fail(let message):
            voiceActive = false
            run("window.flydVoice && window.flydVoice.cancel(\(Self.jsString(message)))")
        }
    }

    func attachScrawl(path: String, sheet: Data, completion: @escaping (Bool) -> Void) {
        _ = window ?? makeWindow()
        if webView?.url?.path != "/" { load() }
        run("window.flydScrawl ? window.flydScrawl(\(Self.jsString(path)), \(Self.jsString(sheet.base64EncodedString()))) : false") { result in
            completion(result as? Bool == true)
        }
        show()
    }

    /// A Swift string as a JavaScript string literal.
    static func jsString(_ text: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [text])) ?? Data("[\"\"]".utf8)
        let array = String(data: data, encoding: .utf8) ?? "[\"\"]"
        return String(array.dropFirst().dropLast())
    }

    private func run(_ script: String, completion: ((Any?) -> Void)? = nil) {
        guard let webView, pageReady else {
            pendingScripts.append((script, completion))
            return
        }
        webView.evaluateJavaScript(script) { result, _ in completion?(result) }
    }

    private func load() {
        guard let webView else { return }
        pageReady = false
        if let serverURL {
            webView.load(URLRequest(url: serverURL))
            return
        }
        let message = failure.map { "Conversation unavailable: \($0)" } ?? "Starting…"
        let escaped = message
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
        webView.loadHTMLString(
            """
            <!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;\
            background:#101113;color:#7c7f86;font:14px ui-monospace,Menlo,monospace">\(escaped)</body>
            """,
            baseURL: nil
        )
    }

    // MARK: NSWindowDelegate

    func windowDidBecomeKey(_ notification: Notification) {
        // He is looking at the conversation; the island has nothing to add.
        if case .status = DictationPill.shared.currentPhase { DictationPill.shared.hide() }
        // The page is the whole window: its keys always go to the web view.
        if let window, let webView, !((window.firstResponder as? NSView)?.isDescendant(of: webView) ?? false) {
            window.makeFirstResponder(webView)
        }
    }

    func windowWillClose(_ notification: Notification) {
        // Back to a menu-bar presence once nothing is open.
        DispatchQueue.main.async { NSApp.setActivationPolicy(.accessory) }
    }

    // MARK: WKNavigationDelegate / WKUIDelegate

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let inFrame = action.targetFrame.map { !$0.isMainFrame } ?? false
        switch ConversationLinkPolicy.decide(action.request.url, serverOrigin: serverURL, inFrame: inFrame, isDownload: action.shouldPerformDownload) {
        case .download:
            decisionHandler(.download)
        case .allow:
            decisionHandler(.allow)
        case .openExternally:
            if let url = action.request.url { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        case .block:
            decisionHandler(.cancel)
        }
    }

    /// target="_blank" links: never a new web view; the default browser instead.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if ConversationLinkPolicy.decide(action.request.url, serverOrigin: serverURL) != .block, let url = action.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let window else { return completionHandler(nil) }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
            // The panel has already asked about replacing; WebKit refuses an existing file.
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code == NSURLErrorCancelled { return }
        ConversationServer.appendLog("conversation download failed: \(error)")
        if let window { NSAlert(error: error).beginSheetModal(for: window) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard ConversationLinkPolicy.isOwnPage(frame.request.url, serverOrigin: serverURL), let window else { return completionHandler(nil) }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.beginSheetModal(for: window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard ConversationLinkPolicy.isOwnPage(frame.request.url, serverOrigin: serverURL), let window else { return completionHandler() }
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard ConversationLinkPolicy.isOwnPage(frame.request.url, serverOrigin: serverURL), let window else { return completionHandler(false) }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { answer in completionHandler(answer == .alertFirstButtonReturn) }
    }

    /// Diagnostics: once the view has loaded and streamed, run the selftest.
    func runSelfTestWhenLoaded(attempt: Int = 0) {
        guard let webView, webView.url?.scheme == "http", !webView.isLoading else {
            if attempt < 120 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.runSelfTestWhenLoaded(attempt: attempt + 1) } }
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.runSelfTest(webView) }
    }

    /// `--conversation-selftest`: exercises the page inside this WKWebView and
    /// logs what worked. Delivers nothing: the send check uses a bad session id.
    private func runSelfTest(_ webView: WKWebView) {
        let script = """
        const out = {};
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        out.messages = document.querySelectorAll('article').length;
        out.captain = document.querySelectorAll('.msg.user .hl').length;
        out.summaries = document.querySelectorAll('.has-summary').length;
        out.thumbnails = document.querySelectorAll('.shot img').length;
        out.composer = !document.getElementById('composer').hidden;
        const canvas = document.createElement('canvas'); canvas.width = 4; canvas.height = 4;
        const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        const file = new File([blob], 'selftest.png', { type: 'image/png' });
        const pasted = new DataTransfer(); pasted.items.add(file);
        document.getElementById('input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
        await wait(500);
        out.pastePreview = document.querySelectorAll('.attachment img').length;
        // A wide screenshot pasted: the preview shows the whole picture, uncropped.
        const wide = document.createElement('canvas'); wide.width = 1916; wide.height = 336;
        const wideBlob = await new Promise((r) => wide.toBlob(r, 'image/png'));
        document.querySelectorAll('.attachment button').forEach((b) => b.click());
        const widePaste = new DataTransfer(); widePaste.items.add(new File([wideBlob], 'wide.png', { type: 'image/png' }));
        document.getElementById('input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: widePaste, bubbles: true, cancelable: true }));
        await wait(600);
        const thumb = document.querySelector('.attachment img');
        if (thumb) {
          const tr = thumb.getBoundingClientRect();
          out.wideThumb = [Math.round(tr.width), Math.round(tr.height)];
          out.wideThumbAspectError = Math.round(Math.abs(tr.width / tr.height - thumb.naturalWidth / thumb.naturalHeight) * 100) / 100;
        }
        document.querySelectorAll('.attachment button').forEach((b) => b.click());
        const dropped = new DataTransfer(); dropped.items.add(file);
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dropped, bubbles: true, cancelable: true }));
        await wait(500);
        out.dropPreview = document.querySelectorAll('.attachment img').length;
        document.querySelectorAll('.attachment button').forEach((b) => b.click());
        const shot = document.querySelector('.shot');
        if (shot) { shot.click(); out.lightbox = !document.getElementById('lightbox').hidden; document.getElementById('lightbox').click(); }
        try { const audio = new (window.AudioContext || window.webkitAudioContext)(); out.audio = audio.state; await audio.close(); } catch (e) { out.audio = 'error: ' + e; }
        const token = (await (await fetch('/api/token')).json()).token;
        const send = await fetch('/api/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-flyd-view-token': token }, body: JSON.stringify({ session: '../selftest', text: 'selftest' }) });
        out.sendPlumbing = send.status + ' ' + (await send.json()).error;
        out.externalLinks = document.querySelectorAll('.body a[target=_blank]').length;
        // "/" in the box lists skills (typed, never sent).
        const box = document.getElementById('input');
        box.value = '/'; box.dispatchEvent(new Event('input'));
        await wait(800);
        out.slashMenuOpen = !document.getElementById('commands').hidden;
        out.slashSkills = document.querySelectorAll('#commands .name').length;
        box.value = '/design-r'; box.dispatchEvent(new Event('input'));
        await wait(300);
        out.slashFiltered = Array.from(document.querySelectorAll('#commands .name')).map((n) => n.textContent).slice(0, 3);
        box.value = ''; box.dispatchEvent(new Event('input'));
        // Every wrapped line of a captain highlight should start at the same left edge.
        let wrapped = 0, spread = 0;
        document.querySelectorAll('.msg.user .hl').forEach((hl) => {
          const lefts = Array.from(hl.getClientRects()).map((r) => r.left);
          if (lefts.length > 1) { wrapped++; spread = Math.max(spread, Math.max(...lefts) - Math.min(...lefts)); }
        });
        out.wrappedHighlights = wrapped;
        out.wrapLeftSpread = spread;
        // Wrapped lines' highlights should touch: the largest gap between them, in px.
        let gap = -Infinity;
        document.querySelectorAll('.msg.user .hl').forEach((hl) => {
          const r = Array.from(hl.getClientRects());
          for (let i = 1; i < r.length; i++) gap = Math.max(gap, r[i].top - r[i - 1].bottom);
        });
        out.wrapLineGap = gap === -Infinity ? null : Math.round(gap * 10) / 10;
        out.sendLabel = document.getElementById('send').textContent;
        const sample = Array.from(document.querySelectorAll('.msg.user .hl')).reverse().find((hl) => hl.getClientRects().length > 1);
        if (sample) { sample.scrollIntoView({ block: 'center' }); await wait(300); }
        // Pasted code in the captain's messages: one block each; show the newest.
        const codeBlocks = Array.from(document.querySelectorAll('.msg.user pre'));
        out.captainCodeBlocks = codeBlocks.length;
        out.codeLineHighlights = document.querySelectorAll('.msg.user pre .hl').length;
        if (codeBlocks.length) { codeBlocks[codeBlocks.length - 1].scrollIntoView({ block: 'center' }); await wait(300); }
        return JSON.stringify(out);
        """
        webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                ConversationServer.appendLog("conversation selftest: \(value ?? "nil")")
                self.logWindowState()
                self.saveSnapshot(webView)
                self.dropSelfTest(webView) { self.voiceSelfTest(webView) }
            case .failure(let error): ConversationServer.appendLog("conversation selftest failed: \(error)")
            }
        }
    }

    /// A document dragged in from Finder, through WebKit's own native drop
    /// path (the pasteboard a Finder drag carries): it should become a chip
    /// in the message box. Removes it again; nothing is sent.
    private func dropSelfTest(_ webView: WKWebView, then next: @escaping () -> Void) {
        let folder = FileManager.default.temporaryDirectory
        let pdf = folder.appendingPathComponent("flyd-drop-selftest.pdf")
        try? Data("%PDF-1.3\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n".utf8).write(to: pdf)
        let png = folder.appendingPathComponent("flyd-drop-selftest.png")
        try? Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")?.write(to: png)
        let target = NSPoint(x: webView.bounds.midX, y: 60)
        let drag = FileDragInfo(files: [pdf, png], at: webView.convert(target, to: nil), window: window)
        let entered = webView.draggingEntered(drag)
        var steps = 0
        func update() {
            let operation = webView.draggingUpdated(drag)
            steps += 1
            // WebKit answers a drag asynchronously; ask again until the page has.
            guard operation.isEmpty, steps < 10 else {
                let accepted = !operation.isEmpty && webView.prepareForDragOperation(drag) && webView.performDragOperation(drag)
                webView.concludeDragOperation(drag)
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    let probe = "JSON.stringify({ chips: Array.from(document.querySelectorAll('.attachment')).map((a) => a.querySelector('img') ? 'image' : a.textContent.replace('×', '').trim()), dropping: document.getElementById('composer').classList.contains('dropping') })"
                    webView.evaluateJavaScript(probe) { result, _ in
                        ConversationServer.appendLog("conversation drop selftest: entered=\(entered.rawValue) operation=\(operation.rawValue) accepted=\(accepted) page=\(result ?? "nil")")
                        webView.evaluateJavaScript("document.querySelectorAll('.attachment button').forEach((b) => b.click())") { _, _ in next() }
                    }
                }
                return
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: update)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: update)
    }

    /// Push-to-talk through the same bridge the Fn+Control path uses, without
    /// the microphone: start, words arrive, then cancel (nothing is sent).
    private func voiceSelfTest(_ webView: WKWebView) {
        let probe = "JSON.stringify({ value: document.getElementById('input').value, listening: document.getElementById('composer').classList.contains('listening') })"
        // Background: with the window closed, push-to-talk must not bring it back.
        window?.orderOut(nil)
        NSApp.setActivationPolicy(.accessory)
        voice(.start)
        ConversationServer.appendLog("conversation voice selftest: after start windowVisible=\(window?.isVisible ?? false) dockIcon=\(NSApp.activationPolicy() == .regular)")
        voice(.draft("selftest words"))
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            webView.evaluateJavaScript(probe) { during, _ in
                self.voice(.cancel)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    webView.evaluateJavaScript(probe) { after, _ in
                        ConversationServer.appendLog("conversation voice selftest: during=\(during ?? "nil") after=\(after ?? "nil")")
                    }
                }
            }
        }
    }

    /// What the selftest saw of the window itself.
    private func logWindowState() {
        guard let window else { return }
        let onScreen = NSScreen.screens.contains { $0.visibleFrame.intersects(window.frame) }
        ConversationServer.appendLog(
            "conversation window: visible=\(window.isVisible) key=\(window.isKeyWindow) onScreen=\(onScreen) " +
            "frame=\(NSStringFromRect(window.frame)) appActive=\(NSApp.isActive) dockIcon=\(NSApp.activationPolicy() == .regular)"
        )
    }

    /// The window's content as the captain sees it, without needing Screen Recording.
    private func saveSnapshot(_ webView: WKWebView) {
        webView.takeSnapshot(with: nil) { image, _ in
            guard let image, let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
                  let png = bitmap.representation(using: .png, properties: [:]) else { return }
            let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".flyd/overlay/conversation-window.png")
            try? png.write(to: url)
            ConversationServer.appendLog("conversation snapshot: \(url.path)")
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView.url?.scheme == "http" else { return }
        pageReady = true
        let scripts = pendingScripts
        pendingScripts = []
        // Give the page's own script a moment to connect before replaying.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            scripts.forEach { pending in webView.evaluateJavaScript(pending.script) { result, _ in pending.completion?(result) } }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load()
    }

    // MARK: WKScriptMessageHandler

    /// The page reports its theme (so the title bar matches it) and sent messages (for the island).
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "flyd", let body = message.body as? [String: Any] else { return }
        if body["sent"] as? Bool == true {
            ConversationStatus.shared.sent()
            return
        }
        guard let theme = body["theme"] as? String else { return }
        let light = theme == "light"
        // Nothing chosen: the window keeps the Mac's appearance, so the page's
        // prefers-color-scheme keeps tracking it. A choice pins the title bar to it.
        let followsMac = body["system"] as? Bool == true
        window?.appearance = followsMac ? nil : NSAppearance(named: light ? .aqua : .darkAqua)
        window?.backgroundColor = light ? Self.lightBackground : Self.darkBackground
    }
}

/// Menus for while Flyd is a regular app: Edit gives the web view copy,
/// paste and select-all; Window gives ⌘W.
enum ConversationMenu {
    static func install() {
        guard NSApp.mainMenu?.item(withTitle: "Edit") == nil else { return }
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: "Flyd")
        appMenu.addItem(withTitle: "Hide Flyd", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Flyd", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        main.addItem(editItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)

        NSApp.mainMenu = main
        NSApp.windowsMenu = windowMenu
    }
}

/// What a Finder drag of files looks like to a drop target: their file URLs
/// on a private pasteboard. Only the drop selftest uses it.
private final class FileDragInfo: NSObject, NSDraggingInfo {
    let draggingPasteboard: NSPasteboard
    let draggingLocation: NSPoint
    let draggingDestinationWindow: NSWindow?
    let draggingSequenceNumber = Int.random(in: 1...Int(Int32.max))
    var draggingFormation: NSDraggingFormation = .default
    var animatesToDestination = false
    var numberOfValidItemsForDrop: Int
    var springLoadingHighlight: NSSpringLoadingHighlight { .none }

    init(files: [URL], at location: NSPoint, window: NSWindow?) {
        draggingPasteboard = NSPasteboard(name: NSPasteboard.Name("flyd-drop-selftest-\(UUID().uuidString)"))
        draggingPasteboard.clearContents()
        draggingPasteboard.writeObjects(files.map { $0 as NSURL })
        numberOfValidItemsForDrop = files.count
        draggingLocation = location
        draggingDestinationWindow = window
    }

    var draggingSourceOperationMask: NSDragOperation { .copy }
    var draggedImageLocation: NSPoint { draggingLocation }
    var draggedImage: NSImage? { nil }
    var draggingSource: Any? { nil }
    func slideDraggedImage(to screenPoint: NSPoint) {}
    func enumerateDraggingItems(options enumOpts: NSDraggingItemEnumerationOptions = [], for view: NSView?, classes classArray: [AnyClass], searchOptions: [NSPasteboard.ReadingOptionKey: Any] = [:], using block: (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
    func resetSpringLoading() {}
}
