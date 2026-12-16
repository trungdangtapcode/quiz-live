# Node Quiz · SE347 UIT

Cả lớp trả lời quiz trên điện thoại, mỗi người điều khiển một phi thuyền bằng điểm số. Khi có người trả lời đúng, tàu tăng tốc trên màn chiếu. Người dẫn chương trình có thể xem lại CPU, bộ nhớ và độ trễ của Node.js trong chính lượt chơi đó.

[Chạy nhanh](#chạy-nhanh) · [Giao diện](#giao-diện) · [Cấu trúc thư mục](#cấu-trúc-thư-mục) · [Kiểm thử](#kiểm-tra-khả-năng-phục-vụ-cả-lớp)

![Cuộc đua 3D quanh Trái Đất với bảng Top 5 cập nhật trực tiếp](docs/images/screen.webp)

**Node.js · Server-Sent Events · Three.js · Docker Compose**

## Chạy nhanh

Cần Docker Compose hoặc [Node.js 20.19 trở lên](#chạy-trên-máy-trình-bày).

```sh
git clone https://github.com/trungdangtapcode/quiz-live.git
cd quiz-live
docker compose up -d --build
docker compose logs quiz
```

Mở [bảng điều khiển](http://localhost:3013/host) và nhập PIN trong log. Để xem ngay cuộc đua 3D, mở [phòng mô phỏng 40 tàu](http://localhost:3013/screen?preview=40). Phòng mô phỏng chạy riêng trong trình duyệt.

| Trang | Chức năng |
| --- | --- |
| [Tham gia](http://localhost:3013/) | Nhập biệt danh, chọn đáp án, bấm gửi và xem lời giải |
| [Host](http://localhost:3013/host) | Chọn chế độ, mời lớp bằng QR, theo dõi tiến độ và kết thúc lượt chơi |
| [Màn chiếu](http://localhost:3013/screen) | Theo dõi nhóm dẫn đầu trên quỹ đạo 3D và xem bảng hạng cuối |
| [Monitor](http://localhost:3013/monitor) | Xem 8 biểu đồ runtime, chọn khoảng thời gian và chạy thí nghiệm I/O, main thread, Worker Thread |

Trên điện thoại, dùng địa chỉ LAN của máy chủ hoặc tên miền HTTPS. Khi chạy Docker, đặt `PUBLIC_URL` theo [hướng dẫn cấu hình QR](#chạy-bằng-docker-compose).

## Giao diện

Ảnh màn chiếu, host và monitor được chụp trong cùng một lượt thử trên máy cục bộ với **80 người chơi mô phỏng, 15 câu và 1.200 lượt trả lời**. Màn chiếu vẽ tối đa 48 tàu. Bảng kết quả cuối liệt kê cả lớp.

| Điều khiển lượt chơi | Theo dõi hiệu năng |
| --- | --- |
| [![Tiến độ của từng người và mã QR phòng thử](docs/images/host.webp)](docs/images/host.webp) | [![Tám biểu đồ Node.js và thanh chọn khoảng lịch sử](docs/images/monitor.webp)](docs/images/monitor.webp) |
| Theo dõi từng người và chốt bảng hạng. | So sánh cả 8 chỉ số tại cùng một thời điểm. |

### Trên điện thoại

<p align="center">
  <img src="docs/images/choose.png" width="300" alt="Người chơi chọn phương án B trước khi gửi">
  <img src="docs/images/answer.png" width="300" alt="Kết quả, điểm thưởng tốc độ và lời giải sau khi gửi">
</p>

Mặc định, mỗi người tự chuyển câu. Trong chế độ đồng bộ, host điều khiển thời điểm công bố đáp án và chuyển câu cho cả lớp.

> Bộ câu hỏi và đáp án mẫu nằm trong [questions.mjs](backend/quiz/questions.mjs). Nếu tổ chức thi có tính điểm, hãy thay bằng bộ câu hỏi riêng trên máy triển khai.

## Cấu trúc thư mục

```text
quiz-live/
├── frontend/              Giao diện chạy trong trình duyệt
│   ├── index.html         Khung giao diện chung và trang tham gia
│   ├── host-templates.html Phần điều khiển chỉ nạp ở /host
│   ├── scoring.js         Điểm cơ bản và thưởng tốc độ
│   ├── app.js             Tương tác, nhận SSE, gọi API, vẽ trạng thái
│   ├── styles.css         Bố cục và giao diện điện thoại
│   ├── screen.*           Giao diện và trạng thái của màn chiếu trực tiếp
│   ├── fleet-3d.js        Chuyển động và camera bám tàu dẫn đầu
│   ├── fleet-world.js     Trái Đất, khí quyển, sao, quỹ đạo và tiểu hành tinh
│   ├── fleet-ship.js      Mô hình phi thuyền 3D và hiệu ứng động cơ
│   ├── monitor.*          Màn quan sát runtime và phát lại thí nghiệm
│   └── assets/           Texture ánh sáng, bề mặt và mây trên Trái Đất
├── backend/               Mã chạy bằng Node.js
│   ├── server.mjs         HTTP, API, SSE, phiên host, luật chơi và điểm
│   ├── assets.mjs         Các đường dẫn phục vụ giao diện và mô hình 3D
│   ├── monitor.mjs        Lấy mẫu runtime và lưu lịch sử trên máy
│   ├── quiz/
│   │   └── questions.mjs  Bộ câu hỏi, đáp án và giải thích
│   └── demo/
│       └── lab.mjs        Demo A/B dùng tiến trình riêng và Worker Thread
├── tests/
│   └── quiz.test.mjs      Kiểm thử 80 người chơi mô phỏng
├── package.json           Lệnh chạy và kiểm thử
├── package-lock.json      Phiên bản dependency
└── RESEARCH_WAYGROUND.md  Nghiên cứu sản phẩm và dự án tham khảo
```

Muốn đổi giao diện, sửa `frontend/`. Muốn đổi câu hỏi, sửa [backend/quiz/questions.mjs](backend/quiz/questions.mjs). Muốn đổi luật tính điểm, thời gian hay API, sửa [backend/server.mjs](backend/server.mjs). Nếu chỉnh thí nghiệm A/B, xem [backend/demo/lab.mjs](backend/demo/lab.mjs). Node.js phục vụ các tệp frontend và API trên cùng cổng, nên từ thư mục `quiz-live/` chỉ cần chạy `npm start`.

Xem [nghiên cứu Wayground và ba dự án mã nguồn mở](RESEARCH_WAYGROUND.md) để chọn phần nâng cấp cho bản seminar.
Phần [ý tưởng bảng hạng 3D](RESEARCH_LEADERBOARD.md) có hình concept và các mô hình GLB tham khảo.

## Chạy trên máy trình bày

Dùng Node.js từ 20.19 trở lên. Bản này đã được kiểm tra trên Node.js 24.

```sh
cd quiz-live
npm ci
npm start
```

1. Mở `http://localhost:3013/host` trên máy trình bày. Nhập PIN in trong terminal.
2. Chiếu mã QR hoặc gửi địa chỉ tham gia hiển thị trên màn hình. Máy trình bày và điện thoại cần có thể kết nối với nhau qua cùng mạng. Nếu có nhiều địa chỉ trong trình chọn, chọn địa chỉ của Wi-Fi đang dùng.
3. Thử quét bằng một điện thoại trước giờ trình bày. Nếu Wi-Fi trường chặn kết nối giữa các thiết bị, dùng mạng khác hoặc điểm phát sóng cho phép kết nối nội bộ. Điện thoại dùng URL mạng của máy trình bày, chẳng hạn `http://192.168.1.23:3013` nếu đó là địa chỉ được in trong terminal.

`PORT` có thể đổi cổng. Nếu đã có URL mà học viên truy cập được, đặt `PUBLIC_URL` trước khi chạy để QR dùng đúng địa chỉ. Phòng, biệt danh, câu trả lời và điểm lưu trong bộ nhớ của tiến trình. Khởi động lại server sẽ tạo phòng trống. **Chơi lại** trên giao diện giữ người chơi trong phòng và đưa điểm về 0.

## Chạy bằng Docker Compose

Chạy lệnh sau trong thư mục `quiz-live`.

```sh
docker compose up --build -d
```

- Trang tham gia ở `http://localhost:3013/`, trang điều khiển ở `http://localhost:3013/host`. Lấy PIN bằng `docker compose logs quiz`.
- Nếu cổng 3013 đang được dùng, chạy `QUIZ_PORT=3015 docker compose up --build -d` và mở cổng 3015.
- Khi dùng container cho cả lớp, đặt `PUBLIC_URL` bằng địa chỉ học viên thực sự truy cập được. Ví dụ LAN dùng `PUBLIC_URL=http://192.168.1.23:3013 docker compose up --build -d` với IP của máy chạy Docker. Dùng origin HTTPS tương ứng nếu có tunnel hoặc reverse proxy.
- Lịch sử monitor nằm trong volume `quiz-data`. Phòng quiz đang chơi nằm trong bộ nhớ của Node.js và được tạo mới khi container khởi động lại.

## Chiếu cuộc đua quanh Trái Đất

[Ảnh mở đáp án với 40 phiên mô phỏng](design-assets/leaderboard/orbit-preview.webp) · [Video cảnh 3D trực tiếp](design-assets/leaderboard/orbit-demo.mp4)

- Mở `http://localhost:3013/screen` hoặc bấm **Mở màn chiếu trực tiếp** trong `/host`. Đưa tab đó lên máy chiếu và bấm **Toàn màn hình**. Điều khiển quiz ở tab `/host`.
- Ở chế độ cá nhân, màn chiếu hiển thị tiến độ hoàn thành và bảng Top 5. Ở chế độ đồng bộ, câu hỏi và đủ bốn phương án nằm góc trái trên các thẻ bán trong suốt. Khi công bố, đáp án đúng chuyển xanh và mỗi phương án hiện số lượt chọn.
- Mỗi người vào phòng có một phi thuyền 3D, bay liên tục ngay cả khi phòng chỉ có một người. Camera tự lượn quanh tàu đứng đầu danh sách, để tàu tiến qua khung hình, rồi bám sang tàu dẫn đầu mới nếu thứ tự đổi. Kéo hoặc vuốt ngay trên cảnh để đổi góc. Cuộn chuột để thu phóng quanh tàu đang được bám. Khi vùng cảnh có focus, cũng có thể dùng phím mũi tên và phím `+`/`-`.
- Trong chế độ đồng bộ, màn chiếu công bố phân bố đáp án khi khóa câu. Tàu trả lời đúng bật lõi động cơ sáng trắng và phóng vệt vàng. Góc nhìn mở ngắn theo cú bứt tốc, kèm vệt tốc độ ở rìa khung. Tàu leo hạng bứt mạnh hơn, lách ra ngoài và hiện số hạng tăng, ví dụ `↑2`. Đội hình 3D dịch chuyển theo thứ hạng mới. Người đồng điểm giữ cùng hạng và camera bám người đầu tiên trong danh sách. Thẻ tên ẩn tạm thời khi tàu khuất hoặc các nhãn chồng nhau.
- Mở `http://localhost:3013/screen?preview=40` để mô phỏng 40 người tự làm từng câu với tốc độ riêng. Bản xem thử tự hiện bảng hạng sau khi mọi người làm xong rồi lặp lại. Phòng thật chờ host kết thúc. Màn chiếu thực hiển thị tối đa 48 tàu và báo số người còn lại nếu phòng đông hơn.
- Màn chiếu đọc trạng thái qua `GET /api/screen/events`. Máy chủ Node.js phục vụ các texture cùng với ứng dụng. Khi trình duyệt thiếu WebGL, tàu bay trên quỹ đạo 2D cùng tên và điểm. Chế độ giảm chuyển động hạ tốc độ bay, bỏ vệt tốc độ ở rìa và giữ góc nhìn ổn định trong lúc tăng tốc. [Nguồn ảnh bề mặt, mây và bầu trời](RESEARCH_LEADERBOARD.md#cảnh-quỹ-đạo-đang-chạy)

## Quan sát Node.js và xem lại trên một máy chiếu

[Ảnh màn phân tích thí nghiệm](design-assets/leaderboard/monitor-preview.webp)

1. Chiếu `/screen` để chơi. Mở **Phân tích Node.js** để chuyển sang `/monitor`. Trang dùng phiên host hoặc PIN điều khiển và có liên kết **Đội hình bay** để quay lại.
2. Chọn **Trực tiếp** để xem ELU, event-loop delay, HTTP p95/p99, request/s, lỗi, CPU tiến trình và main thread, RSS/heap, TCP/SSE và tài nguyên đang hoạt động. `100%` CPU tương ứng một lõi logic. Các percentile HTTP tính từ request ngắn hoàn tất tại server trong mỗi cửa sổ, kèm số mẫu, và loại trừ SSE cùng API của màn đo. Tên tài nguyên là những handle Node.js đang theo dõi. Kích thước pool libuv chỉ là cấu hình, không biểu thị trạng thái của từng luồng native. [Node.js perf_hooks](https://nodejs.org/api/perf_hooks.html) · [Node.js process](https://nodejs.org/api/process.html)
3. Bấm **Đo I/O, main thread và worker** để chạy ba lượt đo cô lập. I/O chờ một HTTP upstream giả lập mất khoảng 400 ms. Hai lượt CPU dùng cùng phép tính và đối chiếu kết quả. Timeline đặt cạnh nhau thời gian main chờ hoặc chạy CPU, lúc worker bắt đầu/kết thúc và lúc handler HTTP nhẹ thực sự chạy. Đây là phép đo một request nhẹ mỗi kịch bản. Số liệu chạy trong tiến trình thí nghiệm có PID riêng, tách khỏi biểu đồ runtime của phòng quiz.
4. Xem đồng thời 8 biểu đồ. Mặc định hiển thị 2 phút. Chọn 30 giây, 1/2/5/10 phút hoặc **Tất cả**. Kéo hai mép trên thanh CPU để đổi độ rộng, kéo phần giữa để dịch khoảng xem. Có thể chọn một tay nắm bằng Tab và dùng phím trái/phải (Shift để nhảy 10 mẫu).
5. Rê chuột để đối chiếu cả 8 giá trị, bấm biểu đồ để ghim thời điểm hoặc kéo thanh **Thời điểm trong khoảng xem**. **Xem lại runtime** giữ bản chụp lịch sử tại thời điểm bắt đầu xem. **Trực tiếp** theo dõi mẫu mới với độ rộng đã chọn. Chọn **Các lượt thí nghiệm** để mở một kết quả cũ. Server tiếp tục ghi dù màn chiếu đang ở trang quiz. Giữ tối đa 1.200 mẫu theo giây và 30 lượt thí nghiệm trong `data/monitor.json`. Khi chạy lại server, đăng nhập host để đọc các bản ghi đã lưu. Có thể đặt `MONITOR_FILE` để chọn tệp riêng.

## Tự làm theo tốc độ riêng (mặc định)

1. Tại `/host`, chọn chế độ trong phòng chờ và bấm **Bắt đầu quiz**. Mỗi người chơi có tiến độ riêng, 5 câu đầu có 20 giây mỗi câu, 10 câu từ Wayground có 30 giây mỗi câu.
2. Chọn hoặc đổi phương án rồi bấm **Gửi đáp án** để chốt. Hết giờ mà chưa gửi sẽ được 0 điểm. Xem giải thích và bấm **Câu tiếp theo**. Ở câu cuối, bấm **Gửi đáp án** để hoàn tất bài. Người chơi xem kết quả cá nhân và có thể tải lại trên cùng trình duyệt để tiếp tục.
3. Host xem tiến độ từng bạn. Bấm **Kết thúc và xếp hạng** để khóa bài của cả lớp, kể cả người đang làm dở. Bảng hạng đầy đủ xuất hiện trên điện thoại, `/host` và `/screen`. Mỗi câu đúng cộng 600 điểm và tối đa 400 điểm tốc độ. Thưởng giảm tuyến tính theo thời lượng của câu, tính từ lúc server mở câu cho từng người đến khi nhận đáp án. Đọc giải thích không tính vào câu sau. Hết giờ, server khóa câu và hiện giải thích. Chưa trả lời được tính 0 điểm. Tải lại trang không đặt lại thời gian. Sai được 0 điểm. Người bằng điểm đồng hạng.
4. Chọn **Chơi lại** để giữ người chơi và đưa điểm về 0. Trước khi mời lớp mới, bấm **Reset phòng · Xóa người chơi** và xác nhận. Người chơi cũ sẽ trở về màn hình nhập biệt danh. Link, QR, PIN và chế độ chơi được giữ nguyên.

## Kịch bản khi chọn Đồng bộ cả lớp

- **Phòng chờ.** Cho cả lớp quét QR và kiểm tra số người đang kết nối.
- **Câu dự đoán.** Phát câu đầu về request xem sản phẩm trong lúc main thread bận tính báo cáo. Người chơi có 20 giây. Đáp án được chốt khi gửi và mỗi câu đúng được 600–1.000 điểm tùy tốc độ.
- **Demo A/B.** Sau khi công bố câu đầu, mở tab demo rồi chạy so sánh. Mỗi chế độ gửi một request tính báo cáo mẫu, rồi gửi request nhẹ khi tác vụ nặng bắt đầu. Chỉ vào thứ tự hai request hoàn tất, độ trễ đo được và việc hai kết quả báo cáo khớp nhau.
- **Chốt kiến thức.** Quay lại phòng quiz, phát các câu còn lại và hiện kết quả cuối. Bảng giữa lượt hiển thị tối đa 10 người và bảng cuối hiển thị cả lớp, các điểm bằng nhau có cùng hạng. Nội dung 15 câu nằm trong [questions.mjs](backend/quiz/questions.mjs).

## Cơ chế để giải thích khi vấn đáp

Trình duyệt giữ một kết nối `GET /api/events` để nhận trạng thái quiz. Khi gửi đáp án, trình duyệt gọi `POST /api/answer`. Node.js xác nhận thời hạn và gộp các cập nhật đến gần nhau trước khi phát cho cả phòng. Trước khi công bố, phản hồi của server chỉ chứa đề và các lựa chọn. [Server](backend/server.mjs)

Demo dùng server thử nghiệm chỉ lắng nghe trên `127.0.0.1`, trong tiến trình riêng. Nó tạo sẵn Worker Thread cho chế độ B. Quá trình demo dùng dữ liệu tổng hợp cố định và kiểm tra tổng doanh thu bằng nhau. Mỗi lần bấm là một lượt đo cục bộ bằng hai HTTP request cho mỗi chế độ. Các con số trên màn hình thể hiện lượt đó. [Mã demo](backend/demo/lab.mjs) · [Node.js Worker Threads](https://nodejs.org/api/worker_threads.html)

## Kiểm tra khả năng phục vụ cả lớp

```sh
npm test
```

Bài thử khởi động server cục bộ, mở 80 phiên chơi giữ kết nối trực tiếp, gửi 80 đáp án đồng thời trong lúc demo A/B chạy, rồi kiểm tra màn chiếu, thống kê đáp án, xếp hạng, kết nối lại, đặt lại và kết thúc. Kiểm tra này chạy trên một máy qua loopback. Tốc độ và khả năng kết nối trên Wi-Fi tại phòng học cần kiểm tra trên mạng sẽ dùng hôm trình bày.
