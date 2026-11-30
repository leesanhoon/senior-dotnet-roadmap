# Tuần 7 · Ngày 1 – Unit test

::: info Hôm nay học gì
Unit test là "lưới an toàn" cho phép bạn refactor và deploy mà không run tay. Phỏng vấn Senior không hỏi "xUnit có attribute gì" mà hỏi: bạn test cái gì, không test cái gì, mock khi nào, và test của bạn có giúp đổi code dễ hơn hay khó hơn. Hôm nay đi từ công cụ (xUnit, FluentAssertions/Shouldly, NSubstitute/Moq) → tư duy (test pyramid, AAA, đặt tên) → thực hành test aggregate `Order` của capstone. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w7-1">xUnit, FluentAssertions/Shouldly, NSubstitute/Moq</Task>

<Task id="w7-2">Test pyramid, test gì & không test gì, AAA, đặt tên test</Task>

<Task id="w7-3">Test domain logic của aggregate <code>Order</code> trong capstone</Task>

## 1. Bộ công cụ: xUnit, FluentAssertions/Shouldly, NSubstitute/Moq

### 1.1. Unit test là gì, vì sao cần framework?

**Unit test** là đoạn code tự động kiểm tra một "đơn vị" hành vi (thường là một method/class hoặc một use case nhỏ) **cô lập** khỏi I/O: không DB, không mạng, không file. Nhờ cô lập nên test chạy trong vài mili-giây, chạy hàng nghìn test mỗi lần commit được.

Một **test framework** lo những việc lặp lại: tìm các method test (discovery), chạy chúng (song song nếu được), ghi nhận pass/fail, báo cáo cho IDE/CI. Trong .NET có 3 framework chính:

| Framework | Đặc điểm | Ghi chú |
|---|---|---|
| xUnit | Mỗi test một instance class mới, không có `[SetUp]` | Mặc định của template ASP.NET Core |
| NUnit | `[SetUp]`, `[TestCase]`, nhiều tính năng | Lâu đời, phổ biến ở enterprise |
| MSTest | Của Microsoft, v3 đã hiện đại hơn | Hay gặp trong dự án Azure DevOps cũ |

Phỏng vấn hầu như không phân biệt framework — chọn xUnit vì nó phổ biến nhất trong hệ sinh thái ASP.NET Core.

### 1.2. xUnit từ gốc

Tạo project test:

```bash
dotnet new xunit -n Ordering.Domain.Tests -o tests/Ordering.Domain.Tests
dotnet add tests/Ordering.Domain.Tests reference src/Ordering.Domain
dotnet add tests/Ordering.Domain.Tests package FluentAssertions
dotnet add tests/Ordering.Domain.Tests package NSubstitute
dotnet test
```

Các khái niệm cốt lõi của xUnit:

- `[Fact]`: test không tham số — một sự thật luôn đúng.
- `[Theory]` + `[InlineData]` / `[MemberData]` / `[ClassData]`: cùng một logic test, nhiều bộ dữ liệu.
- **Constructor = setup, `IDisposable.Dispose`/`IAsyncLifetime` = teardown.** xUnit tạo **instance mới của class test cho mỗi test**, nên field trong class không bị rò trạng thái giữa các test.
- `IClassFixture<TFixture>`: chia sẻ một đối tượng đắt (vd: container DB) cho mọi test trong một class. `ICollectionFixture<TFixture>` + `[Collection]`: chia sẻ giữa nhiều class.
- `ITestOutputHelper`: ghi log ra kết quả test (vì `Console.WriteLine` không hiện).
- Song song: mặc định các **class test khác collection** chạy song song; test trong cùng class chạy tuần tự.

