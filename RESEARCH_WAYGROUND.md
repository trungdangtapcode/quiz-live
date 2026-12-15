# Hướng phát triển Node Quiz theo luồng Wayground

**Chọn chế độ Teacher-led cho seminar SE347.** Cả lớp làm cùng một câu. Người trình bày quyết định lúc chốt đáp án, chuyển sang demo Node.js và phát câu tiếp theo. Wayground cũng có Student-paced, nơi mỗi người làm theo tiến độ riêng. Teacher-led phù hợp với kịch bản dự đoán, xem demo và giải thích kết quả chung tại lớp. [Các chế độ live trên Wayground](https://help.wayground.com/support/solutions/articles/158000404918-live-session-modes-on-wayground)

## Wayground và Node Quiz hiện tại

| Chặng | Wayground | Node Quiz hiện tại và phần có thể bổ sung |
| --- | --- | --- |
| **Vào phòng** | Người chơi dùng mã phiên và tên, hoặc quét QR. Người điều khiển chờ người chơi ở lobby rồi bắt đầu. [Cách mở phiên live](https://help.wayground.com/support/solutions/articles/158000404066-assessment-start-a-live-session-or-assign-a-session-as-homework) | Đã có QR, link, biệt danh và đếm người đang kết nối. Bước tiếp theo là mã vào phòng dễ nhập trên điện thoại. Mã này dành cho học viên và tách khỏi PIN điều khiển. |
| **Trả lời** | Teacher-led chuyển câu đồng bộ cho cả lớp. [Live Session Modes](https://help.wayground.com/support/solutions/articles/158000404918-live-session-modes-on-wayground) | Đã có câu hỏi trên điện thoại, đồng hồ, chốt một đáp án, công bố đáp án và giải thích. Có thể bổ sung màn trình chiếu riêng để người ngồi cuối lớp thấy đề và kết quả rõ hơn. |
| **Giải thích và tổng kết** | Báo cáo theo phiên có độ chính xác, mức hoàn thành và thống kê theo câu hỏi hoặc người tham gia. [Reports on Wayground](https://help.wayground.com/support/solutions/articles/158000404058-reports-on-wayground) | Đã có số lượt chọn sau mỗi câu và bảng xếp hạng. Có thể bổ sung cột A/B/C/D trên màn chiếu, số người bỏ qua và một trang tổng kết câu nào lớp sai nhiều nhất. |
| **Soạn đề** | Người điều khiển tạo tài nguyên quiz và dùng lại cho phiên live hoặc bài tập. [Tạo quiz trên Wayground](https://help.wayground.com/support/solutions/articles/158000462332-create-an-assessment-quiz) | Bộ câu hỏi hiện đặt trong [questions.mjs](backend/quiz/questions.mjs). Trình soạn đề hoặc nhập JSON có ích khi nhóm cần dùng chương trình cho nhiều chủ đề. |

## Dự án mã nguồn mở để đọc

| Dự án | Phần nên xem | Áp dụng vào Node Quiz |
| --- | --- | --- |
| **Quiz Mate** · ISC | Web quiz tự host, chạy bằng Node.js, có thư mục `backend/` và `frontend/`, dùng WebSockets. Host mở từng câu, công bố đáp án, thống kê lựa chọn và xếp hạng. [Repo và README](https://github.com/david-04/quiz-mate) | Gần phạm vi seminar nhất. Xem cách thiết kế chu trình từ mở câu đến công bố kết quả trong một ứng dụng chạy trên một máy. |
| **ClassQuiz** · MPL-2.0 | Frontend SvelteKit và backend FastAPI dùng Socket.IO. Tài liệu giao thức trình bày rõ hành vi tham gia, chuyển câu và phát kết quả. [Repo và kiến trúc](https://github.com/mawoka-myblock/ClassQuiz) · [Tài liệu sự kiện](https://github.com/mawoka-myblock/ClassQuiz/blob/master/SocketIo.md) | Xem cách tách quyền của host và người chơi. Áp dụng ý tưởng mã phòng cho người chơi, quyền riêng cho host, và một trạng thái nhất quán để trình chiếu. |
| **Fuiz** · frontend AGPL-3.0 | Nền tảng live quiz theo hướng bảo vệ quyền riêng tư. Website Svelte và game backend là hai thành phần riêng. [Sản phẩm](https://fuiz.org/) · [Repo frontend và kiến trúc](https://github.com/fuiz/website) · [Giấy phép frontend](https://github.com/fuiz/website/blob/main/LICENSE) | Tham khảo trải nghiệm tham gia gọn và cách tách giao diện khỏi máy chủ trò chơi. Với SE347, biệt danh đủ để chơi và xem xếp hạng. |

## Thứ tự nâng cấp cho seminar

1. **Thêm mã phòng và màn trình chiếu riêng.** Host chiếu một trang chỉ đọc có QR và mã phòng lớn. Học viên quét QR hoặc mở trang tham gia và nhập mã. Giữ nút điều khiển trong `/host`. Trang trình chiếu ưu tiên câu hỏi, đồng hồ và hướng dẫn đang ở bước nào.
2. **Cho lớp xem mình vừa chọn gì.** Lúc câu hỏi mở, màn chiếu chỉ hiện số lượt đã gửi. Sau khi khóa, hiển thị số lượt chọn A/B/C/D và đáp án đúng. Ở câu đầu, dùng biểu đồ để dẫn sang demo A/B. Sau đó quay lại đặt câu về Worker Thread và độ trễ của request nhẹ.
3. **Thêm tổng kết theo câu.** Hiện số người trả lời, số lượt đúng và tỷ lệ đúng trên số lượt nộp cho từng câu. Hiện số người bỏ qua riêng nếu cần để người xem biết mẫu số. Chọn một câu nhiều người trả lời sai để chốt lại kiến thức trước khi công bố Top 3.

**Giữ kiến trúc của bản hiện tại cho ba bước trên.** Node.js giữ thời hạn, đáp án và điểm. Trình duyệt gửi thao tác bằng HTTP POST và nhận trạng thái qua SSE. Một màn trình chiếu chỉ đọc có thể dùng cùng luồng trạng thái với người chơi. Khi thêm thống kê, kiểm tra dữ liệu công khai trước và sau khi mở đáp án. Khi thêm mã phòng, kiểm tra cả QR, mã nhập tay và kết nối lại. [Server hiện tại](backend/server.mjs) · [Bài kiểm thử 80 người](tests/quiz.test.mjs)

Nếu cần **Student-paced**, mỗi người chơi sẽ cần vị trí câu hỏi, thời hạn và tiến độ riêng. Có thể cân nhắc bước này sau khi buổi seminar chạy ổn với một tiến độ chung. Trải nghiệm trên lớp vẫn dùng thiết kế riêng của Node Quiz và phần demo main thread/Worker Thread để nối kết quả quiz với nội dung môn học.
