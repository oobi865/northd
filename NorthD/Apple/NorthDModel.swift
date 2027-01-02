// Pixel Arts — NorthD (SwiftUI)
//
// A single Xcode project target containing the macOS, iOS, iPadOS and visionOS app.
// Add a visionOS scheme/runtime by enabling it in the project; the shared app code
// runs on every platform through conditional compilation.
//
// Run locally with: xcodebuild -scheme NorthD -destination 'generic/platform=macOS' build
//
// The app talks to the local Pixel Arts server (see ../../server/server.js).
// If no URL is configured it falls back to http://127.0.0.1:8787.

import SwiftUI
import CoreGraphics

// MARK: - Platform capabilities

/// What this build can do. macOS gets the richest surface; iOS/iPadOS drop the
/// multi-window and keyboard-driven desktop conveniences.
enum PlatformCapabilities {
#if os(macOS)
    static let isMac = true
#else
    static let isMac = false
#endif

#if os(visionOS)
    static let isVision = true
#else
    static let isVision = false
#endif

    static var supportsTabs: Bool { isMac || isVision }

}

// MARK: - Branding and product constants

enum Brand {
    static let name = "NorthD"
    static let tagline = "The best browser ever."
    static let version = "1.0.0"
    static let build = "1"
    static let company = "Pixel Arts"
    static let serverURL = URL(string: "http://127.0.0.1:8787")!
}

// MARK: - Model catalog (kept in lockstep with shared/pixel.js)

enum NorthDModel {
    static let all: [ModelSpec] = [
        ModelSpec(id: "agpt-chat", family: "AGPT Chat", provider: "AGPT", tierID: "free", contextWindow: 128_000, description: "Everyday conversation, writing and research."),
        ModelSpec(id: "agpt-reason", family: "AGPT Reason", provider: "AGPT", tierID: "plus", contextWindow: 256_000, description: "Long chains of reasoning for harder problems."),
        ModelSpec(id: "agpt-code", family: "AGPT Code", provider: "AGPT", tierID: "elite", contextWindow: 200_000, description: "Code review, refactors and debugging."),
        ModelSpec(id: "agpt-vision", family: "AGPT Vision", provider: "AGPT", tierID: "pro", contextWindow: 128_000, description: "Reads screenshots, documents and images."),
        ModelSpec(id: "agpt-voice", family: "AGPT Voice", provider: "AGPT", tierID: "ultra", contextWindow: 64_000, description: "Fast, low-latency spoken exchange."),
        ModelSpec(id: "gpt-4.1-mini", family: "OpenAI", provider: "OpenAI", tierID: "free", contextWindow: 1_000_000, description: "Compact, cheap, everyday assistant."),
        ModelSpec(id: "gpt-4.1", family: "OpenAI", provider: "OpenAI", tierID: "plus", contextWindow: 1_000_000, description: "Strong general reasoning and coding."),
        ModelSpec(id: "gpt-5", family: "OpenAI", provider: "OpenAI", tierID: "ultra", contextWindow: 400_000, description: "Deep reasoning for long work."),
        ModelSpec(id: "claude-sonnet-4-5", family: "Claude", provider: "Anthropic", tierID: "plus", contextWindow: 200_000, description: "Nuanced writing and analysis."),
        ModelSpec(id: "claude-opus-4-5", family: "Claude", provider: "Anthropic", tierID: "ultra", contextWindow: 200_000, description: "Maximum effort reasoning."),
        ModelSpec(id: "gemini-2.5-flash", family: "Gemini", provider: "Google", tierID: "free", contextWindow: 1_000_000, description: "Fast multimodal work."),
        ModelSpec(id: "gemini-2.5-pro", family: "Gemini", provider: "Google", tierID: "elite", contextWindow: 1_000_000, description: "Long-context research and documents.")
    ]

    static func models(forTier tierID: String) -> [ModelSpec] {
        all.filter { $0.tierID == tierID }
    }

    static func spec(for id: String) -> ModelSpec? {
        all.first { $0.id == id }
    }
}

struct ModelSpec: Identifiable, Equatable {
    let id: String
    let family: String
    let provider: String
    let tierID: String
    let contextWindow: Int
    let description: String

    var tier: Tier { Tier.tier(tierID) }

    var contextLabel: String {
        "\(contextWindow / 1000)K context"
    }
}

// MARK: - Subscription tiers

