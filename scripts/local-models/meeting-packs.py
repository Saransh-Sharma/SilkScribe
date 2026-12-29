"""Generate reviewed, revision-pinned packs. No model repository code is executed."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

SOURCES = [
    ("indic-flex", "Indic-Transcribe Flex · Hinglish", "asr", "simple-voice/indic-transcribe-flex-coreml", "9fd3d003b999fad572aeb1d54c5f954118d9c63d", "Indic Open Model License v1", 8),
    ("indic-flex-kv", "Indic-Transcribe Flex · Optional cached decoder", "decoder", "simple-voice/indic-transcribe-flex-coreml", "9fd3d003b999fad572aeb1d54c5f954118d9c63d", "Indic Open Model License v1", 8),
    ("nemotron-3-offline", "Nemotron 3 · Offline benchmark", "benchmark", "FluidInference/nemotron-3-diarization-coreml", "25a90f97f254428d4b30374b76af9c74fdee8327", "OpenMDW-1.1", 8),
    ("nemotron-3", "Nemotron 3 · Speaker separation", "speakers", "FluidInference/nemotron-3-diarization-coreml", "25a90f97f254428d4b30374b76af9c74fdee8327", "OpenMDW-1.1", 8),
    ("indic-mt", "Indic Chat Translator · English", "translation", "altslate/indic-chat-mt-small", "958254078041", "MIT", 8),
    ("maya", "Maya Transcribe · Hinglish", "asr", "maya-research/maya-transcribe", "a7acd1a9e0a2", "Apache-2.0", 8),
    ("trelis", "Trelis Whisper Hinglish", "asr", "Trelis/whisper-hinglish-preview", "eab1188fd2d0", "Apache-2.0", 16),
    ("smolvlm", "SmolVLM · Shared screens", "vision", "mlx-community/SmolVLM-256M-Instruct-4bit", "69cb5195f414", "Apache-2.0", 8),
    ("qwen3.5-2b", "Qwen3.5 · 2B (4-bit)", "notes", "mlx-community/Qwen3.5-2B-4bit", "674aaa7240b91e8012fcad5d791b7dfe5ba90207", "Apache-2.0", 8),
]


def selected(key, name):
    if name in {'.gitattributes','README.md','SHA256SUMS','VALIDATION.md','requirements.txt'} or name.endswith('.py'):
        return False
    if key == 'qwen3.5-2b':
        # Text-only MLX inference. Keep the exact reviewed file set, with no
        # remote code, pickled weights or vision processor configuration.
        return name in {
            'chat_template.jinja', 'config.json', 'model.safetensors',
            'model.safetensors.index.json', 'tokenizer.json',
            'tokenizer_config.json', 'vocab.json',
        }
    if key == 'indic-flex-kv':
        return name.startswith('DecoderKV.mlmodelc/') or name in {'Indic_Open_Model_License.md', 'NOTICE.md'}
    if key == 'nemotron-3-offline':
        return name.startswith('monolithic/v2/Nemotron3Diarizer_offline.mlmodelc/') or name == 'learnable_sil_emb.bin'
    if key == 'indic-flex':
        return not name.startswith('DecoderKV')
    if key == 'nemotron-3':
        return name.startswith('monolithic/v2/Nemotron3Diarizer_fast128.mlmodelc/') or name=='learnable_sil_emb.bin'
    if key == 'indic-mt':
        return name != 'model.safetensors' and (not name.startswith('onnx/') or name.endswith('_quantized.onnx'))
    return True


def pack(source):
    key, name, purpose, repo, revision, license_name, memory = source
    endpoint = f'https://huggingface.co/api/models/{repo}'
    if len(revision) == 40:
        endpoint += f'/revision/{revision}'
    info = json.load(urlopen(f'{endpoint}?blobs=true', timeout=30))
    if not info['sha'].startswith(revision) or info['gated']:
        raise RuntimeError(f'Review changed revision or access for {repo}')
    def artifact(item):
        path = item['rfilename']
        url = f"https://huggingface.co/{repo}/resolve/{info['sha']}/{quote(path)}"
        digest = item.get('lfs', {}).get('sha256')
        if not digest:
            data = urlopen(url,timeout=60).read()
            assert len(data) == item['size']
            digest = sha256(data).hexdigest()
        return dict(path=path.removeprefix('monolithic/v2/'),url=url,sha256=digest,bytes=item['size'])
    with ThreadPoolExecutor(6) as pool:
        files = list(pool.map(artifact, [a for a in info['siblings'] if selected(key,a['rfilename'])]))
    if not files or (key == 'indic-flex-kv' and not any(a['path'].startswith('DecoderKV.mlmodelc/') for a in files)) or (
        key == 'nemotron-3-offline' and not any(a['path'].startswith('Nemotron3Diarizer_offline.mlmodelc/') for a in files)
    ):
        raise ValueError(f'Missing model bundle for {key}')
    print(name, len(files), sum(f['bytes'] for f in files),flush=True)
    return dict(id=key,name=name,purpose=purpose,revision=info['sha'],license=license_name,
                languages=['hi','en'] if purpose in ('asr','translation') else [],artifacts=files,minimum_memory_gb=memory)


if __name__ == '__main__':
    target = Path('src-tauri/resources/local-models.json')
    original = [m for m in json.loads(target.read_text()) if m['id'] not in {s[0] for s in SOURCES}]
    target.write_text(json.dumps(original + [pack(s) for s in SOURCES],ensure_ascii=False,indent=2)+'\n')
