<!-- ppt-master-schema: design-spec/v1 -->
# FORME° Studio (Nhóm 8) — Báo cáo Tuần Dự Phòng SOA - Design Spec

## I. Project Information

| Item | Value |
| --- | --- |
| Project Name | FORME° Studio (Nhóm 8) — Báo cáo Tuần Dự Phòng SOA |
| Canvas Format | PPT 16:9 (1280 × 720) |
| Page Count | 12 |
| Primary Language | vi-VN |
| Target Audience | Giảng viên môn Kiến trúc Hướng Dịch vụ (SOA) và hội đồng đánh giá đồ án cuối kỳ |
| Communication Intent | Trình bày báo cáo tổng kết tuần dự phòng cho hệ thống FORME° Studio (Nhóm 8): làm rõ kiến trúc SOA & AI Microservice, hợp đồng OpenAPI 48 paths, kết quả kiểm thử đa tầng (Chức năng EP/BVA, Tích hợp & Fuzz, Bảo mật DevSecOps, Hiệu năng Local & Production Locust, AI GPU Benchmark) và vận hành vòng đời API / Monitoring thực tế. |
| Desired Audience Outcome | Hội đồng nắm vững thiết kế kiến trúc SOA, xác nhận 100% kiểm thử chức năng/tích hợp/bảo mật đạt chuẩn, ghi nhận bằng chứng hiệu năng & giám sát 4 Golden Signals trên Production, và đánh giá cao tư duy đánh đổi kiến trúc của nhóm. |
| Core Message / Ask / Action | FORME° Studio hoàn thiện kiến trúc SOA 5 phân hệ kết hợp AI Vision GPU độc lập, đạt 100% pass kiểm thử chức năng/hợp đồng/bảo mật, xử lý >1 triệu request hiệu năng với 0 lỗi 5xx ở Baseline và vận hành live có giám sát Prometheus/Grafana/Uptime Kuma. |
| Delivery Context | Chủ yếu là bài thuyết trình bảo vệ có người trình bày (10–15 phút); thứ yếu là tài liệu đối chiếu số liệu kỹ thuật và bằng chứng kiểm thử sau buổi bảo vệ. |
| Artifact Afterlife | Hồ sơ nghiệm thu môn Kiến trúc Hướng Dịch vụ (SOA), tài liệu đối chiếu kết quả kiểm thử và vận hành Production. |
| Reading Mode | balanced |
| Content Strategy | Cân bằng mặc định — tổ chức lại báo cáo tuần dự phòng thành 12 trang theo nhịp trình bày của bộ slide mẫu PDF, giữ chính xác 100% số liệu thực đo từ tài liệu nguồn. |
| Design Style | Chuẩn Mẫu PDF — Tối giản Kỹ thuật (Navy / Indigo / Emerald) |
| AI Image Acquisition Path | not applicable |
| Generation Mode | continuous |
| Spec Refinement | disabled |
| Speaker Notes | enabled — final Stage-2 proactive policy |
| Custom Animations | disabled — final Stage-2 proactive policy |
| Narration Audio | disabled — final Stage-2 proactive policy |
| Created Date | 2026-12-22 |

## II. Canvas Specification

| Property | Value |
| --- | --- |
| Format | PPT 16:9 |
| Dimensions | 1280 × 720 |
| viewBox | `0 0 1280 720` |
| Margins | 64 px trái/phải, 48 px trên/dưới |
| Content Area | 1152 × 624 px (x: 64..1216, y: 48..672) |

## III. Visual Theme

### Theme Style

- **Mode**: custom
- **Mode References**: briefing, pyramid
- **Mode Behavior**: Kết hợp briefing làm khung trình bày đầy đủ số liệu kiểm thử, kiến trúc và vận hành để dễ tra cứu theo từng chủ đề, cùng pyramid cho các trang chốt hiệu năng, đánh đổi kiến trúc và bảng nghiệm thu cuối để khẳng định kết luận bằng chứng cứ thực đo.
- **Visual style**: custom
- **Visual Style References**: swiss-minimal, soft-rounded
- **Visual Style Behavior**: Kết hợp swiss-minimal làm hệ lưới chính xác, khoảng trắng rộng, bảng tối giản kẻ ngang mảnh và phân cấp chữ rõ ràng; soft-rounded cho thẻ nội dung nền xám lạnh bo góc nhẹ, thanh tiến độ bo tròn và huy hiệu icon đồng nhất. Bìa trang 1 dùng nền Navy tối sâu với thanh nhấn Indigo ngắn, toàn bộ trang nội dung giữ nền trắng phẳng tinh gọn, không đổ bóng nặng hay trang trí thừa.
- **Theme**: Kỹ thuật SOA hiện đại theo mẫu PDF — bìa tối tương phản mạnh chuyển sang hệ trang trắng sạch, nhãn kicker monospace Indigo ở góc trên trái và cặp màu nhấn Indigo / Emerald phân tầng dữ liệu.
- **Tone**: Chuyên nghiệp, chính xác, minh bạch số liệu thực đo.

### Color Scheme

