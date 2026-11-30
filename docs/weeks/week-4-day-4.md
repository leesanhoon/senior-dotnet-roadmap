# Tuần 4 · Ngày 4 – DDD

::: info Hôm nay học gì
Domain-Driven Design (DDD) là cách thiết kế phần mềm xoay quanh **nghiệp vụ** thay vì quanh database. Phỏng vấn Senior hay hỏi: bounded context là gì, entity khác value object ra sao, aggregate nên lớn hay nhỏ, domain event dùng thế nào, và "anemic domain model có gì sai". Bài này đi từ phần **chiến lược** (strategic design) đến phần **chiến thuật** (tactical patterns) với code C# + EF Core. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-10">Ubiquitous language, bounded context, context map</Task>

<Task id="w4-11">Entity, Value Object, Aggregate & aggregate root, invariant</Task>

<Task id="w4-12">Domain event, domain service, anemic vs rich domain model</Task>

DDD (Eric Evans, 2003) gồm hai phần:

- **Strategic design** — chia hệ thống lớn thành các vùng có mô hình riêng và xác định quan hệ giữa chúng (mục 1). Phần này quan trọng hơn và có giá trị kể cả khi bạn không dùng pattern chiến thuật nào.
- **Tactical design** — các khối xây dựng bên trong một vùng: entity, value object, aggregate, domain event, repository (mục 2, 3).

DDD đáng công sức khi **nghiệp vụ phức tạp** (bảo hiểm, ngân hàng, logistics, thương mại điện tử có nhiều quy tắc). Với ứng dụng CRUD đơn giản, chi phí cao hơn lợi ích.

## 1. Ubiquitous language, bounded context, context map

### 1.1 Ubiquitous language

**Ubiquitous language** (ngôn ngữ chung) là bộ thuật ngữ mà **chuyên gia nghiệp vụ và lập trình viên cùng dùng** — trong cuộc họp, tài liệu, và **chính trong code** (tên class, method, event).

Vấn đề nó giải quyết: nghiệp vụ nói "khách **chốt đơn**", dev viết `UpdateStatus(2)`; nghiệp vụ nói "**hoàn tiền một phần**", code có `Refund(bool partial)`. Mỗi lần trao đổi phải "dịch" → hiểu sai, bug nghiệp vụ.

```csharp
// Không có ngôn ngữ chung: kỹ thuật, mơ hồ
order.Status = 2;
order.UpdateFlags(true, false);
repo.Save(order);

// Có ngôn ngữ chung: đọc như câu nghiệp vụ
order.Submit();
order.ApplyVoucher(voucher);
order.Cancel(CancellationReason.OutOfStock);
```

Cách xây: workshop với chuyên gia nghiệp vụ (**Event Storming** — dán giấy note các sự kiện nghiệp vụ "Đơn đã được đặt", "Thanh toán đã xác nhận" theo dòng thời gian), duy trì **bảng thuật ngữ** (glossary), và **đổi tên code** khi ngôn ngữ thay đổi. Khi một từ có hai nghĩa khác nhau tuỳ bộ phận → đó là tín hiệu có hai bounded context.

### 1.2 Bounded context

Trong một công ty, cùng một từ mang nghĩa khác nhau tuỳ bộ phận. Ví dụ "**Sản phẩm**":

| Bộ phận | "Sản phẩm" là | Thuộc tính quan tâm |
|---|---|---|
| Catalog | Thứ để hiển thị, tìm kiếm | Tên, mô tả, ảnh, danh mục |
| Pricing | Thứ có giá | Giá gốc, khuyến mãi, thuế |
| Inventory | Thứ trong kho | SKU, số lượng, vị trí kệ |
| Shipping | Kiện hàng | Cân nặng, kích thước, hàng dễ vỡ |

Cố tạo **một** class `Product` phục vụ tất cả → class 80 thuộc tính, ai cũng sửa, thay đổi của kho làm vỡ trang catalog. **Bounded context** là **ranh giới** mà bên trong đó một mô hình (và ngôn ngữ) có nghĩa nhất quán, duy nhất. Mỗi context có class `Product` **riêng**, chỉ chứa những gì context đó cần, liên kết với nhau qua **Id**.

