# Tuần 8 · Ngày 1 – Kỹ năng Senior

::: info Hôm nay học gì
Ở vòng Senior, kiến thức kỹ thuật chỉ là điều kiện cần. Thứ quyết định level là **hành vi**: bạn xử lý sự cố, bất đồng, nợ kỹ thuật, review code và kèm người khác ra sao. Hôm nay bạn viết xong 6 câu chuyện STAR (có ví dụ điền sẵn để bắt chước), học cách review code và góp ý như một Senior, và chuẩn bị câu trả lời cho các câu hỏi về mentoring, ước lượng, technical debt. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w8-1">Chuẩn bị 6 câu chuyện STAR (xem trang [Behavioral](/interview/behavioral))</Task>

<Task id="w8-2">Code review: mình review gì, cách góp ý xây dựng</Task>

<Task id="w8-3">Mentoring, ước lượng công việc, xử lý technical debt</Task>

## 1. Chuẩn bị 6 câu chuyện STAR

### 1.1. Vì sao có vòng behavioral và interviewer chấm gì?

Câu hỏi hành vi dựa trên giả định: **cách bạn đã hành xử trong quá khứ là dự đoán tốt nhất cho tương lai**. Interviewer không chấm "câu chuyện hay", họ chấm các **tín hiệu (signal)**:

| Tín hiệu | Họ nghe gì trong câu chuyện |
|---|---|
| Ownership | "Tôi chủ động…", chịu trách nhiệm đến cùng |
| Phạm vi ảnh hưởng | Ảnh hưởng tới team/hệ thống, không chỉ task |
| Tư duy đánh đổi | Có phương án khác, vì sao chọn cái này |
| Giao tiếp, hợp tác | Thuyết phục, đồng thuận, xử lý xung đột |
| Học hỏi | Sai thì nhận, rút ra gì, thay đổi gì |
| Kết quả đo được | Số liệu cụ thể |

### 1.2. STAR làm đúng cách

**STAR** = Situation → Task → Action → Result (+ bài học). Phân bổ thời gian cho 2 phút nói:

```
 S + T: ~20 giây  (đủ bối cảnh, đừng kể lịch sử công ty)
 A    : ~60 giây  (phần quan trọng nhất – BẠN đã làm gì, theo từng bước)
 R    : ~25 giây  (con số + tác động kinh doanh)
 Bài học: ~15 giây (bạn thay đổi gì sau đó)
```

Lỗi phổ biến:
- Dùng "chúng tôi" suốt → interviewer không biết bạn đóng góp gì. Dùng "tôi" cho hành động của bạn, "team" khi nói kết quả chung.
- Situation dài 1 phút, Action 20 giây.
- Kết quả mơ hồ ("hệ thống nhanh hơn") → phải có số ("p95 từ 1,8 giây xuống 220 ms").
- Câu chuyện thất bại nhưng đổ lỗi người khác, hoặc chọn "thất bại" giả ("tôi quá cầu toàn").
- Bịa chuyện: interviewer giỏi sẽ hỏi đào sâu 3 lớp ("vì sao không làm X?", "số đó đo thế nào?") — chuyện bịa sẽ lộ.

### 1.3. Sáu câu chuyện mẫu đã điền sẵn

Dưới đây là 6 câu chuyện **minh hoạ** theo bối cảnh dự án .NET thường gặp. **Đừng học thuộc** — dùng làm khuôn, thay bằng trải nghiệm thật của bạn, giữ cấu trúc và mức chi tiết. Lưu bản của bạn vào trang [Behavioral](/interview/behavioral).

#### Câu chuyện 1 – Thách thức kỹ thuật lớn nhất: tách module thanh toán khỏi monolith