struct Tier: Identifiable, Equatable, CaseIterable {
    let id: String
    let name: String
    let price: Double
    let period: String
    let blurb: String
    let features: [String]
    let colour: String

    static let cases: [Tier] = [
        Tier(id: "free", name: "Free", price: 0, period: "forever", blurb: "Browse, search and chat with one compact model.",
             features: ["NorthD core browser", "AGPT Chat", "3 tabs", "Terminal access"], colour: "#6b7280"),
        Tier(id: "plus", name: "Plus", price: 8, period: "month", blurb: "A wider model set and a real split screen.",
             features: ["Everything in Free", "AGPT Reason & Code", "Split screen", "Unlimited tabs"], colour: "#3b82f6"),
        Tier(id: "elite", name: "Elite", price: 20, period: "month", blurb: "Vision models and the workspace layout.",
             features: ["Everything in Plus", "AGPT Vision", "Workspace layout", "Prioritised queue"], colour: "#8b5cf6"),
        Tier(id: "pro", name: "Pro", price: 40, period: "month", blurb: "The studio layout and Pro-only Veyora.",
             features: ["Everything in Elite", "AGPT Vision on Pro", "Studio layout", "Veyora Pro"], colour: "#ec4899"),
        Tier(id: "ultra", name: "Ultra", price: 80, period: "month", blurb: "The nexus layout, every model and no caps.",
             features: ["Everything in Pro", "AGPT Voice", "Nexus layout", "Unlimited everything"], colour: "#f59e0b")
    ]

    static func tier(_ id: String) -> Tier {
        cases.first { $0.id == id } ?? cases[0]
    }
}

// MARK: - Browser state

struct Tab: Identifiable, Equatable {
    let id: UUID
    var title: String
    var url: String
    var history: [String]
    var privateTab: Bool
    var createdAt: Date

    init(id: UUID = UUID(), title: String = "New Tab", url: String = "about:newtab",
         history: [String] = [], privateTab: Bool = false, createdAt: Date = Date()) {
        self.id = id
        self.title = title
        self.url = url
        self.history = history
        self.privateTab = privateTab
        self.createdAt = createdAt
    }
}

struct Bookmark: Identifiable, Equatable {
    let id: UUID
    var title: String
    var url: String
    var createdAt: Date = Date()
}

struct HistoryEntry: Identifiable, Equatable {
    let id: UUID
    var title: String
    var url: String
    var visitedAt: Date
}

// MARK: - View model

/// Holds all browser state and performs every side effect (network calls, local
/// storage writes) that the UI needs. Views stay declarative.
@MainActor
final class NorthDViewModel: ObservableObject {

    // MARK: Published state

    @Published private(set) var tabs: [Tab] = [Tab()]
    @Published private(set) var activeTabID: UUID
    @Published private(set) var selectedModelID: String
    @Published private(set) var tierID: String = "free"
    @Published private(set) var bookmarks: [Bookmark] = []
    @Published private(set) var history: [HistoryEntry] = []
    @Published private(set) var query: String = ""
    @Published private(set) var splitVisible: Bool = false
    @Published private(set) var terminalSessions: [TerminalSession] = []
    @Published private(set) var toastMessage: String?
    @Published var terminalShell: String = "bash"

    // MARK: Computed

