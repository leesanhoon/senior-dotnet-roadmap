# Tuần 4 – Kiến trúc & Thiết kế

::: tip Mục tiêu tuần
Nói được lý do chọn kiến trúc, đánh đổi giữa các lựa chọn — đây là điểm phân biệt Senior với Middle.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – SOLID

👉 [**Vào học bài Ngày 1**](/weeks/week-4-day-1)


<Task id="w4-1">Ôn 5 nguyên tắc SOLID, có ví dụ vi phạm & cách sửa bằng C#</Task>

<Task id="w4-2">DRY, KISS, YAGNI, composition over inheritance</Task>

<Task id="w4-3">Coupling & cohesion</Task>


### Ngày 2 – Design patterns

👉 [**Vào học bài Ngày 2**](/weeks/week-4-day-2)


<Task id="w4-4">Creational: Factory, Builder, Singleton (và vì sao DI thay thế)</Task>

<Task id="w4-5">Structural: Adapter, Decorator, Facade, Proxy</Task>

<Task id="w4-6">Behavioral: Strategy, Observer, Mediator, Chain of Responsibility, Specification</Task>


### Ngày 3 – Clean Architecture

👉 [**Vào học bài Ngày 3**](/weeks/week-4-day-3)


<Task id="w4-7">Layers: Domain, Application, Infrastructure, Presentation; dependency rule</Task>

<Task id="w4-8">Vertical slice architecture — so sánh với Clean Architecture</Task>

<Task id="w4-9">Repository + Unit of Work: khi nào thừa với EF Core</Task>


### Ngày 4 – DDD

👉 [**Vào học bài Ngày 4**](/weeks/week-4-day-4)


<Task id="w4-10">Ubiquitous language, bounded context, context map</Task>

<Task id="w4-11">Entity, Value Object, Aggregate & aggregate root, invariant</Task>

<Task id="w4-12">Domain event, domain service, anemic vs rich domain model</Task>


### Ngày 5 – CQRS & MediatR

👉 [**Vào học bài Ngày 5**](/weeks/week-4-day-5)


<Task id="w4-13">CQRS: tách command/query, mức độ (cùng DB → tách DB)</Task>

<Task id="w4-14">MediatR pipeline behaviors: validation, logging, transaction</Task>

<Task id="w4-15">Result pattern vs exception cho lỗi nghiệp vụ</Task>


### Ngày 6 – Monolith vs Microservices

👉 [**Vào học bài Ngày 6**](/weeks/week-4-day-6)


<Task id="w4-16">Modular monolith: ranh giới module, giao tiếp nội bộ</Task>

<Task id="w4-17">Microservices: lợi ích, chi phí, khi nào KHÔNG nên dùng</Task>

<Task id="w4-18">Ghi 1 ADR (Architecture Decision Record) cho dự án capstone</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-4-day-7)


<Task id="w4-19">Trả lời thành tiếng câu hỏi tuần 4</Task>

<Task id="w4-20">Ôn flashcard Kiến trúc</Task>

<Task id="w4-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### SOLID tóm tắt
- **S**ingle Responsibility: một lớp chỉ có một lý do để thay đổi.
- **O**pen/Closed: mở rộng bằng cách thêm code (Strategy, Decorator), không sửa code đã ổn định.
- **L**iskov Substitution: lớp con thay được lớp cha mà không phá hành vi (ví dụ kinh điển Square/Rectangle).
- **I**nterface Segregation: interface nhỏ, đúng nhu cầu client.
- **D**ependency Inversion: module cấp cao phụ thuộc abstraction; abstraction do phía dùng định nghĩa.

### Clean Architecture
```
Presentation (API) ──► Application (use case, interface) ──► Domain (entity, rule)
Infrastructure (EF Core, email, queue) ──► implements interfaces ở Application
```
Quy tắc: **phụ thuộc chỉ hướng vào trong**. Domain không biết EF Core, HTTP.

### Aggregate (DDD)
- Một cụm entity được đảm bảo **nhất quán trong 1 transaction**; chỉ truy cập qua aggregate root.
- Giữ aggregate **nhỏ**; tham chiếu aggregate khác bằng **Id**.
- Nhất quán giữa các aggregate dùng **domain event** + eventual consistency.

```csharp
public sealed class Order : AggregateRoot
{
    private readonly List<OrderLine> _lines = new();
    public IReadOnlyList<OrderLine> Lines => _lines;
    public OrderStatus Status { get; private set; }

    public void AddLine(ProductId productId, int qty, Money price)
    {
        if (Status != OrderStatus.Draft) throw new DomainException("Đơn đã chốt");
        if (qty <= 0) throw new DomainException("Số lượng phải > 0");
        _lines.Add(new OrderLine(productId, qty, price));
    }

    public void Submit()
    {
        if (_lines.Count == 0) throw new DomainException("Đơn trống");
        Status = OrderStatus.Submitted;
        Raise(new OrderSubmitted(Id));
    }
}
```

