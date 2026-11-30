# Tuần 4 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Ngày tổng hợp mảng **Kiến trúc & Thiết kế**: SOLID, design patterns, Clean Architecture, DDD, CQRS & MediatR, modular monolith vs microservices. Đây là mảng mà phỏng vấn Senior **không có đáp án đúng duy nhất** — người phỏng vấn đánh giá cách bạn lập luận về đánh đổi. Hôm nay bạn luyện nói thành tiếng, ôn flashcard và viết nhật ký tuần. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-19">Trả lời thành tiếng câu hỏi tuần 4</Task>

<Task id="w4-20">Ôn flashcard Kiến trúc</Task>

<Task id="w4-21">Nhật ký tuần</Task>

## 1. Trả lời thành tiếng câu hỏi tuần 4

### 1.1 Bảng tóm tắt cả tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | SOLID | SRP = một lý do thay đổi; OCP bằng Strategy/Decorator; LSP (Square/Rectangle, hợp đồng hành vi); ISP interface nhỏ; DIP ≠ DI; DRY/KISS/YAGNI; composition > inheritance; coupling thấp, cohesion cao |
| 2 | Design patterns | Factory/Builder; Singleton → DI lifetime; Adapter, Decorator (Scrutor), Facade, Proxy; Strategy (keyed services), Observer (event/`IObservable`), Mediator, Chain of Responsibility (middleware), Specification |
| 3 | Clean Architecture | 4 tầng, dependency rule hướng vào trong; port/adapter; composition root; Vertical Slice; `DbSet` = repository, `DbContext` = UoW; repository theo aggregate |
| 4 | DDD | Ubiquitous language; bounded context, context map, ACL; entity vs value object; aggregate nhỏ, tham chiếu bằng Id, invariant; domain event, domain service; rich vs anemic |
| 5 | CQRS & MediatR | Command vs query; 4 mức CQRS; pipeline Logging → Validation → Transaction; Result vs exception; ProblemDetails |
| 6 | Monolith vs Microservices | Modular monolith (Contracts, schema riêng, event + outbox); chi phí microservices; monolith first; Strangler Fig; distributed monolith; ADR |

### 1.2 Cách luyện nói

1. Đọc câu hỏi, **không nhìn màn hình**, bấm đồng hồ 90–120 giây.
2. Trả lời theo khung **Bối cảnh → Lựa chọn → Đánh đổi → Khuyến nghị**. Với câu thiết kế, bắt đầu bằng **hỏi lại yêu cầu** ("team bao nhiêu người? tải bao nhiêu? domain phức tạp tới đâu?").
3. Ghi âm, nghe lại: có câu "tuỳ trường hợp" mà không nói *tuỳ vào gì* không? Có ví dụ code/dự án cụ thể không?
4. Mở đáp án, bổ sung ý thiếu, nói lại lần hai.

::: tip Mẹo nói như Senior
- Tránh tuyệt đối hoá: "luôn dùng repository", "microservices là tốt nhất". Nói **khi nào** và **khi nào không**.
- Đặt tên pattern **sau** khi mô tả vấn đề: "chỗ này cần thay thuật toán lúc chạy, nên tôi dùng Strategy" — không phải "tôi thích dùng Strategy".
- Kể chi phí bạn **chấp nhận**: "đổi lại chúng tôi phải chịu eventual consistency, nên UI hiển thị trạng thái 'đang xử lý'".
:::

### 1.3 Câu hỏi tổng hợp tuần 4

<details class="qa"><summary>Thiết kế từ đầu backend cho hệ thống đặt hàng của một startup 5 dev. Bạn chọn kiến trúc gì và tổ chức code ra sao?</summary>

