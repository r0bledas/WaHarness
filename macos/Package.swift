// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "WaHarnessApp",
    platforms: [
        .macOS(.v13)
    ],
    products: [
        .executable(name: "WaHarnessApp", targets: ["WaHarnessApp"])
    ],
    targets: [
        .executableTarget(
            name: "WaHarnessApp",
            path: "Sources"
        )
    ]
)
