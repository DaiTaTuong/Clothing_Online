"""FORME virtual try-on inference service. No training or automatic model downloads.

Model lifecycle: CatVTON (gen 3, current, default) -> HR-VITON (gen 2, legacy) -> VITON-HD (gen 1, deprecated).
The older engines stay selectable with VTON_ENGINE for rollback under the same API contract.
"""
from concurrent.futures import ThreadPoolExecutor
import hmac
import logging
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import uuid

env_file = Path(__file__).resolve().parents[1] / '.env'
if env_file.exists():
    for raw in env_file.read_text(encoding='utf-8-sig').splitlines():
        key, separator, value = raw.strip().partition('=')
        if separator and key and not key.startswith('#'):
            os.environ.setdefault(key.strip(), value.strip().strip('\"').strip("'"))

# A plain `python app.py` may use the system Python rather than the GPU environment
# installed for this project. Select it before importing dependencies: AI_PYTHON names
# another interpreter (for example an AMD ROCm venv), otherwise the project's .venv.
if __name__ == '__main__':
    project_root = Path(__file__).resolve().parents[1]
    chosen = os.environ.get('AI_PYTHON', '').strip()
    project_python = Path(chosen) if chosen else project_root / ('.venv/Scripts/python.exe' if os.name == 'nt' else '.venv/bin/python')
    if chosen and not project_python.is_file():
        raise SystemExit(f'AI_PYTHON không trỏ tới trình Python: {chosen}')
    if project_python.is_file() and Path(sys.executable).resolve() != project_python.resolve():
        print(f'Using {"AI_PYTHON" if chosen else "project Python (.venv)"}: {project_python}', flush=True)
        raise SystemExit(subprocess.call([str(project_python), '-X', 'utf8', '-u', str(Path(__file__).resolve()),
                                         *sys.argv[1:]], cwd=project_root))

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from catvton.config import CatVtonSettings
from catvton.runtime import CatVtonRuntime
from hrviton.config import HrVitonSettings
from hrviton.runtime import HrVitonRuntime
from viton.config import Settings
from viton.images import decode_image, encode_image
from viton.runtime import VitonRuntime
from viton.schemas import PrepareRequest, TryOnRequest
from viton.errors import InputError, ModelUnavailable

logger = logging.getLogger(__name__)
ACTIVE_ENGINE = os.environ.get('VTON_ENGINE', 'catvton').strip().lower()
if ACTIVE_ENGINE == 'hr-viton':
    runtime = HrVitonRuntime(HrVitonSettings.from_env())
elif ACTIVE_ENGINE == 'viton-hd':
    runtime = VitonRuntime(Settings.from_env())
else:
    runtime = CatVtonRuntime(CatVtonSettings.from_env())
app = FastAPI(title='FORME Virtual Try-On AI', version='3.3.0', description='Local CatVTON / VITON-HD / HR-VITON inference service.')

# Short-request jobs: the caller submits work, then polls GET /api/ai/jobs/{id}. Through a tunnel
# a request that waits for the GPU would be cut (Cloudflare: about 100 s). The runtime lock already
# runs one render at a time; one worker per step keeps renders in order and lets a photo
# check go next instead of waiting behind every queued render.
WORKERS = {name: ThreadPoolExecutor(max_workers=1, thread_name_prefix=name) for name in ('prepare', 'render')}
JOBS = {}
JOBS_LOCK = threading.Lock()
JOB_TTL_SECONDS = 30 * 60


def service_token():
    return os.environ.get('AI_SERVICE_TOKEN', '').strip()


@app.middleware('http')
async def require_token(request: Request, call_next):
    """With AI_SERVICE_TOKEN set (always, once the service is exposed through a tunnel),
    every request must carry it in X-AI-Token."""
    token = service_token()
    if token and not hmac.compare_digest(request.headers.get('x-ai-token', '').encode(), token.encode()):
        return JSONResponse({'detail': 'Thiếu hoặc sai X-AI-Token.'}, status_code=401)
    return await call_next(request)


def engine_label():
    return getattr(runtime, 'label', 'CatVTON')


@app.get('/health')
@app.get('/api/health')
def health():
    return {**runtime.status(), 'asyncJobs': True}


