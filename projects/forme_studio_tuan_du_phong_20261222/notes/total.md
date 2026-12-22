# 01_cover

Kính chào thầy cô và hội đồng đánh giá môn Kiến trúc Hướng Dịch vụ. Nhóm 8 xin trình bày báo cáo tổng kết tuần dự phòng ngày 22 tháng 12 năm 2026 cho hệ thống FORME° Studio. Đây là nền tảng thương mại điện tử thời trang được thiết kế theo kiến trúc SOA gồm 5 phân hệ dịch vụ, quản trị tập trung 48 REST paths theo chuẩn OpenAPI 3.0.3, tách biệt phân hệ AI Virtual Try-On chạy GPU độc lập và tích hợp giám sát Production 4 Golden Signals.

---

# 02_coverage

Mở đầu bằng bằng chứng kiểm thử chức năng và độ phủ mã nguồn. Toàn bộ bốn bộ kiểm thử gồm 41 kịch bản Black-Box phân hoạch tương đương và giá trị biên trên 35 Use Cases, 54 bài test Backend Core, 27 bài test Frontend Vitest và 64 bài test AI Python đều đạt 100 phần trăm PASS với tổng cộng 186 trên 186 bài kiểm thử thành công. Độ phủ dòng lệnh đạt 100 phần trăm ở Frontend API và Jobs, 95,9 phần trăm ở Shared Contracts, 83,6 phần trăm ở Backend Core, 80 phần trăm ở AI Service và 77,1 phần trăm ở UI Components, riêng module tiền xử lý ảnh viton/images.py đạt 97 phần trăm. Đặc biệt ở vòng kiểm thử biên đầu tiên, nhóm đã phát hiện và khắc phục triệt để cả bốn lỗi BVA từ BUG-01 đến BUG-04 sang mã lỗi chuẩn HTTP 422.

---

# 03_gateway_soa

Đi sâu vào kiến trúc dịch vụ, khối đầu tiên là API Gateway triển khai trên Node.js 26 kết nối Supabase PostgreSQL gồm 10 bảng lõi và Amazon Cognito tại khu vực ap-southeast-1. Gateway quản lý 48 REST paths đã vượt qua Spectral với 0 lỗi, 145 trên 145 request fuzz và 51 trên 51 assertions của Newman. Bốn nhóm nghiệp vụ cốt lõi bao gồm định danh OTP 6 số kèm phân quyền RBAC ba tầng A3, A4, A5; danh mục giỏ hàng đơn hàng dùng Transaction Pooler với giới hạn pg.Pool max bằng 2 để trừ và hoàn kho nguyên tử; AI Stylist hỗ trợ SSE streaming đa hội thoại có cơ chế fallback mượt từ LLM sang luật rules.mjs; và phân hệ Media TTL giới hạn 7 MB kèm tiến trình store.sweep dọn rác tự động mỗi 60 giây cho dữ liệu quá hạn 24 giờ.

---

# 04_ai_vision

Khối dịch vụ thứ hai là AI Vision Virtual Try-On chạy độc lập bằng FastAPI trên GPU RTX 3050 6GB CUDA qua Cloudflare Tunnel, quản lý chặt vòng đời ba thế hệ mô hình. Thế hệ ba hiện hành là CatVTON hỗ trợ thử từ một đến ba món đồ với cấu hình UNet fp16 và VAE fp32 chống lệch màu ở 30 bước DDIM. Thế hệ hai HR-VITON do nhóm tự huấn luyện đạt SSIM 0,8629 và FID 13,75 được giữ làm phương án rollback tức thì chỉ bằng một biến môi trường VTON_ENGINE. Để tối ưu hiệu năng thực tế, nhóm áp dụng Cache SHA-256 giúp giảm độ trễ từ 72,2 giây khi cache miss xuống chỉ còn 58,5 mili giây khi cache hit, nhanh hơn khoảng 1.230 lần với 99 trên 99 request không lỗi, đồng thời tối ưu Attention Chunking trên ROCm giúp rút ngắn 3,6 lần thời gian và tránh tràn bộ nhớ 36 GiB, kết hợp giao tiếp bất đồng bộ 202 Accepted phản hồi trong 55 mili giây.

---

# 05_security_devsecops

