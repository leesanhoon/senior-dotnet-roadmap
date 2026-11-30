# Tuần 8 · Ngày 6 – Hồ sơ & câu hỏi ngược

::: info Hôm nay học gì
CV quyết định bạn có được mời phỏng vấn hay không; phần hỏi ngược cuối buổi quyết định ấn tượng cuối cùng — và giúp bạn đánh giá công ty có đáng để về hay không. Hôm nay bạn viết lại CV theo tác động đo được, chuẩn bị bộ câu hỏi hỏi ngược theo từng vòng, và nghiên cứu công ty mục tiêu theo một khung có hệ thống. Thời lượng: ~120 phút.
:::

## Checklist hôm nay

<Task id="w8-16">Cập nhật CV theo kết quả đo được (số liệu, tác động)</Task>

<Task id="w8-17">Chuẩn bị câu hỏi hỏi lại nhà tuyển dụng</Task>

<Task id="w8-18">Tìm hiểu kỹ công ty mục tiêu (sản phẩm, stack, quy mô)</Task>

## 1. Cập nhật CV theo kết quả đo được

### 1.1. Người đọc CV đọc thế nào?

CV của bạn đi qua 2 "người đọc":
1. **Hệ thống ATS / recruiter**: lọc theo từ khoá khớp mô tả công việc (C#, ASP.NET Core, Azure, microservices…), đọc lướt **6–10 giây**.
2. **Hiring manager / engineer**: đọc kỹ hơn, tìm **tác động** và **phạm vi**: bạn đã giải quyết vấn đề gì, lớn cỡ nào, kết quả ra sao — và chọn ra điểm để hỏi trong phỏng vấn.

Vì vậy CV Senior không phải danh sách nhiệm vụ ("phát triển API", "tham gia họp scrum") mà là danh sách **thành tựu có số liệu**.

### 1.2. Công thức viết một dòng thành tựu

```text
[Động từ mạnh] + [làm gì, bằng công nghệ/cách nào] + [kết quả đo được] (+ phạm vi/bối cảnh)
```

Biến đổi trước → sau:

| Trước (nhiệm vụ) | Sau (thành tựu) |
|---|---|
| Phát triển API cho module thanh toán | Dẫn dắt tách module thanh toán khỏi monolith sang .NET 8 theo strangler fig, giảm thời gian release từ 2 ngày xuống 2 giờ, 0 sự cố thanh toán trong 2 quý |
| Tối ưu hiệu năng database | Giảm p95 API báo cáo từ 3,2 s xuống 280 ms bằng sửa N+1 EF Core, index bao phủ và cache Redis; tránh nâng tier DB (~18.000 USD/năm) |
| Viết unit test | Đưa integration test với Testcontainers vào CI cho 4 service, phát hiện sớm 12 lỗi SQL/mapping trong quý đầu, CI dưới 8 phút |
| Hướng dẫn thành viên mới | Mentor 3 developer junior; xây checklist review giúp số vòng review trung bình giảm từ 3,5 xuống 1,2 |
| Làm CI/CD | Chuyển pipeline Azure DevOps sang YAML template dùng chung cho 15 repo, thay secret bằng workload identity federation |

Động từ mạnh nên dùng: *dẫn dắt, thiết kế, xây dựng, tối ưu, giảm, tăng, tự động hoá, chuyển đổi, chuẩn hoá, mentor, đề xuất và triển khai*. Tránh: *tham gia, hỗ trợ, phụ trách* (không cho biết bạn đã làm gì).

### 1.3. Lấy số liệu ở đâu khi "không nhớ"?

- Dashboard APM (Application Insights, Grafana): latency, error rate trước/sau.
- Lịch sử pipeline: thời gian build, tần suất deploy.
- Jira/Azure Boards: số ticket bug trước/sau, lead time.
- Hoá đơn cloud: chi phí trước/sau.
- Quy mô hệ thống: số request/ngày, số user, số giao dịch, dung lượng dữ liệu.
- Không có số chính xác → dùng **ước lượng trung thực** với "khoảng"/"~" và sẵn sàng giải thích cách ước lượng. **Không bịa** — interviewer sẽ hỏi "đo thế nào?".

Bạn có thể dùng một đoạn C# nhỏ để tính đúng phần trăm cải thiện từ số liệu thô (tránh viết sai kiểu "giảm 1100%"):

```csharp
// Tính % thay đổi chuẩn: (sau - trước) / trước
static string Change(double before, double after, string unit)
{
    var pct = (after - before) / before * 100;
    var dir = pct < 0 ? "giảm" : "tăng";
    var factor = before > after ? before / after : after / before;
    return $"{dir} {Math.Abs(pct):0}% ({before}{unit} → {after}{unit}, ~{factor:0.#}x)";
}

Console.WriteLine(Change(3200, 280, " ms"));   // giảm 91% (3200 ms → 280 ms, ~11.4x)
Console.WriteLine(Change(420, 1150, " rps"));  // tăng 174% (420 rps → 1150 rps, ~2.7x)
```

### 1.4. Cấu trúc CV Senior .NET (1–2 trang)

```text
HỌ TÊN — Senior .NET Backend Engineer
Email · SĐT · LinkedIn · GitHub (link capstone) · Thành phố

TÓM TẮT (3 dòng)
6 năm backend .NET, chuyên hệ thống thanh toán/thương mại điện tử quy mô ~30k giao dịch/ngày.
Mạnh về thiết kế API, tối ưu dữ liệu (SQL Server, EF Core, Redis) và hệ thống phân tán
(RabbitMQ, outbox, observability). Đã dẫn dắt team 4 người và mentor junior.

KỸ NĂNG (nhóm theo chủ đề, khớp JD)
C#/.NET 8–9, ASP.NET Core, EF Core, Dapper · SQL Server, PostgreSQL, Redis ·
RabbitMQ/MassTransit · Docker, Kubernetes (AKS), Azure · GitHub Actions, Azure DevOps ·
xUnit, Testcontainers, k6 · OpenTelemetry

KINH NGHIỆM (đảo ngược thời gian; 3–5 dòng thành tựu mỗi vị trí)
Công ty X — Backend Developer (chính) | 2022 – nay
• Dẫn dắt tách module thanh toán …
• Giảm p95 API báo cáo …
• Mentor 3 junior …

DỰ ÁN CÁ NHÂN
Order & Payment Platform — .NET 9, Clean Architecture, Outbox + RabbitMQ, OpenTelemetry,
CI/CD GitHub Actions. Load test k6: 420 → 1.150 rps. github.com/hoon/ordering

HỌC VẤN · CHỨNG CHỈ (ngắn)
```

### 1.5. Lỗi CV hay gặp

- Liệt kê 40 công nghệ, kể cả thứ chỉ "từng nghe" → bị hỏi là lộ. Chỉ ghi thứ bạn trả lời được 2 câu hỏi đào sâu.
- Thanh "mức độ kỹ năng" (C# 90%) — vô nghĩa.
- Ảnh, ngày sinh, tình trạng hôn nhân (không cần, với công ty quốc tế còn bị coi là thiếu chuyên nghiệp).
- Một CV gửi mọi nơi → hãy **chỉnh theo từng JD**: đưa thành tựu liên quan nhất lên đầu, dùng đúng từ khoá của JD.
- Lỗi chính tả, định dạng lộn xộn, file tên `CV_final_v3_moi.docx` → đặt tên `HoTen_Senior_NET_CV.pdf`.
- Cập nhật LinkedIn và GitHub cho **khớp** với CV; ghim repo capstone lên đầu GitHub.

## 2. Câu hỏi hỏi ngược nhà tuyển dụng

### 2.1. Vì sao phần này quan trọng?

"Bạn có câu hỏi gì không?" không phải phép lịch sự. Interviewer đánh giá: bạn quan tâm điều gì (học hỏi, chất lượng, sản phẩm hay chỉ lương), bạn có tìm hiểu công ty không, và cách bạn suy nghĩ ở vai trò Senior. Đồng thời đây là cơ hội duy nhất để **bạn** phỏng vấn họ — phát hiện "cờ đỏ" trước khi nhận việc.

Trả lời "Dạ em không có câu hỏi gì" là điểm trừ. Chuẩn bị 10–15 câu, mỗi vòng chọn 2–4 câu phù hợp với người đối diện.

### 2.2. Bộ câu hỏi theo người phỏng vấn

**Với recruiter/HR (vòng đầu)**
1. Quy trình phỏng vấn gồm mấy vòng, mỗi vòng tập trung vào gì?
2. Vị trí này mở mới hay thay người? (Mở mới → team đang mở rộng; thay người → hỏi khéo lý do.)
3. Team có bao nhiêu người, làm việc với những vai trò nào?
4. Chính sách làm việc từ xa/hybrid, ngân sách học tập?

**Với engineer/tech lead (vòng kỹ thuật)**
1. Một ngày làm việc điển hình của Senior trong team trông thế nào?
2. Code đi từ máy developer lên production qua những bước nào, mất bao lâu? Tần suất deploy?
3. Thách thức kỹ thuật lớn nhất team đang gặp trong 6 tháng tới là gì?
4. Team ra quyết định kiến trúc thế nào? Có ADR/RFC không?
5. Team xử lý technical debt ra sao, có thời gian dành riêng không?
6. On-call được tổ chức thế nào? Sự cố gần nhất là gì và team rút ra gì?
7. Test tự động và quan sát hệ thống đang ở mức nào?

**Với engineering manager / hiring manager**
1. Sau 3 tháng và 6 tháng, điều gì cho thấy người ở vị trí này làm tốt?
2. Senior trong team được kỳ vọng ảnh hưởng ngoài phạm vi code thế nào (mentoring, thiết kế, quy trình)?
3. Lộ trình phát triển từ Senior lên Staff/Lead ở công ty như thế nào?
4. Anh/chị thấy điểm mạnh và điểm cần cải thiện lớn nhất của team hiện tại là gì?
5. Phản hồi hiệu suất được đưa ra thế nào, bao lâu một lần?

**Câu kết (mọi vòng)**
- "Từ buổi hôm nay, anh/chị có băn khoăn nào về việc em phù hợp với vị trí này không, để em có thể làm rõ?" — câu này cho bạn cơ hội sửa ấn tượng sai ngay tại chỗ.
- "Bước tiếp theo của quy trình là gì và khi nào em có thể nhận phản hồi?"

### 2.3. Câu hỏi nên tránh

| Tránh | Lý do / hỏi thay bằng |
|---|---|
| "Công ty làm sản phẩm gì?" | Lộ ra chưa tìm hiểu. Hỏi sâu hơn về sản phẩm đã đọc |
| Hỏi lương ở vòng kỹ thuật | Để vòng HR/offer |
| "Bao giờ được tăng lương/thăng chức?" | Hỏi "tiêu chí đánh giá và lộ trình phát triển" |
| Câu có thể tra trên website | Tốn cơ hội hỏi |

### 2.4. Đọc "cờ đỏ" từ câu trả lời

| Câu trả lời | Có thể nghĩa là |
|---|---|
| "Deploy mỗi tháng một lần, cuối tuần" | Quy trình thủ công, rủi ro cao, tăng ca |
| "Chưa có test, sắp làm" | Nợ kỹ thuật lớn, sự cố thường xuyên |
| "Senior thì làm hết mọi thứ" | Kỳ vọng không rõ, quá tải |
| Không trả lời được tiêu chí thành công | Đánh giá cảm tính |
| Nhiều người rời team gần đây | Vấn đề quản lý/văn hoá |

Không phải cờ đỏ nào cũng là lý do từ chối — có khi đó chính là lý do họ cần một Senior. Quan trọng là bạn biết trước để quyết định.

## 3. Tìm hiểu công ty mục tiêu

### 3.1. Khung nghiên cứu 45 phút

| Mảng | Câu hỏi cần trả lời | Nguồn |
|---|---|---|
| Sản phẩm | Bán gì, cho ai, kiếm tiền thế nào? | Website, dùng thử sản phẩm |
| Quy mô | Bao nhiêu user/giao dịch, bao nhiêu kỹ sư? | Trang tuyển dụng, LinkedIn, báo |
| Tech stack | .NET bản nào, cloud nào, kiến trúc gì? | JD, blog kỹ thuật, GitHub, talk |
| Tình hình | Gọi vốn, mở rộng, sản phẩm mới, khó khăn? | Tin tức 12 tháng gần đây |
| Văn hoá | Cách làm việc, đánh giá của nhân viên | Đánh giá trên các trang review, bài chia sẻ |
| Người phỏng vấn | Vai trò, nền tảng kỹ thuật | LinkedIn |

### 3.2. Mẫu ghi chép công ty

```md
# Công ty: <tên> — vị trí Senior .NET Backend

## Sản phẩm
- Nền tảng ví điện tử/thanh toán cho merchant vừa và nhỏ; ~2 triệu user; doanh thu từ phí giao dịch

## Stack (từ JD + blog)
- .NET 8, ASP.NET Core, SQL Server + Redis, Kafka, AKS trên Azure, Azure DevOps
- Đang chuyển từ monolith sang microservices (bài blog 03/2026)

## Vì sao vị trí này tồn tại (giả thuyết)
- Mở rộng sang thị trường mới → cần scale hệ thống thanh toán, tăng độ tin cậy

## Kinh nghiệm của mình khớp ở đâu
- Tách module thanh toán khỏi monolith (STAR 1) ↔ họ đang chuyển sang microservices
- Outbox/idempotency (capstone) ↔ thanh toán cần không mất/không trùng giao dịch
- Azure DevOps YAML template ↔ họ dùng Azure DevOps

## Câu hỏi riêng cho họ
- Đang tách monolith theo cách nào (strangler? theo domain nào trước)?
- Kafka dùng cho event sourcing hay chỉ integration event?

## Rủi ro / cần làm rõ
- Review nhân viên nhắc nhiều OT cuối quý
```

### 3.3. Biến nghiên cứu thành câu trả lời

Câu "**Vì sao bạn muốn làm ở đây?**" chắc chắn được hỏi. Công thức: **sản phẩm/thách thức của họ + kinh nghiệm của bạn khớp ở đâu + điều bạn muốn phát triển**.

> "Em đọc bài blog của team về việc tách hệ thống thanh toán khỏi monolith. Đó đúng là việc em đã làm ở công ty hiện tại — em dẫn dắt tách module thanh toán theo hướng strangler fig và đối soát tự động. Ở quy mô 2 triệu user của anh chị, các bài toán idempotency và nhất quán dữ liệu khó hơn nhiều, và em muốn được đóng góp cũng như học từ quy mô đó."

Ngoài ra: gắn tên sản phẩm/công nghệ của họ vào câu trả lời kỹ thuật ("với Kafka như hệ thống của anh chị thì…") — cho thấy bạn đã chuẩn bị, nhưng đừng giả vờ biết nội bộ của họ.

## Tự kiểm tra

<details class="qa"><summary>Viết lại dòng CV "Phụ trách phát triển các API cho hệ thống bán hàng" theo hướng thành tựu.</summary>

Ví dụ: "Thiết kế và xây dựng 25+ REST API trên ASP.NET Core 8 cho hệ thống bán hàng ~30.000 đơn/ngày; chuẩn hoá xử lý lỗi bằng ProblemDetails và rate limiting, giảm 40% ticket hỗ trợ liên quan đến lỗi API." Cấu trúc: động từ mạnh + làm gì bằng gì + kết quả đo được + quy mô. Số liệu phải là số thật hoặc ước lượng trung thực.

</details>

<details class="qa"><summary>Vì sao không nên liệt kê mọi công nghệ từng dùng trong CV?</summary>

Mỗi từ khoá trên CV là một chủ đề interviewer có quyền hỏi sâu. Liệt kê thứ chỉ biết sơ qua dễ lộ điểm yếu và làm loãng điểm mạnh. Chỉ ghi công nghệ bạn trả lời được câu hỏi đào sâu, nhóm theo chủ đề và ưu tiên từ khoá trong JD.

</details>

<details class="qa"><summary>Kể 3 câu hỏi hỏi ngược tốt cho tech lead và lý do chọn.</summary>

(1) "Code đi lên production qua những bước nào, bao lâu?" — đánh giá độ trưởng thành DevOps. (2) "Thách thức kỹ thuật lớn nhất 6 tháng tới?" — biết mình sẽ làm gì và cho thấy quan tâm đóng góp. (3) "Team xử lý sự cố và on-call thế nào, sự cố gần nhất học được gì?" — đánh giá văn hoá blameless và tải vận hành.

</details>

<details class="qa"><summary>Trả lời "Vì sao bạn muốn làm ở công ty chúng tôi?" thế nào?</summary>

Kết hợp ba phần: điều cụ thể về sản phẩm/thách thức kỹ thuật của họ (từ nghiên cứu), kinh nghiệm của bạn khớp ở đâu (kèm một thành tựu), và điều bạn muốn phát triển ở đó. Tránh câu chung chung ("công ty lớn, môi trường tốt") hoặc chỉ nói về lương.

</details>

<details class="qa"><summary>Câu hỏi cuối "anh chị có băn khoăn nào về em không?" có lợi gì?</summary>

Cho bạn biết ngay điểm interviewer còn nghi ngờ và cơ hội làm rõ (bổ sung ví dụ, sửa hiểu lầm) trước khi họ viết đánh giá. Đồng thời thể hiện sự tự tin và cởi mở với phản hồi.

</details>

## Nhớ nhanh

- CV = thành tựu có số liệu: động từ mạnh + làm gì bằng gì + kết quả + quy mô.
- Số liệu lấy từ APM, pipeline, ticket, hoá đơn cloud; không bịa, ước lượng thì nói rõ.
- Chỉ ghi công nghệ trả lời được câu đào sâu; chỉnh CV theo từng JD; link capstone + GitHub.
- Hỏi ngược: chuẩn bị 10–15 câu, chọn theo người đối diện; luôn có câu "băn khoăn về em" và "bước tiếp theo".
- Đọc cờ đỏ: deploy thủ công, không test, kỳ vọng mơ hồ, nghỉ việc nhiều.
- Nghiên cứu công ty: sản phẩm, quy mô, stack, tình hình, văn hoá, người phỏng vấn → ghi chép theo mẫu.
- "Vì sao muốn làm ở đây" = thách thức của họ + kinh nghiệm khớp + điều muốn phát triển.

[← Về Tuần 8](/weeks/week-8)