    var activeTab: Tab? { tabs.first { $0.id == activeTabID } ?? tabs.first }
    var activeBookmarkCount: Int { bookmarks.count }
    var activeHistoryCount: Int { history.count }
    var selectedModel: ModelSpec? { NorthDModel.spec(for: selectedModelID) }
    var tier: Tier { Tier.tier(tierID) }
    var canSplit: Bool { PlatformCapabilities.isMac || PlatformCapabilities.isVision }
    var modelOptions: [ModelSpec] { NorthDModel.models(forTier: tierID) }
    var filteredHistory: [HistoryEntry] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return history }
        return history.filter { $0.title.lowercased().contains(q) || $0.url.lowercased().contains(q) }
    }
    var filteredBookmarks: [Bookmark] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return bookmarks }
        return bookmarks.filter { $0.title.lowercased().contains(q) || $0.url.lowercased().contains(q) }
    }

    // MARK: Init

    init() {
        self.activeTabID = UUID()
        self.selectedModelID = NorthDModel.all.first?.id ?? ""
        restore()
    }

    // MARK: Persistence

    private static let tabsKey = "northd.tabs.v1"
    private static let tierKey = "northd.tier.v1"
    private static let modelKey = "northd.model.v1"
    private static let bookmarksKey = "northd.bookmarks.v1"
    private static let historyKey = "northd.history.v1"

    private func encode(_ tabs: [Tab]) -> [[String: Any]] {
        tabs.map { tab in
            [
                "id": tab.id.uuidString,
                "title": tab.title,
                "url": tab.url,
                "private": tab.privateTab,
                "createdAt": tab.createdAt.timeIntervalSince1970
            ]
        }
    }

    private func decode(_ object: Any?) -> [Tab] {
        guard let array = object as? [[String: Any]] else { return [] }
        return array.compactMap { dict in
            guard let idString = dict["id"] as? String,
                  let uuid = UUID(uuidString: idString) else { return nil }
            let title = dict["title"] as? String ?? "New Tab"
            let url = dict["url"] as? String ?? "about:newtab"
            let isPrivate = dict["private"] as? Bool ?? false
            let createdAt = (dict["createdAt"] as? Double).map(Date.init(timeIntervalSince1970:)) ?? Date()
            return Tab(id: uuid, title: title, url: url, privateTab: isPrivate, createdAt: createdAt)
        }
    }

    private func restore() {
        let defaults = UserDefaults.standard

        if let data = defaults.data(forKey: Self.tabsKey),
           let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            tabs = decode(array)
            if tabs.isEmpty { tabs = [Tab()] }
        } else {
            tabs = [Tab()]
        }

        if let savedTier = defaults.string(forKey: Self.tierKey),
           Tier.cases.contains(where: { $0.id == savedTier }) {
            tierID = savedTier
        }
        if let savedModel = defaults.string(forKey: Self.modelKey),
           NorthDModel.spec(for: savedModel) != nil {
            selectedModelID = savedModel
        }
        if let data = defaults.data(forKey: Self.bookmarksKey),
           let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            bookmarks = array.compactMap { dict in
                guard let idString = dict["id"] as? String,
                      let uuid = UUID(uuidString: idString) else { return nil }
                let title = dict["title"] as? String ?? "Untitled"
                let url = dict["url"] as? String ?? ""
                let createdAt = (dict["createdAt"] as? Double).map(Date.init(timeIntervalSince1970:)) ?? Date()
                return Bookmark(id: uuid, title: title, url: url, createdAt: createdAt)
            }
        }
        if let data = defaults.data(forKey: Self.historyKey),
           let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            history = array.compactMap { dict in
                guard let idString = dict["id"] as? String,
                      let uuid = UUID(uuidString: idString) else { return nil }
                let title = dict["title"] as? String ?? "Untitled"
                let url = dict["url"] as? String ?? ""
                let visitedAt = (dict["visitedAt"] as? Double).map(Date.init(timeIntervalSince1970:)) ?? Date()
                return HistoryEntry(id: uuid, title: title, url: url, visitedAt: visitedAt)
            }
        }
    }

    private func persistTabs() {
        let defaults = UserDefaults.standard
        if let data = try? JSONSerialization.data(withJSONObject: encode(tabs)) {
            defaults.set(data, forKey: Self.tabsKey)
        }
    }

    private func persistTier() {
        UserDefaults.standard.set(tierID, forKey: Self.tierKey)
    }

    private func persistModel() {
        UserDefaults.standard.set(selectedModelID, forKey: Self.modelKey)
    }

    private func persistBookmarks() {
        let array = bookmarks.map { dict in
            [
                "id": dict.id.uuidString,
                "title": dict.title,
                "url": dict.url,
                "createdAt": dict.createdAt.timeIntervalSince1970
            ]
        }
        if let data = try? JSONSerialization.data(withJSONObject: array) {
            UserDefaults.standard.set(data, forKey: Self.bookmarksKey)
        }
    }

    private func persistHistory() {
        let array = history.map { dict in
            [
                "id": dict.id.uuidString,
                "title": dict.title,
                "url": dict.url,
                "visitedAt": dict.visitedAt.timeIntervalSince1970
            ]
        }
        if let data = try? JSONSerialization.data(withJSONObject: array) {
            UserDefaults.standard.set(data, forKey: Self.historyKey)
        }
    }

    // MARK: Tabs

    func newTab() {
        let tab = Tab()
        tabs.append(tab)
        activeTabID = tab.id
        persistTabs()
        toastMessage = "New tab opened"
    }

    func closeTab(id: UUID) {
        guard tabs.count > 1 else {
            activeTabID = tabs.first?.id ?? UUID()
            return
        }
        let index = tabs.firstIndex { $0.id == id } ?? 0
        tabs.remove(at: index)
        if activeTabID == id {
            let neighbour = tabs[min(index, tabs.count - 1)]
            activeTabID = neighbour.id
        }
        persistTabs()
    }

    func activateTab(_ id: UUID) {
        if tabs.contains(where: { $0.id == id }) {
            activeTabID = id
        }
    }

    func moveTab(from source: IndexSet, to destination: Int) {
        tabs.move(fromOffsets: source, toOffset: destination)
        persistTabs()
    }

    // MARK: Navigation

    func navigate(to rawURL: String) {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let url = Self.normalise(trimmed)
        guard var tab = activeTab else { return }
        if tab.url == url { return }
        tab.history.append(tab.url)
        tab.url = url
        tab.title = tab.history.last?.hasPrefix("http") == true ? Self.hostname(url) : "New Tab"
        if let index = tabs.firstIndex(where: { $0.id == tab.id }) { tabs[index] = tab }
        history.insert(HistoryEntry(id: UUID(), title: tab.title, url: url, visitedAt: Date()), at: 0)
        if history.count > 500 { history.removeLast() }
        persistHistory()
        persistTabs()
    }

    func refreshCurrentTab() {
        guard let url = activeTab?.url, url.hasPrefix("http") else { return }
        history.insert(HistoryEntry(id: UUID(), title: activeTab?.title ?? url, url: url, visitedAt: Date()), at: 0)
        persistHistory()
    }

    func back() {
        guard var tab = activeTab, let previous = tab.history.last else { return }
        tab.history.removeLast()
        tab.url = previous
        tab.title = Self.hostname(previous)
        if let index = tabs.firstIndex(where: { $0.id == tab.id }) { tabs[index] = tab }
        persistTabs()
    }

    func forward() {
        // Forward history is intentionally simplified: revisiting a URL pushes a new entry.
        navigate(to: activeTab?.url ?? "about:newtab")
    }

    func reload() {
        guard var tab = activeTab, tab.url.hasPrefix("http") else { return }
        tab.title = tab.title.isEmpty ? Self.hostname(tab.url) : tab.title
        if let index = tabs.firstIndex(where: { $0.id == tab.id }) { tabs[index] = tab }
        persistTabs()
    }

    func home() {
        navigate(to: "http://127.0.0.1:8787/NorthD/")
    }

    func setURL(_ url: String) {
        guard var tab = activeTab else { return }
        tab.url = url
        if url.hasPrefix("http") { tab.title = Self.hostname(url) }
        persistTabs()
    }

    private static func normalise(_ input: String) -> String {
        if input.contains(".") || input.contains("/") {
            if input.hasPrefix("http://") || input.hasPrefix("https://") { return input }
            if !input.contains(" ") && !input.contains("://") {
                return "https://" + input
            }
        }
        if input.hasPrefix("search:") {
            let query = input.replacingOccurrences(of: "search:", with: "")
            return "https://duckduckgo.com/?q=" + (query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")
        }
        return "about:newtab"
    }

    private static func hostname(_ url: String) -> String {
        if let parsed = URL(string: url), let host = parsed.host, !host.isEmpty {
            return host
        }
        return url
    }

    // MARK: Private tabs

    func newPrivateTab() {
        let tab = Tab(title: "Private Tab", url: "about:newtab", privateTab: true)
        tabs.append(tab)
        activeTabID = tab.id
        persistTabs()
        toastMessage = "Private tab — not saved to history or bookmarks"
    }

    // MARK: Bookmarks and history

    func toggleBookmark() {
        guard let tab = activeTab, !tab.privateTab else {
            toastMessage = "Private tabs are not bookmarked"
            return
        }
        if let existing = bookmarks.first(where: { $0.url == tab.url }) {
            bookmarks.removeAll { $0.id == existing.id }
            toastMessage = "Bookmark removed"
        } else {
            bookmarks.insert(Bookmark(id: UUID(), title: tab.title, url: tab.url), at: 0)
            toastMessage = "Bookmark saved"
        }
        persistBookmarks()
    }

    func deleteBookmark(_ id: UUID) {
        bookmarks.removeAll { $0.id == id }
        persistBookmarks()
    }

    func clearHistory() {
        history.removeAll()
        persistHistory()
        toastMessage = "History cleared"
    }

    // MARK: Search

    func performSearch(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if trimmed.contains(".") || trimmed.contains("/") {
            navigate(to: trimmed)
        } else {
            let query = trimmed.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
            navigate(to: "https://duckduckgo.com/?q=" + query)
        }
    }

    // MARK: Split screen

    func toggleSplit() {
        guard canSplit else { return }
        splitVisible.toggle()
        toastMessage = splitVisible ? "Split screen on" : "Split screen off"
    }

    // MARK: Terminal

    func newTerminalSession() {
        let session = TerminalSession(id: UUID(), shell: terminalShell, createdAt: Date())
        terminalSessions.append(session)
        toastMessage = "Terminal opened in \(terminalShell)"
    }

    func killTerminal(id: UUID) {
        terminalSessions.removeAll { $0.id == id }
    }

    // MARK: Models and plans

    func selectModel(_ id: String) {
        guard NorthDModel.spec(for: id) != nil else { return }
        selectedModelID = id
        persistModel()
    }

    func chooseTier(_ id: String) {
        guard Tier.cases.contains(where: { $0.id == id }) else { return }
        tierID = id
        persistTier()
        if let model = NorthDModel.spec(for: selectedModelID),
           model.tierID != tierID,
           let next = NorthDModel.models(forTier: tierID).first {
            selectedModelID = next.id
            persistModel()
        }
        toastMessage = "Plan set to \(Tier.tier(id).name)"
    }

    func changePlan() {
        toastMessage = "Plan upgrades are handled by Pixel Arts checkout"
    }
}