- **Situation:** Hệ thống bán hàng ASP.NET (monolith .NET Framework 4.8) xử lý ~30.000 đơn/ngày. Module thanh toán bị sửa chung với mọi tính năng khác, mỗi lần release đều phải regression test toàn bộ 2 ngày, 3 sự cố thanh toán trong một quý.
- **Task:** Tôi được giao dẫn dắt việc tách thanh toán thành service riêng trên .NET 8 mà không dừng bán hàng.
- **Action:**
  1. Tôi vẽ lại luồng thanh toán và các điểm gọi, phát hiện 14 chỗ truy cập thẳng bảng `Payments`; viết ADR đề xuất strangler fig thay vì viết lại toàn bộ.
  2. Dựng service mới với Outbox + RabbitMQ để đồng bộ trạng thái, idempotency key cho mọi lệnh thanh toán.
  3. Chạy song song (shadow traffic) 2 tuần, viết job đối soát so sánh kết quả hai bên mỗi giờ.
  4. Chuyển traffic dần qua feature flag 5% → 25% → 100%.
- **Result:** Chuyển xong trong 10 tuần, không downtime; thời gian release module thanh toán từ 2 ngày xuống 2 giờ; sự cố thanh toán từ 3/quý xuống 0 trong 2 quý tiếp theo.
- **Bài học:** Đối soát tự động là thứ cho cả team dám chuyển traffic — giờ tôi luôn thiết kế cách "chứng minh đúng" trước khi viết code di chuyển.

#### Câu chuyện 2 – Sự cố production: hết connection pool lúc khuyến mãi

- **Situation:** 20h tối ngày flash sale, API đặt hàng trả lỗi 500 hàng loạt, tỉ lệ lỗi 40% trong 15 phút.
- **Task:** Tôi đang on-call, chịu trách nhiệm khôi phục và tìm nguyên nhân.
- **Action:**
  1. Giảm thiểu trước: bật feature flag tắt tính năng "gợi ý sản phẩm" (không thiết yếu) để giảm tải DB, scale API.
  2. Xem trace: lỗi `Timeout expired... max pool size was reached`; một query gợi ý mới không có index chạy 4 giây, giữ connection lâu.
  3. Thêm index trên staging, kiểm execution plan, deploy hotfix lúc 21h10.
  4. Hôm sau tổ chức postmortem không đổ lỗi, thêm alert cho pool usage > 80% và bước kiểm query plan cho PR có SQL mới.
- **Result:** Tỉ lệ lỗi về 0 sau 12 phút kể từ khi bật flag; tổng thời gian ảnh hưởng 27 phút; quý sau không lặp lại sự cố cùng loại.
- **Bài học:** Ưu tiên khôi phục dịch vụ trước khi tìm nguyên nhân gốc; tính năng không thiết yếu nên luôn có "công tắc tắt".

#### Câu chuyện 3 – Bất đồng kỹ thuật: microservices hay modular monolith

- **Situation:** Team 6 người chuẩn bị xây sản phẩm mới; tech lead muốn chia 8 microservices ngay từ đầu.
- **Task:** Tôi thấy rủi ro vận hành quá lớn với quy mô team, cần nêu quan điểm mà không làm căng thẳng.
- **Action:**
  1. Tôi hỏi riêng tech lead để hiểu mục tiêu thật: lo các module dính chặt nhau như hệ thống cũ.
  2. Đề xuất modular monolith với ranh giới module rõ (project riêng, chỉ giao tiếp qua interface/sự kiện), kèm test kiến trúc (NetArchTest) để chặn phụ thuộc chéo.
  3. Viết ADR so sánh 2 phương án theo tiêu chí: số người, chi phí hạ tầng, thời gian ra MVP, khả năng tách sau.
  4. Đồng ý tiêu chí tách: module nào cần scale/deploy độc lập thì tách thành service.
- **Result:** Team chọn modular monolith; MVP ra sớm hơn kế hoạch 3 tuần; 1 năm sau tách đúng 1 module (thông báo) thành service trong 2 sprint nhờ ranh giới sẵn có.
- **Bài học:** Tranh luận về mục tiêu chung và tiêu chí trước, phương án sau; ghi lại bằng ADR để quyết định không bị tranh cãi lại.

#### Câu chuyện 4 – Cải thiện hiệu năng/chi phí: API báo cáo