1. **Hỏi lại**: tải dự kiến, độ phức tạp nghiệp vụ, thời hạn ra mắt, kỹ năng DevOps của team.
2. **Kiến trúc triển khai**: modular monolith — 5 dev, domain chưa ổn định, cần ra mắt nhanh; microservices sẽ tốn chi phí vận hành mà chưa có lợi ích.
3. **Module** theo bounded context: Catalog, Ordering, Payment, Notification; mỗi module có Contracts công khai, `DbContext` và schema riêng; giao tiếp qua interface hoặc integration event + outbox.
4. **Bên trong module**: Ordering (nghiệp vụ phức tạp) dùng rich domain model (aggregate `Order`, value object `Money`) + use case handler theo feature folder; Catalog (chủ yếu CRUD) dùng `DbContext` trực tiếp, không ép DDD.
5. **CQRS mức 1**: command qua aggregate, query projection/Dapper. Pipeline behavior cho validation, logging, transaction.
6. **Bảo vệ ranh giới**: architecture test trong CI. Ghi ADR cho quyết định.
7. **Điều kiện tách service**: khi Payment cần cô lập (PCI DSS) hoặc Catalog cần scale riêng → Strangler Fig.

</details>

<details class="qa"><summary>Đây là một class <code>OrderService</code> 2.000 dòng. Bạn refactor thế nào mà không làm vỡ production?</summary>

1. **Lưới an toàn trước**: viết characterization test (test ghi lại hành vi hiện tại) cho các luồng chính; bật log/metric.
2. **Tìm các lý do thay đổi** (SRP): tính giá, khuyến mãi, tồn kho, thông báo, xuất hoá đơn → mỗi nhóm thành một class/handler.
3. Đẩy **invariant vào entity** (`order.Submit()`, `order.AddLine()`) để bỏ setter public — chuyển dần từ anemic sang rich.
4. Phần `switch` theo loại (phí ship, phương thức thanh toán) → **Strategy**; side effect (email, điểm thưởng) → **domain event**.
5. Làm **từng bước nhỏ**, mỗi bước một PR, test xanh, deploy được (strangler trong code: class mới, chuyển dần caller, xoá class cũ).
6. Không viết lại từ đầu (big bang rewrite) — rủi ro cao nhất.

</details>

<details class="qa"><summary>DIP khác DI và IoC container thế nào? Cho ví dụ trong Clean Architecture.</summary>

DIP là **nguyên tắc**: module cấp cao không phụ thuộc chi tiết cấp thấp, cả hai phụ thuộc abstraction và abstraction thuộc phía cấp cao. DI là **kỹ thuật** truyền dependency từ ngoài vào (constructor injection). IoC container (`IServiceCollection`) là **công cụ** tự động DI. Ví dụ: `IOrderRepository` định nghĩa ở Application (cấp cao sở hữu abstraction), `OrderRepository` ở Infrastructure cài đặt, `Program.cs` đăng ký DI → Application không tham chiếu EF Core.

</details>

<details class="qa"><summary>Decorator, Proxy, Adapter, Facade đều "bọc" một object. Phân biệt thế nào?</summary>

Khác nhau ở **ý định**: Adapter đổi **interface** để hai thứ không tương thích làm việc được với nhau; Decorator giữ nguyên interface, **thêm hành vi** (cache, log, retry) và xếp chồng được; Proxy giữ nguyên interface, **kiểm soát truy cập** (lazy, phân quyền, remote); Facade đưa ra **interface đơn giản hơn** cho cả một hệ con phức tạp. Ví dụ .NET: `DelegatingHandler` của `HttpClient` là decorator; DispatchProxy/EF lazy-loading proxy là proxy.

</details>

<details class="qa"><summary>Có nên dùng generic repository với EF Core? Bảo vệ quan điểm.</summary>

Thường không: `DbSet` đã là repository, `DbContext` đã là UoW; generic repository che mất `Include`, projection, `AsNoTracking`, `ExecuteUpdate` → hoặc load thừa, hoặc lộ `IQueryable` (khi đó lớp bọc vô nghĩa). Dùng repository **chuyên biệt theo aggregate** khi làm DDD/Clean để đóng gói cách nạp aggregate và giữ Domain không phụ thuộc EF; phía đọc truy vấn thẳng. Test bằng SQLite/Testcontainers thay vì mock `DbSet`.

</details>

<details class="qa"><summary>Aggregate <code>Order</code> và tồn kho: khi đặt hàng phải trừ kho. Đặt cả hai vào một transaction hay không?</summary>