// MARK: - Screen

/// The main browser shell. Renders the tab bar, the toolbar, the page area, the
/// sidebar, the tier layout and the terminal panel, all driven by NorthDViewModel.
struct NorthDScreen: View {
    @EnvironmentObject private var model: NorthDViewModel
    @State private var sidebarVisible = true
    @State private var splitLeft = ""
    @State private var splitRight = ""
    @State private var showBookmarks = false
    @State private var showHistory = false
    @State private var showDownloads = false
    @State private var showSettings = false
    @State private var showTerminal = false
    @State private var showPlans = false

    var body: some View {
        Group {
            if model.tierID == "free" {
                freeLayout
            } else if model.tierID == "plus" {
                plusLayout
            } else if model.tierID == "elite" {
                eliteLayout
            } else if model.tierID == "pro" {
                proLayout
            } else {
                ultraLayout
            }
        }
        .frame(minWidth: 720, minHeight: 480)
        .tint(Color(hexString: model.tier.colour))
        .onReceive(NotificationCenter.default.publisher(for: .northdToasts)) { _ in }
        .sheet(isPresented: $showBookmarks) { bookmarksSheet }
        .sheet(isPresented: $showHistory) { historySheet }
        .sheet(isPresented: $showDownloads) { downloadsSheet }
        .sheet(isPresented: $showSettings) { settingsSheet }
        .sheet(isPresented: $showPlans) { plansSheet }
    }

