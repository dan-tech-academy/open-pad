<div align="center">

<img src="public/favicon.svg" width="72" alt="Open Pad" />

# Open Pad

**Order tại bàn bằng mã QR cho quán ăn nhỏ. Mã nguồn mở, tự host, miễn phí.**

[![CI](https://github.com/dan-tech-academy/open-pad/actions/workflows/ci.yml/badge.svg)](https://github.com/dan-tech-academy/open-pad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-e8590c.svg)](LICENSE)
![100% web](https://img.shields.io/badge/n%E1%BB%81n%20t%E1%BA%A3ng-100%25%20web-e8590c)
![Cloudflare Workers](https://img.shields.io/badge/ch%E1%BA%A1y%20tr%C3%AAn-Cloudflare%20Workers-f38020)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dan-tech-academy/open-pad)

</div>

Khách quét mã QR trên bàn, chọn món trên điện thoại, bấm gửi. Order hiện ngay trên màn hình của phục vụ kèm số bàn. Phục vụ mang món ra. Hết.

Không có app để cài, không có máy chủ đặt tại quán, không có phí thuê bao.

| Khách chọn món | Giỏ hàng | Theo dõi order |
|---|---|---|
| ![Menu trên điện thoại](docs/screenshots/guest-menu.png) | ![Giỏ hàng](docs/screenshots/guest-cart.png) | ![Order đã mang ra](docs/screenshots/guest-served.png) |

## Mục lục

- [Open Pad làm gì](#open-pad-làm-gì)
- [Open Pad không làm gì](#open-pad-không-làm-gì)
- [Ảnh chụp màn hình](#ảnh-chụp-màn-hình)
- [Cài đặt cho quán](#cài-đặt-cho-quán)
- [Dùng hằng ngày](#dùng-hằng-ngày)
- [Chạy trên máy để phát triển](#chạy-trên-máy-để-phát-triển)
- [Kiến trúc](#kiến-trúc)
- [Bảo mật](#bảo-mật)
- [Giới hạn đã biết](#giới-hạn-đã-biết)
- [Giấy phép](#giấy-phép)

## Open Pad làm gì

Ba việc, cho ba người:

| Ai | Dùng gì | Làm được gì |
|---|---|---|
| **Khách** | Trình duyệt điện thoại, không cài đặt, không đăng nhập | Quét QR, xem menu theo danh mục, chọn món và số lượng, ghi chú, gửi order, gọi thêm, xem món nào đã được mang ra và tổng tiền |
| **Phục vụ** | Web trên điện thoại hoặc tablet, đăng nhập bằng mã PIN | Thấy order mới theo bàn trong khoảng 3 giây kèm âm báo, đánh dấu đã mang ra, xem tổng tiền của bàn, đóng bàn khi khách về |
| **Chủ quán** | Web, đăng nhập bằng mật khẩu | Quản lý danh mục và món (tên, giá, mô tả, ảnh, còn hay hết), quản lý bàn, in mã QR cho từng bàn, đổi mã PIN và mật khẩu |

## Open Pad không làm gì

Open Pad cố ý nhỏ. Những thứ sau **không có** và chưa có kế hoạch làm:

- App iOS/Android.
- Thanh toán online, VietQR, in bill, máy in nhiệt. Quán thu tiền theo cách đang làm, Open Pad chỉ hiện tổng tiền.
- Màn hình bếp riêng, topping, khuyến mãi, tách và gộp bill.
- Báo cáo doanh thu, chia ca, tồn kho, nhiều chi nhánh.
- Giao hàng, đặt bàn trước, tích điểm.

Chi tiết phạm vi: [docs/SCOPE.md](docs/SCOPE.md).

## Ảnh chụp màn hình

Tất cả ảnh dưới đây chụp từ bản build production chạy thật, không phải bản thiết kế.

**Màn hình phục vụ.** Bàn có order đang chờ được viền cam và xếp lên đầu.

![Màn hình phục vụ](docs/screenshots/staff-board.png)

**Quản lý menu.** Gạt "Còn món" để báo hết món ngay lập tức.

![Quản lý menu](docs/screenshots/admin-menu.png)

**Bàn và mã QR.** Bấm "In tất cả mã QR" để in ra giấy, cắt và dán lên bàn.

![Bàn và mã QR](docs/screenshots/admin-tables.png)

| Thiết lập lần đầu | Phục vụ trên điện thoại |
|---|---|
| ![Thiết lập](docs/screenshots/setup.png) | ![Phục vụ trên điện thoại](docs/screenshots/staff-mobile.png) |

## Cài đặt cho quán

Open Pad chạy trên [Cloudflare Workers](https://workers.cloudflare.com/). Gói miễn phí của Cloudflare (100.000 lượt truy cập mỗi ngày) đủ cho một quán nhỏ.

### Cách 1: nút Deploy

1. Tạo tài khoản Cloudflare miễn phí.
2. Bấm nút **Deploy to Cloudflare** ở đầu trang này và làm theo hướng dẫn.
3. Mở địa chỉ `https://open-pad.<tên-bạn>.workers.dev` mà Cloudflare cấp.

### Cách 2: dòng lệnh

Cần Node.js 22 trở lên.

```bash
git clone https://github.com/dan-tech-academy/open-pad.git
cd open-pad
npm install
npx wrangler login
npm run deploy
```

Lần deploy đầu tiên Wrangler tự tạo cơ sở dữ liệu D1. Không cần chạy migration, không cần cấu hình secret: Open Pad tự tạo bảng ở lần truy cập đầu tiên.

### Thiết lập lần đầu

Mở trang web vừa deploy. Open Pad hỏi ba thứ: tên quán, mật khẩu quản lý, mã PIN cho phục vụ. Làm ngay sau khi deploy, vì người đầu tiên mở trang là người đặt mật khẩu.

Sau đó:

1. Vào **Menu**, tạo danh mục rồi thêm món.
2. Vào **Bàn và mã QR**, thêm bàn, bấm **In tất cả mã QR**, dán lên bàn.
3. Mở `/staff` trên điện thoại hoặc tablet của phục vụ, nhập mã PIN.

## Dùng hằng ngày

| Địa chỉ | Dành cho |
|---|---|
| `/admin` | Chủ quán |
| `/staff` | Phục vụ |
| `/t/<mã>` | Khách (địa chỉ nằm trong mã QR của từng bàn) |

- **Hết món:** vào Menu, bỏ tích "Còn món". Khách thấy ngay nhãn "Hết món" và không đặt được.
- **Khách về:** phục vụ bấm **Đóng bàn**. Lượt khách sau quét cùng mã QR sẽ bắt đầu với hóa đơn trống.
- **Mã QR bị lộ hoặc bị phá:** vào Bàn và mã QR, bấm **Đổi mã**, in lại mã mới cho bàn đó.
- **Âm báo:** bật trên màn hình phục vụ. Trình duyệt chỉ cho phát tiếng sau khi người dùng đã chạm vào trang ít nhất một lần.

## Chạy trên máy để phát triển

```bash
npm install
npm run dev        # http://localhost:5173, dùng D1 giả lập cục bộ
npm test           # test API, chạy trong runtime Workers với D1 cục bộ
npm run build      # kiểm tra kiểu và build
npm run cf-typegen # sinh lại kiểu sau khi sửa wrangler.jsonc
```

Xóa dữ liệu thử: xóa thư mục `.wrangler/state`.

## Kiến trúc

```
src/      Giao diện React (khách, phục vụ, quản lý) build bằng Vite
worker/   API Hono chạy trên Cloudflare Workers
            index.ts   toàn bộ route
            schema.ts  lược đồ D1, tự áp dụng ở lần chạy đầu
```

- **Một Worker duy nhất** phục vụ cả giao diện tĩnh và API `/api/*`.
- **Một cơ sở dữ liệu D1** chứa mọi thứ, kể cả ảnh món. Ảnh được thu nhỏ còn tối đa 800px ngay trên trình duyệt trước khi tải lên.
- **Cập nhật gần thời gian thực bằng polling:** màn hình phục vụ hỏi máy chủ 3 giây một lần, trang của khách 6 giây một lần, và dừng khi tab bị ẩn. Không dùng WebSocket để hệ thống đơn giản và vừa gói miễn phí.
- **Giá được chốt lúc đặt:** order lưu tên và giá của món tại thời điểm gửi, sửa menu sau đó không làm đổi hóa đơn đang mở.
- **Mỗi quán một bản deploy riêng.** Không multi-tenant.

## Bảo mật

- Mật khẩu và mã PIN lưu dạng băm PBKDF2-SHA256 có salt.
- Sai 8 lần liên tiếp thì khóa đăng nhập vai trò đó 5 phút.
- Phiên đăng nhập là cookie `HttpOnly`, `SameSite=Lax`, có `Secure` khi chạy HTTPS. Yêu cầu ghi từ nguồn khác bị từ chối.
- Mỗi bàn có một mã ngẫu nhiên trong QR. Ai có mã đều gửi được order cho bàn đó, nên phục vụ vẫn là người kiểm tra cuối cùng trước khi mang món.

## Giới hạn đã biết

- Cần internet. Mất mạng thì không order được.
- Không chống spam order ngoài việc đổi mã QR của bàn.
- Test tự động (`npm test`) phủ API: thiết lập, đăng nhập, order, phục vụ, quản lý. Giao diện chưa có test tự động, mới được kiểm tra bằng tay trên trình duyệt thật.
- `npm run deploy` đã chạy được trên Cloudflare thật (Worker và D1 tự tạo). Riêng nút Deploy to Cloudflare thì chưa được thử.
- Giao diện chỉ có tiếng Việt.

## Giấy phép

[MIT](LICENSE)
