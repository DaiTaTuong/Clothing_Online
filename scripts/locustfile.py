import os
from pathlib import Path
from locust import HttpUser, task, between


def _load_dotenv():
    """Đọc biến môi trường từ file .env ở thư mục gốc nếu chưa được set."""
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_dotenv()


class FormeStudioUser(HttpUser):
    """Mô phỏng người dùng duyệt FORME Studio (chỉ gọi các API đọc an toàn)."""

    wait_time = between(1, 3)

    def on_start(self):
        # Nếu test link Preview đang bật Vercel Deployment Protection,
        # đặt biến môi trường VERCEL_BYPASS_SECRET trước khi chạy locust.
        bypass = os.getenv("VERCEL_BYPASS_SECRET", "").strip()
        if bypass:
            self.client.headers["x-vercel-protection-bypass"] = bypass

    def _get_json(self, path, name=None):
        with self.client.get(path, name=name or path, catch_response=True) as res:
            content_type = res.headers.get("content-type", "")
            if res.status_code != 200:
                res.failure(f"HTTP {res.status_code}")
            elif "application/json" not in content_type:
                res.failure("Không trả về JSON (link đang bật Vercel Deployment Protection)")
            else:
                res.success()

    @task(3)
    def view_home(self):
        self.client.get("/", name="/")

    @task(5)
    def list_products(self):
        self._get_json("/api/products")

    @task(2)
    def health_check(self):
        self._get_json("/api/health")

    @task(1)
    def get_session(self):
        self._get_json("/api/session")

    @task(1)
    def get_ai_status(self):
        self._get_json("/api/ai/status")