### Khi nào microservices?
Chỉ khi có **lý do tổ chức/scale rõ ràng**: nhiều team độc lập, phần hệ thống cần scale/deploy riêng, ranh giới domain đã ổn định. Nếu không, bắt đầu bằng **modular monolith** — tách sau dễ hơn gộp lại.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Giải thích Dependency Inversion và khác gì Dependency Injection?</summary>

DIP là **nguyên tắc thiết kế**: module cấp cao và cấp thấp cùng phụ thuộc abstraction; abstraction thuộc về phía cấp cao. DI là **kỹ thuật** cung cấp dependency từ bên ngoài (constructor injection) — một cách hiện thực DIP. IoC container chỉ là công cụ tự động hoá DI.

</details>

<details class="qa"><summary>Repository pattern có còn cần khi dùng EF Core không?</summary>

`DbContext` đã là Unit of Work, `DbSet` đã là repository. Repository generic bọc EF thường chỉ thêm lớp vô ích và làm mất `IQueryable`. Nên dùng khi: theo DDD (repository **theo aggregate**, chỉ có method cần thiết), muốn cô lập domain khỏi ORM, hoặc cần đổi nguồn dữ liệu. Với query phía đọc có thể dùng thẳng DbContext/Dapper.

</details>

<details class="qa"><summary>Entity khác Value Object thế nào?</summary>

Entity có **danh tính** (Id) và vòng đời; 2 entity cùng thuộc tính vẫn khác nhau. Value Object định nghĩa bằng **giá trị**, bất biến, so sánh theo giá trị (vd `Money`, `Address`, `Email`), tự validate khi khởi tạo. Trong C# dùng `record`; EF Core map bằng owned type hoặc complex type (.NET 8).

</details>

<details class="qa"><summary>Aggregate là gì và làm sao xác định ranh giới aggregate?</summary>

Aggregate là ranh giới nhất quán: mọi invariant bên trong phải đúng sau mỗi transaction. Xác định bằng câu hỏi: *quy tắc nghiệp vụ nào bắt buộc đúng ngay lập tức?* Các thứ chỉ cần đúng "sau một lúc" thì tách aggregate và dùng domain event. Giữ aggregate nhỏ để giảm xung đột concurrency và tải dữ liệu.

</details>

<details class="qa"><summary>CQRS là gì? Có bắt buộc 2 database không?</summary>

Tách model ghi (command, giàu nghiệp vụ, validate) khỏi model đọc (query, tối ưu hiển thị). **Không bắt buộc** 2 DB: mức đơn giản là cùng DB, khác code path (EF cho ghi, Dapper/projection cho đọc). Mức cao: read DB riêng cập nhật qua event → phải chấp nhận eventual consistency. Chỉ dùng khi đọc/ghi khác nhau đáng kể.

</details>

<details class="qa"><summary>Ưu nhược điểm microservices? Khi nào bạn khuyên không dùng?</summary>

Ưu: deploy/scale độc lập, team tự chủ, cô lập lỗi, đa công nghệ. Nhược: hệ phân tán (mạng, nhất quán dữ liệu, transaction phân tán), vận hành phức tạp (observability, CI/CD, versioning API), chi phí hạ tầng. Không nên khi: team nhỏ, domain chưa rõ, sản phẩm giai đoạn đầu → modular monolith.

</details>

<details class="qa"><summary>Kể một pattern bạn đã dùng thực tế và vì sao.</summary>

Chuẩn bị câu chuyện thật theo STAR. Ví dụ: dùng **Strategy** cho tính phí theo nhiều đối tác thanh toán — mỗi đối tác 1 class implement `IFeeCalculator`, đăng ký keyed service; thêm đối tác mới không sửa code cũ (OCP), test riêng từng strategy. Nêu kết quả: thời gian tích hợp đối tác mới giảm từ X ngày xuống Y.

</details>

<details class="qa"><summary>Exception hay Result pattern cho lỗi nghiệp vụ?</summary>

Exception cho tình huống **bất thường** (mất kết nối DB, bug). Lỗi nghiệp vụ *dự kiến* (hết hàng, sai mật khẩu) dùng Result giúp luồng rõ ràng, không tốn chi phí exception, ép caller xử lý. Đánh đổi: code dài hơn. Quan trọng là **nhất quán** trong team và map ra ProblemDetails ở tầng API.

</details>

## Bài thực hành

1. Khởi tạo **dự án capstone** theo Clean Architecture (xem trang [Dự án thực hành](/interview/capstone)): solution 4 project + test project.
2. Mô hình hoá aggregate `Order` với invariant, domain event `OrderSubmitted`, value object `Money`.
3. Thêm MediatR + pipeline behavior validation & logging.
4. Viết **ADR-001**: vì sao chọn modular monolith.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [Microsoft – .NET Microservices Architecture eBook](https://learn.microsoft.com/dotnet/architecture/microservices/)
- [Jason Taylor – Clean Architecture template](https://github.com/jasontaylordev/CleanArchitecture)
- [Refactoring.Guru – Design Patterns](https://refactoring.guru/design-patterns)
- Sách: *Domain-Driven Design Distilled* (Vaughn Vernon)