- **Situation:** API báo cáo doanh thu có p95 3,2 giây, chiếm 60% CPU của SQL Server giờ cao điểm, chi phí DB phải nâng tier.
- **Task:** Tôi tự đề xuất và nhận việc tối ưu trước khi team nâng cấp DB (thêm ~1.500 USD/tháng).
- **Action:**
  1. Đo trước: Application Insights + Query Store, tìm 3 query chiếm 80% thời gian.
  2. Sửa N+1 trong EF Core bằng projection `Select` sang DTO, `AsNoTracking`, thêm 2 index bao phủ.
  3. Thêm cache Redis 5 phút cho báo cáo ngày (dữ liệu chấp nhận trễ), có invalidation khi chốt sổ.
  4. Viết benchmark k6 để so sánh trước/sau và đưa vào pipeline chạy hằng tuần.
- **Result:** p95 từ 3,2 giây xuống 280 ms; CPU DB giờ cao điểm từ 85% xuống 35%; không cần nâng tier, tiết kiệm ~18.000 USD/năm.
- **Bài học:** Đo trước khi tối ưu; số liệu chi phí giúp thuyết phục quản lý nhanh hơn số liệu kỹ thuật.

#### Câu chuyện 5 – Mentor: giúp junior tự chủ

- **Situation:** Một bạn junior mới vào, PR thường bị trả lại 3–4 lần, mất 1 tuần cho task 2 ngày, ngại hỏi.
- **Task:** Tôi được giao kèm bạn trong 3 tháng.
- **Action:**
  1. 1-1 hàng tuần 30 phút; hỏi mục tiêu của bạn (muốn vững backend).
  2. Pair programming 2 buổi/tuần ở tháng đầu, tôi để bạn cầm bàn phím.
  3. Viết checklist tự review trước khi mở PR (test, null, log, naming) cùng bạn.
  4. Giao task tăng dần độ khó; khi review tôi giải thích "vì sao", đánh dấu rõ góp ý bắt buộc và tuỳ chọn.
- **Result:** Sau 3 tháng, số vòng review trung bình từ 3,5 xuống 1,2; bạn tự làm một tính năng nhỏ end-to-end và sau đó hướng dẫn lại người mới tiếp theo.
- **Bài học:** Mentoring hiệu quả là làm cho người kia không cần mình nữa; checklist viết chung hiệu quả hơn nhắc đi nhắc lại.

#### Câu chuyện 6 – Thất bại/sai lầm: migration khoá bảng

- **Situation:** Tôi viết migration thêm cột `NOT NULL` có default và index cho bảng `Orders` 40 triệu dòng.
- **Task:** Deploy trong giờ làm việc theo quy trình bình thường.
- **Action (sai lầm và cách xử lý):**
  1. Tôi chỉ test trên DB dev vài nghìn dòng; khi chạy production, việc tạo index khoá bảng, API đặt hàng timeout 8 phút.
  2. Tôi báo ngay trên kênh sự cố, nhận trách nhiệm, dừng migration, khôi phục dịch vụ.
  3. Làm lại: tạo index `ONLINE = ON`, chia backfill theo lô 10.000 dòng ngoài giờ cao điểm.
  4. Đề xuất và viết quy tắc: migration trên bảng lớn phải được review riêng và thử trên bản sao dữ liệu production.
- **Result:** Lần chạy lại không ảnh hưởng người dùng; quy tắc mới áp dụng cho cả phòng, 6 tháng không có sự cố migration nào.
- **Bài học:** Kiểm thử với dữ liệu có kích thước giống thật; nhận lỗi sớm giúp sự cố ngắn hơn.

### 1.4. Ma trận câu chuyện ↔ câu hỏi

Một câu chuyện dùng được cho nhiều câu hỏi. Lập bảng này để khi nghe câu hỏi bạn chọn nhanh:

| Câu hỏi | Câu chuyện dùng |
|---|---|
| Dự án bạn tự hào nhất? | 1, 4 |
| Làm việc dưới áp lực? | 2 |
| Thuyết phục người khác? | 3, 4 |
| Chủ động vượt phạm vi việc được giao? | 4, 6 |
| Giúp đồng nghiệp phát triển? | 5 |
| Sai lầm lớn nhất? | 6, 2 |
| Quyết định với thông tin không đủ? | 2, 3 |

## 2. Code review: review gì, góp ý thế nào

### 2.1. Mục đích của code review

Code review không chỉ để "bắt bug". Mục đích theo thứ tự: (1) chia sẻ kiến thức — ít nhất 2 người hiểu mọi thay đổi; (2) giữ thiết kế nhất quán; (3) phát hiện lỗi, rủi ro bảo mật/hiệu năng; (4) mentoring. Những gì máy làm được (format, lint, analyzer, test) thì để CI làm — review con người tập trung vào thứ máy không thấy.

### 2.2. Thứ tự review: từ lớn đến nhỏ

```
 1. Bối cảnh   : PR giải quyết gì? Có ticket/ADR? Kích thước hợp lý (< 400 dòng)?
 2. Thiết kế   : Đặt logic đúng tầng? Có cách đơn giản hơn? Ảnh hưởng chỗ khác?
 3. Đúng đắn   : Nghiệp vụ, case biên, concurrency, lỗi, transaction
 4. Bảo mật    : Kiểm quyền, validation, dữ liệu nhạy cảm
 5. Hiệu năng  : N+1, query, cấp phát, I/O đồng bộ
 6. Test       : Có test cho hành vi mới và case biên? Test có ý nghĩa?
 7. Đọc hiểu   : Đặt tên, độ phức tạp, comment "vì sao"
```

### 2.3. Checklist code review cho .NET

**Đúng đắn**
- [ ] Logic khớp yêu cầu; case biên: null, rỗng, 0, âm, trùng, quá lớn
- [ ] `async` đúng: không `.Result`/`.Wait()`, không `async void`, truyền `CancellationToken`
- [ ] Exception: không nuốt lỗi (`catch {}`), không dùng exception cho luồng thường
- [ ] Transaction: thao tác cần nguyên tử có nằm trong một transaction/aggregate? Gọi ngoài (HTTP, broker) có nằm trong transaction không (→ outbox)?
- [ ] Concurrency: race condition, shared state, optimistic concurrency
- [ ] Idempotency cho consumer/endpoint có retry
- [ ] Thời gian dùng `TimeProvider`/UTC, không `DateTime.Now`

**Bảo mật**
- [ ] Endpoint mới có `RequireAuthorization`/policy; kiểm quyền trên đối tượng (IDOR)
- [ ] Không nối chuỗi SQL (`FromSqlRaw` + `$""`)
- [ ] Input validation; DTO input riêng (chống mass assignment)
- [ ] Không log mật khẩu, token, số thẻ, dữ liệu cá nhân
- [ ] Không secret trong code/config commit

**Hiệu năng**
- [ ] EF Core: N+1, thiếu `AsNoTracking` cho truy vấn chỉ đọc, `ToList()` trước khi lọc, thiếu phân trang
- [ ] Query mới có index phù hợp
- [ ] `HttpClient` qua `IHttpClientFactory`, có timeout
- [ ] Không cấp phát lớn/LINQ nặng trên hot path

**Vận hành & thiết kế**
- [ ] Log có cấu trúc, đủ ngữ cảnh; metric/trace cho luồng mới
- [ ] Migration tương thích ngược; cấu hình mới có giá trị mặc định
- [ ] Đúng tầng kiến trúc, không phụ thuộc ngược (Domain không tham chiếu Infrastructure)
- [ ] Không over-engineering: abstraction có ít nhất 2 nơi dùng hoặc lý do rõ

**Test**
- [ ] Test cho hành vi mới và bug đã sửa (regression)
- [ ] Test đọc được, không flaky, không phụ thuộc thứ tự

### 2.4. Ví dụ review một đoạn code thật

