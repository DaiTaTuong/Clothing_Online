"""Copy real experiment outputs into a static, locally served review page."""
import json
import shutil
from pathlib import Path
root = Path(__file__).resolve().parents[1]
source = root / '.runtime/vton-experiment'
destination = root / 'frontend/public/vton-demo'
destination.mkdir(parents=True, exist_ok=True)
adapter_destination = root / 'ai-service/weights/catvton-lora-demo'
adapter_destination.mkdir(parents=True, exist_ok=True)
for name in ['adapter_config.json', 'adapter_model.safetensors', 'experiment.json']:
    shutil.copy2(source / 'adapter' / name, adapter_destination / name)
for name in ['person.png', 'garment.png', 'baseline.png', 'after-lora.png', 'demo-comparison.jpg', 'loss_curve.png', 'shop-rose-result.png']:
    shutil.copy2(source / name, destination / name)
shutil.copy2(root / 'frontend/public/images/garments/rose-knit.png', destination / 'shop-rose-garment.png')
shutil.copy2(source / 'adapter/experiment.json', destination / 'experiment.json')
shutil.copy2(source / 'api-result.json', destination / 'api-result.json')
shutil.copy2(source / 'loss_log.json', destination / 'loss_log.json')
shutil.copy2(source / 'web-result.json', destination / 'web-result.json')
metadata = json.loads((source / 'adapter/experiment.json').read_text(encoding='utf8'))
html = '''<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FORME — Kết quả train thử CatVTON</title><style>
body{margin:0;background:#f6f6f1;color:#20372c;font:16px/1.6 system-ui,sans-serif}main{max-width:1320px;margin:auto;padding:32px 20px}h1{font-size:clamp(26px,4vw,44px);line-height:1.2}h2{font-size:24px;margin-top:36px}p{max-width:960px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}figure{margin:0;background:white;border:1px solid #d9e1d9;border-radius:12px;overflow:hidden}figure img{width:100%;aspect-ratio:3/4;object-fit:contain;display:block}figcaption{padding:12px;font-weight:600}.note{background:#fff2d5;border:1px solid #d7ba75;border-radius:10px;padding:16px}a{color:#2f5f44}.stats{display:flex;gap:12px;flex-wrap:wrap}.stats span{background:#e4ede3;padding:8px 14px;border-radius:8px}.shop{max-width:960px;grid-template-columns:repeat(3,minmax(0,1fr))}code{overflow-wrap:anywhere}.loss{max-width:760px;width:100%;background:white}.actions{display:flex;gap:20px;flex-wrap:wrap;margin-top:24px}@media(max-width:700px){.grid,.shop{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}figcaption{font-size:13px;padding:8px}}
</style><main><small>FORME STUDIO · THỬ NGHIỆM LOCAL</small>
<h1>Đã train thử và sinh ảnh bằng CatVTON</h1>
<p>Ảnh dưới đây được tạo bằng mô hình nhận trực tiếp ảnh người và ảnh trang phục. LoRA đã chạy 60 bước trên 16 cặp ảnh; trọng số được lưu, nạp lại vào model mới và dùng để sinh ảnh.</p>
<div class="stats"><span>RTX 3050 Laptop · 6GB</span><span>LoRA rank 4 · 60 bước</span><span>Train 256×384</span><span>API 384×512 · ~29 giây</span></div>
<h2>So sánh cùng ảnh, cùng áo và seed</h2><div class="grid">
<figure><img src="person.png" alt="Ảnh người trước khi thử"><figcaption>1. Ảnh người gốc</figcaption></figure>
<figure><img src="garment.png" alt="Áo trắng tham chiếu"><figcaption>2. Áo cần thay</figcaption></figure>
<figure><img src="baseline.png" alt="Kết quả pretrained chưa fine-tune"><figcaption>3. CatVTON pretrained</figcaption></figure>
<figure><img src="after-lora.png" alt="Kết quả adapter sau 60 bước"><figcaption>4. Sau train thử 60 bước</figcaption></figure></div>
<p class="note">Đây là kiểm chứng pipeline, chưa phải model đã train đầy đủ. Ảnh có thay trang phục nhưng phần cổ áo còn chi tiết thừa; chưa có bằng chứng rõ rằng 60 bước đã cải thiện chất lượng ảnh. Chỉ số MSE trên 2 cặp không đủ để kết luận chất lượng VTON.</p>
<h2>Thử một áo có trong Shop qua API thật</h2><div class="grid shop">
<figure><img src="person.png" alt="Người mẫu test"><figcaption>Ảnh người từ tập test</figcaption></figure>
<figure><img src="shop-rose-garment.png" alt="Ảnh sản phẩm rose-knit"><figcaption>Áo rose-knit trong Shop</figcaption></figure>
<figure><img src="shop-rose-result.png" alt="Kết quả API CatVTON LoRA"><figcaption>API trả ảnh sau khoảng 29 giây</figcaption></figure></div>
<p>Model lấy được màu và một phần họa tiết của áo. Cổ và tay áo chưa bám đúng thiết kế sản phẩm. Khuôn mặt, tóc và nền ngoài vùng thay đồ được giữ từ ảnh gốc.</p>
<h2>Nhật ký huấn luyện</h2><img class="loss" src="loss_curve.png" alt="Loss thực tế của 60 bước train">
<p>MSE dự đoán nhiễu trên 2 cặp giữ lại: <strong>{{BEFORE}} → {{AFTER}}</strong>. Mức dùng VRAM cao nhất được PyTorch ghi nhận khoảng <strong>{{VRAM}} MB</strong>. Đây là loss theo timestep ngẫu nhiên, không phải biểu đồ xác nhận hội tụ.</p>
<div class="actions"><a href="/fitting-room?item_id=rose-knit">Mở phòng thử với áo này</a><a href="person.png" download="person-demo.png">Tải ảnh người để thử</a><a href="experiment.json">Thông số và tập train/test</a><a href="loss_log.json">Loss từng bước</a><a href="api-result.json">Kết quả API</a></div>
<h2>Cách thử trên website</h2><p>Tải ảnh người ở liên kết trên, mở phòng thử và chọn đúng một áo. Tải ảnh lên, chọn “Nửa người”, chạy Bước 1 rồi Bước 2. GPU 6GB cần khoảng 30–60 giây tùy kích thước. Bản demo này chưa hỗ trợ quần/đầm hoặc nhiều món mỗi lượt.</p>
</main></html>'''
html = html.replace('{{BEFORE}}', f"{metadata['heldout_noise_mse_before']:.5f}").replace('{{AFTER}}', f"{metadata['heldout_noise_mse_after']:.5f}").replace('{{VRAM}}', str(metadata['peak_vram_mb']))
(destination / 'index.html').write_text(html, encoding='utf8')
print(destination / 'index.html')