```csharp
namespace Catalog   { public class Product { public Guid Id; public string Name = ""; public string Description = ""; } }
namespace Inventory { public class StockItem { public Guid ProductId; public string Sku = ""; public int OnHand; } }
namespace Shipping  { public class Parcel { public Guid ProductId; public decimal WeightKg; public bool Fragile; } }
```

Bounded context thường là **ranh giới tự nhiên** cho: một module trong modular monolith, một microservice, một team sở hữu, một schema DB riêng (Ngày 6). Một context có thể chứa nhiều aggregate.

Phân biệt với **subdomain** (không gian bài toán): *core domain* (lợi thế cạnh tranh, đầu tư DDD mạnh nhất), *supporting* (cần nhưng không khác biệt), *generic* (giải quyết sẵn — mua/dùng thư viện: xác thực, gửi email, kế toán chuẩn). Bounded context thuộc không gian **giải pháp**; lý tưởng mỗi subdomain ứng với một context.

### 1.3 Context map

**Context map** mô tả **quan hệ giữa các bounded context**: ai phụ thuộc ai, dữ liệu dịch thế nào, team phối hợp ra sao.

```
┌──────────┐  Customer/Supplier   ┌───────────┐  ACL   ┌────────────────┐
│ Ordering │ ───────────────────► │ Inventory │        │ Legacy ERP     │
│(downstr.)│                      │ (upstream)│        │ (upstream,     │
└────┬─────┘                      └───────────┘        │  mô hình xấu)  │
     │ Published Language (event OrderPlaced)          └───────▲────────┘
     ▼                                                         │
┌──────────┐ Conformist ┌─────────────────┐       ┌────────────┴───┐
│ Billing  │ ─────────► │ Payment Gateway │       │ Shipping + ACL │
└──────────┘            │ (bên thứ ba)    │       └────────────────┘
                        └─────────────────┘
```

Các mẫu quan hệ chính:

| Mẫu | Ý nghĩa |
|---|---|
| Partnership | Hai team phối hợp chặt, cùng thành công/thất bại |
| Shared Kernel | Dùng chung một phần mô hình nhỏ (cần đồng thuận khi sửa) |
| Customer/Supplier | Upstream cung cấp, downstream đặt yêu cầu; upstream cân nhắc nhu cầu downstream |
| Conformist | Downstream chấp nhận nguyên mô hình upstream (không có quyền thương lượng) |
| Anti-Corruption Layer (ACL) | Downstream dựng lớp dịch để mô hình xấu của upstream không "lây" vào |
| Open Host Service / Published Language | Upstream công bố API/định dạng chuẩn (REST, event schema) cho nhiều bên |
| Separate Ways | Không tích hợp, mỗi bên tự làm |

ACL bằng C# — dịch mô hình ERP cũ sang mô hình của Shipping:

```csharp
// Mô hình "xấu" của ERP: mã trạng thái là chuỗi, khối lượng tính bằng gram dạng string
public record ErpItemDto(string ITEM_CD, string WGT_GR, string FRAG_YN);

// Mô hình của Shipping context
public sealed record ShippableItem(Guid ProductId, decimal WeightKg, bool Fragile);

public interface IProductCatalogForShipping { Task<ShippableItem> GetAsync(Guid productId, CancellationToken ct); }

// ACL: adapter + translator, mọi chi tiết ERP dừng ở đây
public sealed class ErpShippingAcl(HttpClient http, IProductCodeMap codes) : IProductCatalogForShipping
{
    public async Task<ShippableItem> GetAsync(Guid productId, CancellationToken ct)
    {
        var code = codes.ToErpCode(productId);
        var dto = await http.GetFromJsonAsync<ErpItemDto>($"/api/items/{code}", ct)
                  ?? throw new InvalidOperationException("ERP không trả dữ liệu");
        return new ShippableItem(
            productId,
            decimal.Parse(dto.WGT_GR) / 1000m,     // gram → kg
            dto.FRAG_YN == "Y");
    }
}
public interface IProductCodeMap { string ToErpCode(Guid productId); }
```