| Role | HEX | Purpose |
| --- | --- | --- |
| Background | #FFFFFF | Nền chính toàn bộ các trang nội dung (P02–P12) |
| Secondary background | #F6F8FB | Bề mặt thẻ nội dung bo góc nhẹ, khung biểu đồ và huy hiệu nền sáng |
| Primary | #4F46E5 | Màu nhấn chính (Indigo): kicker, tiêu đề cột chính, thanh dữ liệu, icon chính |
| Accent | #059669 | Màu nhấn thứ cấp (Emerald): trạng thái PASS / Đạt / Đạt được, cột đối chứng |
| Secondary accent | #0E1528 | Nền tối trang bìa P01, thanh dữ liệu tầng 5 và huy hiệu bước 04 |
| Body text | #0F172A | Tiêu đề trang và chữ đậm chính trên nền sáng |
| Secondary text | #475569 | Nội dung giải thích, nhãn phụ và dòng đánh đổi |
| Divider | #E2E8F0 | Đường kẻ phân cách cột, đường ngang bảng và viền khung mảnh |
| Warning | #D97706 | Cột biểu đồ thứ yếu và trạng thái cần tối ưu (Amber) |
| Info | #0284C7 | Cột/thanh dữ liệu phụ trợ (Cyan/Sky) |
| Violet | #7C3AED | Cột biểu đồ phân tách nhóm (Purple) |

## IV. Typography System

### Font Plan

| Role | Character (Reference) | Primary | English if non-English | Fallback tail |
| --- | --- | --- | --- | --- |
| Title | Neo-grotesque sans đậm sắc nét | Segoe UI | Segoe UI | sans-serif |
| Body | Humanist sans dễ đọc tiếng Việt | Segoe UI | Segoe UI | sans-serif |
| Kicker | Monospace kỹ thuật viết hoa dãn chữ | Consolas | Consolas | monospace |

- **Role rationale**: Kicker/Code sử dụng `Consolas` cho dòng nhãn chủ đề viết hoa trên cùng mỗi trang và các mã trạng thái/endpoint kỹ thuật, khớp trực tiếp đặc trưng của bộ slide mẫu PDF.
- **Title stack**: Segoe UI, sans-serif
- **Body stack**: Segoe UI, sans-serif
- **Kicker stack**: Consolas, monospace

### Font Size Hierarchy

| Purpose | Anchor Size (px) |
| --- | ---: |
| Cover title | 54 |
| Title | 38 |
| Subtitle | 30 |
| Body | 22 |
| Annotation | 18 |
| Kicker | 14 |
| Table cell | 16 |

## V. Layout Principles

### Deck-wide Direction

- **Hierarchy direction**: Từ nhãn kicker viết hoa góc trên trái → tiêu đề chính đậm thẳng hàng trái → vùng nội dung chính (biểu đồ đôi, thẻ nổi bật bất đối xứng, lưới 2×2, chia 2 cột, thanh bằng chứng 5 tầng, luồng 4 bước tròn, bảng tối giản).
- **Composition tendency**: Tái hiện nhịp bố cục 12 trang của mẫu PDF: mở đầu bằng bìa tối tối giản, xen kẽ trang dữ liệu dày (biểu đồ, bảng, thanh ngang) với trang thoáng (lưới 2×2, 4 bước tròn) để giữ nhịp thở trực quan xuyên suốt.
- **Cross-page continuity**: Duy trì hệ kicker monospace Indigo + tiêu đề đậm thẳng hàng x=64 trên tất cả 11 trang nội dung, kết hợp nhất quán cặp màu Indigo / Emerald và thẻ bo góc `#F6F8FB`.
- **Spacing posture**: Biến thiên theo `page_rhythm` (`anchor`, `dense`, `breathing`), ưu tiên khoảng trắng rộng quanh vùng trung tâm và căn lề chính xác theo lưới.
- **Spacing anchors**: page margin 64 px, block gap 24 px, column gutter 28 px, corner radius 14 px, body leading 1.45

## VI. Icon Usage Specification

- **Primary bundled library**: tabler-filled

| Icon Path | Suitable Scenarios |
| --- | --- |
| `tabler-filled/shield-check` | API Gateway, xác thực hợp đồng, kiểm chứng chuẩn |
| `tabler-filled/sparkles` | AI Vision CatVTON thế hệ 3, suy luận tạo sinh |
| `tabler-filled/stack-2` | Vòng đời mô hình nhiều thế hệ, phân lớp dịch vụ |
| `tabler-filled/bolt` | Tăng tốc Cache SHA-256, phản hồi độ trễ thấp |
| `tabler-filled/gauge` | Hiệu năng GPU, tối ưu Attention Chunking & RPS |
| `tabler-filled/shield-lock` | Bảo mật 4 trụ cột, RBAC 3 tầng & DevSecOps |
| `tabler-filled/chart-area-line` | Grafana 4 Golden Signals, biểu đồ hiệu năng |
| `tabler-filled/cloud-computing` | Prometheus scrape Vercel Production |
| `tabler-filled/clock` | Uptime Kuma 24h, giám sát SSL & TTL |
| `tabler-filled/bell-ringing` | Cảnh báo Prometheus Alert Rules |
| `tabler-filled/database` | Supabase PostgreSQL Transaction Pooler |
| `tabler-filled/key` | Quản lý token, X-AI-Token, Cognito JWT |

## VII. Visualization Reference List

| Page | Family | Template | Usage |
| --- | --- | --- | --- |
| P02 | chart | column_chart | So sánh độ phủ Line Coverage (%) của 5 phân hệ kiểm thử chính |
| P10 | table | record_table | Đối chiếu 5 kịch bản sự cố Chaos/Resilience, cơ chế cô lập và cam kết phục hồi |
| P12 | table | metric_table | Bảng tổng kết nghiệm thu 9 hạng mục kỹ thuật tuần dự phòng kèm trạng thái đánh giá |

