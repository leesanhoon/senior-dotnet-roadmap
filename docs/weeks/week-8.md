# Tuần 8 – Phỏng vấn thử & Kỹ năng Senior

::: tip Mục tiêu tuần
Tổng duyệt: luyện trả lời có cấu trúc, chuẩn bị câu chuyện kinh nghiệm, hoàn thiện dự án capstone làm portfolio.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – Kỹ năng Senior

👉 [**Vào học bài Ngày 1**](/weeks/week-8-day-1)


<Task id="w8-1">Chuẩn bị 6 câu chuyện STAR (xem trang [Behavioral](/interview/behavioral))</Task>

<Task id="w8-2">Code review: mình review gì, cách góp ý xây dựng</Task>

<Task id="w8-3">Mentoring, ước lượng công việc, xử lý technical debt</Task>


### Ngày 2 – Mock interview kỹ thuật 1

👉 [**Vào học bài Ngày 2**](/weeks/week-8-day-2)


<Task id="w8-4">Bấm giờ 60 phút: 30 phút câu hỏi C#/ASP.NET Core ngẫu nhiên từ tuần 1–2</Task>

<Task id="w8-5">Ghi âm, nghe lại, đánh dấu câu trả lời yếu</Task>

<Task id="w8-6">Ôn lại phần yếu</Task>


### Ngày 3 – Mock interview kỹ thuật 2

👉 [**Vào học bài Ngày 3**](/weeks/week-8-day-3)


<Task id="w8-7">Bấm giờ: câu hỏi Dữ liệu + Kiến trúc từ tuần 3–4</Task>

<Task id="w8-8">Live coding 1 bài: viết API nhỏ có test trong 45 phút</Task>

<Task id="w8-9">Ôn lại phần yếu</Task>


### Ngày 4 – Mock system design

👉 [**Vào học bài Ngày 4**](/weeks/week-8-day-4)


<Task id="w8-10">Bấm giờ 45 phút: 1 đề mới (vd: hệ thống đặt vé / chat / news feed)</Task>

<Task id="w8-11">Tự chấm theo checklist ở trang System Design</Task>

<Task id="w8-12">Viết lại lời giải hoàn chỉnh</Task>


### Ngày 5 – Hoàn thiện capstone

👉 [**Vào học bài Ngày 5**](/weeks/week-8-day-5)


<Task id="w8-13">README: kiến trúc, sơ đồ, quyết định (ADR), cách chạy</Task>

<Task id="w8-14">Đảm bảo CI xanh, có demo deploy</Task>

<Task id="w8-15">Chuẩn bị 3 phút giới thiệu dự án</Task>


### Ngày 6 – Hồ sơ & câu hỏi ngược

👉 [**Vào học bài Ngày 6**](/weeks/week-8-day-6)


<Task id="w8-16">Cập nhật CV theo kết quả đo được (số liệu, tác động)</Task>

<Task id="w8-17">Chuẩn bị câu hỏi hỏi lại nhà tuyển dụng</Task>

<Task id="w8-18">Tìm hiểu kỹ công ty mục tiêu (sản phẩm, stack, quy mô)</Task>


### Ngày 7 – Tổng ôn

👉 [**Vào học bài Ngày 7**](/weeks/week-8-day-7)


<Task id="w8-19">Ôn toàn bộ flashcard còn ở hộp thấp</Task>

<Task id="w8-20">Đọc lại nhật ký 8 tuần, liệt kê điểm mạnh/yếu</Task>

<Task id="w8-21">Nghỉ ngơi, giữ đầu óc tỉnh táo trước phỏng vấn</Task>


## Kiến thức cốt lõi

### Senior khác Middle ở đâu?
- **Phạm vi ảnh hưởng**: không chỉ hoàn thành task mà chịu trách nhiệm cả tính năng/hệ thống từ thiết kế đến vận hành.
- **Đánh đổi (trade-off)**: luôn trả lời "tuỳ vào…" kèm tiêu chí cụ thể, không có đáp án tuyệt đối.
- **Giao tiếp**: giải thích kỹ thuật cho người không chuyên, viết tài liệu thiết kế, thuyết phục team.
- **Nâng người khác lên**: review code, mentor, đặt chuẩn, cải thiện quy trình.
- **Vận hành**: on-call, postmortem không đổ lỗi, quan sát hệ thống.