## 2. Entity, Value Object, Aggregate & aggregate root, invariant

### 2.1 Entity

**Entity** là object có **danh tính** (identity) tồn tại xuyên suốt vòng đời, kể cả khi mọi thuộc tính thay đổi. Hai khách hàng cùng tên, cùng ngày sinh vẫn là hai người khác nhau; một khách đổi tên vẫn là chính họ. So sánh entity theo **Id**.

```csharp
public abstract class Entity<TId> where TId : notnull
{
    public TId Id { get; protected set; } = default!;

    public override bool Equals(object? obj)
        => obj is Entity<TId> other && GetType() == other.GetType() && Id.Equals(other.Id);
    public override int GetHashCode() => HashCode.Combine(GetType(), Id);
}
```

Thực hành tốt: **strongly-typed id** để không truyền nhầm `CustomerId` vào chỗ cần `OrderId`:

```csharp
public readonly record struct OrderId(Guid Value) { public static OrderId New() => new(Guid.NewGuid()); }
public readonly record struct CustomerId(Guid Value);

// EF Core map bằng value converter
modelBuilder.Entity<Order>().Property(o => o.Id).HasConversion(id => id.Value, v => new OrderId(v));
```

### 2.2 Value Object

**Value object** được định nghĩa hoàn toàn bởi **giá trị** của nó, không có danh tính: hai tờ 100.000đ là như nhau; địa chỉ "12 Lê Lợi, Q1" giống nhau thì là một. Đặc điểm:

- **Bất biến** (immutable): muốn đổi thì tạo object mới.
- **So sánh theo giá trị**.
- **Tự validate** khi tạo → không bao giờ tồn tại value object không hợp lệ.
- Chứa hành vi liên quan (cộng tiền cùng loại tiền tệ, định dạng địa chỉ).

C# `record` rất hợp làm value object (so sánh theo giá trị có sẵn):

```csharp
public sealed record Money
{
    public decimal Amount { get; }
    public string Currency { get; }

    public Money(decimal amount, string currency)
    {
        if (amount < 0) throw new DomainException("Số tiền không được âm");
        if (currency is not ("VND" or "USD")) throw new DomainException($"Không hỗ trợ tiền tệ {currency}");
        Amount = currency == "VND" ? decimal.Round(amount, 0) : decimal.Round(amount, 2);
        Currency = currency;
    }

    public static Money Vnd(decimal amount) => new(amount, "VND");
    public static Money Zero(string currency) => new(0, currency);

    public Money Add(Money other)
    {
        if (other.Currency != Currency) throw new DomainException("Không cộng được hai loại tiền tệ khác nhau");
        return new Money(Amount + other.Amount, Currency);
    }
    public Money Multiply(int qty) => new(Amount * qty, Currency);
    public override string ToString() => $"{Amount:N0} {Currency}";
}

public sealed record Email
{
    public string Value { get; }
    public Email(string value)
    {
        if (string.IsNullOrWhiteSpace(value) || !value.Contains('@')) throw new DomainException("Email không hợp lệ");
        Value = value.Trim().ToLowerInvariant();
    }
}

public sealed class DomainException(string message) : Exception(message);

// Money.Vnd(100_000) == Money.Vnd(100_000)  → true (so theo giá trị)
```

Value object giúp tránh **primitive obsession** — dùng `string`, `decimal` trần khắp nơi khiến quy tắc validate bị lặp và dễ truyền nhầm (giá USD vào chỗ VND).

Map value object trong EF Core:

```csharp
modelBuilder.Entity<Order>(e =>
{
    // Owned type: lưu thành cột trong bảng Orders (ShippingAddress_Street, ...)
    e.OwnsOne(o => o.ShippingAddress);
    // .NET 8+: complex type – không có khoá ẩn, đúng ngữ nghĩa value object hơn
    // e.ComplexProperty(o => o.ShippingAddress);
    // Value object một giá trị: value converter
    e.Property(o => o.CustomerEmail).HasConversion(v => v.Value, v => new Email(v));
});
```

