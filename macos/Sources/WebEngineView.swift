import SwiftUI
import WebKit

struct WebInteractPayload {
    let action: String
    let selector: String
    let text: String
    let formInputs: [String: String]
}

struct WebEngineView: NSViewRepresentable {
    let html: String
    let baseURLString: String
    let onNavigate: (String) -> Void
    let onInteract: (WebInteractPayload) -> Void

    private static let interactScript = """
    (function() {
      if (window.__wahInteractInstalled) return;
      window.__wahInteractInstalled = true;
      function cssPath(el) {
        if (!el || el.nodeType !== 1) return '';
        if (el.id) return '#' + CSS.escape(el.id);
        var parts = [];
        while (el && el.nodeType === 1 && parts.length < 4) {
          var tag = el.tagName.toLowerCase();
          if (el.id) { parts.unshift('#' + CSS.escape(el.id)); break; }
          var cls = (typeof el.className === 'string' && el.className.trim())
            ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).map(function(c){ return CSS.escape(c); }).join('.')
            : '';
          parts.unshift(tag + cls);
          el = el.parentElement;
        }
        return parts.join(' > ');
      }
      document.addEventListener('click', function(e) {
        var el = e.target;
        var anchor = el && el.closest ? el.closest('a[href]') : null;
        if (anchor) {
          var href = anchor.getAttribute('href') || '';
          if (href.startsWith('http://') || href.startsWith('https://')) return;
        }
        var btn = el && el.closest ? el.closest('button, [role="button"], input[type="submit"], input[type="button"], summary, a[href="#"], a[href^="javascript:"]') : null;
        if (btn && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.wahInteract) {
          e.preventDefault();
          window.webkit.messageHandlers.wahInteract.postMessage({
            action: 'click',
            selector: cssPath(btn),
            text: (btn.innerText || btn.value || btn.getAttribute('aria-label') || '').trim().slice(0, 80),
            formInputs: {}
          });
        }
      }, true);
      document.addEventListener('submit', function(e) {
        var form = e.target;
        if (!form || !window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.wahInteract) return;
        e.preventDefault();
        var inputs = {};
        var els = form.querySelectorAll('input[name], textarea[name], select[name]');
        for (var i = 0; i < els.length; i++) {
          var f = els[i];
          if (f.name && f.type !== 'password') inputs[f.name] = f.value || '';
        }
        window.webkit.messageHandlers.wahInteract.postMessage({
          action: 'submit',
          selector: cssPath(form),
          text: '',
          formInputs: inputs
        });
      }, true);
    })();
    """

    func makeCoordinator() -> Coordinator {
        Coordinator(onNavigate: onNavigate, onInteract: onInteract)
    }

    func makeNSView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.add(context.coordinator, name: "wahInteract")
        ucc.addUserScript(WKUserScript(source: Self.interactScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        cfg.userContentController = ucc

        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = context.coordinator
        wv.setValue(false, forKey: "drawsBackground")
        context.coordinator.lastHTML = html
        wv.loadHTMLString(html, baseURL: URL(string: baseURLString))
        return wv
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.onNavigate = onNavigate
        context.coordinator.onInteract = onInteract
        if context.coordinator.lastHTML != html {
            context.coordinator.lastHTML = html
            webView.loadHTMLString(html, baseURL: URL(string: baseURLString))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var onNavigate: (String) -> Void
        var onInteract: (WebInteractPayload) -> Void
        var lastHTML: String = ""

        init(onNavigate: @escaping (String) -> Void, onInteract: @escaping (WebInteractPayload) -> Void) {
            self.onNavigate = onNavigate
            self.onInteract = onInteract
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "wahInteract",
                  let dict = message.body as? [String: Any] else { return }
            let payload = WebInteractPayload(
                action: (dict["action"] as? String) ?? "click",
                selector: (dict["selector"] as? String) ?? "",
                text: (dict["text"] as? String) ?? "",
                formInputs: (dict["formInputs"] as? [String: String]) ?? [:]
            )
            DispatchQueue.main.async {
                self.onInteract(payload)
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            if navigationAction.navigationType == .linkActivated,
               let url = navigationAction.request.url?.absoluteString,
               url.hasPrefix("http://") || url.hasPrefix("https://") {
                decisionHandler(.cancel)
                DispatchQueue.main.async {
                    self.onNavigate(url)
                }
                return
            }
            decisionHandler(.allow)
        }
    }
}