## VIII. Image Resource List

| Filename | Dimensions | Ratio | Purpose | Type | Image pattern | Crop Policy | Acquire Via | Status | Reference | text_policy | page_role |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

## IX. Content Outline

### Part 1: Tổng quan & Độ phủ Kiểm thử

#### Slide 01 - Bìa: Hệ thống FORME° Studio — Kiến trúc SOA & AI

- **Audience move**: Hội đồng chuyển từ trạng thái chờ nghe sang nhận diện ngay quy mô kỹ thuật của dự án FORME° Studio (Nhóm 8): 5 phân hệ SOA + AI Vision GPU độc lập + giám sát Production.
- **Relationships**: Kicker định danh môn học/nhóm → tiêu đề chính 2 dòng → phụ đề tóm lược phạm vi kiến trúc & vận hành → thanh nhấn Indigo ngắn.
- **Cover impact**: Nền Navy tối `#0E1528`, bố cục lệch trái tối giản đúng mẫu PDF với thanh nhấn ngang Indigo ngắn dưới phụ đề.
- **Title**: Hệ thống FORME° Studio — Kiến trúc SOA & AI
- **Core message**: FORME° Studio hoàn thiện kiến trúc SOA 5 phân hệ, AI Vision Virtual Try-On độc lập và hệ thống giám sát Production 4 Golden Signals.
- **Content**:
  - Kicker: `KIẾN TRÚC HƯỚNG DỊCH VỤ • NHÓM 8 • 22/12/2026`
  - Tiêu đề 2 dòng: `Hệ thống FORME° Studio` / `Kiến trúc SOA & AI`
  - Phụ đề: `Nền tảng thương mại điện tử thời trang với 5 phân hệ dịch vụ, hợp đồng OpenAPI 48 paths và AI Virtual Try-On GPU độc lập`
  - Thanh nhấn ngang Indigo ngắn phía dưới phụ đề

#### Slide 02 - Độ phủ Kiểm thử Chức năng & Module

- **Audience move**: Hội đồng thấy ngay bằng chứng định lượng rằng mọi tầng mã nguồn (Frontend, Shared Contracts, Backend Core, AI Python) đều đạt độ phủ cao và 100% pass sau vòng sửa 4 lỗi BVA.
- **Relationships**: Contrast hai khung biểu đồ song song: trái là độ phủ Line Coverage tổng hợp 5 phân hệ, phải là đối chiếu cặp Line % vs Branch % chi tiết theo từng module và kết quả 4 bộ test chức năng.
- **Composition**: Hai khung thẻ bo góc đặt song song ngang nhau giống trang 2 mẫu PDF: khung trái chứa biểu đồ cột dọc 5 phân hệ (màu Emerald, Sky, Indigo, Purple, Amber), khung phải chứa biểu đồ thanh ngang đôi (Line Indigo / Branch Cyan).
- **Title**: Độ phủ kiểm thử Chức năng & Module
- **Core message**: Toàn bộ 4 bộ kiểm thử chức năng (41 EP/BVA, 54 Backend, 27 Frontend, 64 AI Python) đạt 100% PASS với độ phủ Line từ 77.1% đến 100%.
- **Visualization**: `module-coverage-bars` (`chart/column_chart` 5 cột dọc so sánh Line Coverage % của 5 phân hệ) + `line-branch-detail` (biểu đồ thanh ngang đôi Line % vs Branch % cho 5 module cốt lõi và nhãn Pass/Total).
- **Native-ready**: `module-coverage-bars=yes; line-branch-detail=no`
- **Content**:
  - Kicker: `BÁO CÁO ĐỘ PHỦ KIỂM THỬ • UNIT & FUNCTIONAL`
  - Khung trái (Line Coverage %): Frontend API/Jobs `100%` (27/27 Vitest) · Shared Contracts `95.9%` (Branch 88.5%) · Backend Core `83.6%` (54/54 Node) · AI Service `80.0%` (64/64 Py) · UI Components `77.1%` (Branch 72.0%); phụ đề: `Black-Box EP & BVA: 41/41 PASS (đã vá 4 lỗi BVA) • 35 Use Cases`
  - Khung phải (Line % / Branch %): `frontend/api.js & jobs.js` `100.0 / 100.0` · `shared/contracts/index.mjs` `95.9 / 88.5` · `backend Core (node --test)` `83.6 / 81.5` · `ai-service/app.py` `80.0 / 65.0` · `frontend/ui/index.jsx` `77.1 / 72.0` · ghi chú `viton/images.py đạt 97%` & tổng hợp 4 bộ test PASS 100%

### Part 2: Kiến trúc 3 Khối Dịch vụ & Hợp đồng API

#### Slide 03 - API Gateway & 5 Phân hệ SOA Cốt lõi