| | Entity | Value Object |
|---|---|---|
| Danh tính | Có (Id) | Không |
| So sánh | Theo Id | Theo mọi giá trị |
| Thay đổi | Mutable, có vòng đời | Immutable, thay bằng bản mới |
| Ví dụ | Order, Customer, Account | Money, Email, Address, DateRange |

Gợi ý: ưu tiên value object; chỉ dùng entity khi thực sự cần theo dõi danh tính qua thời gian.

### 2.3 Aggregate, aggregate root và invariant

**Invariant** (bất biến) là quy tắc nghiệp vụ **luôn phải đúng** sau mỗi thao tác, ví dụ:

- Tổng tiền đơn = tổng các dòng.
- Đơn đã gửi thì không thêm dòng được.
- Một đơn không quá 50 dòng; không quá hạn mức tín dụng của khách.

**Aggregate** là một **cụm entity + value object** được coi là **một đơn vị nhất quán**: mọi invariant bên trong phải đúng khi transaction kết thúc. **Aggregate root** là entity duy nhất ở "cửa": bên ngoài chỉ được giữ tham chiếu và gọi method trên root; root bảo vệ invariant của cả cụm.

```
┌──────────── Aggregate Order ────────────┐
│  Order (root)                            │
│   ├─ OrderLine (entity nội bộ) × n       │   Bên ngoài: chỉ gọi order.AddLine(...)
│   ├─ Money Total (value object)          │   KHÔNG: order.Lines.Add(...)
│   └─ Address ShippingAddress (VO)        │
│  CustomerId (chỉ Id, không giữ object)   │──► Aggregate Customer (khác)
└──────────────────────────────────────────┘
```

Bốn quy tắc thiết kế aggregate (Vaughn Vernon):

1. **Bảo vệ invariant thật** bên trong ranh giới — đó là lý do aggregate tồn tại.
2. **Giữ aggregate nhỏ** — aggregate lớn = load nặng, nhiều xung đột concurrency (hai người sửa hai phần không liên quan cũng đụng nhau).
3. **Tham chiếu aggregate khác bằng Id**, không bằng object (`CustomerId`, không phải `Customer`).
4. **Một transaction chỉ sửa một aggregate**; nhất quán giữa các aggregate dùng **domain event + eventual consistency**.

Cài đặt aggregate root giàu hành vi:

```csharp
public enum OrderStatus { Draft, Submitted, Paid, Cancelled }

public sealed class OrderLine : Entity<Guid>
{
    public Guid ProductId { get; private set; }
    public int Quantity { get; private set; }
    public Money UnitPrice { get; private set; } = null!;
    public Money LineTotal => UnitPrice.Multiply(Quantity);

    private OrderLine() { }   // EF Core
    internal OrderLine(Guid productId, int qty, Money price)   // internal: chỉ aggregate tạo được
    { Id = Guid.NewGuid(); ProductId = productId; Quantity = qty; UnitPrice = price; }

    internal void Increase(int qty) => Quantity += qty;
}

public sealed class Order : AggregateRoot<OrderId>
{
    private const int MaxLines = 50;
    private readonly List<OrderLine> _lines = new();

    public CustomerId CustomerId { get; private set; }
    public OrderStatus Status { get; private set; }
    public IReadOnlyList<OrderLine> Lines => _lines.AsReadOnly();   // không lộ List để sửa
    public Money Total => _lines.Aggregate(Money.Zero("VND"), (sum, l) => sum.Add(l.LineTotal));

    private Order() { }   // EF Core

    public static Order Create(CustomerId customerId)
    {
        var order = new Order { Id = OrderId.New(), CustomerId = customerId, Status = OrderStatus.Draft };
        order.Raise(new OrderCreated(order.Id, customerId));
        return order;
    }

    public void AddLine(Guid productId, int qty, Money unitPrice)
    {
        EnsureDraft();
        if (qty <= 0) throw new DomainException("Số lượng phải > 0");

        var existing = _lines.FirstOrDefault(l => l.ProductId == productId);
        if (existing is not null) { existing.Increase(qty); return; }   // gộp dòng trùng sản phẩm

        if (_lines.Count >= MaxLines) throw new DomainException($"Tối đa {MaxLines} dòng mỗi đơn");
        _lines.Add(new OrderLine(productId, qty, unitPrice));
    }

    public void Submit()
    {
        EnsureDraft();
        if (_lines.Count == 0) throw new DomainException("Không thể gửi đơn trống");
        Status = OrderStatus.Submitted;
        Raise(new OrderSubmitted(Id, CustomerId, Total));
    }

    public void Cancel(string reason)
    {
        if (Status == OrderStatus.Paid) throw new DomainException("Đơn đã thanh toán, phải hoàn tiền thay vì huỷ");
        Status = OrderStatus.Cancelled;
        Raise(new OrderCancelled(Id, reason));
    }

    private void EnsureDraft()
    {
        if (Status != OrderStatus.Draft) throw new DomainException("Chỉ sửa được đơn nháp");
    }
}
```

