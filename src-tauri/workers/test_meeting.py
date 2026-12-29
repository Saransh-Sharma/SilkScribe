import unittest
from meeting import decode_bounded


class BoundedSpeechTests(unittest.TestCase):
    def test_retries_preserve_all_samples_in_order(self):
        decoded = []

        def decode(chunk):
            if len(chunk) > 32000:
                return None
            decoded.extend(chunk)
            return str(chunk[0])

        samples = range(96001)
        self.assertEqual(decode_bounded(samples, decode), '0 24000 48000 72000')
        self.assertEqual(decoded, list(samples))

    def test_never_accepts_partial_or_unbounded_decoding(self):
        for size in (31000, 480000):
            attempts = []
            with self.assertRaisesRegex(ValueError, 'Truncated generation'):
                decode_bounded(range(size), lambda chunk: attempts.append(len(chunk)))
            self.assertLessEqual(len(attempts), 3)

    def test_blank_speech_is_final(self):
        self.assertEqual(decode_bounded(range(80000), lambda _: ''), '')