- **Audience move**: Hội đồng nắm rõ cấu trúc API Gateway tập trung định tuyến 48 REST paths tới 5 phân hệ độc lập, kết nối Supabase PostgreSQL và Amazon Cognito.
- **Relationships**: Parent–child giữa thẻ tổng quan năng lực API Gateway (trái) và 4 nhóm nghiệp vụ chính vận hành trên Gateway (phải).
- **Composition**: Bố cục bất đối xứng trái–phải giống trang 3 mẫu PDF: trái là thẻ nổi bật nền `#F6F8FB` chứa icon khiên Indigo, KPI `48 REST Paths`, stack công nghệ và chỉ số xanh Emerald; phải là 4 mục liệt kê có cụm mở đầu in đậm.
- **Title**: API Gateway & 5 Phân hệ SOA Cốt lõi
- **Core message**: API Gateway trên Vercel Serverless quản trị tập trung 48 REST paths, tích hợp Cognito RBAC 3 tầng và Supabase PostgreSQL 10 bảng lõi.
- **Content**:
  - Kicker: `KIẾN TRÚC DỊCH VỤ 01 / 03 • API GATEWAY • 48 PATHS`
  - Thẻ trái: Icon `shield-check` · `48 REST Paths` · `Node.js 26 + Supabase PG (10 bảng) + Amazon Cognito` · `Spectral 0 lỗi • 145/145 Fuzz • 51/51 Newman`
  - Phải — 4 nhóm nghiệp vụ:
    - **Định danh & RBAC 3 tầng:** Cognito OTP 6 số, xác minh JWT `aws-jwt-verify`, phân quyền A3 (`tech_admin`), A4 (`store_owner`), A5 (`store_staff`).
    - **Danh mục, Giỏ hàng & Đơn hàng:** 10 bảng lõi trên Supabase Transaction Pooler (`pg.Pool max: 2`), trừ/hoàn kho nguyên tử trong transaction.
    - **AI Stylist (SSE Streaming):** Chat tiếng Việt đa hội thoại, tư vấn size BMI, sắp xếp lớp `validateAndOrderOutfit`, fallback mượt `llm.mjs ↔ rules.mjs`.
    - **Media TTL & Async Jobs:** Lưu ảnh tối đa 7 MB kiểm duyệt bằng `sharp`, `store.sweep()` dọn rác phiên & media quá hạn 24h mỗi 60 giây.

#### Slide 04 - AI Vision Virtual Try-On & Vòng đời 3 Thế hệ

- **Audience move**: Hội đồng đánh giá cao năng lực tách biệt AI Microservice chạy GPU live qua Cloudflare Tunnel, quản lý vòng đời 3 thế hệ model và tối ưu hiệu năng gấp nhiều lần.
- **Relationships**: Membership của 4 trụ cột kỹ thuật AI Vision (2 thẻ mô hình & vòng đời ở hàng trên, 2 thẻ hiệu năng & tối ưu ở hàng dưới).
- **Composition**: Lưới thẻ 2×2 cân đối giống trang 4 mẫu PDF: 4 thẻ nền `#F6F8FB` bo góc, hàng trên dùng icon Indigo, hàng dưới dùng icon Emerald.
- **Title**: AI Vision Virtual Try-On & Vòng đời 3 Thế hệ
- **Core message**: FastAPI GPU Microservice vận hành live CatVTON qua Cloudflare Tunnel với cơ chế rollback 1 biến, Cache SHA-256 nhanh ~1,230× và Attention Chunking tăng tốc 3.6×.
- **Content**:
  - Kicker: `KIẾN TRÚC DỊCH VỤ 02 / 03 • FASTAPI GPU • CLOUDFLARE TUNNEL`
  - Thẻ 1 (Indigo `sparkles`): **CatVTON — Current (Thế hệ 3)** — Thử 1–3 món (`top/outer/bottom/dress`), UNet `fp16` + VAE `fp32`, DDIM 30 bước trên RTX 3050 6GB CUDA.
  - Thẻ 2 (Indigo `stack-2`): **HR-VITON & VITON-HD (Thế hệ 2 & 1)** — Tự train đạt SSIM 0.8629 (FID 13.75/16.18); rollback tức thì bằng 1 biến `VTON_ENGINE` chạy CPU/GPU.
  - Thẻ 3 (Emerald `bolt`): **Cache SHA-256 nhanh ~1,230×** — Cache Hit 58.5 ms (p95 81 ms, 99/99 req 0 lỗi) so với 72.2s Cache Miss; chặn trộn `VTON_VERSION_MISMATCH`.
  - Thẻ 4 (Emerald `gauge`): **Tối ưu ROCm & Luồng Async 202** — Attention Chunking giảm 3.6× thời gian (156.7s → 43.4s, tránh OOM 36 GiB); nhận job `202 Accepted` trong 55 ms.

#### Slide 05 - Bảo mật 4 Trụ cột & DevSecOps CI/CD