Chú ý: không có `public set`; mọi thay đổi đi qua method mang tên nghiệp vụ; collection lộ ra dạng chỉ đọc; constructor private + factory method. Đây là **encapsulation** phục vụ invariant.

Xác định ranh giới aggregate bằng câu hỏi: *"Quy tắc nào bắt buộc đúng **ngay lập tức** trong cùng transaction?"* — những gì chỉ cần đúng **sau một lúc** (trừ tồn kho khi đặt hàng, cộng điểm thưởng) thì để ở aggregate khác và đồng bộ qua event.

Concurrency: aggregate là đơn vị khoá lạc quan — đặt `RowVersion` trên root (Tuần 3 Ngày 2). Khi sửa entity con, EF chỉ UPDATE bảng con; để root vẫn tăng version, nhiều team chủ động "chạm" root (ví dụ cập nhật `UpdatedAt`).

## 3. Domain event, domain service, anemic vs rich domain model

### 3.1 Domain event

**Domain event** là sự kiện **đã xảy ra** trong nghiệp vụ mà các phần khác quan tâm. Đặt tên ở **thì quá khứ**: `OrderSubmitted`, `PaymentConfirmed`, `StockDepleted`. Nó là bất biến (đã xảy ra thì không đổi).

Vì sao cần:

- **Tách side effect** khỏi aggregate: `Order.Submit()` không cần biết phải gửi email, trừ kho, cộng điểm.
- **Nhất quán giữa aggregate/context** mà không sửa nhiều aggregate trong một transaction.
- Ghi nhận lịch sử, audit, tích hợp hệ thống khác.

Cài đặt phổ biến: aggregate **gom event** vào danh sách; sau khi lưu (hoặc ngay trước khi commit), hạ tầng **dispatch** cho các handler.