```csharp
using Xunit;
using Xunit.Abstractions;

public class PriceCalculatorTests : IDisposable
{
    private readonly PriceCalculator _sut;          // sut = system under test
    private readonly ITestOutputHelper _output;

    // Constructor chạy TRƯỚC MỖI test (xUnit tạo instance mới cho mỗi test)
    public PriceCalculatorTests(ITestOutputHelper output)
    {
        _output = output;
        _sut = new PriceCalculator(taxRate: 0.1m);
    }

    [Fact]
    public void Total_adds_tax_to_subtotal()
    {
        var total = _sut.Total(subtotal: 100m);
        _output.WriteLine($"Total = {total}");
        Assert.Equal(110m, total);
    }

    // Theory: một logic, nhiều bộ dữ liệu
    [Theory]
    [InlineData(0, 0)]
    [InlineData(100, 110)]
    [InlineData(99.99, 109.989)]
    public void Total_is_subtotal_times_1_1(decimal subtotal, decimal expected)
        => Assert.Equal(expected, _sut.Total(subtotal));

    [Fact]
    public void Total_rejects_negative_subtotal()
        => Assert.Throws<ArgumentOutOfRangeException>(() => _sut.Total(-1));

    // Dispose chạy SAU MỖI test
    public void Dispose() { }
}

public sealed class PriceCalculator(decimal taxRate)
{
    public decimal Total(decimal subtotal)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(subtotal);
        return subtotal * (1 + taxRate);
    }
}
```

`[MemberData]` dùng khi dữ liệu phức tạp (object, không phải hằng số):

```csharp
public static TheoryData<string, bool> Emails => new()
{
    { "a@b.com", true },
    { "khong-hop-le", false },
    { "", false },
};

[Theory]
[MemberData(nameof(Emails))]
public void IsValid_checks_email_format(string input, bool expected)
    => Assert.Equal(expected, EmailValidator.IsValid(input));
```

::: tip xUnit v3
xUnit v3 (package `xunit.v3`) đã ra: test project là executable, có `TestContext.Current.CancellationToken`, `Assert.Skip` động. Cú pháp `[Fact]/[Theory]` giữ nguyên. Nói được điều này cho thấy bạn theo dõi hệ sinh thái, nhưng code mẫu bài này dùng cú pháp chung cho cả v2 và v3.
:::

### 1.3. Thư viện assertion: FluentAssertions và Shouldly

`Assert.Equal(expected, actual)` hay bị đảo thứ tự tham số và thông báo lỗi nghèo nàn. Thư viện assertion "đọc như câu tiếng Anh" và cho message lỗi rõ hơn:

```csharp
// FluentAssertions
order.Total.Should().Be(110m);
order.Lines.Should().HaveCount(2).And.OnlyContain(l => l.Quantity > 0);
var act = () => order.Pay();
act.Should().Throw<DomainException>().WithMessage("*empty*");

// Shouldly
order.Total.ShouldBe(110m);
order.Lines.Count.ShouldBe(2);
Should.Throw<DomainException>(() => order.Pay());
```

So sánh object phức tạp là điểm mạnh nhất của FluentAssertions:

```csharp
var dto = mapper.ToDto(order);
dto.Should().BeEquivalentTo(new { order.Id, Status = "Paid", Total = 110m },
    options => options.ExcludingMissingMembers());
```

| Tiêu chí | FluentAssertions | Shouldly |
|---|---|---|
| Cú pháp | `x.Should().Be(y)` | `x.ShouldBe(y)` |
| So sánh object | `BeEquivalentTo` rất mạnh | Cơ bản hơn |
| Giấy phép | v8+ trả phí cho thương mại | MIT, miễn phí |

::: warning Bẫy giấy phép
Từ FluentAssertions v8 (2025), dùng trong dự án thương mại cần license trả phí; v7.x vẫn Apache 2.0. Nhiều team chuyển sang Shouldly hoặc ghim v7. Senior nên biết để tư vấn — câu hỏi "chọn thư viện nào" thường là câu hỏi về rủi ro dependency.
:::

### 1.4. Test double: mock, stub, fake

**Test double** là đối tượng "đóng thế" cho dependency thật trong test. Phân biệt cho chuẩn (hay bị hỏi):

