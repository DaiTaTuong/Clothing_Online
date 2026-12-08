"""Install verified ONNX preprocessing assets for the optional Windows DWPose backend."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path

from train.prepare_viton_training import download

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / '.runtime/viton-assets'
ASSETS = (
    ('levihsu/OOTDiffusion', 'c79f9dd0585743bea82a39261cc09a24040bc4f9',
     'checkpoints/humanparsing/parsing_lip.onnx', 'lip-parser-original.onnx', 266863411,
     '8436e1dae96e2601c373d1ace29c8f0978b16357d9038c17a8ba756cca376dbc'),
    ('yzd-v/DWPose', '1a7144101628d69ee7a3768d1ee3a094070dc388',
     'yolox_l.onnx', 'yolox_l.onnx', 216746733,
     '7860ae79de6c89a3c1eb72ae9a2756c0ccfbe04b7791bb5880afabd97855a411'),
    ('yzd-v/DWPose', '1a7144101628d69ee7a3768d1ee3a094070dc388',
     'dw-ll_ucoco_384.onnx', 'dwpose.onnx', 134399116,
     '724f4ff2439ed61afb86fb8a1951ec39c6220682803b4a8bd4f598cd913b1843'),
)


def main():
    import onnx
    DESTINATION.mkdir(parents=True, exist_ok=True)
    def fetch(asset):
        repo, revision, name, local, size, digest = asset
        download(f'https://huggingface.co/{repo}/resolve/{revision}/{name}',
                 DESTINATION / local, size, digest)
        return {'repo': repo, 'revision': revision, 'file': name, 'local': local,
                'size': size, 'sha256': digest}
    with ThreadPoolExecutor(max_workers=3) as pool:
        sources = list(pool.map(fetch, ASSETS))
    # Upstream exports auxiliary segmentation and edge heads too. VITON consumes
    # only the final 20-channel LIP logits, the second output in this pinned model.
    model = onnx.load(DESTINATION / 'lip-parser-original.onnx')
    final_output = model.graph.output[1]
    assert final_output.type.tensor_type.shape.dim[1].dim_value == 20
    exported = DESTINATION / 'lip-parser.onnx'
    if not exported.is_file():
        temporary = DESTINATION / 'lip-parser.export.onnx'
        onnx.utils.extract_model(str(DESTINATION / 'lip-parser-original.onnx'), str(temporary),
                                 [model.graph.input[0].name], [final_output.name])
        temporary.replace(exported)
    graph = onnx.load(exported, load_external_data=False).graph
    assert (len(graph.output) == 1 and graph.output[0].name == final_output.name
            and graph.output[0].type.tensor_type.shape.dim[1].dim_value == 20)
    sources.append({'local': exported.name, 'derived_from': 'lip-parser-original.onnx',
                    'output': final_output.name, 'onnx_version': onnx.__version__,
                    'sha256': hashlib.sha256(exported.read_bytes()).hexdigest()})
    (DESTINATION / 'sources.json').write_text(json.dumps(sources, indent=2), encoding='utf-8')
    print('DWPose + final SCHP LIP20 logits are ready. Set VITON_POSE_BACKEND=dwpose.')


if __name__ == '__main__':
    main()
