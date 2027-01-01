// A separate process exercises the same panel as the app, with no real field,
// no user audio and no pasteboard inspection beyond the change counter.
let testApp = NSApplication.shared
testApp.setActivationPolicy(.accessory)
let previousFront = NSWorkspace.shared.frontmostApplication?.processIdentifier
let previousGeneration = NSPasteboard.general.changeCount
var ended: [UInt64] = []
func reviewAction(_ generation: UInt64, _ retry: Bool) {
    if !retry { ended.append(generation) }
}
func settle() {
    RunLoop.main.run(until: Date().addingTimeInterval(0.12))
}
func checkPanel(_ name: String, _ generation: UInt64) {
    guard let review = activeReview, review.generation == generation,
          let view = review.panel.contentView else { fatalError("No review") }
    precondition(!review.panel.canBecomeKey && !review.panel.canBecomeMain)
    precondition(!review.panel.isKeyWindow && review.panel.isVisible)
    precondition(review.screen.visibleFrame.contains(review.panel.frame))
    precondition(review.panel.frame.width > 160 && review.panel.frame.height > 25)
    precondition(NSPasteboard.general.changeCount == previousGeneration)
    precondition(NSWorkspace.shared.frontmostApplication?.processIdentifier == previousFront)
    if let path = ProcessInfo.processInfo.environment["SILKSCRIBE_REVIEW_FIXTURE"],
       let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
        view.cacheDisplay(in: view.bounds, to: bitmap)
        let dest = URL(fileURLWithPath: path).appendingPathComponent(name + ".png")
        try! bitmap.representation(using: .png, properties: [:])!.write(to: dest)
    }
}
let fictional = "Please bring the revised garden plan to the meeting on Friday."
showReview(1, fictional, nil, false, nil, 0, reviewAction)
settle()
checkPanel("held", 1)
activeReview!.expand()
settle()
checkPanel("expanded", 1)
showReview(2, "Second take.", nil, true, nil, 0, reviewAction)
reviewResult(1, "Obsolete")
settle()
checkPanel("next", 2)
precondition(activeReview?.text == "Second take." && ended == [1])
reviewResult(2, "")
settle()
precondition(activeReview?.text == "Second take.")
hideReview()
settle()
precondition(activeReview == nil && ended == [1, 2])
print("Passed nonactivating Review, expansion, stale reply, failed retry and dismissal")
