export default [
  {
    prompt: 'Một người đang tạo báo cáo CPU-bound trên main thread. Request xem sản phẩm đến cùng lúc sẽ ra sao?',
    options: ['Được JavaScript xử lý đồng thời trên main thread', 'Có thể phải chờ báo cáo trả quyền điều khiển', 'Tự được chuyển sang libuv thread pool', 'Luôn được ưu tiên vì ít dữ liệu'],
    correct: 1,
    explanation: 'Callback tính toán giữ main thread cho đến khi kết thúc. Trong thời gian đó, callback xử lý request xem sản phẩm phải chờ.',
  },
  {
    prompt: 'Viết await tinhBaoCao() với một hàm tính CPU đồng bộ sẽ làm gì?',
    options: ['Tạo một Worker Thread', 'Chia hàm thành các đoạn và nhường event loop', 'Đẩy phép tính sang thread pool của libuv', 'Thực thi hàm trên luồng hiện tại rồi mới xử lý await'],
    correct: 3,
    explanation: 'JavaScript phải gọi hàm để có giá trị đem await. Nếu lời gọi tính toán đồng bộ, nó vẫn chiếm luồng đang gọi.',
  },
  {
    prompt: 'Giải pháp nào phù hợp để chạy phép tổng hợp JavaScript nặng song song với việc phục vụ HTTP?',
    options: ['Chuyển hàm tổng hợp sang Worker Thread tạo sẵn', 'Bọc hàm đồng bộ vào Promise.all()', 'Tăng UV_THREADPOOL_SIZE để libuv tự dời hàm JavaScript', 'Chạy hàm trong callback setTimeout(..., 0) trên main thread'],
    correct: 0,
    explanation: 'Worker Thread chạy JavaScript trên luồng riêng. Khi có tài nguyên CPU, main thread có thể phục vụ HTTP trong lúc worker tính báo cáo.',
  },
  {
    prompt: 'Khi server chờ phản hồi từ cơ sở dữ liệu qua I/O bất đồng bộ, điều gì tạo ra concurrency?',
    options: ['V8 chạy song song mọi callback trên main thread', 'Server tạo một JavaScript thread cho mỗi kết nối', 'Event loop có thể xử lý công việc sẵn sàng khác trong lúc chờ I/O', 'Promise giữ main thread đến khi cơ sở dữ liệu phản hồi'],
    correct: 2,
    explanation: 'Khi thao tác I/O đang chờ, main thread có thể chạy callback khác. Callback tiếp tục của request đầu chạy khi kết quả sẵn sàng.',
  },
  {
    prompt: 'Muốn đo ảnh hưởng lên người xem sản phẩm, nhóm nên so chỉ số nào giữa A và B?',
    options: ['Dung lượng mã nguồn', 'p99 của riêng request xem sản phẩm, kèm lỗi và timeout', 'Số câu quiz trả lời đúng', 'Chỉ thời gian chạy của báo cáo nặng'],
    correct: 1,
    explanation: 'p99 của request nhẹ phản ánh độ trễ ở phần đuôi của chính nhóm người dùng cần bảo vệ. Đọc cùng lỗi và timeout để thấy đầy đủ kết quả.',
  },
];