```csharp
public interface IDomainEvent { DateTime OccurredAt { get; } }
public sealed record OrderCreated(OrderId OrderId, CustomerId CustomerId) : IDomainEvent { public DateTime OccurredAt { get; } = DateTime.UtcNow; }
public sealed record OrderSubmitted(OrderId OrderId, CustomerId CustomerId, Money Total) : IDomainEvent { public DateTime OccurredAt { get; } = DateTime.UtcNow; }
public sealed record OrderCancelled(OrderId OrderId, string Reason) : IDomainEvent { public DateTime OccurredAt { get; } = DateTime.UtcNow; }

public abstract class AggregateRoot<TId> : Entity<TId> where TId : notnull
{
    private readonly List<IDomainEvent> _events = new();
    public IReadOnlyList<IDomainEvent> DomainEvents => _events;
    protected void Raise(IDomainEvent e) => _events.Add(e);
    public void ClearDomainEvents() => _events.Clear();
}

public interface IDomainEventHandler<in T> where T : IDomainEvent { Task HandleAsync(T e, CancellationToken ct); }

// Dispatch trong SaveChanges: lấy event từ mọi aggregate đang được track
public sealed class DomainEventDispatcher(IServiceProvider sp)
{
    public async Task DispatchAsync(IEnumerable<IDomainEvent> events, CancellationToken ct)
    {
        foreach (var e in events)
        {
            var handlerType = typeof(IDomainEventHandler<>).MakeGenericType(e.GetType());
            foreach (dynamic handler in sp.GetServices(handlerType))
                await handler.HandleAsync((dynamic)e, ct);
        }
    }
}

public sealed class ShopDbContext(DbContextOptions<ShopDbContext> o, DomainEventDispatcher dispatcher) : DbContext(o)
{
    public override async Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        var aggregates = ChangeTracker.Entries<AggregateRoot<OrderId>>().Select(e => e.Entity).ToList();
        var events = aggregates.SelectMany(a => a.DomainEvents).ToList();
        aggregates.ForEach(a => a.ClearDomainEvents());

        var result = await base.SaveChangesAsync(ct);
        await dispatcher.DispatchAsync(events, ct);   // sau khi commit
        return result;
    }
}

// Handler: phản ứng với sự kiện, ở aggregate/context khác
public sealed class AwardLoyaltyPoints(ILoyaltyService loyalty) : IDomainEventHandler<OrderSubmitted>
{
    public Task HandleAsync(OrderSubmitted e, CancellationToken ct)
        => loyalty.AddPointsAsync(e.CustomerId, (int)(e.Total.Amount / 10_000), ct);
}
public interface ILoyaltyService { Task AddPointsAsync(CustomerId id, int points, CancellationToken ct); }
```

Dispatch **trước** hay **sau** commit?

| | Trước commit (cùng transaction) | Sau commit |
|---|---|---|
| Nhất quán | Mạnh: handler lỗi → rollback hết | Eventual |
| Rủi ro | Transaction dài, sửa nhiều aggregate cùng lúc | Commit xong mà handler lỗi → mất side effect |
| Hợp với | Side effect trong cùng DB, cần nhất quán ngay | Email, tích hợp ngoài |

Giải pháp bền vững: ghi event vào bảng **outbox** trong cùng transaction (Tuần 3 Ngày 4), worker dispatch sau → không mất event, handler phải idempotent. Phân biệt **domain event** (nội bộ một context, chứa kiểu domain) với **integration event** (xuyên context/service qua broker, là hợp đồng công khai, chỉ chứa dữ liệu nguyên thuỷ và có versioning).

### 3.2 Domain service

Có những quy tắc nghiệp vụ **không thuộc tự nhiên** về một entity/value object nào — thường vì liên quan **nhiều aggregate** hoặc cần thông tin bên ngoài. Đặt vào entity sẽ gượng ép; đặt vào application handler thì logic nghiệp vụ rò ra ngoài domain. **Domain service** là chỗ cho nó: **stateless**, đặt tên theo ngôn ngữ chung, nằm trong tầng Domain.

```csharp
// Quy tắc: chuyển tiền giữa hai tài khoản – thuộc về cả hai, không thuộc riêng ai
public sealed class Account : AggregateRoot<Guid>
{
    public Money Balance { get; private set; } = Money.Vnd(0);
    public bool IsFrozen { get; private set; }
    public void Withdraw(Money amount)
    {
        if (IsFrozen) throw new DomainException("Tài khoản bị khoá");
        if (Balance.Amount < amount.Amount) throw new DomainException("Không đủ số dư");
        Balance = new Money(Balance.Amount - amount.Amount, Balance.Currency);
    }
    public void Deposit(Money amount) => Balance = Balance.Add(amount);
}

public sealed class TransferService   // domain service
{
    private static readonly Money DailyLimit = Money.Vnd(500_000_000);

    public void Transfer(Account from, Account to, Money amount, Money transferredToday)
    {
        if (from.Id == to.Id) throw new DomainException("Không chuyển cho chính mình");
        if (transferredToday.Add(amount).Amount > DailyLimit.Amount)
            throw new DomainException("Vượt hạn mức chuyển trong ngày");
        from.Withdraw(amount);
        to.Deposit(amount);
    }
}
```

(Ví dụ này sửa hai aggregate trong một transaction — một ngoại lệ có chủ đích của quy tắc "một transaction một aggregate" khi nghiệp vụ đòi hỏi nhất quán tức thời và cả hai nằm cùng DB. Hãy nói rõ đánh đổi nếu bị hỏi.)

