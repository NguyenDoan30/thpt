# Cổng giáo viên trên GitHub Pages

Địa chỉ đã xuất bản: https://nguyendoan30.github.io/thpt/teacher-site/

Thư mục này chứa mã nguồn cổng giáo viên và được xuất bản trực tiếp từ nhánh `main` cùng website quản lý và cổng học sinh. `_config.yml` cho phép GitHub Pages phục vụ thư mục `teacher-site/`. Các đường dẫn CSS/JavaScript là tương đối để chạy đúng tại `/thpt/teacher-site/`.

Phiên đăng nhập giáo viên dùng khóa riêng `thpt-teacher-auth-v1`. Người dùng từ địa chỉ Sites cũ cần đăng nhập lại tại địa chỉ mới; dữ liệu thật vẫn nằm trong cùng Supabase, còn dữ liệu demo ở địa chỉ cũ không tự chuyển sang địa chỉ mới.

Hai website cùng dùng cấu hình Supabase công khai. Tài khoản quản lý cấp quyền cho tài khoản giáo viên qua các RPC trong `supabase/teacher-portal.sql`; không sao chép dữ liệu học sinh vào mã nguồn hoặc website tĩnh. Tính năng **Giao bài tập** dùng thêm bảng và RPC trong `supabase/teacher-homework.sql`; chạy script này sau `sync.sql` và `teacher-portal.sql` trước khi dùng tài khoản thật. Xem `supabase/teacher-portal.md` để biết phạm vi quyền và cách thiết lập.

Chạy lại toàn bộ `supabase/teacher-homework.sql` sau khi nâng cấp tính năng đính kèm: script bổ sung metadata và bucket Storage private `teacher-homework-files`, giới hạn 5 tệp/bài và 5 MiB/tệp. Giáo viên có thể thêm ảnh PNG/JPG/WebP/GIF hoặc tài liệu PDF, Word, Excel, PowerPoint, TXT; xem trước ảnh, bỏ đính kèm và tải tệp đã lưu. Quyền tệp thuộc riêng tác giả và kiểm tra phân công lớp/môn lúc đọc bài đã lưu. Không dùng URL công khai. Nếu chưa nâng cấp SQL/Storage, tài khoản thật sẽ nhận thông báo thiết lập thay vì báo lưu thành công.

Bản demo: https://nguyendoan30.github.io/thpt/teacher-site/?demo=1

Demo dùng dữ liệu mẫu. Có thể chỉnh sửa hồ sơ, thời khóa biểu, điểm và bài tập; thay đổi chỉ lưu trong trình duyệt hiện tại, không gửi lên Supabase.

## Đổi mật khẩu giáo viên

Trong **Hồ sơ của tôi → Đổi mật khẩu**, giáo viên phải nhập đúng mật khẩu cũ và nhập mật khẩu mới hai lần trùng nhau. Mật khẩu mới có ít nhất 8 ký tự, khác mật khẩu cũ và phải đáp ứng chính sách Supabase của nhà trường. Bản demo hiển thị biểu mẫu bị khóa.

`teacher-password.js` dùng cùng quy trình với cổng học sinh: xác minh mật khẩu cũ bằng một Auth client riêng chỉ lưu trong bộ nhớ, kiểm tra ID tài khoản, rồi cập nhật chính tài khoản đã xác minh với cả `password` và `current_password`. Không ghi mật khẩu vào localStorage, dữ liệu hồ sơ hoặc log. Đóng phiên xác minh bằng `signOut({scope:'local'})`; sau thành công, khóa cổng giáo viên, kết thúc phiên hiện tại và yêu cầu đăng nhập lại bằng mật khẩu mới. Không cần thay đổi SQL hoặc quyền dữ liệu.

Tự làm mới không thay thế biểu mẫu đang nhập. Các phản hồi cũ bị bỏ qua khi người dùng đăng xuất hoặc đổi tài khoản. Chạy `node --test tests/teacher-password.cjs` từ gốc repository để kiểm tra quy trình bằng Auth giả lập, không thay đổi mật khẩu thật. Khi cập nhật GitHub Pages, cần lưu đầy đủ `teacher-password.js`, `teacher-portal.js`, `teacher-portal.css`, `auth.js` và `index.html`.

Ảnh và tệp đính kèm demo lưu dưới dạng Blob trong IndexedDB; dữ liệu còn sau tải lại trang trong cùng trình duyệt và bị xóa khi xóa dữ liệu website. Không lưu tệp thật trong mã nguồn, GitHub hoặc bộ nhớ đồng bộ của nhà trường.

Trang chủ là màn hình mặc định khi đăng nhập hoặc mở demo, hiển thị lời chào, hai ô thống kê lớp giảng dạy và tiết dạy, cùng lối vào **Giao bài tập**. Hai ô **Hồ sơ học sinh** và **Lớp chủ nhiệm** đã được bỏ. Mục **Giao bài tập** cho phép tạo, xem, sửa và sao chép bài tập theo lớp, môn và năm học. Các mục Lịch dạy, Lớp phụ trách và Hồ sơ của tôi chỉ hiển thị nội dung riêng. GitHub Pages tự xuất bản các thay đổi đã lưu trên nhánh `main`.
