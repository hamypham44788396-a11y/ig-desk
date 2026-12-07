# IG Desk Web — 1.6.14

Phiên bản này chạy bằng phiên Instagram đang đăng nhập trong Chrome. Mở IG Desk, chọn giờ bắt đầu, khoảng cách và sai số rồi bấm Chạy. Giữ thanh bên mở để bộ lịch hoạt động.

Lịch và bản nháp lưu trong Chrome profile. Sau lỗi trước khi gửi, bấm **Tiếp tục lô** để dùng lại đúng lịch đã lưu, không tính lại sai số. Tab đã đóng được tạo lại; lỗi bộ chọn media được thử lại một lần bằng tab mới. Lỗi sau bước gửi yêu cầu đối soát để tránh đăng trùng.

Reload tiện ích tại đúng thư mục đã cài giữ dữ liệu. Không gỡ tiện ích rồi cài lại, vì Chrome sẽ xóa bộ nhớ của tiện ích. Lịch đang chờ được phục hồi khi mở thanh bên. Reload giữa bước soạn sẽ tạm dừng và cho phép tiếp tục; bài đã đánh dấu gửi không tự gửi lại. Các bản cũ chưa lưu khoảng cách/sai số không thể khôi phục chính xác hai ô đó, nhưng các mốc giờ từng bài đã lưu vẫn được giữ.

Kiểm thử hồi quy (không đăng thật): `node regression.test.mjs`.

## IG Desk

Khi lượt quét kết thúc và có nội dung đọc được, kho **IG Desk** tự thay bằng lô mới, gồm caption, link nguồn, media theo thứ tự và lỗi đọc. Bản nháp và caption chỉnh tay của lô trước được thay thế. Lượt quét rỗng giữ kho hiện tại. Dấu đã gửi và đã chia sẻ được lưu riêng để đối soát khi bài cũ xuất hiện lại.

Kho lưu URL media trong bộ nhớ của extension. Link CDN Instagram có thể hết hạn.

### Đăng và lên lịch

Phần API bên dưới là mô-đun dùng chung dành cho biến thể IG Desk API; giao diện Web dùng phiên đăng nhập Chrome và không yêu cầu access token.

Ảnh đơn, video đơn dạng Reel và album ảnh/video được gửi qua Instagram API. Meta đọc trực tiếp URL media khi xử lý. Link hết hạn, ảnh sai định dạng hoặc media Meta không truy cập được sẽ báo lỗi. Lịch dùng múi giờ của máy, được lưu trong Chrome và chạy khi Chrome đang hoạt động. Giữ máy thức và có mạng đến khi mục **Lịch đăng** báo đã đăng. Thời gian thực tế có thể muộn hơn giờ đã chọn vì Instagram xử lý media. Sau khi API trả mã bài, extension thử lấy permalink. Lượt chưa rõ kết quả cần đối soát trước khi tạo lại.

Chrome 116 trở lên. Bấm biểu tượng **Instagram Reader** để mở thanh bên cạnh tab hiện tại. Thanh bên tự điền link nếu tab đang mở là một profile Instagram. Chọn số bài, bấm **Quét cả lô**, rồi bấm **Copy** khi xong.

Khi tab hiện tại đang ở đúng profile, extension cuộn lưới tại đó. Khi cần mở link khác để lấy caption và media, nó dùng một tab nền, giữ tiêu điểm ở tab bạn đang xem và đóng tab nền khi kết thúc. Giữ thanh bên mở trong khi quét.

## Quét cả lô

Mở extension, nhập link Instagram và số bài (mặc định james_7070, 40 bài), rồi bấm **Quét cả lô**. Giữ cửa sổ điều khiển mở. Extension dùng một tab riêng trong cùng Chrome profile để cuộn lưới và lần lượt đọc từng bài. Dùng profile Chrome có quyền xem nội dung. Chrome có thể hiện yêu cầu quyền mới sau khi tải lại extension.

Kết quả quét nằm trong thanh bên để Copy hoặc xuất Google Docs. Bài được tính là đủ khi xác minh được caption và số mục media đọc được. Dùng nút Dừng để hoàn tất bài hiện tại.

## Xuất Google Docs cho FB Desk

Lấy ID của Instagram Reader tại chrome://extensions. Trong Google Cloud, bật Google Docs API và tạo OAuth Client ID loại Chrome Extension cho đúng ID này. Chạy `./configure-drive.ps1 -ClientId '<client-id>'` trong thư mục extension rồi tải lại. Nếu ứng dụng OAuth đang ở chế độ Testing, thêm tài khoản Google sẽ xuất tài liệu vào danh sách test users.

Sau khi quét lô, bấm **Xuất Google Docs cho FB Desk** và cấp quyền trong Chrome. Dùng link tài liệu vừa tạo làm nguồn đầu vào của FB Desk. Tài liệu dùng tiêu đề Bài n, Mã nguồn, các trường caption, ảnh nhúng và dòng Video theo thứ tự album. Mục bình luận để trống vì lượt quét này chỉ đọc bài. Nhật ký thiếu dữ liệu nằm ở cuối tài liệu.

Google Docs phải đọc được link ảnh để nhúng. Nếu link video Instagram hết hạn, quét lại để lấy link mới.

## Cài extension

Mở chrome://extensions, bật Chế độ dành cho nhà phát triển, chọn Tải tiện ích đã giải nén rồi chọn thư mục chứa manifest.json. Nếu đã cài bản cũ, bấm Tải lại.


Lõi DOM được trích từ extension/research/instagram.mjs tại commit c3f50d57cadd2bef18a4480f50165360c861a671. Không cần dashboard, DB hay mã profile SeedingSys.
