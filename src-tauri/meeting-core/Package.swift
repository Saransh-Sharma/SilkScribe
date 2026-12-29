// swift-tools-version: 6.0
import PackageDescription
let package = Package(
    name: "MeetingCore",
    platforms: [.macOS(.v15)],
    dependencies: [.package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.17.4")],
    targets: [.executableTarget(name: "MeetingCore", dependencies: [
        .product(name: "FluidAudio", package: "FluidAudio")
    ])],
    swiftLanguageModes: [.v5])
