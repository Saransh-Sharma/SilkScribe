"""One process per inference stage, one model load for all turns, no network."""
import json
import os
from pathlib import Path
import re
import sys

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')


REVIEW = '[Translation unclear. Check audio.]'
# "Without" can occur on either side of a reversal, e.g. "cannot launch
# without approval" vs "can launch without approval". Never count it here.
NEGATIVE = re.compile(
    r"\b(?:cannot|never|no|not(?! only)|[a-z]+n't|nahi|nahin)\b"
    r"|(?<!\S)(?:नहीं|नही|मत|नॉट)(?=[^\w\u0900-\u0963]|$)", re.I)
NEGATIVE_STATE = re.compile(r"\b(?:pending|unable|unapproved|unconfirmed|unavailable|denied|rejected|prohibited|forbidden)\b", re.I)
NEGATED_STATE = re.compile(r"\b(?:not|\w+n't)(?: been| yet| been yet)? (?:unfinished|unapproved|unconfirmed|unavailable|impossible)\b", re.I)


def checked_sentence(source, translated):
    source = source.replace('’', "'")
    target = translated.replace('’', "'")
    if NEGATIVE.search(source):
        if NEGATED_STATE.search(target) or not (NEGATIVE.search(target) or NEGATIVE_STATE.search(target)):
            return REVIEW
    return translated


def english_clause(line):
    # Flex can spell the subject or auxiliary phonetically in Hindi even
    # when the rest is English. Keep the actual modal and its scope intact.
    text = re.sub(r"^वी +(?=can(?:not|'t)? |will |won't |must |should |have |are )", "We ", line)
    text = re.sub(r"^आई विल +", "I will ", text)
    if (not re.fullmatch(r"[A-Za-z0-9'’,.?!:()$% -]+", text)
            or re.search(r"\b(?:hai|hain|nahi|nahin|kya|aur|lekin|kar|karo|kal|karenge|hum|woh|ko|ka|ke|ki|se|par|bina|karna|hoga|tha|thi|mat|abhi|tak|bhi)\b", text, re.I)):
        return None
    if re.match(r"^(?:I|we|they|he|she|it|you) (?:can(?:not|['’]t)?|will|won['’]t|must|should|have|are|do|did|don['’]t|would|need) [a-z]", text, re.I):
        return text
    return None


def translate_engine(root):
    # Pay for the ONNX sessions only on the first clause that needs them.
    engine = None

    def process(line):
        nonlocal engine
        parts = []
        for sentence in re.split(r'(?<=[.!?।])\s+', line.strip()):
            if not sentence:
                continue
            english = english_clause(sentence)
            if english:
                parts.append(english)
                continue
            if engine is None:
                engine = load_translation(root)
            parts.append(engine(sentence))
        return ' '.join(parts)
    return process


def load_translation(root):
    import numpy as np
    import onnxruntime as ort
    import sentencepiece as sp
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False

    def load(name):
        return ort.InferenceSession(str(root/'onnx'/f'{name}_quantized.onnx'),
                                    sess_options=options, providers=['CPUExecutionProvider'])

    encoder, decoder = load('encoder_model'), load('decoder_model_merged')
    vocab = json.loads((root/'vocab.json').read_text())
    languages = json.loads((root/'added_tokens.json').read_text())
    pieces = {v: k for k, v in vocab.items()}
    tokenizer = sp.SentencePieceProcessor(model_file=str(root/'sentencepiece.bpe.model'))
    outputs = [item.name for item in decoder.get_outputs()]
    cache_keys = [item.name for item in decoder.get_inputs() if item.name.startswith('past_key_values.')]

    def translate(line):
        if not line.strip():
            return ''
        tokens = tokenizer.encode(line, out_type=str)
        if len(tokens) > 192:
            # Split only within one speaker turn.
            words = line.split()
            middle = len(words)//2
            if not middle:
                raise ValueError('Oversized input')
            return translate(' '.join(words[:middle])) + ' ' + translate(' '.join(words[middle:]))
        ids = np.array([[languages['__hi__'], *[vocab.get(t, 3) for t in tokens], 2]], dtype=np.int64)
        mask = np.ones_like(ids)
        context, = encoder.run(None, {'input_ids': ids, 'attention_mask': mask})
        feed = {'encoder_attention_mask': mask, 'encoder_hidden_states': context,
                'input_ids': np.array([[2, languages['__en__']]], dtype=np.int64)}
        feed.update({name: np.zeros((1,16,0,64), dtype=np.float32) for name in cache_keys})
        answer = []
        for step in range(256):
            feed['use_cache_branch'] = np.array([step != 0])
            values = dict(zip(outputs, decoder.run(None, feed)))
            token = int(values['logits'][0,-1].argmax())
            if token == 2:
                candidate = ''.join(answer).replace('▁', ' ').strip()
                return checked_sentence(line, candidate)
            if token in pieces and token > 3:
                answer.append(pieces[token])
            feed['input_ids'] = np.array([[token]], dtype=np.int64)
            for key in cache_keys:
                if not step or '.decoder.' in key:
                    feed[key] = values[key.replace('past_key_values.', 'present.')]
        raise ValueError('Incomplete translation')
    return translate