| | Domain service | Application service / handler |
|---|---|---|
| Chứa | Quy tắc nghiệp vụ | Điều phối use case |
| Phụ thuộc | Chỉ domain (có thể interface domain) | Repository, UoW, email, ... |
| Ví dụ | `TransferService`, `PricingPolicy` | `TransferMoneyHandler`: load, gọi domain service, save |

Bẫy: lạm dụng domain service cho mọi thứ → entity rỗng, quay lại anemic model.

### 3.3 Anemic vs rich domain model

**Anemic domain model** (Martin Fowler gọi là anti-pattern): entity chỉ là túi dữ liệu với getter/setter public; mọi logic nằm trong các "service".

```csharp
// Anemic
public class Order
{
    public Guid Id { get; set; }
    public OrderStatus Status { get; set; }
    public List<OrderLine> Lines { get; set; } = new();
    public decimal Total { get; set; }
}

public class OrderService
{
    public void Submit(Order order)
    {
        if (order.Lines.Count == 0) throw new Exception("Đơn trống");
        order.Status = OrderStatus.Submitted;
        order.Total = order.Lines.Sum(l => l.Quantity * l.UnitPrice);
    }
}
// Nhưng ở chỗ khác ai đó viết: order.Status = OrderStatus.Submitted;  → bỏ qua kiểm tra
// Hoặc: order.Lines.Add(...) sau khi đã submit → Total sai.
```

Vấn đề: invariant **không được bảo vệ** — bất kỳ code nào cũng đặt object vào trạng thái sai; logic trùng lặp ở nhiều service; đọc entity không hiểu nghiệp vụ.

**Rich domain model**: dữ liệu + hành vi + invariant cùng nằm trong entity/aggregate (như `Order` ở mục 2.3). Object **luôn hợp lệ**: không thể tạo/sửa nó vào trạng thái sai vì mọi đường thay đổi đều đi qua method có kiểm tra.

| | Anemic | Rich |
|---|---|---|
| Logic nằm ở | Service | Entity/aggregate |
| Bảo vệ invariant | Không (setter public) | Có (encapsulation) |
| Test nghiệp vụ | Cần service + mock | Test thuần entity, không mock |
| Hợp với | CRUD, logic ít | Nghiệp vụ phức tạp |

Test domain giàu hành vi rất đơn giản:

```csharp
public class OrderTests
{
    [Fact]
    public void Khong_the_gui_don_trong()
    {
        var order = Order.Create(new CustomerId(Guid.NewGuid()));
        var ex = Assert.Throws<DomainException>(() => order.Submit());
        Assert.Equal("Không thể gửi đơn trống", ex.Message);
    }

    [Fact]
    public void Gui_don_phat_su_kien_OrderSubmitted()
    {
        var order = Order.Create(new CustomerId(Guid.NewGuid()));
        order.AddLine(Guid.NewGuid(), 2, Money.Vnd(50_000));
        order.Submit();
        var e = Assert.Single(order.DomainEvents.OfType<OrderSubmitted>());
        Assert.Equal(Money.Vnd(100_000), e.Total);
    }
}
```

Anemic **không phải lúc nào cũng sai**: với màn hình CRUD thuần (danh mục, cấu hình) không có quy tắc, entity đơn giản + validation đầu vào là đủ — đừng ép DDD vào đó. Câu trả lời cân bằng: "Rich model ở core domain nơi có invariant; CRUD đơn giản ở supporting/generic domain."

## Tự kiểm tra

<details class="qa"><summary>Bounded context là gì? Làm sao xác định ranh giới?</summary>

Ranh giới mà trong đó một mô hình và ngôn ngữ có nghĩa nhất quán, duy nhất. Cùng khái niệm "Sản phẩm" có mô hình khác nhau ở Catalog, Inventory, Shipping. Xác định bằng: từ ngữ đổi nghĩa giữa các bộ phận, các nhóm người dùng/team khác nhau, quy tắc nghiệp vụ độc lập, Event Storming (cụm sự kiện liên quan), dữ liệu thay đổi cùng nhau. Bounded context là ứng viên tự nhiên cho module/microservice và sở hữu dữ liệu riêng.

