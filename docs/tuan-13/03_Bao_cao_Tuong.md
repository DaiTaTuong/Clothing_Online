# Báo cáo phần việc của Nguyễn Xuân Tường tuần 13

Ngày cập nhật: 29/11/2026. Phạm vi: Tu1–Tu4 trong `docs/Tasks_SOA.md`, gồm Catalog/Search/Cart, Shop và tích hợp Chatbot → Phòng thử đồ → Giỏ hàng.

Phần chức năng và kiểm thử của Tường đã hoàn thiện theo phạm vi dưới đây. Catalog hiện có 17 sản phẩm và ảnh dùng làm dữ liệu demo; không bổ sung sản phẩm chỉ để đạt con số 24 của kế hoạch ban đầu. Catalog vẫn lấy từ `data/catalog.mjs`, còn giỏ hàng và phiên được lưu trong SQLite. Đây là hệ thống minh họa nghiệp vụ, chưa có thanh toán.

## Tiến độ theo phân công

| Mã việc | Kết quả bàn giao | Trạng thái |
| --- | --- | --- |
| Tu1 | API danh mục, chi tiết, gợi ý, tìm kiếm; kiểm tra bộ lọc và phân trang; giỏ hàng kiểm tra sản phẩm/size/tổng số lượng; đặc tả OpenAPI | Hoàn thành và kiểm thử |
| Tu2 | Shop gọi API thật; lọc tông da, dịp, ngân sách, size; xếp hạng theo hồ sơ; sắp xếp; tải thêm từng trang; thử từng sản phẩm | Hoàn thành và kiểm thử |
| Tu3 | Chatbot chuyển danh sách sản phẩm qua `?items=...`; phòng thử nạp slot; chọn size từng món; thêm cả set trong một yêu cầu và một lần ghi giỏ | Hoàn thành và kiểm thử |
| Tu4 | Kiểm thử API, tồn kho, dữ liệu sai, hai yêu cầu đồng thời; responsive Shop/Cart/Account; luồng K08 và K09 | Hoàn thành và kiểm thử |
| Báo cáo và demo | Báo cáo thay đổi, hướng dẫn chạy lại, nội dung ghép slide và lời dẫn demo trong tài liệu này | Sẵn sàng ghép vào tài liệu nhóm |

## Thay đổi và mục đích