@app.post('/api/ai/validate-and-matting')
def prepare(req: PrepareRequest):
    try:
        prepared = runtime.prepare(decode_image(req.image), keep_background=req.keep_background)
        is_catvton = getattr(runtime, 'engine_name', 'viton-hd') == 'catvton'
        prep_engine = (
            'segformer-b2-clothes'
            if is_catvton
            else ('dwpose-body25+lip20' if runtime.settings.pose_backend == 'dwpose' else 'openpose-body25+lip20')
        )
        return {
            'success': True, 'image': encode_image(prepared.person), 'validationVerified': True,
            'framing': prepared.framing,
            'framingLabel': 'Toàn thân' if prepared.framing == 'full_body' else 'Thân trên và hông',
            'supportedSlots': ['top', 'outer', 'bottom', 'dress'] if is_catvton else ['top'],
            'maxGarments': 3 if is_catvton else 1, 'keepBackground': req.keep_background,
            'engine': prep_engine,
            'preprocessingVersion': runtime.settings.preprocessing_version,
            'warnings': [], 'message': 'Ảnh đã được chuẩn bị để thử đồ.' if is_catvton else 'Ảnh đã được chuẩn bị để thử một áo thân trên.',
        }
    except InputError as exc:
        raise HTTPException(422, str(exc)) from exc
    except ModelUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        logger.exception('%s preprocessing failed', engine_label())
        is_catvton = getattr(runtime, 'engine_name', 'viton-hd') == 'catvton'
        detail = (
            'Không chuẩn bị được ảnh. Kiểm tra bộ phân vùng SegFormer của CatVTON.'
            if is_catvton
            else 'Không chuẩn bị được ảnh. Kiểm tra cấu hình OpenPose và bộ phân vùng LIP20.'
        )
        raise HTTPException(503, detail) from exc


@app.post('/api/ai/try-on')
def try_on(req: TryOnRequest):
    try:
        person = decode_image(req.person_image)
        engine_name = getattr(runtime, 'engine_name', 'viton-hd')
        if engine_name == 'catvton':
            if len(req.garments) < 1 or len(req.garments) > 3:
                raise InputError('CatVTON hỗ trợ từ 1 đến 3 món đồ mỗi lượt.')
            decoded_items = []
            for item in req.garments:
                slot = item.slot or ('dress' if item.category == 'dresses' else 'bottom' if item.category == 'bottoms' else 'outer' if item.cut == 'blazer' else 'top')
                if slot not in ('top', 'outer', 'bottom', 'dress'):
                    raise InputError(f'Không hỗ trợ loại trang phục: {slot}')
                decoded_items.append({
                    'slot': slot,
                    'garment': decode_image(item.garment_image, mode='RGBA'),
                    'mask': decode_image(item.garment_mask, mode='L') if item.garment_mask else None,
                })
            result, framing = runtime.render_items(person, decoded_items)
        else:
            if len(req.garments) != 1:
                raise InputError(f'{engine_label()} hỗ trợ đúng một áo thân trên mỗi lượt.')
            item = req.garments[0]
            if item.category != 'tops' or item.slot != 'top' or item.cut == 'blazer' or item.layer_level != 1:
                raise InputError(f'{engine_label()} hiện hỗ trợ áo thân trên; hãy bỏ áo khoác, quần và đầm khỏi lượt thử.')
            garment = decode_image(item.garment_image, mode='RGBA')
            mask = decode_image(item.garment_mask, mode='L') if item.garment_mask else None
            result, framing = runtime.render(person, garment, mask)
        return {
            'success': True, 'image': encode_image(result), 'engine': engine_name,
            'modelVersion': runtime.settings.model_version(), 'framing': framing,
            'warnings': ['Ảnh thử đồ mang tính tham khảo; không xác nhận độ vừa của size.'],
        }
    except InputError as exc:
        raise HTTPException(422, str(exc)) from exc
    except ModelUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        logger.exception('%s inference failed', engine_label())
        raise HTTPException(503, f'{engine_label()} chưa tạo được kết quả. Kiểm tra checkpoint, bộ nhớ GPU và log dịch vụ.') from exc


def submit_job(worker, work, req):
    cutoff = time.monotonic() - JOB_TTL_SECONDS
    job_id = uuid.uuid4().hex
    with JOBS_LOCK:
        for old in [key for key, job in JOBS.items() if job['created'] < cutoff and job['future'].done()]:
            del JOBS[old]
        if sum(not job['future'].done() for job in JOBS.values()) >= max(1, int(os.environ.get('AI_MAX_QUEUE') or 16)):
            raise HTTPException(503, 'Hàng đợi thử đồ đang đầy. Vui lòng thử lại sau.')
        JOBS[job_id] = {'future': WORKERS[worker].submit(work, req), 'created': time.monotonic()}
    return {'success': True, 'jobId': job_id, 'status': 'queued'}


@app.post('/api/ai/validate-and-matting/jobs', status_code=202)
def submit_prepare(req: PrepareRequest):
    return submit_job('prepare', prepare, req)


@app.post('/api/ai/try-on/jobs', status_code=202)
def submit_try_on(req: TryOnRequest):
    return submit_job('render', try_on, req)


@app.get('/api/ai/jobs/{job_id}')
def job_result(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(404, 'Không tìm thấy job thử đồ (đã hết hạn hoặc AI service vừa khởi động lại).')
    future = job['future']
    if not future.done():
        return {'success': True, 'jobId': job_id, 'status': 'running' if future.running() else 'queued'}
    # Kept until JOB_TTL_SECONDS, so a caller that lost this response can ask again.
    result = future.result()  # re-raises the HTTPException of the work with its status and detail
    return {**result, 'jobId': job_id, 'status': 'completed'}


if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host=os.environ.get('AI_HOST', '127.0.0.1'), port=int(os.environ.get('AI_PORT', '5001')))
