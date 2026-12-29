"""Integer sample windows for the ten-minute paired worker benchmark."""

import struct
import wave
from contextlib import nullcontext

from evaluate import finite, validate_intervals

RATE = 16000
SLOT = 15
SAMPLES = RATE * SLOT
DURATION = 600


def samples(value):
    # Rust f64.round for nonnegative times.
    return int(finite(value) * RATE + 0.5)


def select_turns(items, diagnostic):
    """Cut the audio before inference, never assign a straddling transcript by midpoint."""
    slots = (6, 18, 26, 38)
    windows = (
        [(slot * SAMPLES, (slot + 1) * SAMPLES) for slot in slots]
        if diagnostic
        else [(0, 300 * RATE), (300 * RATE, DURATION * RATE)]
    )
    selected = []
    for item in items:
        start, end = samples(item["start"]), samples(item["end"])
        for left, right in windows:
            lo, hi = max(start, left), min(end, right)
            if lo < hi:
                if "text" in item and (start, end) != (lo, hi):
                    raise ValueError("Reference straddles a scoring boundary")
                selected.append(dict(item, start=lo / RATE, end=hi / RATE))
    return selected


def quiet(wav, start, end, silence_db):
    wav.setpos(start)
    power = 32768**2 * 10 ** (silence_db / 10)
    for pos in range(start, end, 320):
        length = min(320, end - pos)
        audio = wav.readframes(length)
        if len(audio) != 2 * length:
            raise ValueError("Truncated gap audio")
        if sum(x * x for (x,) in struct.iter_unpack("<h", audio)) > length * power:
            return False
    return True


def clips_for(turns, audio=None, gap_ms=450, silence_db=-45):
    """Deterministic fixed-window baseline. A production export may replace it."""
    validate_intervals(turns, DURATION, speaker=True)
    if type(gap_ms) is not int or not 0 <= gap_ms <= 1500 or not -100 <= finite(silence_db) <= -20:
        raise ValueError("Invalid silence parameters")
    changes = []
    for turn in turns:
        first, last = samples(turn["start"]), samples(turn["end"])
        if last > first:
            changes.extend([(first, 1, turn["speaker"]), (last, -1, turn["speaker"])])
    active, spans, cursor = set(), [], 0
    for at, change, who in sorted(changes):
        if active and cursor < at:
            spans.append((cursor, at, next(iter(active)) if len(active) == 1 else ""))
        cursor = at
        if change > 0:
            active.add(who)
        else:
            active.remove(who)
    if not spans:
        raise ValueError("No speech detected")
    merged = []
    with wave.open(str(audio), "rb") if audio is not None else nullcontext() as wav:
        for start, end, who in spans:
            if who and merged and merged[-1][2] == who:
                left, right, _ = merged[-1]
                if right == start or (
                    end - left <= SAMPLES
                    and start - right <= gap_ms * RATE // 1000
                    and wav
                    and quiet(wav, right, start, silence_db)
                ):
                    merged[-1] = (left, end, who)
                    continue
            merged.append((start, end, who))
    return [
        {"start": cursor / RATE, "end": min(cursor + SAMPLES, end) / RATE, "speaker": who}
        for start, end, who in merged
        for cursor in range(start, end, SAMPLES)
    ]


def validate_export(plan, audio_hash, turns_hash):
    if plan.get("audio_sha256") != audio_hash or plan.get("turns_sha256") != turns_hash:
        raise ValueError("Export does not match the audio and Nemotron response")
    clips = plan["clips"]
    validate_intervals(clips, DURATION)
    if not clips:
        raise ValueError("Empty production plan")
    previous = 0
    for clip in clips:
        start, end = samples(clip["start"]), samples(clip["end"])
        if (
            start < previous
            or not 0 < end - start <= SAMPLES
            or not isinstance(clip.get("speaker"), str)
            or clip["start"] != start / RATE
            or clip["end"] != end / RATE
        ):
            raise ValueError("Invalid production clip")
        previous = end
    return clips