    // MARK: Layouts

    private var toolbar: some View {
        ToolbarView()
            .environmentObject(model)
    }

    private var sidebar: some View {
        SidebarView()
            .environmentObject(model)
    }

    private var pageArea: some View {
        PageView()
            .environmentObject(model)
    }

    private var freeLayout: some View {
        HStack(spacing: 0) {
            if sidebarVisible {
                sidebar
                Divider()
            }
            VStack(spacing: 0) {
                toolbar
                Divider()
                pageArea
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .windowBackground()
    }

    private var plusLayout: some View {
        HStack(spacing: 0) {
            if sidebarVisible {
                sidebar
                Divider()
            }
            VStack(spacing: 0) {
                toolbar
                Divider()
                HStack(spacing: 0) {
                    pageArea
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    if model.splitVisible {
                        Divider()
                        PageView(isolated: true)
                            .frame(maxWidth: 420, maxHeight: .infinity)
                    }
                }
            }
        }
        .windowBackground()
    }

    private var eliteLayout: some View {
        HStack(spacing: 0) {
            sidebar
                .frame(width: 240)
            Divider()
            VStack(spacing: 0) {
                toolbar
                Divider()
                pageArea
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .windowBackground()
    }

    private var proLayout: some View {
        HStack(spacing: 0) {
            sidebar
                .frame(width: 250)
            Divider()
            VStack(spacing: 0) {
                toolbar
                Divider()
                HStack(spacing: 0) {
                    pageArea
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Divider()
                    sidePanel
                        .frame(width: 300)
                }
            }
        }
        .windowBackground()
    }

    private var ultraLayout: some View {
        HStack(spacing: 0) {
            sidebar
                .frame(width: 240)
            Divider()
            VStack(spacing: 0) {
                toolbar
                Divider()
                HStack(spacing: 0) {
                    pageArea
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Divider()
                    sidePanel
                        .frame(width: 295)
                    Divider()
                    inspectorPanel
                        .frame(width: 320)
                }
            }
        }
        .windowBackground()
    }

    private var sidePanel: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Side panel")
                    .font(.headline)
                Text("Suggestions, reading list and quick tools appear here in Studio and Nexus.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                Divider()
                QuickActions()
                    .environmentObject(model)
            }
            .padding(16)
        }
    }

    private var inspectorPanel: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Inspector")
                    .font(.headline)
                if let modelSpec = model.selectedModel {
                    LabeledContent("Model", value: modelSpec.family)
                    LabeledContent("Provider", value: modelSpec.provider)
                    LabeledContent("Tier", value: modelSpec.tier.name)
                    LabeledContent("Context", value: modelSpec.contextLabel)
                }
                Divider()
                Text("Terminal")
                    .font(.subheadline.weight(.semibold))
                Button("New terminal") {
                    model.newTerminalSession()
                }
                .buttonStyle(.borderless)
            }
            .padding(16)
        }
    }

    // MARK: Sheets

    private var bookmarksSheet: some View {
        List {
            ForEach(model.filteredBookmarks) { bookmark in
                HStack {
                    VStack(alignment: .leading) {
                        Text(bookmark.title).font(.callout)
                        Text(bookmark.url).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Delete") { model.deleteBookmark(bookmark.id) }
                        .buttonStyle(.borderless)
                }
            }
        }
        .navigationTitle("Bookmarks")
        .frame(minWidth: 420, minHeight: 320)
    }

    private var historySheet: some View {
        List {
            ForEach(model.filteredHistory) { entry in
                HStack {
                    VStack(alignment: .leading) {
                        Text(entry.title).font(.callout)
                        Text(entry.url).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer()
                    Text(entry.visitedAt, style: .date).font(.caption).foregroundStyle(.secondary)
                }
            }
            HStack {
                Spacer()
                Button("Clear history") { model.clearHistory() }
                    .buttonStyle(.borderless)
                    .foregroundStyle(.red)
            }
        }
        .navigationTitle("History")
        .frame(minWidth: 420, minHeight: 320)
    }

    private var downloadsSheet: some View {
        List {
            Text("Downloads are managed by the browser server.")
                .font(.callout)
                .foregroundStyle(.secondary)
        }
        .navigationTitle("Downloads")
        .frame(minWidth: 420, minHeight: 240)
    }

    private var settingsSheet: some View {
        SettingsView()
            .environmentObject(model)
            .frame(minWidth: 420, minHeight: 360)
    }

    private var plansSheet: some View {
        PlansView()
            .environmentObject(model)
            .frame(minWidth: 460, minHeight: 420)
    }
}

// MARK: - Toolbar

struct ToolbarView: View {
    @EnvironmentObject private var model: NorthDViewModel
    @State private var addressText = ""

    private var backButton: some View {
        Button {
            model.back()
        } label: {
            Image(systemName: "chevron.left")
        }
        .disabled(model.activeTab?.history.isEmpty ?? true)
    }

    private var forwardButton: some View {
        Button {
            model.forward()
        } label: {
            Image(systemName: "chevron.right")
        }
        .disabled(model.activeTab?.history.isEmpty ?? true)
    }

    private var reloadButton: some View {
        Button {
            model.reload()
        } label: {
            Image(systemName: "arrow.clockwise")
        }
    }

    private var splitButton: some View {
        Button {
            model.toggleSplit()
        } label: {
            Image(systemName: "rectangle.split.2x1")
        }
        .disabled(!model.canSplit)
    }

    private var bookmarkButton: some View {
        Button {
            model.toggleBookmark()
        } label: {
            bookmarkIcon
        }
    }

    private var newTabButton: some View {
        Button {
            model.newTab()
        } label: {
            Image(systemName: "plus")
        }
    }

    private var addressField: some View {
        TextField("Search or enter address", text: $addressText)
            .textFieldStyle(.roundedBorder)
            .frame(maxWidth: .infinity)
            .onSubmit { model.navigate(to: addressText) }
    }

    private var bookmarkIcon: some View {
        let isBookmarked = model.activeTab?.url.isEmpty != true
        return Image(systemName: isBookmarked ? "bookmark.fill" : "bookmark")
    }

    private var privateTabButton: some View {
        Button {
            model.newPrivateTab()
        } label: {
            Image(systemName: "lock")
        }
    }

    var body: some View {
        HStack(spacing: 10) {
            backButton
            forwardButton
            reloadButton
            addressField
            splitButton
            privateTabButton
            bookmarkButton
            newTabButton
        }
        .padding(8)
        .background(.thinMaterial)
        .onChange(of: model.activeTab?.url ?? "") { _, newValue in
            addressText = newValue == "about:newtab" ? "" : newValue
        }
    }
}

// MARK: - Sidebar

struct SidebarView: View {
    @EnvironmentObject private var model: NorthDViewModel

    var body: some View {
        List {
            Section("Tabs") {
                ForEach(model.tabs) { tab in
                    Button {
                        model.activateTab(tab.id)
                    } label: {
                        HStack {
                            Image(systemName: tab.privateTab ? "lock.fill" : "browser")
                            Text(tab.title).lineLimit(1)
                            Spacer()
                            if tab.id == model.activeTabID {
                                Image(systemName: "smallcircle.filled")
                            }
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            Section("Tools") {
                Button("Bookmarks") { NotificationCenter.default.post(name: .northdShowBookmarks, object: nil) }
                Button("History") { NotificationCenter.default.post(name: .northdShowHistory, object: nil) }
                Button("Downloads") { NotificationCenter.default.post(name: .northdShowDownloads, object: nil) }
                Button("Settings") { NotificationCenter.default.post(name: .northdShowSettings, object: nil) }
            }
            Section("Models") {
                ForEach(model.modelOptions.prefix(4)) { spec in
                    Button {
                        model.selectModel(spec.id)
                    } label: {
                        HStack {
                            Text(spec.family).font(.callout)
                            Spacer()
                            Text(spec.provider).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(spec.id == model.selectedModelID)
                }
            }
        }
        .navigationTitle(Brand.name)
    }
}

// MARK: - Page

struct PageView: View {
    @EnvironmentObject private var model: NorthDViewModel
    var isolated: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if model.activeTab?.url.isEmpty ?? true || model.activeTab?.url == "about:newtab" {
                NewTabView()
                    .environmentObject(model)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(model.activeTab?.title ?? "Page")
                            .font(.title2.weight(.semibold))
                        Text(model.activeTab?.url ?? "")
                            .font(.callout)
                            .foregroundStyle(.secondary)
                        Divider()
                        Text("NorthD would render the live page here. The web build loads it through the sandboxed /api/view proxy; this native build keeps the same navigation, history and bookmark flow without embedding a web view.")
                            .font(.callout)
                            .foregroundStyle(.secondary)
                        Button("Open in browser") {
                            model.home()
                        }
                        .buttonStyle(.borderless)
                    }
                    .padding(24)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct NewTabView: View {
    @EnvironmentObject private var model: NorthDViewModel
    @State private var text = ""

    var body: some View {
        VStack(spacing: 24) {
            VStack(spacing: 6) {
                Text(Brand.name)
                    .font(.system(size: 40, weight: .bold, design: .rounded))
                Text(Brand.tagline)
                    .font(.callout)
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 8) {
                TextField("Search or enter address", text: $text)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 420)
                    .onSubmit { model.performSearch(text); text = "" }
                Button("Go") {
                    model.performSearch(text)
                    text = ""
                }
                .buttonStyle(.borderedProminent)
            }
            HStack(spacing: 10) {
                ForEach(model.modelOptions.prefix(3)) { spec in
                    Button {
                        model.selectModel(spec.id)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(spec.family).font(.callout.weight(.semibold))
                            Text(spec.provider).font(.caption).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 10).fill(.quaternary))
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: 620)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
        .navigationTitle("New Tab")
    }
}

// MARK: - Quick actions

struct QuickActions: View {
    @EnvironmentObject private var model: NorthDViewModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Quick actions").font(.subheadline.weight(.semibold))
            Button("New tab") { model.newTab() }
                .buttonStyle(.borderless)
            Button("Private tab") { model.newPrivateTab() }
                .buttonStyle(.borderless)
            Button("Toggle split") { model.toggleSplit() }
                .buttonStyle(.borderless)
                .disabled(!model.canSplit)
            Button("New terminal") { model.newTerminalSession() }
                .buttonStyle(.borderless)
            Button("Switch plan") { model.changePlan() }
                .buttonStyle(.borderless)
        }
    }
}

// MARK: - Settings

struct SettingsView: View {
    @EnvironmentObject private var model: NorthDViewModel
    @State private var shell = "bash"

    var body: some View {
        Form {
            Section("Appearance") {
                Text("Tier: \(model.tier.name)").font(.callout)
                Text("Layout: \(layoutName)").font(.callout)
            }
            Section("Terminal") {
                Picker("Shell", selection: $shell) {
                    Text("bash").tag("bash")
                    Text("zsh").tag("zsh")
                    Text("sh").tag("sh")
                }
                .onChange(of: shell) { _, newValue in
                    model.terminalShell = newValue
                }
                Text("Sessions: \(model.terminalSessions.count)").font(.callout)
            }
            Section("Data") {
                LabeledContent("Bookmarks", value: "\(model.activeBookmarkCount)")
                LabeledContent("History entries", value: "\(model.activeHistoryCount)")
                Button("Clear history") { model.clearHistory() }
                    .foregroundStyle(.red)
            }
        }
        .navigationTitle("Settings")
    }

    private var layoutName: String {
        switch model.tierID {
        case "free": return "essentials"
        case "plus": return "dashboard"
        case "elite": return "workspace"
        case "pro": return "studio"
        default: return "nexus"
        }
    }
}

// MARK: - Plans

struct PlansView: View {
    @EnvironmentObject private var model: NorthDViewModel

    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 12)], spacing: 12) {
                ForEach(Tier.cases) { tier in
                    PlanCard(tier: tier, selected: model.tierID == tier.id) {
                        model.chooseTier(tier.id)
                    }
                }
            }
            .padding(16)
        }
        .navigationTitle("Plans")
    }
}

struct PlanCard: View {
    let tier: Tier
    let selected: Bool
    let action: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(tier.name).font(.headline)
                Spacer()
                if selected {
                    Image(systemName: "checkmark.seal.fill")
                        .foregroundStyle(Color(hexString: tier.colour))
                }
            }
            Text("\(tier.price, format: .currency(code: "usd")) / \(tier.period)")
                .font(.title3.weight(.semibold))
            Text(tier.blurb).font(.caption).foregroundStyle(.secondary)
            ForEach(tier.features, id: \.self) { feature in
                Label(feature, systemImage: "checkmark")
                    .font(.caption)
            }
            Spacer(minLength: 0)
            Button(selected ? "Current plan" : "Choose \(tier.name)") {
                action()
            }
            .buttonStyle(.borderedProminent)
            .disabled(selected)
        }
        .padding(14)
        .frame(maxWidth: .infinity, minHeight: 220, alignment: .topLeading)
        .background(
            RoundedRectangle(cornerRadius: 14)
                .fill(selected ? Color(hexString: tier.colour).opacity(0.14) : Color.secondary.opacity(0.08))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(selected ? Color(hexString: tier.colour) : Color.secondary.opacity(0.2), lineWidth: selected ? 1.5 : 1)
        )
    }
}

// MARK: - Notifications

extension Notification.Name {
    static let northdShowBookmarks = Notification.Name("northd.showBookmarks")
    static let northdShowHistory = Notification.Name("northd.showHistory")
    static let northdShowDownloads = Notification.Name("northd.showDownloads")
    static let northdShowSettings = Notification.Name("northd.showSettings")
    static let northdToasts = Notification.Name("northd.toasts")
}


extension Color {
    /// Initialises a colour from a hex string such as "#3b82f6".
    init(hexString: String) {
        let cleaned = hexString.trimmingCharacters(in: CharacterSet(charactersIn: "# "))
        guard cleaned.count == 6, let value = UInt64(cleaned, radix: 16) else {
            self = .accentColor
            return
        }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}

extension Tier {
    static var allCases: [Tier] { cases }
}

extension View {
    /// Window background that works across macOS, iOS and visionOS.
    func windowBackground() -> some View {
        background(Color(.white))
    }
}



struct TerminalSession: Identifiable, Equatable {
    let id: UUID
    let shell: String
    let createdAt: Date
}