| Tệp | Thay đổi | Mục đích |
| --- | --- | --- |
| `backend/src/routes/catalog-cart.routes.mjs` | Chuẩn hóa bộ lọc; trả `422 INVALID_FILTER` khi giá trị sai; thống nhất phân trang cho danh mục/tìm kiếm/gợi ý; bổ sung `limit`, `total`, `page`, `hasMore` | Kết quả API rõ ràng, không âm thầm bỏ qua tham số sai; Shop có thể tải từng trang từ server |
| Cùng router Catalog/Cart | `POST /api/cart/items` nhận món lẻ hoặc `{items:[...]}`; kiểm tra tất cả dòng trên bản sao, cộng dồn theo sản phẩm + size rồi mới ghi | Một món sai hoặc vượt tồn kho không làm giỏ bị thêm dở dang; vẫn tương thích thao tác thêm lẻ |
| `frontend/src/features/shop/Shop.jsx` | Gọi từng trang 8 kết quả; hủy yêu cầu cũ khi đổi bộ lọc; xử lý tải thêm, lỗi và thử lại; xóa bộ lọc | Danh sách và số lượng khớp API; không nối kết quả cũ vào tìm kiếm mới |
| `frontend/src/components/ui/index.jsx` | Thêm chọn ngân sách, size còn hàng; giữ thẻ sản phẩm và các nút thao tác khi ảnh tải lỗi | Hoàn thiện tìm kiếm; lỗi ảnh demo không làm biến mất sản phẩm |
| `frontend/src/styles.css` | Cho bộ lọc xuống dòng; bố trí các ô lọc phù hợp màn hình nhỏ; định dạng ảnh thay thế | Shop dùng được trên desktop/tablet/điện thoại, không tràn ngang |
| `frontend/src/app/App.jsx` | Thêm callback gửi cả set trong một request và cập nhật giỏ từ phản hồi server | Tránh gửi từng món, cập nhật số lượng và tổng tiền đồng bộ |
| `frontend/src/features/fitting-room/Fitting.jsx` | Gửi set với size đã chọn; chống bấm lặp; hiển thị lỗi tồn kho tại chỗ; hủy tác vụ khôi phục cũ khi điều hướng | Tích hợp Shop/Chat/Cart ổn định |
| Cùng giao diện phòng thử | Ưu tiên bộ đồ thuộc `look`; lịch sử điều hướng về cùng luồng khôi phục; mở lại đúng ảnh nền trắng và ảnh kết quả; hỗ trợ nạp lại cùng lượt thử | Hoàn thiện K08; không dùng ảnh kết quả làm ảnh trước khi thử |
| `backend/src/modules/tryon/jobs.mjs` | Lưu ảnh nguồn Bước 1, framing và engine cùng lượt thử; trả `sourceImageUrl`; gia hạn TTL ảnh nguồn khi lưu | Khôi phục được Before/After sau khi đổi trang, tải lại hoặc đăng nhập |
| `backend/src/routes/ai-vision.routes.mjs` | Kiểm tra ảnh nguồn, truyền ảnh nguồn cho lớp lưu trữ ở các nhánh xử lý; tăng phiên bản cache; lưu danh sách món được hỗ trợ bởi khung hình | Lượt thử mới có đủ dữ liệu để khôi phục; tránh dùng cache cũ thiếu ảnh nguồn |
| `backend/src/server.mjs` | Chuyển quyền sở hữu ảnh nguồn khi gộp lượt thử khách đã lưu vào tài khoản | Giữ được ảnh trước/sau sau đăng ký; vẫn kiểm tra owner và TTL |
| `docs/api/02-catalog-cart.json` | Mô tả đầy đủ bộ lọc, phân trang, kết quả và thêm cả set; có ví dụ request | Dùng Swagger để xem và demo đúng hợp đồng Catalog/Cart |
| `docs/api/04-media-tryon-jobs.json` | Bổ sung ba trường của lượt thử: `sourceImageUrl`, `framing`, `engine` | Đồng bộ dữ liệu khôi phục lịch sử với API |
| `docs/api/openapi.json` | Xuất lại đặc tả hợp nhất | Swagger có dữ liệu mới; giữ nguyên 25 paths, không thêm route riêng cho set |
| `docs/postman/FORME_Studio_API.postman_collection.json` | Thêm 7 request cho Tường: phân trang, lọc, tham số sai, thêm set và kiểm tra giỏ không đổi khi lỗi | Có kịch bản Postman để kiểm tra và trình bày; dùng phiên demo mới khi chạy các ca thêm hàng |
| `tests/catalog-cart.test.mjs` | Bổ sung kiểm thử nghiệp vụ cho lọc/phân trang, giỏ theo size, batch, tồn kho, đồng thời, khôi phục/owner/TTL | Ngăn lỗi làm sai giỏ và dữ liệu lịch sử |
| `scripts/browser-smoke.mjs` | Thay các bước dùng sản phẩm/giao diện cũ bằng luồng UI hiện tại; kiểm tra ba viewport; xuất ảnh và JSON kết quả | Có kiểm thử E2E chạy lại được cho Tu4, K08 và K09 |
| `README.md` | Sửa liên kết Tasks và thêm liên kết báo cáo này | Dễ tìm phân công và bàn giao mới |

## Kết quả kiểm chứng

- `npm.cmd test`: **15/15 PASS**, không lỗi. Bao gồm bộ test cũ và các ca mới của Tường.
- `npm.cmd run build`: **PASS**.
- `npm.cmd run test:browser`: **PASS**, Chromium trên Chrome; viewport **1440, 768 và 390 px**, không phát sinh lỗi JavaScript trên trang.
- **K09:** nhập yêu cầu phối set → bấm “Phối cả set này” → đúng sản phẩm trong slot → chọn size → thêm đủ set và tính đúng tổng tiền.
- **K08:** lưu lượt thử → mở từ lịch sử hoặc tài khoản → tải lại trang → khôi phục đúng set và hai ảnh riêng biệt → kéo thanh so sánh; tải PNG 768 × 1024.
- Giỏ hàng: thêm lẻ, cộng dồn theo size, tăng/giảm/xóa; batch có dòng lỗi không thay đổi bất kỳ dòng nào; yêu cầu đồng thời không vượt tồn kho; hai phiên không đọc được giỏ/ảnh của nhau.
- Bộ lọc: phân trang không lặp sản phẩm; giá/size/sắp xếp; truy vấn rỗng; tham số sai trả 422; tìm kiếm lỗi có nút thử lại; ảnh sản phẩm lỗi vẫn giữ được thẻ và liên kết thử đồ.
- Responsive: Shop, hộp chọn size, Cart và Account ở 390/768 px không tràn ngang; giỏ khách được giữ khi đăng ký.