- **Audience move**: Hội đồng tin tưởng mức độ an toàn của hệ thống khi mọi trụ cột bảo mật (Auth, RBAC/IDOR, SQLi/CSRF/Rate Limit, CI DevSecOps) đều có bằng chứng kiểm thử tự động 100% PASS.
- **Relationships**: Parent–child đảo chiều: 4 trụ cột kiểm soát bảo mật (trái) dẫn tới thẻ tổng hợp kết quả kiểm thử bảo mật & DevSecOps (phải).
- **Composition**: Bố cục đảo gương của Slide 03 giống trang 5 mẫu PDF: trái là 4 mục giải thích có cụm in đậm, phải là thẻ nổi bật nền `#F6F8FB` với icon khiên khóa Emerald, KPI `9/9 Kịch bản PASS` và dòng số liệu Indigo.
- **Title**: Bảo mật 4 Trụ cột & DevSecOps CI/CD
- **Core message**: Đạt 9/9 kịch bản bảo mật tự động PASS, khóa chặt RBAC 3 tầng, 0 lỗ hổng IDOR và 0 secret rò rỉ trong quy trình CI/CD DevSecOps.
- **Content**:
  - Kicker: `KIẾN TRÚC DỊCH VỤ 03 / 03 • BẢO MẬT & DEVSECOPS`
  - Trái — 4 trụ cột bảo mật:
    - **Xác thực & Phiên an toàn:** Cognito OTP + `scrypt` fallback, cookie `forme_sid` 256-bit băm SHA-256, `HttpOnly; SameSite=Lax`, tự rotate khi login/logout.
    - **RBAC 3 tầng & Chống IDOR:** Mọi truy vấn ràng buộc `WHERE id=? AND owner=?` trả `404 NOT_FOUND` chống enumeration; chặn `403` đúng ma trận A3/A4/A5.
    - **Chống SQLi, CSRF & Rate Limit:** 100% Parameterized SQL, kiểm tra `Origin` (403), giới hạn tần suất trả `429` (30 req/15p Auth, 15 req/15p OTP, 20 req/p Chat).
    - **DevSecOps tự động trên GitHub Actions:** Gitleaks 0 secret rò rỉ, Trivy (`HIGH/CRITICAL`), `npm audit`, Spectral 0 lỗi và `X-AI-Token` so sánh `hmac.compare_digest`.
  - Thẻ phải: Icon `shield-lock` (Emerald) · `9/9 Kịch bản PASS` · `Cognito + scrypt + Gitleaks + Trivy + Spectral` · `0 Leaks • 0 IDOR • 4 BVA Bugs Fixed`

#### Slide 06 - Hợp đồng OpenAPI 3.0.3 & Lộ trình Versioning v1 → v2

- **Audience move**: Hội đồng thấy rõ tư duy Contract-First và kỷ luật quản lý vòng đời API chuyên nghiệp theo chuẩn RFC 8594 / RFC 9745.
- **Relationships**: Contrast song song hai trụ cột hợp đồng: bên trái là kiểm soát chất lượng hợp đồng OpenAPI & lỗi chuẩn hóa, bên phải là chiến lược nâng cấp `v1 → v2` và lộ trình Sunset.
- **Composition**: Bố cục chia 2 cột đều nhau với đường kẻ dọc mảnh ở giữa giống trang 6 mẫu PDF: tiêu đề cột trái màu Indigo, tiêu đề cột phải màu Emerald, mỗi cột 4 mục ngắn gọn.
- **Title**: Hợp đồng API & Vòng đời Versioning v1 → v2
- **Core message**: 48 REST paths đạt Spectral 0 lỗi, 100% lỗi tuân thủ ErrorResponse và lộ trình nâng cấp `v1 → v2` vận hành song song chuẩn RFC 8594 đến mốc Sunset 30/06/2027.
- **Content**:
  - Kicker: `CONTRACT-FIRST & API LIFECYCLE`
  - Cột trái (Indigo) — `OpenAPI 3.0.3 & Chuẩn hóa lỗi`:
    - **48 REST paths (21 schemas):** Spectral CLI 0 errors; 145 request fuzz bao phủ đủ GET/POST/PUT/PATCH/DELETE.
    - **ErrorResponse thống nhất:** Trả chuẩn `{ code, message, requestId }`, 0 vi phạm contract, tuyệt đối không lộ stacktrace/SQL.
    - **Vá triệt để 4 lỗi biên BVA:** Chuyển toàn bộ `BUG-01..04` từ cắt chuỗi/ép ngưỡng âm thầm sang trả chuẩn `422`.
    - **Đồng bộ Postman / Newman:** 25 API requests luồng A1→A2→A3 và 51/51 assertions PASS tự động trong CI.
  - Cột phải (Emerald) — `Lộ trình v1 → v2 (RFC 8594)`:
    - **Dual-run song song (`T-60 ngày`):** `GET /api/v1/orders` gắn `Deprecation: true`, `Sunset: 30 Jun 2027`, `Link: </api/v2/orders>`.
    - **Chuẩn hóa cấu trúc `v2`:** Envelope `{ data, meta, links }`, đổi `orderId → id`, nhóm `pricing.{currency, ...}` và `status.{code, label}`.
    - **Giám sát lưu lượng chuyển đổi:** Theo dõi metric `api_version_requests_total{version="v1"}` trực tiếp trên Grafana panel.
    - **Ngừng phục vụ (`30/06/2027`):** Endpoint `v1` chuyển sang `410 Gone` kèm `ErrorResponse` hướng dẫn gọi `/api/v2/orders`.

### Part 3: Giám sát, Kiểm thử 5 Tầng & Hiệu năng

#### Slide 07 - Giám sát Live 4 Golden Signals & Vận hành Production

