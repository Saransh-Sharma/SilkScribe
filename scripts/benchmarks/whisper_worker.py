"""Measure the native macOS Whisper child. Emit counts and timings, never text.

Pass a mono 16 kHz float32 little-endian file. Results exclude VAD, routing,
cleanup and insertion. A missing reference means no score, not a silent control.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from replay_score import errors, tokens


def exact(pipe, n):
    result = bytearray()
    while len(result) < n:
        chunk = pipe.recv(n - len(result))
        if not chunk:
            raise EOFError("Worker exited before replying")
        result.extend(chunk)
    return result


def rpc(pipe, obj, pcm=b""):
    data = json.dumps(obj).encode()
    pipe.sendall(struct.pack("<I", len(data)) + data)
    if pcm:
        pipe.sendall(pcm)
    size, = struct.unpack("<I", exact(pipe, 4))
    if not 0 < size <= 16 * 1024 * 1024:
        raise ValueError("Unexpected worker reply size")
    return json.loads(exact(pipe, size))


def milliseconds(start):
    return round(1000 * (time.monotonic() - start))


def run(args, pcm, ref):
    parent, child = socket.socketpair()
    parent.settimeout(args.timeout)
    with parent, child:
        start = time.monotonic()
        process = subprocess.Popen(
            [str(args.binary.resolve()), "--silkscribe-whisper-worker"],
            stdin=child, stdout=child, stderr=subprocess.DEVNULL,
        )
        child.close()
        try:
            if rpc(parent, dict(path=str(args.model.resolve()), gpu=True, device=-1)) != "Ready":
                raise RuntimeError("Model did not load")
            load_ms = milliseconds(start)
            start = time.monotonic()
            req = dict(count=len(pcm) // 4, language=args.language, translate=args.translate, prompt=None)
            response = rpc(parent, {"Decode": req}, pcm)
            decode_ms = milliseconds(start)
            words = tokens(response["Transcript"]["text"])
            start = time.monotonic()
            if rpc(parent, "Shutdown") != "Closed":
                raise RuntimeError("Worker did not acknowledge shutdown")
            deadline = time.monotonic() + args.timeout
            while True:
                pid, status, usage = os.wait4(process.pid, os.WNOHANG)
                if pid:
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError("Worker did not exit after shutdown")
                time.sleep(0.005)
            process.returncode = os.waitstatus_to_exitcode(status)
            if process.returncode:
                raise RuntimeError(f"Worker failed on exit ({process.returncode})")
            return dict(load_ms=load_ms, decode_ms=decode_ms, shutdown_ms=milliseconds(start),
                        max_rss_bytes=usage.ru_maxrss, seconds=len(pcm)/64000,
                        words=len(words), reference_words=len(ref) if ref is not None else None,
                        edits=errors(ref, words) if ref is not None else None)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--reference", type=Path)
    parser.add_argument("--language", default="en")
    parser.add_argument("--translate", action="store_true")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--timeout", type=int, default=180)
    args = parser.parse_args()
    if sys.platform != "darwin" or not 0 < args.audio.stat().st_size <= 64000 * 3600 or args.audio.stat().st_size % 4:
        parser.error("Requires macOS and whole float32 samples up to one hour")
    pcm = args.audio.read_bytes()
    ref = tokens(args.reference.read_text()) if args.reference else None
    for _ in range(args.repeat):
        print(json.dumps(run(args, pcm, ref)), flush=True)
