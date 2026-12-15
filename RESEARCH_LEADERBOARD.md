# Ý tưởng bảng xếp hạng 3D cho Node Quiz

**Bản triển khai hiện tại là cuộc đua quanh Trái Đất.** Trang `/screen` chiếu đội hình xuyên suốt quiz. Camera lấy tàu đầu bảng làm tâm xoay. Kéo chuột hoặc vuốt để đổi góc, cuộn chuột để thu phóng. Khi công bố đáp án, mỗi câu đúng kích hoạt tăng tốc và vệt vàng. Tàu leo hạng bứt mạnh hơn, lách ra ngoài và hiển thị số hạng vừa tăng. Mở `/screen?preview=40` để thử với 40 tàu mẫu.

[Phác thảo bố cục quỹ đạo](design-assets/leaderboard/image1.png) · [Cảnh chạy thực tế](design-assets/leaderboard/orbit-preview.webp) · [Video](design-assets/leaderboard/orbit-demo.mp4)

## Cảnh quỹ đạo đang chạy

Trái Đất là một mô hình cầu xoay với lớp mây riêng, mặt ngày/đêm và lớp khí quyển tính ánh sáng theo góc nhìn. Camera phối cảnh xoay quanh tàu dẫn đầu. Phi thuyền và tiểu hành tinh dùng hình học 3D dựng bằng Three.js. Mỗi chiếc có hai vệt động cơ uốn theo quỹ đạo trong không gian. [PerspectiveCamera](https://threejs.org/docs/pages/PerspectiveCamera.html) · [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html)

- `earth-day.webp` lấy từ bản đồ tháng 8 của NASA Blue Marble Next Generation. Bản 5.400 × 2.700 được thu xuống 4.096 × 2.048 và nén WebP. [NASA Blue Marble](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/) · [Bản đồ nguồn](https://portal.nccs.nasa.gov/datashare/g6dev/BMNG/world.200408.3x21600x10800.small.jpg)
- `earth-cloud.webp`, `earth-night.webp` và `milky-way.webp` dùng bộ texture 2K do Solar System Scope / INOVE phát hành theo CC BY 4.0. Các tệp được nén lại sang WebP và phối màu khi render. [Solar System Scope](https://ssi.solarsystemscope.com/textures/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Các phương án trước khi chuyển sang cuộc đua quỹ đạo

[Concept bệ phóng dùng dữ liệu mẫu](design-assets/leaderboard/concept.png) · [Nền 2D của bản thử ban đầu](frontend/assets/orbit.webp)

## Ba hướng đã đối chiếu

| Theme | Bảng hạng trông và hoạt động thế nào | Asset có thể dùng | Công triển khai |
| --- | --- | --- | --- |
| **Bệ phóng không gian** | Ba bệ sáng dần, tàu xuất hiện theo thứ tự hạng 3, 2, 1. Bệ giữa cao hơn khi có một người dẫn đầu. Trên điện thoại, thẻ cá nhân di chuyển đến hạng mới sau mỗi câu. | Tên lửa ghép từ ba phần, hai tàu phụ và bệ thấp. Sáu mô hình GLB đã tải từ [Kenney Space Kit](https://kenney.nl/assets/space-kit), giấy phép CC0. | Vừa. Có thể dùng mô hình tĩnh và tạo chuyển động bằng keyframe vị trí, ánh sáng và camera. |
| **Đường đua xe mô hình** | Bảng hạng như vạch đích. Xe đại diện di chuyển theo kết quả vừa chấm. Tên và điểm luôn thấy được trên thẻ dễ đọc. | Xe, đường, cờ và vật cản low-poly từ [Kenney Racing Kit](https://kenney.nl/assets/racing-kit), CC0. | Vừa đến cao. Cần làm rõ các xe di chuyển theo điểm quiz. Phần trăm đường đua hoặc thời gian đua có thể khiến người nghe hiểu nhầm luật tính hạng. |
| **Sân khấu robot** | Các robot chào cả lớp và thực hiện một động tác ăn mừng ngắn khi công bố kết quả. Có thể áp màu lên cùng một mẫu robot để nhận diện các vị trí. | [Quaternius Animated Robot Pack](https://quaternius.com/packs/animatedrobot.html), CC0. Tác giả cung cấp FBX, OBJ và Blender. Nếu dùng GLB, cần xuất lại bản có animation. | Vừa đến cao. Thêm công kiểm tra animation và chuẩn hóa tỷ lệ, nhưng dễ tạo một đoạn kết vui. |

Bệ phóng hợp nhất với thời lượng seminar vì cảnh chính chỉ cần ba vị trí rõ và một đoạn công bố ngắn. Đường đua hợp hơn nếu muốn thay đổi thứ hạng là phần trung tâm của trò chơi. Robot hợp khi nhóm muốn phong cách vui và có thời gian chuẩn bị animation.

## Kịch bản concept ban đầu

| Thời điểm | Remote trên điện thoại | Màn chiếu |
| --- | --- | --- |
| **Vừa khóa câu** | Hiện đáp án, giải thích ngắn, điểm vừa nhận và hạng mới. Ví dụ `+100 điểm`, `#7 → #4`. Người ngoài Top 10 vẫn tìm được hạng của mình. | Chiếu phân bố A/B/C/D rồi làm nổi đáp án đúng. Ở câu đầu, dừng tại đây để mở demo main thread và Worker Thread. |
| **Chuyển bảng hạng giữa bài** | Chỉ các hàng đổi vị trí trượt sang chỗ mới trong khoảng một giây. Ghim dòng của người đang xem, kể cả khi họ ở ngoài danh sách dẫn đầu. | Hiện nhanh danh sách dẫn đầu hoặc giữ biểu đồ đáp án nếu nhóm đang giải thích. |
| **Kết thúc** | Hiện điểm, hạng chung cuộc và danh sách dẫn đầu. Nếu đồng hạng, ghi rõ `Đồng hạng #1` hoặc hạng tương ứng. | Trong khoảng 4–6 giây, bật sáng từng bệ và công bố từ hạng 3 lên hạng 1. Sau đó giữ yên tên và điểm đủ lâu để cả lớp đọc và chụp ảnh. |

**Xử lý đồng hạng ngay từ đầu.** Điểm hiện tại tăng theo số câu đúng, nên nhiều người có thể cùng điểm. Giữ hạng do server cấp, ví dụ `#1, #1, #3`. Những người đồng hạng dùng cùng độ cao và cùng nhãn hạng. Nếu cả lớp có quá nhiều người đồng hạng, hiện một bệ chung và danh sách tên chữ thay vì chen quá nhiều mô hình. Trong bản hiện tại, server mới gửi danh sách dẫn đầu và điểm cá nhân, nên cần thêm `me.rank` và thông tin nhóm đồng hạng trước khi làm chuyển động theo hạng. [Server hiện tại](backend/server.mjs)

## Làm bằng Three.js thế nào?

1. **Giữ dữ liệu trong HTML.** Dùng tên, điểm và hạng do SSE gửi để cập nhật bảng. Three.js dựng bệ phóng trên màn chiếu. Khi WebGL gặp lỗi hoặc thiết bị ưu tiên giảm chuyển động, giữ các thẻ hạng ở trạng thái tĩnh để kết quả vẫn đọc được. [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) · [MDN về giảm chuyển động](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion)
2. **Tải ít mô hình.** Dùng `GLTFLoader` với GLB lưu ngay trong dự án. Cảnh chỉ cần ba bệ, mô hình tàu và ánh sáng. Bắt đầu render khi công bố kết quả hoặc khi kích thước màn hình đổi. Tắt vòng lặp chuyển động sau khi cảnh kết thúc. [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) · [Rendering on Demand](https://threejs.org/manual/pages/rendering-on-demand.html)
3. **Ưu tiên phản hồi cá nhân trên remote.** Dùng HTML/CSS cho biến động hạng và điểm theo từng câu. Cảnh 3D là tùy chọn riêng của màn chiếu hoặc màn kết quả mở theo yêu cầu. Điện thoại dùng được bảng hạng ngay cả khi chỉ tải phần giao diện nhẹ.

Phiên bản đầu nên gồm thẻ hạng cá nhân, chuyển động đổi vị trí và một màn công bố cuối. Khi đã có bản chạy, thử ba tình huống trước buổi seminar gồm nhiều người đồng hạng, điện thoại vào muộn và trình duyệt chạy bảng tĩnh.

## Asset đã tải

| Tệp | Dùng để làm gì |
| --- | --- |
| [rocket_baseA.glb](design-assets/leaderboard/rocket_baseA.glb), [rocket_fuelA.glb](design-assets/leaderboard/rocket_fuelA.glb), [rocket_topA.glb](design-assets/leaderboard/rocket_topA.glb) | Ghép tên lửa giữa ở màn công bố hạng đầu. |
| [craft_speederA.glb](design-assets/leaderboard/craft_speederA.glb), [craft_cargoB.glb](design-assets/leaderboard/craft_cargoB.glb) | Hai mẫu tàu phụ cho các vị trí còn lại. |
| [platform_low.glb](design-assets/leaderboard/platform_low.glb) | Bệ thấp dưới tên lửa giữa. Các vòng sáng và mặt sàn trong concept dựng bằng Three.js. |
| [KENNEY-LICENSE.txt](design-assets/leaderboard/KENNEY-LICENSE.txt) | Tệp giấy phép đi kèm gói tải của tác giả. |

Sáu tệp GLB tổng cộng khoảng **90 KiB**. Mỗi tệp chứa dữ liệu mô hình và tài nguyên đi kèm bên trong. Concept đã render cả sáu bằng Three.js với tên và điểm minh họa. [Nguồn gốc Space Kit](https://kenney.nl/assets/space-kit)