- **Audience move**: Hội đồng xác nhận hệ thống không chỉ chạy local mà đang vận hành live trên Vercel + Supabase + GPU với bộ 3 công cụ giám sát hoạt động thực tế ngày 22/12/2026.
- **Relationships**: Membership của 4 thành phần quan sát & cảnh báo live (Prometheus, Grafana, Uptime Kuma và Alert Rules thực chứng).
- **Composition**: Lưới 2×2 thoáng rộng không viền hộp lớn giống trang 7 mẫu PDF: mỗi mục gồm một huy hiệu vuông bo góc màu nhạt (Indigo bên trái, Emerald bên phải) chứa icon đồng bộ + tiêu đề đậm + 1–2 dòng số liệu thực đo.
- **Title**: Giám sát Live 4 Golden Signals (22/12/2026)
- **Core message**: Stack Docker Monitoring (Prometheus, Grafana 10 panels, Uptime Kuma) giám sát trực tiếp Vercel Production với Target UP, 0% lỗi 5xx và cảnh báo thực chứng p95.
- **Content**:
  - Kicker: `OBSERVABILITY & PRODUCTION LIVE • VERCEL + SUPABASE`
  - Mục 1 (Indigo badge `cloud-computing`): **Prometheus (`:9090`) — Target 1/1 UP** — Scrape `/api/metrics` (Bearer Token) mỗi 15s, `scrape_duration = 0.280s`, 25 samples/scrape.
  - Mục 2 (Emerald badge `chart-area-line`): **Grafana (`:3000`) — 4 Golden Signals** — 10 panels realtime: `RSS = 103.57 MiB`, `Heap = 19.34 MiB`, `p50 = 6.39 ms`, `5xx = 0%`.
  - Mục 3 (Indigo badge `clock`): **Uptime Kuma (`:3001`) — Uptime 98.58%** — Kiểm tra `/api/health/ready` mỗi 60s; theo dõi chứng chỉ SSL hợp lệ đến `2027-01-29`.
  - Mục 4 (Emerald badge `bell-ringing`): **Cảnh báo `FormeHighP95Latency` FIRING** — Ghi nhận thực chứng `p95 = 3,850 ms` do cold start + DB xuyên vùng; 3 alert còn lại INACTIVE.

#### Slide 08 - Kiểm thử 5 Tầng & Chỉ số Thực đo Toàn hệ thống

- **Audience move**: Hội đồng nắm trọn bức tranh kiểm chứng đa tầng của FORME° Studio chỉ trong một ánh nhìn, từ Unit/EP-BVA tới Production Locust và Chaos.
- **Relationships**: Order 5 tầng kiểm thử tăng dần phạm vi từ mã nguồn đơn vị đến tải Production & Chaos.
- **Composition**: 5 hàng ngang xếp dọc giống trang 8 mẫu PDF: bên trái nhãn số `1.`–`5.`, bên phải thanh ngang nền nhạt chứa thanh màu bo góc tỷ lệ (3 thanh Indigo, 1 thanh Emerald, 1 thanh Navy đậm) hiển thị trực tiếp các chỉ số trắng đậm bên trong.
- **Title**: Kiểm thử 5 tầng & Chỉ số thực đo
- **Core message**: 5 tầng kiểm thử tự động bao phủ toàn diện từ 35 Use Cases đến >1 triệu request hiệu năng và Chaos Recovery MTTR 16 ms.
- **Content**:
  - Kicker: `BẰNG CHỨNG KIỂM THỬ TOÀN DIỆN • 0 LỖI 5XX BASELINE`
  - `1. Functional & Unit` → `EP/BVA 41/41 • Backend 54/54 • Frontend 27/27 • AI Python 64/64`
  - `2. Contract & Fuzz` → `Spectral 0 lỗi • 48 paths • 145/145 Fuzz (0 lỗi 5xx) • Newman 51/51`
  - `3. Security & DevSecOps` → `9/9 Security PASS • RBAC 3 tầng • Gitleaks 0 • Trivy • npm audit`
  - `4. Load & Perf (Local)` → `877,553 Req (0 lỗi) • Breakpoint 1,738 RPS • Backoff -82.19% GET`
  - `5. Prod Locust & Chaos` → `Vercel 10 VU 0% lỗi • Stress 0.44% • AI Chaos MTTR = 16 ms`

#### Slide 09 - Quy trình Kiểm thử Hiệu năng & Tối ưu 4 Chặng

- **Audience move**: Hội đồng hiểu rõ phương pháp đo tách bạch 3 lớp (Local Baseline, Production Locust, AI GPU) và hiệu quả định lượng của từng tối ưu kỹ thuật đã áp dụng.
- **Relationships**: Order 4 chặng kiểm chứng và tối ưu hiệu năng nối tiếp nhau từ baseline event-loop đến tối ưu thực chiến Production và GPU.
- **Composition**: Luồng ngang 4 bước giống trang 9 mẫu PDF: 4 vòng tròn đánh số `01`, `02`, `03`, `04` (Indigo, Indigo, Emerald, Navy đậm) nối bằng đoạn gạch ngang mảnh, dưới mỗi vòng tròn là tiêu đề đậm căn giữa và 2 dòng chỉ số thực đo.
- **Title**: Kiểm thử Hiệu năng & Tối ưu Thực chứng
- **Core message**: Tách bạch đo lường từ 877K request Local đến Locust Production giúp giảm lỗi Stress xuống 0.44%, cắt 82.19% GET polling và tăng tốc AI Cache ~1,230×.
- **Content**:
  - Kicker: `HIỆU NĂNG LOCAL BASELINE • PRODUCTION LOCUST • AI GPU`
  - `01` (Indigo): **Ma trận Local 3 lượt** — `877,553 req (0 lỗi 5xx)` / `Read 2,198 RPS • Health 7,481 RPS`
  - `02` (Indigo): **5 Kịch bản & Overhead** — `Breakpoint 120 VU: 1,738 RPS` / `Scrape 50 VU: 1,698 RPS (p95 42.7ms)`
  - `03` (Emerald): **Production Locust** — `Load 10 VU: 0.00% lỗi (p50 490ms)` / `Stress 30 VU: 0.44% sau vá pg.Pool`
  - `04` (Navy đậm): **Tối ưu Polling & GPU** — `Backoff giảm 82.19% GET polling` / `AI Cache Hit 58.5 ms (~1,230×)`