</details>

<details class="qa"><summary>Anti-Corruption Layer là gì và khi nào cần?</summary>

Lớp dịch (adapter + translator) giữa context của bạn và một hệ thống upstream có mô hình khác/xấu (ERP cũ, API đối tác). Mọi khái niệm, mã lỗi, định dạng lạ dừng ở ACL; bên trong chỉ thấy mô hình của mình. Cần khi tích hợp hệ thống legacy/bên thứ ba mà bạn không kiểm soát và không muốn trở thành Conformist.

</details>

<details class="qa"><summary>Entity khác Value Object thế nào? Cài đặt Value Object trong C#/EF Core ra sao?</summary>

Entity có danh tính (Id) và vòng đời, so sánh theo Id. Value Object định nghĩa bằng giá trị, bất biến, so sánh theo giá trị, tự validate khi tạo (`Money`, `Email`, `Address`). C#: `record`/`record struct`, constructor kiểm tra, không setter. EF Core: `OwnsOne`/`OwnsMany`, `ComplexProperty` (.NET 8+), hoặc value converter cho VO một giá trị. Value object giúp tránh primitive obsession.

</details>

<details class="qa"><summary>Aggregate là gì? Vì sao nên giữ aggregate nhỏ và tham chiếu nhau bằng Id?</summary>

Cụm entity + value object là đơn vị nhất quán: mọi invariant đúng sau mỗi transaction; chỉ truy cập qua aggregate root. Aggregate lớn → load nặng, nhiều xung đột concurrency (khoá lạc quan trên root), transaction dài. Tham chiếu bằng Id để không vô tình load/sửa aggregate khác và giữ ranh giới transaction rõ. Nhất quán giữa aggregate dùng domain event + eventual consistency.

</details>

<details class="qa"><summary>Domain event dispatch trước hay sau khi commit? Domain event khác integration event thế nào?</summary>

Trước commit (cùng transaction): nhất quán mạnh nhưng transaction dài và sửa nhiều aggregate. Sau commit: eventual, nhưng có thể mất side effect nếu handler lỗi. Bền vững nhất: lưu event vào outbox cùng transaction, worker dispatch, handler idempotent. Domain event là nội bộ một bounded context, dùng kiểu domain; integration event đi qua broker giữa các service, là hợp đồng công khai, chỉ chứa dữ liệu đơn giản và cần versioning.

</details>

<details class="qa"><summary>Anemic domain model có gì sai? Có khi nào chấp nhận được?</summary>

Entity chỉ có getter/setter, logic ở service → invariant không được bảo vệ (ai cũng set `Status` được), logic trùng lặp, entity không thể hiện nghiệp vụ. Rich model đặt hành vi + kiểm tra trong aggregate, object luôn hợp lệ, test thuần không mock. Chấp nhận anemic cho phần CRUD đơn giản không có quy tắc (supporting/generic subdomain).

</details>

## Nhớ nhanh

- Ubiquitous language: cùng từ ngữ trong họp và trong code (`order.Submit()`, không `Status = 2`).
- Bounded context: một mô hình nhất quán; cùng từ khác nghĩa → khác context; liên kết bằng Id.
- Context map: Customer/Supplier, Conformist, ACL, Open Host/Published Language, Shared Kernel.
- Entity = danh tính; Value Object = giá trị, bất biến, tự validate (`record`, owned/complex type).
- Aggregate = ranh giới nhất quán; root là cửa duy nhất; nhỏ; tham chiếu bằng Id; một transaction một aggregate.
- Invariant bảo vệ bằng encapsulation: không public setter, collection chỉ đọc, method nghiệp vụ.
- Domain event thì quá khứ, gom trong aggregate, dispatch qua outbox; khác integration event.
- Domain service cho quy tắc nhiều aggregate; rich model ở core domain, anemic chấp nhận cho CRUD.

[← Về Tuần 4](/weeks/week-4)
