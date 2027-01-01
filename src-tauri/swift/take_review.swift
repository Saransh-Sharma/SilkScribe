import AppKit
import AVFoundation

// This panel neither activates the notebook nor becomes the key window.
// In particular there is no synthesized Paste, Return, or command dispatch.
private final class ReviewPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}
private final class TakeReview: NSObject {
    let panel = ReviewPanel(contentRect: .zero, styleMask: [.nonactivatingPanel, .borderless],
        backing: .buffered, defer: false)
    let generation: UInt64
    let target: Target?
    let action: @convention(c) (UInt64, Bool) -> Void
    var text: String
    var player: AVAudioPlayer?
    var message = ""
    var waiting = false
    let top: Bool
    let screen: NSScreen

    init(_ generation: UInt64, _ text: String, _ target: Target?, _ top: Bool,
         _ audio: Data?, _ screen: NSScreen, _ action: @escaping @convention(c) (UInt64, Bool) -> Void) {
        self.generation=generation
        self.text=text
        self.target=target
        self.top=top
        self.screen=screen
        self.action=action
        if let data=audio { player=try? AVAudioPlayer(data:data) }
        super.init()
        panel.hidesOnDeactivate=false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary,.transient]
        panel.isOpaque=false
        panel.backgroundColor = .clear
        panel.isReleasedWhenClosed=false
        panel.sharingType = .none
    }
    private func button(_ label:String, _ selector:Selector) -> NSButton {
        let button = NSButton(title:label,target:self,action:selector)
        button.bezelStyle = .rounded
        button.refusesFirstResponder = true
        return button
    }
    func show(expanded:Bool) {
        let stack=NSStackView()
        stack.orientation = .vertical
        stack.spacing=8
        stack.edgeInsets=NSEdgeInsets(top:10,left:12,bottom:10,right:12)
        if expanded {
            let title=NSTextField(labelWithString:message.isEmpty ? "Possible background voice" : message)
            title.font = .preferredFont(forTextStyle:.headline)
            stack.addArrangedSubview(title)
            let scroll=NSScrollView()
            scroll.hasVerticalScroller=true
            scroll.drawsBackground=false
            scroll.widthAnchor.constraint(equalToConstant:392).isActive=true
            scroll.heightAnchor.constraint(equalToConstant:112).isActive=true
            let view=NSTextView(frame:NSRect(x:0,y:0,width:370,height:112))
            view.string=text
            view.font = .systemFont(ofSize:15)
            view.isEditable=false
            view.isSelectable=false
            view.drawsBackground=false
            view.isVerticallyResizable=true
            view.textContainer?.widthTracksTextView=true
            view.autoresizingMask = [.width]
            scroll.documentView=view
            stack.addArrangedSubview(scroll)
            var controls=[button("Discard",#selector(discard))]
            if player != nil { controls.append(button("Listen",#selector(listen))) }
            if !waiting {
                if player != nil {controls.append(button("Retry",#selector(retry)))}
                controls.append(button("Copy",#selector(copyText)))
                if target?.canInsertReview() == true { controls.append(button("Insert",#selector(insert))) }
            }
            stack.addArrangedSubview(NSStackView(views:controls))
        } else {
            stack.addArrangedSubview(NSStackView(views:[
                NSTextField(labelWithString:"Possible background voice"),button("Review",#selector(expand)),
                button("Discard",#selector(discard))]))
        }
        let size=stack.fittingSize
        let frame=screen.visibleFrame
        let origin=NSPoint(x:frame.midX-size.width/2,y:top ? frame.maxY-size.height-12 : frame.minY+12)
        panel.setFrame(NSRect(origin:origin,size:size), display:false)
        let base=NSView(frame:NSRect(origin:.zero,size:size))
        base.wantsLayer=true
        base.layer?.backgroundColor=NSColor.windowBackgroundColor.cgColor
        base.layer?.cornerRadius=14
        stack.frame=base.bounds
        base.addSubview(stack)
        panel.contentView=base
        panel.orderFrontRegardless()
    }
    @objc func expand() { show(expanded:true) }
    @objc func listen() {
        guard let player else {return}
        if player.isPlaying { player.stop() } else {player.currentTime=0;player.play()}
    }
    @objc func retry() {
        player?.stop()
        waiting=true
        message="Checking again on this Mac…"
        show(expanded:true)
        action(generation,true)
    }
    @objc func copyText() {
        guard activeReview === self else {return}
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(text,forType:.string) {discard()}
    }
    @objc func insert() {
        guard activeReview === self else {return}
        if target?.insertReview(text) == true {discard()}
        else {message="The destination changed. Copy instead.";show(expanded:true)}
    }
    @objc func discard() {
        guard activeReview === self else {return}
        player?.stop()
        panel.orderOut(nil)
        activeReview=nil
        action(generation,false)
    }
}
// Main-queue owned. Old timeouts and late decodes cannot update another take.
private var activeReview: TakeReview?
@_cdecl("ss_review_hide") public func hideReview() {
    DispatchQueue.main.async {activeReview?.discard()}
}
@_cdecl("ss_review_result") public func reviewResult(_ generation:UInt64, _ value:UnsafePointer<CChar>?) {
    let result=value.map{String(cString:$0)}
    DispatchQueue.main.async {
        guard let review=activeReview,review.generation==generation else {return}
        if let result,!result.isEmpty {review.text=result;review.message="Check the new transcript"}
        else {review.message="Retry failed. The original is still here."}
        review.waiting=false
        review.show(expanded:true)
    }
}
@_cdecl("ss_review_show") public func showReview(_ generation:UInt64,_ value:UnsafePointer<CChar>,
    _ field:UnsafeMutableRawPointer?,_ top:Bool,_ wav:UnsafePointer<UInt8>?,_ count:Int,
    _ action:@escaping @convention(c) (UInt64,Bool)->Void) {
    let text=String(cString:value)
    let data=wav.flatMap{count>0 ? Data(bytes:$0,count:count) : nil}
    let target=field.map {Unmanaged<Target>.fromOpaque($0).takeUnretainedValue()}
    DispatchQueue.main.async {
        activeReview?.discard()
        guard let screen=NSScreen.screens.first(where:{$0.frame.contains(NSEvent.mouseLocation)}) ?? NSScreen.main
            else {action(generation,false);return}
        let review=TakeReview(generation,text,target,top,data,screen,action)
        activeReview=review
        review.show(expanded:false)
        DispatchQueue.main.asyncAfter(deadline:.now()+120) { [weak review] in review?.discard() }
    }
}