### Part 4: Khả năng Chịu lỗi, Đánh đổi & Tổng kết Nghiệm thu

#### Slide 10 - Cơ chế Cô lập Lỗi, Chaos & Phục hồi Sự cố

- **Audience move**: Hội đồng yên tâm rằng mọi điểm lỗi ngoại vi (AI sập, DB đứt, lệch phiên bản model, LLM hết quota, Cognito lỗi) đều được cô lập có kiểm soát và có kiểm thử Chaos chứng minh.
- **Relationships**: Mapping 1-1 dạng bảng giữa 5 tình huống sự cố, cơ chế kỹ thuật bảo vệ và bằng chứng/cam kết phục hồi của hệ thống.
- **Composition**: Bảng tối giản 3 cột giống trang 10 mẫu PDF: đường kẻ ngang đậm dưới tiêu đề cột, 5 dòng ngăn cách bằng đường hairline mảnh, cột 1 in đậm, cột 3 in đậm màu xanh Emerald / Indigo nổi bật cam kết.
- **Title**: Cơ chế Cô lập Lỗi & Phục hồi Sự cố
- **Core message**: Kiến trúc fail-closed và fallback theo từng dịch vụ giúp cô lập hoàn toàn sự cố AI/DB/LLM, đạt MTTR = 16 ms khi AI phục hồi.
- **Visualization**: `resilience-matrix` (`table/record_table` 3 cột × 5 dòng đối chiếu tình huống sự cố, cơ chế bảo vệ và cam kết phục hồi).
- **Native-ready**: `resilience-matrix=yes`
- **Content**:
  - Kicker: `NHẤT QUÁN DỮ LIỆU & CÔ LẬP LỖI • CHAOS & INCIDENT RESPONSE`
  - Cột: `Kịch bản sự cố` | `Cơ chế xử lý & bảo vệ` | `Bằng chứng & Cam kết`
  - Hàng 1: **AI Microservice tắt / đứt tunnel** | Gateway fail-closed, cô lập luồng Shop/Cart | **503 VTON_UNAVAILABLE • MTTR 16 ms** (Emerald)
  - Hàng 2: **Database mất kết nối** | Tách Liveness (`/health`) và Readiness (`/health/ready`) | **Liveness 200 vs Readiness 503** (Emerald)
  - Hàng 3: **Đổi model AI giữa lúc chạy job** | Kiểm tra `engine + modelVersion` & cache SHA-256 | **Hủy job `VTON_VERSION_MISMATCH`** (Indigo)
  - Hàng 4: **LLM (Gemini) hết quota / timeout** | Tự động fallback sang rule-based `rules.mjs` | **Chat `/api/chat` không gián đoạn** (Emerald)
  - Hàng 5: **Cognito lỗi & Rác phiên / Media** | Fallback `scrypt`; `store.sweep()` dọn mỗi 60s | **Xóa sạch phiên/media quá TTL 24h** (Emerald)

#### Slide 11 - Điểm nghẽn Thực đo & Đánh đổi Kiến trúc

- **Audience move**: Hội đồng đánh giá cao năng lực phân tích kỹ thuật trung thực: không che giấu điểm nghẽn mà chỉ rõ lợi ích đạt được, cái giá đánh đổi và hướng nâng cấp cụ thể cho `v1.2`.
- **Relationships**: Contrast bên trong mỗi quyết định kiến trúc (`Đạt được` màu Emerald vs `Đánh đổi / Hướng xử lý` màu xám đậm) trên 4 thẻ 2×2 ngang hàng.
- **Composition**: Lưới 4 thẻ bo góc 2×2 nền `#F6F8FB` giống trang 11 mẫu PDF: mỗi thẻ có tiêu đề đánh số `1.`–`4.`, dòng xanh Emerald `Đạt được:` và dòng xám đậm `Đánh đổi:`.
- **Title**: Phân tích Điểm nghẽn & Đánh đổi Kiến trúc
- **Core message**: 4 quyết định đánh đổi có chủ ý giúp ổn định Production trong giới hạn tài nguyên Free/6GB VRAM và định hình rõ lộ trình tối ưu `v1.2`.
- **Content**:
  - Kicker: `QUYẾT ĐỊNH KIẾN TRÚC CÓ CHỦ Ý & LỘ TRÌNH V1.2`
  - Thẻ 1: **1. Giới hạn `pg.Pool max: 2` trên Vercel** — Đạt được: Giảm lỗi Stress 30 VU từ ~2% xuống 0.44%. · Đánh đổi: p95 3.85s do DB xuyên vùng → đặt cùng region ở `v1.2`.
  - Thẻ 2: **2. CatVTON 30 bước + Async 202 & Cache** — Đạt được: Cache hit 58.5 ms (~1,230×), không khóa luồng web. · Đánh đổi: Cache miss tốn 72.2s/món → đề xuất Redis queue + SSE.
  - Thẻ 3: **3. Nén ảnh Client 1600px & Sharp Media** — Đạt được: Chặn payload >7 MB, xác thực định dạng ảnh thật. · Đánh đổi: Media 50 VU đẩy RSS 685 MiB → chuyển presigned URL.
  - Thẻ 4: **4. Exponential Backoff & Rate-limit In-Memory** — Đạt được: Giảm 82.19% GET polling, chặn brute-force 429. · Đánh đổi: Trễ hoàn tất +183.9 ms; cần Redis đồng bộ đa instance.