| Loại | Làm gì | Ví dụ |
|---|---|---|
| Stub | Trả dữ liệu dựng sẵn | `repo.Get(1)` trả order mẫu |
| Mock | Kiểm tra có được gọi đúng không | Verify `email.Send` gọi 1 lần |
| Fake | Bản cài đặt thật nhưng đơn giản | Repository dùng `Dictionary` |
| Spy | Ghi lại lời gọi để kiểm sau | List các message đã publish |

NSubstitute và Moq đều tạo được stub lẫn mock tự động từ interface:

```csharp
public interface IOrderRepository
{
    Task<Order?> GetAsync(Guid id, CancellationToken ct);
    Task SaveAsync(Order order, CancellationToken ct);
}
public interface IEmailSender { Task SendAsync(string to, string subject, CancellationToken ct); }

public sealed class PayOrderHandler(IOrderRepository repo, IEmailSender email, TimeProvider clock)
{
    public async Task<bool> Handle(Guid orderId, CancellationToken ct)
    {
        var order = await repo.GetAsync(orderId, ct);
        if (order is null) return false;
        order.MarkPaid(clock.GetUtcNow());
        await repo.SaveAsync(order, ct);
        await email.SendAsync(order.CustomerEmail, "Đã thanh toán", ct);
        return true;
    }
}
```

**NSubstitute** (cú pháp gọn, không cần `.Object`):

```csharp
using NSubstitute;

[Fact]
public async Task Handle_marks_order_paid_and_sends_email()
{
    // Arrange
    var order = OrderMother.WithOneLine();                  // object mẫu
    var repo = Substitute.For<IOrderRepository>();
    repo.GetAsync(order.Id, Arg.Any<CancellationToken>()).Returns(order); // stub
    var email = Substitute.For<IEmailSender>();
    var clock = new FakeTimeProvider(DateTimeOffset.Parse("2026-01-01T00:00:00Z"));
    var sut = new PayOrderHandler(repo, email, clock);

    // Act
    var ok = await sut.Handle(order.Id, CancellationToken.None);

    // Assert
    ok.Should().BeTrue();
    order.Status.Should().Be(OrderStatus.Paid);
    await repo.Received(1).SaveAsync(order, Arg.Any<CancellationToken>());       // mock verify
    await email.Received(1).SendAsync(order.CustomerEmail, Arg.Any<string>(), Arg.Any<CancellationToken>());
}
```

**Moq** cho cùng test:

```csharp
using Moq;

var repo = new Mock<IOrderRepository>();
repo.Setup(r => r.GetAsync(order.Id, It.IsAny<CancellationToken>())).ReturnsAsync(order);
var email = new Mock<IEmailSender>();
var sut = new PayOrderHandler(repo.Object, email.Object, clock);
// ...
repo.Verify(r => r.SaveAsync(order, It.IsAny<CancellationToken>()), Times.Once);
```

| | NSubstitute | Moq |
|---|---|---|
| Tạo | `Substitute.For<T>()` | `new Mock<T>()` + `.Object` |
| Stub | `.Returns(x)` | `.Setup(...).Returns(x)` |
| Verify | `.Received(1).M()` | `.Verify(..., Times.Once)` |
| Ghi chú | Gọn, dễ đọc | Phổ biến; từng dính SponsorLink (2023) |

`FakeTimeProvider` nằm trong package `Microsoft.Extensions.TimeProvider.Testing`. Từ .NET 8, **`TimeProvider`** là cách chuẩn để trừu tượng hoá thời gian — đừng gọi `DateTime.UtcNow` trực tiếp trong logic cần test.

::: danger Lỗi thường gặp với mock
- Mock **class cụ thể** (cần method `virtual`) → dễ vỡ, hãy mock interface.
- Mock cả thứ bạn sở hữu và rẻ (value object, entity) → chỉ cần `new` chúng.
- Verify từng lời gọi nội bộ → test bám vào cài đặt, refactor là đỏ dù hành vi không đổi.
- Mock `DbContext`/`IQueryable` → LINQ-to-Objects khác SQL thật; dùng integration test (Ngày 2).
:::

## 2. Test pyramid, test gì & không test gì, AAA, đặt tên test

