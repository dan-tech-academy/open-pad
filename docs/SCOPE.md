# Open Pad: Use case và phạm vi

> Trạng thái: đã chốt cho v1.

## 1. Định vị

Open Pad là công cụ order tại bàn bằng QR, mã nguồn mở, chạy online, dành cho quán ăn và cửa hàng ăn uống nhỏ.

Quán chỉ cần ba việc:

1. Một nơi quản lý danh mục và món ăn.
2. Khách ở mỗi bàn tự order đúng món.
3. Phục vụ thấy order và mang món ra.

**Nền tảng: 100% web.** Khách dùng mobile web. Chủ quán và phục vụ dùng web trên điện thoại, tablet hoặc máy tính. Không có app native.

**Triển khai: online.** Không chạy trong mạng nội bộ, không cần máy chủ đặt tại quán.

## 2. Vai trò và use case

| Vai trò | Giao diện | Use case |
|---|---|---|
| Khách | Mobile web, không cài đặt, không đăng nhập | Quét QR trên bàn, xem menu, chọn món và số lượng, ghi chú, gửi order, gọi thêm món |
| Phục vụ | Web trên điện thoại hoặc tablet | Thấy order mới theo bàn ngay lập tức (có âm báo), đánh dấu đã mang ra, xem tổng tiền của bàn, đóng bàn khi khách về |
| Chủ quán | Web | Đăng nhập, quản lý danh mục và món (tên, giá, ảnh, còn hay hết), quản lý bàn, in mã QR cho từng bàn |

## 3. Phạm vi

### Có trong v1

- Đăng nhập cho chủ quán và phục vụ (một mật khẩu quản trị, một mã PIN cho phục vụ).
- Quản lý danh mục: thêm, sửa, xóa, sắp xếp.
- Quản lý món: tên, giá, ảnh, mô tả, bật tắt "hết món".
- Quản lý bàn và sinh mã QR để in.
- Trang menu và giỏ hàng cho khách trên mobile web.
- Màn hình order cho phục vụ, cập nhật tức thì.
- Tổng tiền theo bàn và đóng bàn.
- Giao diện tiếng Việt.

### Không làm

- App native iOS/Android.
- Chạy trong mạng nội bộ, chạy khi mất internet.
- Thanh toán online, VietQR, in bill, máy in nhiệt.
- Màn hình bếp riêng, chia khu vực chế biến.
- Tùy chọn món và topping, khuyến mãi, tách và gộp bill.
- Báo cáo doanh thu, chia ca, tồn kho.
- Phân quyền chi tiết, nhiều chi nhánh.
- Giao hàng, đặt bàn trước, tích điểm.

Các mục trên chỉ xem xét lại khi có quán dùng thật yêu cầu.

## 4. Luồng chính

1. Chủ quán tạo danh mục, món, bàn và in QR dán lên bàn.
2. Khách quét QR, chọn món, bấm gửi.
3. Order hiện ngay trên màn hình phục vụ kèm số bàn.
4. Phục vụ mang món ra và đánh dấu đã mang.
5. Khách về, phục vụ xem tổng tiền, thu tiền theo cách quán đang làm, rồi đóng bàn.

## 5. Kiến trúc đề xuất

- Một web app TypeScript duy nhất (giao diện và API chung một dự án).
- Chạy trên Cloudflare (Workers + D1 cho cả dữ liệu và ảnh món, không cần dịch vụ nào khác): gói miễn phí đủ cho một quán nhỏ, không có máy chủ nào phải bảo trì.
- Triển khai bằng một nút "Deploy to Cloudflare" trong README.
- Mỗi quán một bản triển khai riêng, dữ liệu thuộc về quán.
- Giấy phép: MIT.