Theo DDD: `Order` và `StockItem` là hai aggregate (khác vòng đời, khác tần suất cập nhật; gộp lại sẽ thành aggregate khổng lồ, xung đột concurrency). Một transaction sửa một aggregate; `OrderPlaced` → handler đặt giữ kho (reservation) → thất bại thì phát `StockReservationFailed` để huỷ đơn (saga/bù trừ). Đánh đổi: eventual consistency, có cửa sổ bán vượt kho nhỏ. Nếu nghiệp vụ không chấp nhận (hàng giới hạn, flash sale), có thể trừ kho đồng bộ trong cùng transaction khi cùng DB — ngoại lệ có chủ đích, ghi lại trong ADR.

</details>

<details class="qa"><summary>CQRS + MediatR: kể pipeline của bạn và vì sao thứ tự như vậy.</summary>

Logging/metrics ngoài cùng (ghi nhận mọi kết quả kể cả lỗi validation) → Authorization → Validation bằng FluentValidation (trả 400 trước khi tốn tài nguyên) → Transaction chỉ cho command, bọc execution strategy (transaction ngắn nhất, sát handler) → Handler. Query có thể thêm caching behavior. Lỗi nghiệp vụ dự kiến trả `Result`, map ra ProblemDetails một chỗ; lỗi kỹ thuật để exception handler toàn cục.

</details>

<details class="qa"><summary>Khi nào bạn chọn microservices? Nêu tín hiệu cụ thể.</summary>

Khi có nhiều team (≥ 3) bị nghẽn vì release chung; ranh giới domain đã ổn định; có phần hệ thống hồ sơ tải rất khác (cần scale riêng); yêu cầu cô lập (bảo mật, tuân thủ, công nghệ khác); và đã có nền tảng CI/CD, container, observability. Tách dần từ modular monolith bằng Strangler Fig, bắt đầu từ module ít phụ thuộc nhất hoặc có lý do mạnh nhất. Tránh distributed monolith: mỗi service phải deploy độc lập và sở hữu DB.

</details>

## 2. Ôn flashcard Kiến trúc

Trang [Flashcard](/flashcards) có bộ thẻ ôn ngắt quãng (spaced repetition).

1. Vào [/flashcards](/flashcards), chọn chủ đề **"Kiến trúc"**.
2. Trả lời **thành tiếng** trước khi lật thẻ. Với thẻ về pattern, nói thêm **một ví dụ .NET có sẵn** (middleware = Chain of Responsibility, `DelegatingHandler` = Decorator, `IOptions` + `IServiceProvider` = Factory...).
3. Chấm trung thực; thẻ sai ≥ 2 lần → đọc lại bài ngày tương ứng (bảng mục 1.1).
4. Tự viết thêm 3–5 thẻ cho điểm hay quên, ví dụ:
   - "Dependency rule?" → phụ thuộc source code chỉ hướng vào trong; Domain không phụ thuộc gì.
   - "Một transaction sửa mấy aggregate?" → một; nhất quán chéo dùng domain event.
   - "Distributed monolith?" → nhiều service nhưng phải deploy cùng nhau / chung DB.
   - "Captive dependency?" → singleton giữ scoped → lỗi; `ValidateScopes` phát hiện.
   - "ADR gồm gì?" → bối cảnh, lựa chọn, quyết định, hệ quả, điều kiện xem xét lại.

## 3. Nhật ký tuần

Ghi vào trang [Nhật ký](/journal/) hoặc sổ tay riêng, 15–20 phút.

### 3.1 Mẫu nhật ký tuần 4

