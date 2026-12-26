<!-- ppt-master-schema: spec-lock/v1 -->
# Execution Lock

## canvas
- format: PPT 16:9
- viewBox: 0 0 1280 720

## communication
- primary_language: vi-VN
- audience: Giảng viên môn Kiến trúc Hướng Dịch vụ (SOA) và hội đồng đánh giá đồ án cuối kỳ
- objective: Trình bày báo cáo tổng kết tuần dự phòng FORME° Studio (Nhóm 8) để hội đồng xác nhận kiến trúc SOA 5 phân hệ, 100% kiểm thử chức năng/tích hợp/bảo mật, bằng chứng hiệu năng & giám sát 4 Golden Signals và tư duy đánh đổi kiến trúc.
- core_message: FORME° Studio hoàn thiện kiến trúc SOA 5 phân hệ kết hợp AI Vision GPU độc lập, đạt 100% pass kiểm thử chức năng/hợp đồng/bảo mật, xử lý >1 triệu request hiệu năng với 0 lỗi 5xx ở Baseline và vận hành live có giám sát Prometheus/Grafana/Uptime Kuma.
- consumption_mode: balanced

## mode
- mode: custom
- mode_references: briefing, pyramid
- mode_behavior: Kết hợp briefing làm khung trình bày đầy đủ số liệu kiểm thử, kiến trúc và vận hành để dễ tra cứu theo từng chủ đề, cùng pyramid cho các trang chốt hiệu năng, đánh đổi kiến trúc và bảng nghiệm thu cuối để khẳng định kết luận bằng chứng cứ thực đo.

## visual_style
- visual_style: custom
- visual_style_references: swiss-minimal, soft-rounded
- visual_style_behavior: Kết hợp swiss-minimal làm hệ lưới chính xác, khoảng trắng rộng, bảng tối giản kẻ ngang mảnh và phân cấp chữ rõ ràng; soft-rounded cho thẻ nội dung nền xám lạnh bo góc nhẹ, thanh tiến độ bo tròn và huy hiệu icon đồng nhất. Bìa trang 1 dùng nền Navy tối sâu với thanh nhấn Indigo ngắn, toàn bộ trang nội dung giữ nền trắng phẳng tinh gọn, không đổ bóng nặng hay trang trí thừa.

## colors
- background: #FFFFFF
- secondary_bg: #F6F8FB
- primary: #4F46E5
- accent: #059669
- secondary_accent: #0E1528
- body_text: #0F172A
- secondary_text: #475569
- divider: #E2E8F0
- warning: #D97706
- info: #0284C7
- violet: #7C3AED

## typography
- font_family: Segoe UI, sans-serif
- title_family: Segoe UI, sans-serif
- body_family: Segoe UI, sans-serif
- kicker_family: Consolas, monospace
- cover_title: 54
- title: 38
- subtitle: 30
- body: 22
- annotation: 18
- kicker: 14
- table_cell: 16

## icons
- library: tabler-filled
- inventory: tabler-filled/shield-check, tabler-filled/sparkles, tabler-filled/stack-2, tabler-filled/bolt, tabler-filled/gauge, tabler-filled/shield-lock, tabler-filled/chart-area-line, tabler-filled/cloud-computing, tabler-filled/clock, tabler-filled/bell-ringing, tabler-filled/database, tabler-filled/key

## page_rhythm
- P01: anchor
- P02: dense
- P03: dense
- P04: breathing
- P05: dense
- P06: dense
- P07: breathing
- P08: dense
- P09: breathing
- P10: dense
- P11: breathing
- P12: anchor

## page_visualizations
- P02: chart/column_chart
- P10: table/record_table
- P12: table/metric_table

## pptx_structure
- mode: flat

## forbidden
- `mask`, `<style>`, `class`, external CSS, `<foreignObject>`, `textPath`, `@font-face`, `<animate*>`, `<set>`, `<script>` / event attributes, `<iframe>`
- HTML named entities in text; write typography as raw Unicode and escape XML reserved characters