def decode_bounded(samples, decode, retries=2):
    """An exhausted token limit needs a smaller input, never a partial answer."""
    line = decode(samples)
    if line is not None:
        return line
    if not retries or len(samples) < 32000:
        raise ValueError('Truncated generation')
    split = len(samples) // 2
    return ' '.join(part for part in (
        decode_bounded(samples[:split], decode, retries - 1),
        decode_bounded(samples[split:], decode, retries - 1),
    ) if part)


def speech_engine(root, task, audio_path):
    import soundfile as sf
    import torch
    from transformers import AutoProcessor, AutoModelForMultimodalLM, AutoModelForSpeechSeq2Seq
    processor = AutoProcessor.from_pretrained(root, local_files_only=True, trust_remote_code=False)
    cls = AutoModelForMultimodalLM if task == 'maya' else AutoModelForSpeechSeq2Seq
    model = cls.from_pretrained(root, local_files_only=True, trust_remote_code=False,
                                dtype=torch.float16 if torch.backends.mps.is_available() else torch.float32)
    if torch.backends.mps.is_available():
        model.to('mps')
    model.eval()

    @torch.inference_mode()
    def transcribe(clip):
        samples, rate = sf.read(audio_path, start=round(clip['start']*16000),
                                stop=round(clip['end']*16000), dtype='float32')
        if rate != 16000 or samples.ndim != 1 or not 0 < len(samples) <= 480000:
            raise ValueError('Invalid audio clip')
        return decode_bounded(samples, decode)

    def decode(samples):
        if task == 'maya':
            inputs = processor.apply_transcription_request(audio=samples, prompt='style: mixed',
                                                            language='Hindi').to(model.device,model.dtype)
            result = model.generate(**inputs, max_new_tokens=512, do_sample=False)
            generated = result[:,inputs['input_ids'].shape[1]:]
            if generated.shape[1] >= 512:
                return None
            return processor.decode(generated, return_format='transcription_only')[0]
        tok = processor.tokenizer
        prefix = tok('<|startoftranscript|><|hi|><|mixedcode|><|transcribe|><|notimestamps|>',
                     add_special_tokens=False).input_ids
        features = processor(samples, sampling_rate=16000, return_tensors='pt').input_features
        result = model.generate(input_features=features.to(model.device, model.dtype),
                                decoder_input_ids=torch.tensor([prefix],device=model.device),
                                max_new_tokens=400,do_sample=False)
        if result.shape[1] >= len(prefix) + 400:
            return None
        return processor.batch_decode(result,skip_special_tokens=True)[0].strip()
    return transcribe


def run(request):
    if request.get('task') == 'health':
        if request['kind'] == 'translation':
            import onnxruntime, sentencepiece, numpy
        else:
            import torch, soundfile
            from transformers import AutoProcessor, AutoModelForMultimodalLM, AutoModelForSpeechSeq2Seq
        return {'ready': True}
    root = Path(request['model_path'])
    task = request['task']
    if task == 'translate':
        items = request['lines']
        process = translate_engine(root)
    elif task in ('maya','trelis'):
        items = request['clips']
        process = speech_engine(root, task, request['audio_path'])
    else:
        raise ValueError('Unknown task')
    lines = []
    for index,item in enumerate(items):
        value = process(item)
        if task == 'translate' and (re.search(r'[\u0900-\u097f]', value) or (item.strip() and not value)):
            raise ValueError('Translation needs review')
        lines.append(value)
        print('PROGRESS', index+1, len(items), file=sys.stderr, flush=True)
    return {'lines': lines}


if __name__ == '__main__':
    import multiprocessing
    multiprocessing.freeze_support()
    try:
        print(json.dumps({'protocol':1, 'result':run(json.load(sys.stdin))}, ensure_ascii=False))
    except Exception:
        print(json.dumps({'protocol':1, 'error':'Meeting inference failed. Verify the selected model and runtime, then retry.'}))
        sys.exit(1)