```md
## Nhật ký Tuần 4 – Kiến trúc & Thiết kế (ngày ..../..../....)

### Đã hoàn thành
- [ ] 6 bài học + bài ôn tập
- [ ] Refactor 1 class vi phạm SRP/OCP (trước: ... dòng, sau: ... class)
- [ ] Dựng solution Clean Architecture 4 project + architecture test
- [ ] Aggregate Order với invariant + unit test domain (số test: ...)
- [ ] MediatR pipeline: logging, validation, transaction
- [ ] ADR-0001 cho capstone (link: ...)

### 3 điều quan trọng nhất học được
1.
2.
3.

### Điều còn mơ hồ (cần ôn lại)
- Ví dụ: ranh giới aggregate khi có quy tắc liên quan nhiều aggregate
-

### Quyết định kiến trúc có thể kể (khung ADR)
- Bối cảnh: team ..., tải ..., ràng buộc ...
- Lựa chọn: A / B / C
- Quyết định và lý do: ...
- Hệ quả tiêu cực đã chấp nhận: ...
- Khi nào xem xét lại: ...

### Tự chấm (1–5)
- SOLID & nguyên tắc thiết kế: _ / 5
- Design patterns: _ / 5
- Clean Architecture / Vertical Slice: _ / 5
- DDD (strategic + tactical): _ / 5
- CQRS & MediatR: _ / 5
- Monolith vs Microservices: _ / 5

### Kế hoạch tuần sau
- Ôn lại phần điểm thấp nhất: ...
- Chuẩn bị cho Tuần 5: ...
```

### 3.2 Gợi ý điền phần "quyết định kiến trúc"

Nếu chưa có quyết định thật ở công ty, dùng chính ADR-0001 của capstone (Ngày 6) hoặc một quyết định nhỏ hơn bạn từng làm: "chọn Dapper cho báo cáo thay vì EF", "bỏ generic repository", "tách module Notification ra xử lý nền". Điều quan trọng là nói được **lựa chọn bị loại và lý do**, cùng **cái giá chấp nhận**.

## Tự kiểm tra

<details class="qa"><summary>Nói trong 30 giây: Clean Architecture là gì?</summary>

Cách tổ chức code đặt nghiệp vụ (Domain) ở trung tâm, Application chứa use case và interface cho hạ tầng, Infrastructure cài đặt interface đó, Presentation là lớp mỏng; phụ thuộc chỉ hướng vào trong nhờ DIP. Lợi ích: test nghiệp vụ không cần DB, đổi hạ tầng không chạm nghiệp vụ. Chi phí: nhiều project và mapping — không đáng cho CRUD đơn giản.

</details>

<details class="qa"><summary>Nói trong 30 giây: bounded context và aggregate khác nhau thế nào?</summary>

Bounded context là ranh giới **mô hình và ngôn ngữ** ở cấp chiến lược — thường tương ứng một module/service/team, chứa nhiều aggregate. Aggregate là ranh giới **nhất quán transaction** ở cấp chiến thuật bên trong một context — một cụm entity/value object được bảo vệ invariant qua aggregate root.

</details>

<details class="qa"><summary>Nói trong 30 giây: vì sao "monolith first"?</summary>

Khi sản phẩm mới, ranh giới domain chưa rõ; sửa ranh giới trong monolith rẻ, giữa các service rất đắt. Modular monolith cho ranh giới rõ mà không trả chi phí hệ phân tán; khi có lý do đo được (scale, team, cô lập) thì tách dần bằng Strangler Fig.

</details>

<details class="qa"><summary>Nói trong 30 giây: Result pattern hay exception?</summary>

Exception cho lỗi bất thường và lỗi kỹ thuật; Result cho lỗi nghiệp vụ dự kiến caller phải xử lý — chữ ký trung thực, rẻ, gom được nhiều lỗi, đổi lại code dài hơn. Nhất quán trong team và chuẩn hoá đầu ra bằng ProblemDetails với mã lỗi ổn định.

</details>

## Nhớ nhanh

- Trả lời câu thiết kế: hỏi lại yêu cầu → lựa chọn → đánh đổi → khuyến nghị → điều kiện xem xét lại.
- SOLID là công cụ giảm chi phí thay đổi, không phải mục tiêu; tránh over-engineering (YAGNI).
- Pattern: gọi tên sau khi mô tả vấn đề; nhận ra chúng trong .NET (middleware, `DelegatingHandler`, DI).
- Clean Architecture: dependency rule; Vertical Slice tăng cohesion; repository theo aggregate, không generic.
- DDD: bounded context trước, tactical sau; aggregate nhỏ, invariant trong root, event giữa aggregate.
- CQRS mức 1 là đủ cho phần lớn dự án; pipeline behavior cho cross-cutting.
- Modular monolith trước, microservices khi có lý do đo được; ghi ADR.

[← Về Tuần 4](/weeks/week-4)