### 2.1. Test pyramid và testing trophy

**Test pyramid** (Mike Cohn) gợi ý tỉ lệ:

```
          /\         E2E / UI test: ít, chậm, giòn
         /  \
        /----\       Integration test: vừa phải
       /      \
      /--------\     Unit test: nhiều, nhanh, rẻ
```

Lý do: test càng lên cao càng chậm, khó tìm nguyên nhân khi đỏ và dễ "flaky" (lúc pass lúc fail). Nhưng với **backend API** hiện đại (logic nằm nhiều ở mapping, SQL, middleware, serialization), nhiều team theo **testing trophy**: phần lớn công sức ở integration test vì nó bắt lỗi thật, còn unit test dành cho **domain logic phức tạp**.

Câu trả lời Senior: "Tỉ lệ không phải luật. Tôi đặt unit test dày ở domain (rule nghiệp vụ, tính toán, state machine), integration test cho mỗi endpoint chính với DB thật qua Testcontainers, và vài E2E/smoke test sau deploy."

### 2.2. Test gì và không test gì

**Nên test:**
- Business rule và **invariant** (bất biến) của domain: tổng tiền, chuyển trạng thái hợp lệ, giới hạn số lượng.
- Nhánh rẽ và **case biên**: 0, âm, rỗng, null, giá trị tối đa, trùng lặp.
- Logic có lịch sử bug (viết test tái hiện bug trước khi sửa — regression test).
- Thuật toán, parser, mapping phức tạp.

**Không cần (hoặc không nên) unit test:**
- Code framework (EF Core lưu đúng chưa, ASP.NET Core routing) — đó là việc của integration test.
- Getter/setter trần, DTO không logic, constructor chỉ gán field.
- Private method — test qua public API. Nếu private method phức tạp tới mức muốn test riêng → tách ra class mới.
- Chi tiết cài đặt (method nội bộ được gọi bao nhiêu lần) khi không phải hành vi quan sát được.

**Test hành vi, không test cài đặt**: một test tốt chỉ đỏ khi **hành vi** sai, không đỏ khi bạn refactor nội bộ. Đây là tiêu chí số 1 để đánh giá chất lượng test.

::: tip Coverage
Code coverage (đo bằng `coverlet`, `dotnet test --collect:"XPlat Code Coverage"`) cho biết dòng nào **chưa** được chạy, không chứng minh dòng đã chạy là đúng. Đặt mục tiêu coverage cho domain (vd: ≥ 80%) hợp lý; ép 100% toàn bộ dự án dẫn đến test vô nghĩa. Mutation testing (Stryker.NET) đo chất lượng test tốt hơn: nó sửa code và xem test có bắt được không.
:::

### 2.3. AAA – Arrange, Act, Assert

Mọi test chia 3 khối, cách nhau dòng trống:

1. **Arrange**: dựng dữ liệu và dependency.
2. **Act**: gọi **đúng một** hành vi cần test.
3. **Assert**: kiểm kết quả quan sát được (giá trị trả về, trạng thái, sự kiện phát ra, lời gọi ra ngoài).

```csharp
[Fact]
public void AddLine_increases_total()
{
    // Arrange
    var order = Order.Create(customerId: Guid.NewGuid(), "a@b.com");

    // Act
    order.AddLine(productId: Guid.NewGuid(), unitPrice: 50m, quantity: 2);

    // Assert
    order.Total.Should().Be(100m);
}
```

Dấu hiệu test có vấn đề: nhiều khối Act; Arrange 40 dòng (→ dùng **test data builder / object mother**); Assert kiểm 10 thứ không liên quan; có `if`/vòng lặp trong test.

### 2.4. Đặt tên test

Tên test là tài liệu: khi đỏ trên CI, đọc tên phải hiểu ngay rule nào bị vỡ. Các quy ước phổ biến:

| Quy ước | Ví dụ |
|---|---|
| Method_State_Expected | `Pay_WhenOrderEmpty_Throws` |
| Câu mô tả hành vi | `Paying_an_empty_order_is_not_allowed` |
| Given_When_Then | `Given_empty_order_When_pay_Then_throws` |