Khối dịch vụ thứ ba tập trung vào bảo mật bốn trụ cột và tự động hóa DevSecOps trong CI/CD. Toàn bộ 9 trên 9 kịch bản bảo mật tự động đều đạt PASS với 0 lỗ hổng IDOR và 0 khóa bí mật rò rỉ. Về xác thực và phiên, hệ thống kết hợp Cognito OTP cùng local fallback băm scrypt, cookie forme_sid 256-bit chỉ lưu bản băm SHA-256 kèm cờ HttpOnly, SameSite Lax và tự động cấp mới khi đăng nhập hoặc đăng xuất. Về phân quyền, mọi truy vấn tài nguyên đều khóa chặt theo chủ sở hữu và trả 404 NOT_FOUND chống dò quét IDOR, đồng thời chặn 403 đúng ma trận ba tầng quản trị. Hệ thống cũng áp dụng 100 phần trăm Parameterized SQL, kiểm tra Origin chống CSRF, Rate Limit trả 429 chống brute-force và tích hợp Gitleaks, Trivy, npm audit cùng Spectral ngay trên GitHub Actions.

---

# 06_contract_lifecycle

Về quản trị hợp đồng và vòng đời API, toàn bộ 48 REST paths và 21 schemas tuân thủ OpenAPI 3.0.3 với cấu trúc ErrorResponse thống nhất gồm code, message và requestId, đảm bảo không có lỗi 5xx bất thường hay lộ stacktrace trong 145 request fuzz. Đối với các thay đổi phá vỡ hợp đồng, nhóm áp dụng lộ trình nâng cấp từ v1 sang v2 theo chuẩn RFC 8594 trên endpoint đơn hàng. Trong giai đoạn chạy song song T trừ 60 ngày, mọi phản hồi từ v1 đều gắn đủ header Deprecation, Sunset ngày 30 tháng 6 năm 2027 và Link trỏ sang v2 với cấu trúc phân trang data, meta, links và trường pricing chuẩn hóa. Lưu lượng v1 được theo dõi trực tiếp qua metric Prometheus trên Grafana trước khi chính thức ngừng phục vụ và trả 410 Gone vào mốc Sunset.

---

# 07_monitoring_live

Chuyển sang vận hành thực tế trên môi trường Production ngày 22 tháng 12 năm 2026, nhóm triển khai bộ ba giám sát bằng Docker Compose trỏ thẳng vào hệ thống live trên Vercel và Supabase. Prometheus ở cổng 9090 đang scrape endpoint metrics mỗi 15 giây với Bearer Token ở trạng thái 1 trên 1 UP và thời gian scrape chỉ 0,280 giây. Grafana ở cổng 3000 hiển thị bảng điều khiển 4 Golden Signals gồm 10 panel realtime ghi nhận bộ nhớ RSS ổn định ở 103,57 MiB, Heap 19,34 MiB, độ trễ p50 chỉ 6,39 mili giây và tỷ lệ lỗi 5xx bằng 0 phần trăm. Uptime Kuma ghi nhận Uptime 24 giờ đạt 98,58 phần trăm và chứng chỉ SSL hợp lệ tới cuối tháng 1 năm 2027. Đáng chú ý, cảnh báo FormeHighP95Latency đang ở trạng thái FIRING với p95 bằng 3.850 mili giây do cold start Serverless kết hợp truy vấn cơ sở dữ liệu xuyên vùng, trong khi ba cảnh báo còn lại đều an toàn.

---

# 08_testing_5tiers

Trang này tổng hợp toàn bộ bằng chứng kiểm thử năm tầng theo thứ tự mở rộng phạm vi từ đơn vị đến Production. Tầng một gồm 186 bài kiểm thử chức năng EP/BVA, Backend, Frontend và AI Python đều đạt 100 phần trăm PASS. Tầng hai kiểm chứng hợp đồng với Spectral 0 lỗi, 145 trên 145 request fuzz không lỗi 5xx và 51 trên 51 assertions Newman. Tầng ba xác nhận 9 trên 9 kịch bản bảo mật, phân quyền RBAC ba tầng và quy trình quét DevSecOps sạch lỗi. Tầng bốn đo tải Baseline cục bộ với 877.553 request không lỗi, ngưỡng Breakpoint đạt 1.738 request mỗi giây và tối ưu Backoff giảm 82,19 phần trăm lưu lượng polling. Tầng năm kiểm chứng trực tiếp trên Vercel Production đạt 0 phần trăm lỗi ở Load 10 người dùng ảo, 0,44 phần trăm lỗi ở Stress 30 người dùng ảo và thời gian phục hồi Chaos AI chỉ 16 mili giây.

---

# 09_performance_flow