```csharp
// PR: "Thêm API huỷ đơn"
[HttpPost("orders/{id}/cancel")]
public async Task<IActionResult> Cancel(int id)
{
    var order = _db.Orders.Include(o => o.Lines).FirstOrDefault(o => o.Id == id);   // (1)(2)
    if (order.Status == "Paid") return BadRequest("Paid");                              // (3)
    order.Status = "Cancelled";                                                         // (4)
    foreach (var line in order.Lines)
    {
        var product = _db.Products.First(p => p.Id == line.ProductId);                 // (5)
        product.Stock += line.Quantity;
    }
    _db.SaveChanges();                                                                  // (1)
    await _http.PostAsync("https://mail/api/send", null);                              // (6)
    _logger.LogInformation("Cancelled order " + id + " for " + order.CustomerEmail);  // (7)
    return Ok();
}
```

Góp ý mẫu (có nhãn mức độ):

| # | Nhãn | Góp ý |
|---|---|---|
| 1 | blocking | Dùng bản async (`FirstOrDefaultAsync`, `SaveChangesAsync`) và truyền `CancellationToken` để không chặn thread pool. |
| 2 | blocking | Chưa kiểm đơn thuộc user hiện tại → IDOR; `order` có thể null → 500. Đề xuất lọc theo `OwnerId` và trả 404. |
| 3 | suggestion | Rule "đơn đã trả không huỷ được" nên nằm trong `Order.Cancel()` của domain, kèm unit test. |
| 4 | question | Nếu hai request huỷ cùng lúc thì sao? Ta có concurrency token trên `Orders` chưa? |
| 5 | blocking | N+1: mỗi dòng một query. Có thể lấy tất cả product một lần bằng `Where(p => ids.Contains(p.Id))`. |
| 6 | blocking | Gọi email sau khi commit nhưng không có retry; lỗi mạng thì mất email. Đề xuất phát event `OrderCancelled` qua outbox. |
| 7 | nit | Dùng structured logging `LogInformation("Cancelled order {OrderId}", id)`; bỏ email khỏi log (dữ liệu cá nhân). |

### 2.5. Cách góp ý xây dựng

- **Nhắm vào code, không vào người**: "Hàm này có thể bị N+1" thay vì "Bạn lại viết N+1".
- **Gắn nhãn mức độ**: `blocking` (phải sửa), `suggestion` (nên), `nit` (chuyện nhỏ, tuỳ), `question` (tôi chưa hiểu). Người nhận biết ưu tiên, không phải đoán.
- **Giải thích vì sao + đề xuất cụ thể**, tốt nhất kèm code mẫu.
- **Đặt câu hỏi** khi chưa chắc: "Mình hiểu là X, đúng không? Nếu đúng thì…"
- **Khen điều tốt** thật sự: "Test case biên ở đây rất kỹ."
- PR có > 10 bình luận hoặc tranh luận qua lại > 2 lượt → chuyển sang gọi 10 phút.
- Review nhanh (trong vòng 1 ngày làm việc) — PR treo lâu làm chậm cả team.
- Là người được review: PR nhỏ, mô tả rõ, tự review trước, không coi góp ý là tấn công cá nhân.

## 3. Mentoring, ước lượng, technical debt

### 3.1. Mentoring

Mentor là giúp người khác **tự giải quyết được** vấn đề, không phải giải hộ.

| Kỹ thuật | Khi nào | Cách làm |
|---|---|---|
| Pair programming | Người mới, việc khó | Người học cầm bàn phím, mentor hỏi gợi ý |
| Hỏi thay vì trả lời | Họ có đủ nền tảng | "Em đã thử gì? Log nói gì?" |
| Giao việc tăng dần | Xây sự tự tin | Từ bug nhỏ → tính năng nhỏ → tính năng end-to-end |
| 1-1 định kỳ | Mọi lúc | Mục tiêu, trở ngại, phản hồi hai chiều |
| Review có giải thích | Mỗi PR | Nói "vì sao", liên hệ nguyên lý |