Chọn một kiểu và nhất quán cả dự án. Kiểu "câu mô tả hành vi" thường dễ đọc nhất với người không phải dev. Tên class test: `OrderTests`, hoặc chia theo hành vi `OrderPaymentTests`.

### 2.5. Thuộc tính của test tốt (FIRST)

- **Fast**: unit test < 100 ms.
- **Isolated/Independent**: không phụ thuộc thứ tự, không chia sẻ state tĩnh.
- **Repeatable**: không phụ thuộc giờ hệ thống, timezone, random không seed, mạng.
- **Self-validating**: tự pass/fail, không cần người đọc log.
- **Timely**: viết cùng lúc với code (hoặc trước — TDD).

## 3. Thực hành: test domain logic của aggregate `Order`

### 3.1. Aggregate `Order` cần test

Đây là phiên bản aggregate `Order` của capstone (tuần 4) đủ để test. Đặt trong `src/Ordering.Domain`:

```csharp
namespace Ordering.Domain;

public sealed class DomainException(string message) : Exception(message);

public enum OrderStatus { Draft, Placed, Paid, Cancelled }

public sealed record OrderLine(Guid ProductId, decimal UnitPrice, int Quantity)
{
    public decimal LineTotal => UnitPrice * Quantity;
}

public abstract record DomainEvent;
public sealed record OrderPlaced(Guid OrderId, decimal Total) : DomainEvent;
public sealed record OrderPaid(Guid OrderId, DateTimeOffset PaidAt) : DomainEvent;
public sealed record OrderCancelled(Guid OrderId, string Reason) : DomainEvent;

public sealed class Order
{
    public const int MaxLines = 20;
    public const int MaxQuantityPerLine = 100;

    private readonly List<OrderLine> _lines = [];
    private readonly List<DomainEvent> _events = [];

    public Guid Id { get; } = Guid.NewGuid();
    public Guid CustomerId { get; }
    public string CustomerEmail { get; }
    public OrderStatus Status { get; private set; } = OrderStatus.Draft;
    public DateTimeOffset? PaidAt { get; private set; }
    public IReadOnlyList<OrderLine> Lines => _lines;
    public IReadOnlyList<DomainEvent> DomainEvents => _events;
    public decimal Total => _lines.Sum(l => l.LineTotal);

    private Order(Guid customerId, string email) { CustomerId = customerId; CustomerEmail = email; }

    public static Order Create(Guid customerId, string email)
    {
        if (customerId == Guid.Empty) throw new DomainException("Customer is required");
        if (string.IsNullOrWhiteSpace(email)) throw new DomainException("Email is required");
        return new Order(customerId, email);
    }

    public void AddLine(Guid productId, decimal unitPrice, int quantity)
    {
        EnsureStatus(OrderStatus.Draft);
        if (unitPrice <= 0) throw new DomainException("Unit price must be positive");
        if (quantity is <= 0 or > MaxQuantityPerLine) throw new DomainException("Invalid quantity");

        // Cùng sản phẩm → gộp số lượng thay vì thêm dòng mới
        var existing = _lines.FindIndex(l => l.ProductId == productId);
        if (existing >= 0)
        {
            var merged = _lines[existing].Quantity + quantity;
            if (merged > MaxQuantityPerLine) throw new DomainException("Invalid quantity");
            _lines[existing] = _lines[existing] with { Quantity = merged };
            return;
        }
        if (_lines.Count >= MaxLines) throw new DomainException("Too many lines");
        _lines.Add(new OrderLine(productId, unitPrice, quantity));
    }

    public void Place()
    {
        EnsureStatus(OrderStatus.Draft);
        if (_lines.Count == 0) throw new DomainException("Cannot place an empty order");
        Status = OrderStatus.Placed;
        _events.Add(new OrderPlaced(Id, Total));
    }

    public void MarkPaid(DateTimeOffset paidAt)
    {
        if (Status == OrderStatus.Paid) return;          // idempotent: trả 2 lần không lỗi
        EnsureStatus(OrderStatus.Placed);
        Status = OrderStatus.Paid;
        PaidAt = paidAt;
        _events.Add(new OrderPaid(Id, paidAt));
    }

    public void Cancel(string reason)
    {
        if (Status == OrderStatus.Paid) throw new DomainException("Paid order cannot be cancelled");
        if (Status == OrderStatus.Cancelled) return;
        Status = OrderStatus.Cancelled;
        _events.Add(new OrderCancelled(Id, reason));
    }

    private void EnsureStatus(OrderStatus expected)
    {
        if (Status != expected)
            throw new DomainException($"Order must be {expected} but is {Status}");
    }
}
```