Ảnh kiểm thử và log được tạo trong `.runtime/qa/`: `shop-desktop.png`, `chat-desktop.png`, `fitting-desktop.png`, `cart-desktop.png`, các ảnh `shop/cart/account-390.png`, `shop/cart/account-768.png` và `browser-results.json`. Thư mục này là kết quả cục bộ, được tạo lại khi chạy browser test. Bản sao JSON bằng chứng được lưu tại `docs/tuan-13/tuong-browser-results.json`.

Các bài kiểm thử chạy trên SQLite trong bộ nhớ; không thay đổi database đang dùng. Kiểm thử ảnh dùng ảnh tổng hợp và cơ chế fallback ở Gateway để kiểm chứng luồng tích hợp, lưu/khôi phục và kích thước PNG. Kết quả này không đánh giá chất lượng thử đồ LoRA/GPU hoặc khả năng nhận diện người trên ảnh thật. Postman đã được bổ sung kịch bản; các request Postman chưa được chạy bằng Postman/Newman trong đợt này, hành vi tương ứng được kiểm chứng bằng automated API tests.

Các lượt thử cũ chưa lưu ảnh nguồn vẫn mở được ảnh kết quả và set đồ; chức năng so sánh bị vô hiệu hóa khi thiếu ảnh trước. Lượt thử mới lưu cả hai ảnh, cùng owner và thời hạn lưu giữ. Mô hình dữ liệu không cần migration vì metadata nằm trong JSON payload hiện có.

## Cách chạy lại

```powershell
npm.cmd test
npm.cmd run openapi:export
npm.cmd run build
npm.cmd run test:browser
```

Browser test dùng bản build mới nhất, nên cần build trước khi chạy. Đặt `PLAYWRIGHT_CHANNEL=msedge` nếu muốn chạy bằng Edge. Chạy web bằng `npm.cmd run dev`, rồi mở `http://127.0.0.1:5173` và `/api/docs`.

## Kịch bản demo phần Tường khoảng 3 phút

1. Giới thiệu: “Em là Nguyễn Xuân Tường, phụ trách Catalog/Search/Cart API, giao diện Shop và nối luồng tư vấn sang thử đồ. Sản phẩm và hình ảnh là dữ liệu demo để trình diễn nghiệp vụ.”
2. Tại Shop: chọn ngân sách 500.000đ, size M, sắp xếp giá tăng dần; bỏ bộ lọc để xem danh sách và nút tải thêm. Mở chi tiết, chọn size và thêm một món vào giỏ.
3. Mở Stylist, nhập “Phối set đi làm dưới 1,2 triệu”, bấm “Phối cả set này”. Chỉ ra các slot và chọn size từng món; bấm thêm cả bộ và mở giỏ để đối chiếu số lượng/tổng tiền.
4. Tại Swagger: trình bày body `{items:[...]}` của `POST /api/cart/items`. Gửi một set có size không hợp lệ, thấy lỗi 422 rồi lấy lại giỏ để chứng minh không có món nào được thêm dở dang.
5. Mở một lượt thử mới đã lưu từ tài khoản, xem set và Before/After. Nêu rõ ảnh trước được lưu cùng lượt thử và kiểm tra quyền sở hữu giống ảnh kết quả.
6. Chốt bằng kết quả test API, build và kiểm thử responsive; chuyển phần giải thích AI chuyên sâu cho thành viên phụ trách.

## Nội dung sẵn để ghép slide

| Slide phần Tường | Nội dung chính | Minh họa |
| --- | --- | --- |
| Phạm vi và nghiệp vụ | Catalog dữ liệu demo, tìm kiếm cá nhân hóa, giỏ theo size; Shop → Chatbot → Phòng thử → Cart | Ảnh Shop và sơ đồ luồng ngắn |
| API Catalog và Cart | Lọc/phân trang; món lẻ và batch cùng endpoint; lỗi 422; kiểm tra tồn kho trước một lần ghi | Swagger và ví dụ set lỗi không đổi giỏ |
| Tích hợp giao diện | `?items=...`, slot, size, tổng tiền; khôi phục lượt thử có hai ảnh | Ảnh Chat/Cart/Before–After |
| Kiểm chứng | 15/15 tests, build PASS, browser PASS 1440/768/390; K08/K09 | Log và ảnh responsive |

Đây là phần đóng góp có thể ghép vào báo cáo/slide chung tuần 13. Các chỉ số huấn luyện AI, chất lượng ảnh thật và kết quả chuyên môn của các thành viên khác cần lấy từ phần bàn giao của từng người trước khi chốt báo cáo toàn nhóm.