Đo hiệu quả bằng: thời gian tự hoàn thành task, số vòng review, mức độ tự chủ khi on-call, họ có bắt đầu giúp người khác không. Mẹo "15 phút": người mới bị kẹt quá 15 phút thì hỏi, nhưng phải mang theo những gì đã thử.

### 3.2. Ước lượng công việc

Ước lượng sai không phải do kém, mà do **bất định**. Senior quản lý bất định chứ không đoán một con số.

1. **Chia nhỏ** (work breakdown) đến mức mỗi phần ≤ 2 ngày; phần không chia được = chưa hiểu đủ.
2. **Xác định ẩn số** và làm **spike** có thời hạn (time-box 1–2 ngày) để giảm rủi ro trước.
3. **Ước lượng theo khoảng** với 3 điểm (PERT): `E = (O + 4M + P) / 6`.
4. Nêu rõ **giả định** ("giả định API đối tác có sandbox") và cập nhật khi giả định đổi.
5. Cộng việc "ẩn": review, test, migration, tài liệu, deploy, phối hợp team khác.
6. Giao theo **lát dọc** (vertical slice) để có phản hồi sớm và đo tốc độ thật.

Ví dụ ước lượng tính năng "hoàn tiền một phần":

| Phần việc | Lạc quan | Khả năng | Bi quan |
|---|---|---|---|
| Domain + test | 1 | 2 | 3 |
| API + validation + auth | 1 | 1,5 | 3 |
| Tích hợp cổng thanh toán | 2 | 4 | 8 |
| Migration + đối soát | 1 | 2 | 4 |
| Review, QA, deploy | 1 | 2 | 3 |

Tổng theo PERT ≈ (6 + 4×11,5 + 21) / 6 ≈ **12 ngày**, trình bày "10–15 ngày, rủi ro lớn nhất là tích hợp cổng thanh toán — đề xuất spike 2 ngày trước để thu hẹp khoảng".

::: tip Khi bị ép deadline
Đừng chỉ nói "không kịp". Đưa lựa chọn: giảm phạm vi (làm phần 80% giá trị trước), thêm người (nếu việc chia được), lùi ngày, hoặc chấp nhận rủi ro cụ thể có ghi lại. Để người quyết định nghiệp vụ chọn.
:::

### 3.3. Technical debt

**Technical debt** là cái giá phải trả sau này vì chọn giải pháp nhanh hôm nay. Không phải mọi nợ đều xấu — nợ **có chủ đích**, có ghi lại và có kế hoạch trả là công cụ kinh doanh hợp lý.

Góc phần tư nợ kỹ thuật (Martin Fowler):

| | Cẩn trọng | Liều lĩnh |
|---|---|---|
| Có chủ đích | "Ra mắt trước, ghi ticket refactor" | "Không có thời gian thiết kế" |
| Vô tình | "Giờ mới biết cách làm tốt hơn" | "Layering là gì?" |

Quy trình xử lý:
1. **Hiện hình**: ghi vào backlog với nhãn `tech-debt`, mô tả **tác động** (bug lặp lại, mất thêm X giờ mỗi tính năng, rủi ro bảo mật).
2. **Ưu tiên** theo lợi ích/chi phí, ưu tiên nợ nằm ở vùng code sửa thường xuyên (hotspot) — nợ ở chỗ không ai đụng có thể để yên.
3. **Trả dần**: boy scout rule (dọn khi đi qua), dành 10–20% capacity mỗi sprint, gắn với tính năng sắp làm.
4. **Nói ngôn ngữ kinh doanh** với PO: "Refactor module giá mất 5 ngày, giúp mỗi tính năng khuyến mãi sau nhanh hơn 2 ngày, có 4 tính năng trong quý → hoà vốn sau 3 tính năng."
5. **Ngăn nợ mới**: ADR, analyzer, test kiến trúc, definition of done.

## Tự kiểm tra

<details class="qa"><summary>Câu chuyện STAR của bạn hay dùng "chúng tôi". Vì sao đó là vấn đề?</summary>