Để đánh giá hiệu năng khách quan, nhóm thực hiện bốn chặng đo lường và tối ưu thực chứng. Ở chặng một, ma trận tải lặp ba lần trên môi trường cục bộ xử lý 877.553 request với 0 lỗi 5xx, thông lượng Read đạt 2.198 RPS và Health đạt 7.481 RPS. Ở chặng hai, năm kịch bản chuẩn từ Load, Stress, Spike, Soak tới Breakpoint 120 người dùng ảo đạt 1.738 RPS, đồng thời kiểm thử tầng giám sát ở 50 người dùng ảo đạt 1.698 RPS với p95 chỉ 42,7 mili giây, chứng minh việc scrape của Prometheus không gây tải đáng kể. Ở chặng ba, Locust bắn trực tiếp vào Vercel và Supabase ghi nhận 0 phần trăm lỗi ở mức 10 người dùng ảo và giảm lỗi Stress 30 người dùng ảo xuống còn 0,44 phần trăm nhờ bản vá giới hạn pg.Pool max bằng 2. Ở chặng bốn, cơ chế Exponential Backoff cắt giảm 82,19 phần trăm số lượt GET polling và Cache SHA-256 rút ngắn thời gian AI Try-On xuống 58,5 mili giây.

---

# 10_chaos_resilience

Về khả năng chịu lỗi và phục hồi sự cố, bảng đối chiếu trình bày năm kịch bản thực tế đã được kiểm chứng bằng bộ kiểm thử Chaos. Khi AI Microservice tắt đột ngột hoặc đứt tunnel, Gateway hoạt động fail-closed trả chuẩn 503 VTON_UNAVAILABLE trong khi toàn bộ luồng mua sắm và giỏ hàng vẫn trả 200 OK và tự phục hồi với MTTR chỉ 16 mili giây. Khi cơ sở dữ liệu mất kết nối, hệ thống tách bạch Liveness giữ 200 OK và Readiness lập tức chuyển 503 để bộ cân bằng tải cắt lưu lượng kịp thời. Khi đổi phiên bản mô hình AI giữa lúc job đang chạy, Gateway phát hiện lệch phiên bản và hủy job bằng mã VTON_VERSION_MISMATCH. Ngoài ra, hệ thống tự chuyển mượt sang rule-based khi LLM hết quota, fallback sang scrypt khi Cognito gặp sự cố và chạy store.sweep mỗi 60 giây để xóa sạch phiên cùng media quá hạn 24 giờ.

---

# 11_tradeoffs

Từ các số liệu thực đo, nhóm rút ra bốn đánh đổi kiến trúc có chủ ý và lộ trình cải tiến cho phiên bản 1.2. Thứ nhất, giới hạn pg.Pool max bằng 2 trên Vercel giúp giảm mạnh lỗi cạn kết nối từ khoảng 2 phần trăm xuống 0,44 phần trăm, nhưng p95 vẫn đạt 3,85 giây do cơ sở dữ liệu nằm khác vùng địa lý nên sẽ ưu tiên đặt cùng region ở bản 1.2. Thứ hai, chạy CatVTON 30 bước theo cơ chế bất đồng bộ 202 kết hợp Cache SHA-256 giúp giữ tốc độ phản hồi web mượt mà, đổi lại lượt cache miss đầu tiên tốn 72,2 giây nên nhóm đề xuất bổ sung hàng đợi Redis và SSE. Thứ ba, nén ảnh phía trình duyệt xuống 1600px và kiểm duyệt bằng Sharp đảm bảo an toàn payload nhưng đẩy RAM lên 685 MiB ở tải Media cao, hướng tới dùng presigned URL trực tiếp lên Object Storage. Thứ tư, Exponential Backoff và Rate-limit lưu trong bộ nhớ đạt hiệu quả cắt tải tốt trên một instance nhưng cần chuyển sang Redis để đồng bộ khi mở rộng nhiều Serverless instances.

---

# 12_summary_matrix

Khép lại bài trình bày là bảng tổng kết nghiệm thu toàn hệ thống trên chín hạng mục kỹ thuật tính đến ngày 22 tháng 12 năm 2026. Năm hạng mục cốt lõi gồm hợp đồng OpenAPI 3.0.3, kiểm thử chức năng 35 Use Cases, tích hợp và Chaos Resilience, hiệu năng Local Baseline và hiệu năng Production Locust đều đạt chuẩn đầy đủ. Ba hạng mục Bảo mật DevSecOps, AI Vision Virtual Try-On GPU live và API Lifecycle v1 sang v2 hoàn thiện vượt phạm vi và mở rộng so với yêu cầu ban đầu. Hạng mục Giám sát 4 Golden Signals đã vận hành ổn định trên Production và tự phát hiện thực chứng điểm nghẽn p95 do cold start xuyên vùng để tối ưu dứt điểm ở bản 1.2. Nhóm 8 xin chân thành cảm ơn và sẵn sàng tiếp nhận câu hỏi phản biện từ hội đồng.