### 3.2. Test data builder

Để Arrange gọn, tạo builder trong project test:

```csharp
namespace Ordering.Domain.Tests;

// Builder: mặc định hợp lệ, chỉ ghi đè thứ test quan tâm
public sealed class OrderBuilder
{
    private readonly List<(Guid, decimal, int)> _lines = [];
    private bool _placed, _paid;

    public OrderBuilder WithLine(decimal price = 10m, int qty = 1)
    { _lines.Add((Guid.NewGuid(), price, qty)); return this; }

    public OrderBuilder Placed() { _placed = true; return this; }
    public OrderBuilder Paid() { _placed = true; _paid = true; return this; }

    public Order Build()
    {
        var order = Order.Create(Guid.NewGuid(), "hoon@example.com");
        foreach (var (p, price, q) in _lines) order.AddLine(p, price, q);
        if (_placed) { if (_lines.Count == 0) order.AddLine(Guid.NewGuid(), 10m, 1); order.Place(); }
        if (_paid) order.MarkPaid(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));
        return order;
    }
}
```

### 3.3. Bộ test hoàn chỉnh (≥ 10 case)

```csharp
using FluentAssertions;
using Ordering.Domain;
using Xunit;

namespace Ordering.Domain.Tests;

public class OrderTests
{
    private static readonly DateTimeOffset Now = new(2026, 1, 1, 8, 0, 0, TimeSpan.Zero);

    // ---- Tạo đơn ----
    [Fact]
    public void New_order_is_draft_with_zero_total()
    {
        var order = new OrderBuilder().Build();

        order.Status.Should().Be(OrderStatus.Draft);
        order.Total.Should().Be(0);
        order.DomainEvents.Should().BeEmpty();
    }

    [Fact]
    public void Creating_order_without_customer_is_not_allowed()
    {
        var act = () => Order.Create(Guid.Empty, "a@b.com");

        act.Should().Throw<DomainException>().WithMessage("*Customer*");
    }

    // ---- Thêm dòng ----
    [Fact]
    public void Total_is_sum_of_line_totals()
    {
        var order = new OrderBuilder().WithLine(50m, 2).WithLine(30m, 1).Build();

        order.Total.Should().Be(130m);
    }

    [Fact]
    public void Adding_same_product_twice_merges_quantity()
    {
        var order = new OrderBuilder().Build();
        var productId = Guid.NewGuid();

        order.AddLine(productId, 10m, 2);
        order.AddLine(productId, 10m, 3);

        order.Lines.Should().ContainSingle().Which.Quantity.Should().Be(5);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(Order.MaxQuantityPerLine + 1)]
    public void Invalid_quantity_is_rejected(int quantity)
    {
        var order = new OrderBuilder().Build();

        var act = () => order.AddLine(Guid.NewGuid(), 10m, quantity);

        act.Should().Throw<DomainException>();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    public void Non_positive_price_is_rejected(decimal price)
    {
        var act = () => new OrderBuilder().Build().AddLine(Guid.NewGuid(), price, 1);

        act.Should().Throw<DomainException>().WithMessage("*price*");
    }

    [Fact]
    public void Cannot_exceed_max_lines()
    {
        var order = new OrderBuilder().Build();
        for (var i = 0; i < Order.MaxLines; i++) order.AddLine(Guid.NewGuid(), 1m, 1);

        var act = () => order.AddLine(Guid.NewGuid(), 1m, 1);

        act.Should().Throw<DomainException>().WithMessage("Too many lines");
    }

    [Fact]
    public void Cannot_add_line_after_order_is_placed()
    {
        var order = new OrderBuilder().Placed().Build();

        var act = () => order.AddLine(Guid.NewGuid(), 10m, 1);

        act.Should().Throw<DomainException>();
    }

    // ---- Đặt đơn ----
    [Fact]
    public void Placing_an_empty_order_is_not_allowed()
    {
        var order = new OrderBuilder().Build();

        var act = order.Place;

        act.Should().Throw<DomainException>().WithMessage("*empty*");
        order.Status.Should().Be(OrderStatus.Draft);   // trạng thái không đổi khi lỗi
    }

    [Fact]
    public void Placing_order_raises_OrderPlaced_with_total()
    {
        var order = new OrderBuilder().WithLine(25m, 4).Build();

        order.Place();

        order.Status.Should().Be(OrderStatus.Placed);
        order.DomainEvents.Should().ContainSingle()
             .Which.Should().BeEquivalentTo(new OrderPlaced(order.Id, 100m));
    }

    // ---- Thanh toán ----
    [Fact]
    public void Paying_placed_order_sets_paid_at_and_raises_event()
    {
        var order = new OrderBuilder().WithLine().Placed().Build();

        order.MarkPaid(Now);

        order.Status.Should().Be(OrderStatus.Paid);
        order.PaidAt.Should().Be(Now);
        order.DomainEvents.OfType<OrderPaid>().Should().ContainSingle();
    }

    [Fact]
    public void Paying_twice_is_idempotent()
    {
        var order = new OrderBuilder().Paid().Build();

        order.MarkPaid(Now.AddMinutes(5));

        order.PaidAt.Should().NotBe(Now.AddMinutes(5));           // giữ thời điểm trả lần đầu
        order.DomainEvents.OfType<OrderPaid>().Should().HaveCount(1); // không phát event lần 2
    }

    [Fact]
    public void Paying_draft_order_is_not_allowed()
    {
        var order = new OrderBuilder().WithLine().Build();

        var act = () => order.MarkPaid(Now);

        act.Should().Throw<DomainException>().WithMessage("*Placed*");
    }

    // ---- Huỷ ----
    [Fact]
    public void Paid_order_cannot_be_cancelled()
    {
        var order = new OrderBuilder().Paid().Build();

        var act = () => order.Cancel("đổi ý");

        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Cancelling_twice_raises_only_one_event()
    {
        var order = new OrderBuilder().Placed().Build();

        order.Cancel("hết hàng");
        order.Cancel("hết hàng");

        order.Status.Should().Be(OrderStatus.Cancelled);
        order.DomainEvents.OfType<OrderCancelled>().Should().ContainSingle();
    }
}
```

