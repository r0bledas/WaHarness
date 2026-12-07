import SwiftUI
import WebKit

struct WebEngineView: NSViewRepresentable {
    let html: String
    let baseURLString: String
    let onNavigate: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onNavigate: onNavigate)
    }

    func makeNSView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = context.coordinator
        wv.setValue(false, forKey: "drawsBackground")
        context.coordinator.lastHTML = html
        wv.loadHTMLString(html, baseURL: URL(string: baseURLString))
        return wv
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.onNavigate = onNavigate
        if context.coordinator.lastHTML != html {
            context.coordinator.lastHTML = html
            webView.loadHTMLString(html, baseURL: URL(string: baseURLString))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        var onNavigate: (String) -> Void
        var lastHTML: String = ""

        init(onNavigate: @escaping (String) -> Void) {
            self.onNavigate = onNavigate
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
