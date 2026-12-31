import unittest
from unittest.mock import patch
import meeting
from meeting import REVIEW, checked_sentence, decode_bounded, english_clause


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


class EnglishSafetyTests(unittest.TestCase):
    def test_no_session_for_clear_english_and_bounded_per_meeting_reuse(self):
        with patch.object(meeting, 'load_translation') as load:
            translate = meeting.translate_engine('offline')
            for line in ("Budget review is on Friday.", "No.", "Mira will send ₹300."):
                self.assertEqual(translate(line), line)
            load.assert_not_called()
            load.return_value.return_value = 'Plan'
            for _ in range(3):
                self.assertEqual(translate('योजना'), 'Plan')
            self.assertEqual(load.return_value.call_count, 1)
            meeting.translate_engine('offline')('योजना')
            self.assertEqual(load.return_value.call_count, 2)

    def test_swapped_amounts_names_late_negation_and_condition(self):
        source = 'Mira को ₹300 और Dev को ₹100'
        self.assertEqual(checked_sentence(source, 'Mira gets ₹300 and Dev gets ₹100'),
                         'Mira gets ₹300 and Dev gets ₹100')
        for original, candidate in [
            (source, 'Mira gets ₹100 and Dev gets ₹300'),
            (source, 'Dev gets ₹300 and Mira gets ₹100'),
            ('Approval मिला', 'Approval was not received'),
            ('Approved hai', 'Approved nahi hua'),
            ('Agar approved, bhejunga', 'I will send it.'),
            ('Launch सोमवार को नहीं', 'Launch on Monday'),
            ('कल भेजेंगे', ''),
        ]:
            self.assertEqual(checked_sentence(original, candidate), REVIEW)

    def test_modal_scope_survives_english_speech_and_phonetic_subjects(self):
        self.assertEqual(english_clause('वी cannot launch without security approval'),
                         'We cannot launch without security approval')
        self.assertEqual(english_clause('आई विल send them an estimate.'), 'I will send them an estimate.')
        self.assertEqual(english_clause('We cannot launch.'), 'We cannot launch.')
        self.assertIsNone(english_clause('We cannot launch कल'))
        self.assertIsNone(english_clause('We will launch kal'))
        self.assertIsNone(english_clause('Budget approve nahi hua'))

    def test_defer_loading_and_keep_one_session_for_mixed_sentences(self):
        with patch.object(meeting, 'load_translation', return_value=lambda _: 'The plan') as load:
            translate = meeting.translate_engine('offline')
            self.assertEqual(translate('We cannot start.'), 'We cannot start.')
            load.assert_not_called()
            self.assertEqual(translate('We will wait. योजना'), 'We will wait. The plan')
            self.assertEqual(translate('योजना'), 'The plan')
            load.assert_called_once_with('offline')

    def test_only_the_suspect_sentence_requires_audio_review(self):
        for source, target in [
            ('वी cannot launch without security approval', 'V can launch without security approval'),
            ('We can’t sign', 'We can sign'),
            ('budget final नहीं है', "The budget hasn't been unfinished."),
            ('budget final nahi hai', 'The budget is final'),
            ('नॉट approved', 'Approved'),
        ]:
            self.assertEqual(checked_sentence(source, target), REVIEW)
        for source, target in [
            ('budget approve नहीं हुआ', "The budget hasn’t been approved"),
            ('budget approve नहीं हुआ', 'The budget is pending'),
            ('Naina said not only this', 'Naina also said this'),
        ]:
            self.assertEqual(checked_sentence(source, target), target)

    def test_protect_numbers_modality_and_qualifiers(self):
        for source, target in [
            ('The delta is -300.', 'The delta is 300.'),
            ('Meet on 5/12', 'Meet at 5:12'),
            ('Total 3 lakh', 'Total 3 crore'),
            ('I will email them', 'I emailed them'),
            ('अगर approved, launch Monday', 'Launch Monday'),
        ]:
            self.assertEqual(checked_sentence(source, target), REVIEW)
        self.assertEqual(checked_sentence('कुल १२', 'Total 12'), 'Total 12')
        self.assertEqual(checked_sentence('I will send', 'I am going to send'), 'I am going to send')

    def test_requirement_is_not_an_assignment_and_good_clauses_survive(self):
        source = "Finance team को cost estimate चाहिए"
        wrong = "The finance team should estimate the costs."
        right = "The finance team needs a cost estimate."
        self.assertEqual(checked_sentence(source, wrong), REVIEW)
        self.assertEqual(checked_sentence(source, right), right)
        self.assertEqual(checked_sentence("मैं भेजूँगी", "I sent it."), REVIEW)
        with patch.object(meeting, 'load_translation', return_value=lambda s: {
            "budget approve नहीं हुआ है": "The budget has not been approved",
            source: checked_sentence(source, wrong),
            "मैं भेजूँगी": "I will send it.",
        }[s]):
            translate = meeting.translate_engine('offline')
            self.assertEqual(translate("budget approve नहीं हुआ है  " + source + "  मैं भेजूँगी"),
                             "The budget has not been approved. " + REVIEW + " I will send it.")
        self.assertEqual(meeting.BOUNDARY.split("Total  10  lakh"), ["Total  10  lakh"])

    def test_failed_turn_never_loses_other_english_lines(self):
        with patch.object(meeting, 'translate_engine', return_value=lambda s:s):
            result = meeting.run({'task':'translate','model_path':'.','lines':['hello','छोड़ें','goodbye']})
        self.assertEqual(result,{'lines':['hello', REVIEW,'goodbye'],'unclear_indices':[1]})