### 3.4. Chạy và kết quả mong đợi

```bash
dotnet test tests/Ordering.Domain.Tests --logger "console;verbosity=normal"
# Kết quả mong đợi (số có thể khác chút do Theory):
# Passed!  - Failed: 0, Passed: 20, Skipped: 0, Total: 20, Duration: < 1 s
```

Thử "phá" code để chứng minh test có giá trị: xoá dòng `if (Status == OrderStatus.Paid) return;` trong `MarkPaid` → test `Paying_twice_is_idempotent` phải đỏ. Nếu sửa logic mà không test nào đỏ, nghĩa là bạn đang thiếu test cho rule đó.

### 3.5. Sơ đồ trạng thái đã được bao phủ

```
  Create ──> Draft ──Place()──> Placed ──MarkPaid()──> Paid
               │                  │                      │
               └──Cancel()──┐     └──Cancel()──┐         └─ Cancel() → lỗi
                            v                  v
                         Cancelled <───────────┘
```

Mỗi mũi tên hợp lệ có ít nhất 1 test "đi được", mỗi mũi tên **không** hợp lệ có ít nhất 1 test "bị chặn". Đây là cách có hệ thống để test một state machine — kể cách này trong phỏng vấn sẽ rất ăn điểm.

## Tự kiểm tra