Interviewer đánh giá **bạn**, không đánh giá team. "Chúng tôi" làm họ không biết phần đóng góp của bạn và sẽ phải hỏi lại, hoặc chấm thấp tín hiệu ownership. Dùng "tôi" cho hành động của bạn; dùng "team" khi nói kết quả chung hoặc ghi nhận người khác.

</details>

<details class="qa"><summary>Bạn review PR của một Senior khác và thấy thiết kế có vấn đề lớn. Bạn làm gì?</summary>

Không viết 20 bình luận. Hỏi trước để hiểu bối cảnh ("mình thấy X, có lý do gì mình chưa biết không?"), đề xuất trao đổi trực tiếp 15 phút, đưa phương án cụ thể và tiêu chí so sánh. Nếu là quyết định kiến trúc lớn, đề xuất viết ADR. Lần sau đề xuất thảo luận thiết kế trước khi code cho thay đổi lớn.

</details>

<details class="qa"><summary>PM hỏi "tính năng này mất bao lâu?" khi yêu cầu chưa rõ. Bạn trả lời thế nào?</summary>

Không đưa một con số ngay. Đưa khoảng ước lượng kèm giả định và rủi ro lớn nhất, đề xuất spike có thời hạn để thu hẹp khoảng, chia thành lát dọc để giao phần giá trị nhất trước, và hẹn cập nhật ước lượng sau spike.

</details>

<details class="qa"><summary>Làm sao thuyết phục PO dành thời gian xử lý technical debt?</summary>

Định lượng tác động bằng ngôn ngữ kinh doanh: thời gian giao tính năng chậm thêm bao nhiêu, số sự cố/bug, rủi ro bảo mật/tuân thủ. Đưa chi phí trả nợ và điểm hoà vốn. Gắn việc trả nợ với tính năng sắp làm, đề xuất ngân sách cố định 10–20% mỗi sprint thay vì "một sprint refactor lớn".

</details>

<details class="qa"><summary>Góp ý code review thế nào để không làm người nhận khó chịu?</summary>

Nhắm vào code chứ không vào người; giải thích vì sao và đề xuất cụ thể; gắn nhãn mức độ (blocking/suggestion/nit/question); đặt câu hỏi khi chưa chắc; khen điều làm tốt; chuyển sang nói chuyện trực tiếp khi tranh luận kéo dài; review kịp thời.

</details>

<details class="qa"><summary>Kể về một lần bạn mắc sai lầm.</summary>

Dùng STAR với sai lầm thật và có hậu quả thật (ví dụ câu chuyện 6: migration khoá bảng). Trọng tâm: nhận trách nhiệm ngay, khôi phục nhanh, tìm nguyên nhân gốc, thay đổi quy trình để không lặp lại, và bài học cá nhân. Tránh đổ lỗi và tránh "thất bại giả".

</details>

## Nhớ nhanh

- Behavioral chấm tín hiệu: ownership, phạm vi ảnh hưởng, đánh đổi, giao tiếp, học hỏi, số liệu.
- STAR 2 phút: S+T 20 giây, Action 60 giây (nói "tôi"), Result có số, thêm bài học.
- 6 câu chuyện: thách thức, sự cố, bất đồng, tối ưu, mentor, sai lầm — lập ma trận dùng lại.
- Review từ lớn đến nhỏ: bối cảnh → thiết kế → đúng đắn → bảo mật → hiệu năng → test → đọc hiểu.
- Góp ý có nhãn blocking/suggestion/nit/question, kèm "vì sao" và đề xuất.
- Mentor = giúp người khác tự chủ; đo bằng số vòng review, mức tự chủ.
- Ước lượng theo khoảng, nêu giả định, spike cho ẩn số, giao lát dọc.
- Nợ kỹ thuật: hiện hình, đo tác động, ưu tiên hotspot, trả 10–20% mỗi sprint, nói bằng ngôn ngữ kinh doanh.

[← Về Tuần 8](/weeks/week-8)