### Cách trả lời câu hỏi kỹ thuật
1. Định nghĩa ngắn gọn (1–2 câu).
2. Cách nó hoạt động / vì sao tồn tại.
3. **Ví dụ thực tế** bạn đã gặp.
4. Đánh đổi, khi nào không nên dùng.

### Checklist code review của Senior
- Đúng nghiệp vụ? Có test cho case biên?
- Lỗi tiềm ẩn: null, concurrency, exception, transaction, timeout.
- Bảo mật: kiểm quyền, input validation, log lộ dữ liệu nhạy cảm.
- Hiệu năng: N+1, cấp phát trên hot path, query thiếu index.
- Dễ đọc, dễ bảo trì; nhất quán với kiến trúc. Góp ý dạng câu hỏi/gợi ý, tách *bắt buộc* và *tuỳ chọn*.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Bạn xử lý bất đồng ý kiến kỹ thuật trong team thế nào?</summary>

Tách vấn đề khỏi con người; đưa về tiêu chí chung (yêu cầu, rủi ro, chi phí, thời gian). Thu thập dữ liệu: spike/PoC, benchmark. Viết ADR liệt kê các phương án và đánh đổi. Nếu vẫn không thống nhất, người chịu trách nhiệm quyết định và cả team cam kết (disagree and commit), đặt mốc xem lại. Kèm 1 câu chuyện STAR thật.

</details>

<details class="qa"><summary>Bạn xử lý technical debt thế nào khi áp lực deadline?</summary>

Làm rõ nợ: ghi lại, đánh giá tác động (lỗi, tốc độ phát triển, rủi ro). Ưu tiên theo giá trị/chi phí, gắn với tính năng sắp làm (refactor nơi đang sửa — boy scout rule), dành ~10–20% capacity mỗi sprint. Truyền đạt cho PO bằng ngôn ngữ kinh doanh (thời gian giao hàng, sự cố). Nợ có chủ đích phải có ticket và hạn trả.

</details>

<details class="qa"><summary>Kể về sự cố production nghiêm trọng nhất bạn từng xử lý.</summary>

Theo STAR: bối cảnh & mức ảnh hưởng (bao nhiêu user, bao lâu) → vai trò của bạn → hành động: giảm thiểu trước (rollback/feature flag), điều tra bằng dữ liệu (log, trace, metrics), tìm nguyên nhân gốc → kết quả & con số → bài học: postmortem không đổ lỗi, thêm alert/test/runbook để không lặp lại.

</details>

<details class="qa"><summary>Bạn mentor một developer junior như thế nào?</summary>

Hiểu mục tiêu và trình độ, giao việc vừa sức có độ thử thách tăng dần, pair programming, review code có giải thích *vì sao*, khuyến khích tự tìm câu trả lời trước khi hỏi, 1-1 định kỳ, ghi nhận tiến bộ. Đo kết quả: thời gian tự chủ làm task, chất lượng PR.

</details>

<details class="qa"><summary>Làm sao ước lượng một tính năng lớn chưa rõ yêu cầu?</summary>

Chia nhỏ thành phần việc, xác định điểm chưa chắc chắn và làm spike để giảm rủi ro, ước lượng theo khoảng (best/likely/worst) thay vì một con số, nêu rõ giả định, cập nhật khi có thông tin mới. Giao theo lát dọc nhỏ để có phản hồi sớm.

</details>

<details class="qa"><summary>Bạn có câu hỏi gì cho chúng tôi không?</summary>

Luôn có 3–5 câu: Team đang gặp thách thức kỹ thuật lớn nhất là gì? Quy trình từ code đến production? Kỳ vọng với Senior trong 3–6 tháng đầu? Cách team ra quyết định kiến trúc? Tỉ lệ thời gian cho nợ kỹ thuật/on-call?

</details>

## Bài thực hành

1. **Mock interview**: nhờ bạn bè hoặc dùng AI đóng vai interviewer, 60 phút, có ghi âm.
2. Hoàn thiện **capstone**: README + sơ đồ + ADR + CI xanh + link demo.
3. Viết **6 câu chuyện STAR** vào trang Behavioral (mỗi câu ≤ 2 phút nói).

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [Tech Interview Handbook – Behavioral](https://www.techinterviewhandbook.org/behavioral-interview/)
- [StaffEng – Guides](https://staffeng.com/guides/)
- Sách: *The Staff Engineer's Path* (Tanya Reilly), *A Philosophy of Software Design* (John Ousterhout)