<details class="qa"><summary>Mock và stub khác nhau thế nào? Cho ví dụ.</summary>

- **Stub** cung cấp dữ liệu đầu vào cho code đang test: `repo.GetAsync(id).Returns(order)`. Ta không kiểm stub có được gọi không.
- **Mock** dùng để kiểm tra **tương tác ra ngoài**: `email.Received(1).SendAsync(...)`. Assertion nằm trên mock.

Quy tắc: chỉ verify những lời gọi là **hành vi quan sát được** từ bên ngoài (gửi email, publish message), không verify lời gọi đọc dữ liệu.

</details>

<details class="qa"><summary>Vì sao không nên test private method?</summary>

Private method là chi tiết cài đặt; test nó làm test gắn chặt vào cấu trúc code, refactor là vỡ. Hãy test qua public API — nếu private method đủ phức tạp để muốn test riêng, đó là tín hiệu nên tách thành class/hàm riêng có public API của nó.

</details>

<details class="qa"><summary>Làm sao test code phụ thuộc thời gian hiện tại?</summary>

Inject `TimeProvider` (có sẵn từ .NET 8) thay vì gọi `DateTime.UtcNow`. Production đăng ký `TimeProvider.System`; test dùng `FakeTimeProvider` (package `Microsoft.Extensions.TimeProvider.Testing`) để đặt giờ cố định và `Advance(TimeSpan)` để tua thời gian — test timer, timeout, hết hạn token mà không phải `Thread.Sleep`.

</details>

<details class="qa"><summary>Coverage 100% có nghĩa là code không có bug?</summary>

Không. Coverage chỉ cho biết dòng nào đã chạy, không biết assertion có kiểm đúng không (test không có Assert vẫn tăng coverage). Dùng coverage để tìm vùng **chưa** test, đặt ngưỡng hợp lý cho domain. Muốn đo chất lượng test dùng mutation testing (Stryker.NET).

</details>

<details class="qa"><summary>Test pyramid và testing trophy — bạn chọn cái nào cho Web API?</summary>

Tuỳ nơi chứa logic. Domain phức tạp → nhiều unit test ở domain. Phần còn lại của Web API (mapping, EF query, validation, auth, serialization) bắt lỗi tốt nhất bằng integration test với `WebApplicationFactory` + DB thật (Testcontainers). Vì vậy tôi thường có: unit test dày cho domain, integration test cho mỗi endpoint chính, ít E2E/smoke test sau deploy.

</details>

<details class="qa"><summary>Test của bạn hay vỡ mỗi lần refactor — nguyên nhân và cách sửa?</summary>

Thường do test bám cài đặt: mock quá nhiều, verify lời gọi nội bộ, test private method, assert trên cấu trúc dữ liệu trung gian. Sửa: test hành vi quan sát được (output, state, event, side effect ra ngoài), dùng fake/object thật cho thứ rẻ, chỉ mock ở ranh giới hệ thống (I/O), dùng builder để Arrange không lặp lại.

</details>

## Nhớ nhanh

- xUnit: instance class mới mỗi test; constructor = setup, `Dispose` = teardown; `IClassFixture` để chia sẻ đồ đắt.
- `[Fact]` cho một sự thật, `[Theory]` + `InlineData/MemberData` cho nhiều bộ dữ liệu.
- Stub cấp dữ liệu, mock kiểm tương tác; chỉ mock ở ranh giới I/O, không mock DbContext.
- AAA, một Act mỗi test; tên test mô tả hành vi; builder cho Arrange.
- Test hành vi chứ không test cài đặt — test chỉ đỏ khi hành vi sai.
- Thời gian → `TimeProvider` + `FakeTimeProvider`.
- State machine: test mọi chuyển trạng thái hợp lệ và mọi chuyển bị cấm.
- FluentAssertions v8 có license thương mại; Shouldly là lựa chọn MIT.

[← Về Tuần 7](/weeks/week-7)
