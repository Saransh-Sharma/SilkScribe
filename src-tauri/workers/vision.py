"""Offline SmolVLM worker. Image bytes only cross the private process pipe."""
import base64
import contextlib
import io
import json
import os
from pathlib import Path
import sys

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
                  HF_HUB_DISABLE_TELEMETRY='1', TOKENIZERS_PARALLELISM='false')
PROMPT = 'What kind of graph, diagram or software interface is this?'
# Small captioners often invent axis labels and quantities, even for unlabeled
# charts. Admit only visual categories and broad, unambiguous relationships.
def classify(raw):
    text = raw.lower()
    for label, alternatives in {
        'Bar chart': ('bar chart', 'bar graph'),
        'Line chart': ('line chart', 'line graph'),
        'Pie chart': ('pie chart',),
        'Scatter plot': ('scatter plot',),
        'Flow diagram': ('flowchart', 'flow chart', 'flow diagram'),
        'Network diagram': ('network diagram', 'network graph'),
        'Diagram': ('diagram',),
        'Dashboard': ('dashboard',),
        'Spreadsheet': ('spreadsheet', 'excel sheet'),
        'Code editor': ('code editor', 'source code'),
        'Settings panel': ('settings menu', 'settings panel'),
        'Software interface': ('interface', 'web page', 'website', 'screenshot'),
    }.items():
        if any(term in text for term in alternatives):
            rising = any(term in text for term in ('increasing', 'upward', 'rising'))
            falling = any(term in text for term in ('decreasing', 'downward', 'falling'))
            if label in ('Bar chart','Line chart') and rising != falling:
                return label + (' with an upward trend' if rising else ' with a downward trend')
            if 'diagram' in label.lower() and 'arrow' in text:
                return label + ' with arrows connecting steps'
            return label
    return 'UNKNOWN'


def caption(model, processor, encoded):
    from PIL import Image
    from mlx_vlm import generate
    from mlx_vlm.prompt_utils import apply_chat_template
    with Image.open(io.BytesIO(base64.b64decode(encoded, validate=True)), formats=['JPEG']) as image:
        if max(image.size) > 1280:
            raise ValueError('Oversize image')
        image.thumbnail((512, 512))
        prompt = apply_chat_template(processor, model.config, PROMPT, num_images=1)
        result = generate(model, processor, prompt, image=[image.convert('RGB')],
                          max_tokens=28, temp=0.0, verbose=False)
    return classify(result.text)


def main():
    pair = None
    for line in sys.stdin:
        try:
            request = json.loads(line)
            del line
            with contextlib.redirect_stdout(io.StringIO()):
                from mlx_vlm import load
                if request.get('task') == 'health':
                    result = {'ready': True}
                else:
                    if pair is None:
                        path = Path(sys.argv[1]).resolve(strict=True)
                        if not (path / 'model.safetensors').is_file():
                            raise ValueError('Missing local model')
                        pair = load(str(path), trust_remote_code=False, local_files_only=True)
                    result = {'caption': caption(*pair, request.pop('crop'))}
            print(json.dumps({'protocol': 1, 'result': result}), flush=True)
        except Exception:
            # Never log request bodies, OCR, model output, or decoder exceptions.
            print('{"protocol":1,"error":"Visual interpretation unavailable"}', flush=True)
            return


if __name__ == '__main__':
    from multiprocessing import freeze_support
    freeze_support()
    main()
