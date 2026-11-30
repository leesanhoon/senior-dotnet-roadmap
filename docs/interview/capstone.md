# Dự án thực hành (capstone)

Một dự án xuyên suốt 8 tuần, vừa để luyện tập vừa làm **portfolio** khi phỏng vấn.

## Đề xuất: "Order & Payment Platform"

Hệ thống đặt hàng – thanh toán đơn giản nhưng đủ để thể hiện kỹ năng Senior.

| Tuần | Bổ sung vào dự án |
|---|---|
| 1 | Benchmark & bài tập `Channel<T>` (repo phụ) |
| 2 | Minimal API, JWT, rate limiting, health check, ProblemDetails |
| 3 | EF Core + SQL Server, index, optimistic concurrency, Redis cache |
| 4 | Clean Architecture, aggregate `Order`, MediatR, ADR |
| 5 | Outbox, RabbitMQ/MassTransit, consumer idempotent, resilience, OpenTelemetry |
| 6 | Load test k6, đo & tối ưu |
| 7 | Unit + integration test (Testcontainers), Docker, GitHub Actions |
| 8 | README hoàn chỉnh, sơ đồ kiến trúc, demo |

## Cấu trúc solution

```
src/
  Ordering.Domain/          # Entity, Value Object, Domain Event – không phụ thuộc gì
  Ordering.Application/     # Use case (command/query), interface
  Ordering.Infrastructure/  # EF Core, RabbitMQ, Redis, Outbox
  Ordering.Api/             # Minimal API, auth, middleware
tests/
  Ordering.Domain.Tests/
  Ordering.Api.IntegrationTests/
docs/adr/                   # Architecture Decision Records
compose.yaml
```

## Tiêu chí "xong"

- CI xanh: build, test, quét lỗ hổng
- `docker compose up` là chạy được toàn bộ
- README có sơ đồ, quyết định kiến trúc và đánh đổi
- Kể được dự án trong 3 phút và trả lời "vì sao" cho mọi lựa chọn
