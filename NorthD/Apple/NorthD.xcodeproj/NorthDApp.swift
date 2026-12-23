// Pixel Arts — NorthD (SwiftUI)
// App entry point. One target builds for macOS, iOS, iPadOS and visionOS.

import SwiftUI

@main
struct NorthDApp: App {
    @StateObject private var model = NorthDViewModel()

    var body: some Scene {
        WindowGroup {
            NorthDScreen()
                .environmentObject(model)
        }
        #if os(macOS)
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1180, height: 760)
        #endif
        #if os(visionOS)
        .windowStyle(.plain)
        .windowResizability(.contentSize)
        #endif
    }
}