#### Slide 12 - Tổng kết Đánh giá Nghiệm thu Toàn hệ thống

- **Audience move**: Hội đồng chốt đánh giá tổng thể trên 9 hạng mục trọng yếu, thấy rõ mức độ hoàn thiện vượt phạm vi ở Bảo mật/AI/Lifecycle và tính minh bạch ở hạng mục tối ưu p95 `v1.2`.
- **Relationships**: Summary mapping 9 hạng mục nghiệm thu × phạm vi tiêu chí × kết quả thực đo × trạng thái đánh giá phân màu.
- **Composition**: Bảng nghiệm thu 4 cột tối giản giống trang 12 mẫu PDF: đường kẻ ngang mảnh, cột 1 in đậm, cột 4 đánh dấu trạng thái theo màu (`Đạt` Emerald, `Vượt phạm vi` / `Mở rộng` Indigo, `Cần tối ưu v1.2` Amber).
- **Closing impact**: Chốt trọn hồ sơ nghiệm thu bằng bảng đối chiếu 9 hạng mục định lượng thay cho trang cảm ơn trống thông tin.
- **Title**: Tổng kết đánh giá kết quả triển khai
- **Core message**: 8/9 hạng mục đạt chuẩn hoặc vượt phạm vi (Bảo mật DevSecOps, AI GPU Live, API Lifecycle v1→v2); hạng mục p95 Production đã khoanh vùng rõ nguyên nhân để tối ưu ở `v1.2`.
- **Visualization**: `acceptance-summary-table` (`table/metric_table` 4 cột × 9 dòng tổng kết nghiệm thu toàn hệ thống).
- **Native-ready**: `acceptance-summary-table=yes`
- **Content**:
  - Kicker: `ĐỐI CHIẾU NGHIỆM THU • TUẦN DỰ PHÒNG (22/12/2026)`
  - Cột: `Hạng mục` | `Phạm vi & Tiêu chí` | `Kết quả kiểm chứng thực tế` | `Đánh giá`
  - 9 hàng:
    1. **Hợp đồng OpenAPI 3.0.3** | 48 paths, 21 schemas, ErrorResponse | Spectral 0 errors, 145/145 Fuzz (0 lỗi 5xx) | **Đạt**
    2. **Kiểm thử Chức năng (35 UC)** | EP/BVA, Backend, Frontend, AI Python | 41/41 EP/BVA, 54 BE, 27 FE, 64 AI PASS; vá 4 BVA bugs | **Đạt**
    3. **Tích hợp & Chaos Resilience** | Newman E2E, Fault Isolation, DB outage | 51/51 Newman PASS, AI Chaos MTTR = 16 ms | **Đạt**
    4. **Bảo mật & DevSecOps CI** | 4 trụ cột, RBAC 3 tầng, Gitleaks/Trivy | 9/9 Security PASS, 0 IDOR, 0 secret leaks | **Vượt phạm vi**
    5. **AI Vision Virtual Try-On** | 3 thế hệ model, GPU live, Cache SHA-256 | CatVTON RTX 3050 live, Cache ~1,230×, Chunking 3.6× | **Vượt phạm vi**
    6. **Hiệu năng Local Baseline** | Ma trận 3 lượt + 5 kịch bản chuẩn | 877,553 req (0 lỗi), Breakpoint 1,738 RPS, Backoff -82.2% | **Đạt**
    7. **Hiệu năng Production Locust** | Vercel Serverless + Supabase PG thật | Load 10 VU 0% lỗi; Stress 30 VU 0.44% sau vá `pg.Pool` | **Đạt**
    8. **API Lifecycle v1 → v2** | RFC 8594 Dual-run, Deprecation, Sunset | Đủ headers v1, theo dõi metric v1/v2 trên Grafana | **Mở rộng**
    9. **Giám sát 4 Golden Signals** | Prometheus, Grafana 10 panels, Kuma | Target UP, Uptime 98.58%, phát hiện thực chứng `p95` cold start | **Cần tối ưu v1.2**

## X. Speaker Notes Requirements

- **Generation**: enabled
- **Filename**: match each SVG filename under `notes/`
- **Content**: Tóm lược lập luận thuyết trình tự nhiên theo đúng số liệu thực đo trên từng slide, bổ sung ngữ cảnh kết nối giữa các phần kiến trúc, kiểm thử và vận hành để người trình bày bảo vệ trôi chảy trong 10–15 phút.
- **Total duration**: 12 phút (trung bình ~1 phút/slide)
- **Notes style**: formal, trực diện kỹ thuật, giàu bằng chứng số liệu
- **Presentation purpose**: Trình bày báo cáo tổng kết tuần dự phòng cho hệ thống FORME° Studio (Nhóm 8) trước hội đồng môn Kiến trúc Hướng Dịch vụ (SOA).
