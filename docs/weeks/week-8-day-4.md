# Tuần 8 · Ngày 4 – Mock system design

::: info Hôm nay học gì
Vòng system design là nơi phân biệt rõ nhất Middle và Senior: không có đáp án đúng duy nhất, interviewer chấm cách bạn làm rõ yêu cầu, ước lượng, chọn đánh đổi và đi sâu vào phần khó. Hôm nay bạn làm một đề mới trong 45 phút (đề mẫu: **hệ thống bán vé sự kiện có flash sale**), tự chấm theo checklist, rồi đối chiếu với lời giải mẫu hoàn chỉnh. Thời lượng: ~120 phút.
:::

## Checklist hôm nay

<Task id="w8-10">Bấm giờ 45 phút: 1 đề mới (vd: hệ thống đặt vé / chat / news feed)</Task>

<Task id="w8-11">Tự chấm theo checklist ở trang System Design</Task>

<Task id="w8-12">Viết lại lời giải hoàn chỉnh</Task>

## 1. Làm đề 45 phút

### 1.1. Đề bài

> Thiết kế hệ thống **bán vé sự kiện** (concert, bóng đá) kiểu Ticketbox. Người dùng xem sự kiện, chọn ghế (hoặc hạng vé), giữ chỗ trong 10 phút để thanh toán. Sự kiện hot mở bán vào giờ cố định, có thể có **hàng trăm nghìn người** vào cùng lúc. Không được bán trùng ghế.

Nếu đã luyện đề này ở tuần 6, chọn một đề khác: **chat realtime** (SignalR, presence, lưu tin nhắn) hoặc **news feed** (fan-out on write vs read). Khung 6 bước và checklist áp dụng y hệt.

### 1.2. Khung 45 phút (nhắc lại)

| Phút | Bước | Đầu ra trên bảng |
|---|---|---|
| 0–5 | Làm rõ yêu cầu | Danh sách chức năng + phi chức năng |
| 5–10 | Ước lượng | QPS, dung lượng, con số đỉnh |
| 10–15 | API + data model | 4–6 endpoint, 3–5 bảng |
| 15–25 | Thiết kế tổng thể | Sơ đồ khối |
| 25–40 | Đi sâu | 1–2 phần khó nhất |
| 40–45 | Tổng kết | Điểm nghẽn, giám sát, đánh đổi |

Luật chơi khi tự làm: bấm giờ thật, vẽ ra giấy, **nói thành tiếng** như đang giải thích cho interviewer, ghi âm. Không mở lời giải mẫu trước khi hết 45 phút.

### 1.3. Câu hỏi làm rõ nên hỏi

- Chọn ghế cụ thể hay chỉ chọn hạng vé (general admission)? → ảnh hưởng mô hình dữ liệu và độ tranh chấp.
- Quy mô: bao nhiêu sự kiện/tháng, sự kiện lớn nhất bao nhiêu vé, bao nhiêu người vào lúc mở bán?
- Thanh toán qua cổng bên ngoài? Thời gian giữ chỗ?
- Giới hạn số vé mỗi người? Chống bot/phe vé?
- Yêu cầu nhất quán: tuyệt đối không bán trùng (có) — chấp nhận người dùng chờ trong hàng đợi.

## 2. Tự chấm theo checklist

Sau 45 phút, chấm bài của bạn bằng checklist ở trang [System Design](/interview/system-design). Mỗi mục 1 điểm, kèm "bằng chứng" (bạn đã nói/vẽ gì):

| Mục checklist | Điểm | Bằng chứng / thiếu gì |
|---|---|---|
| Hỏi làm rõ yêu cầu và quy mô trước khi thiết kế | /1 | |
| Có con số ước lượng | /1 | |
| Service stateless, scale ngang được | /1 | |
| Có chiến lược cache và invalidation | /1 | |
| Giải thích lựa chọn DB và cách scale | /1 | |
| Xử lý lỗi: timeout, retry, idempotency, queue | /1 | |
| Có giám sát (metrics, logs, traces, alert) | /1 | |
| Nêu rõ đánh đổi và phương án thay thế | /1 | |

Thêm 3 tiêu chí riêng cho đề bán vé:

| Tiêu chí riêng | Điểm |
|---|---|
| Có cơ chế chống bán trùng **đúng** khi đồng thời cao | /1 |
| Có cơ chế chịu tải đỉnh (hàng đợi ảo / waiting room) | /1 |
| Xử lý giữ chỗ hết hạn và thanh toán thất bại | /1 |

Thang: 10–11 xuất sắc; 7–9 đạt mức Senior; ≤ 6 cần làm lại đề sau 2 ngày. Ghi 3 thiếu sót lớn nhất vào nhật ký.

## 3. Lời giải hoàn chỉnh: hệ thống bán vé

### 3.1. Yêu cầu

**Chức năng**
1. Xem danh sách sự kiện, sơ đồ ghế và trạng thái ghế.
2. Giữ chỗ (hold) tối đa 6 ghế trong 10 phút.
3. Thanh toán → xác nhận vé, gửi vé điện tử (QR).
4. Hết 10 phút chưa thanh toán → ghế tự trả lại.
5. Hàng đợi ảo khi mở bán sự kiện hot.

**Phi chức năng**
- **Không bán trùng** (nhất quán mạnh cho ghế) — ưu tiên hơn availability ở luồng đặt.
- Đọc (xem sự kiện, sơ đồ ghế) cần nhanh và chịu tải lớn — chấp nhận trễ vài giây.
- Chịu được đỉnh 500.000 người trong 5 phút đầu mở bán.
- Availability 99,9% cho luồng xem.

### 3.2. Ước lượng

- 1 sự kiện hot: 50.000 ghế; 500.000 người vào trong 5 phút đầu.
- Đọc đỉnh: mỗi người refresh sơ đồ ghế ~1 lần/5 giây → 500.000 / 5 ≈ **100.000 QPS đọc** → bắt buộc cache/CDN, không thể đánh thẳng DB.
- Ghi đỉnh (hold): nếu thả không kiểm soát, mỗi người thử giữ chỗ vài lần trong phút đầu → hàng chục nghìn QPS ghi tranh chấp trên **cùng 50.000 dòng** → điểm nóng. Với waiting room cho 2.000 người vào mỗi phút → ~**100–300 QPS ghi** — DB quan hệ xử lý tốt.
- Dữ liệu: 10.000 sự kiện/năm × 20.000 ghế trung bình = 200 triệu dòng `Seats`/năm × ~100 byte ≈ **20 GB/năm** → một cụm SQL dư sức, phân vùng theo sự kiện/thời gian.

### 3.3. API

```text
GET  /events?from=&city=                       → danh sách sự kiện (cache CDN 30s)
GET  /events/{eventId}/seats                   → sơ đồ + trạng thái ghế (cache 1–2s)
POST /queue/{eventId}/join                     → vào hàng đợi, trả queueToken + vị trí
GET  /queue/{eventId}/status?token=            → vị trí / được vào (trả accessToken)
POST /events/{eventId}/holds                   → giữ chỗ { seatIds[] } (cần accessToken + Idempotency-Key)
POST /holds/{holdId}/payment                   → tạo phiên thanh toán, trả URL cổng
POST /payments/webhook                         → cổng thanh toán báo kết quả (kiểm chữ ký)
GET  /orders/{orderId}                         → trạng thái, vé QR
```

### 3.4. Mô hình dữ liệu

```sql
CREATE TABLE Events (
  Id BIGINT PRIMARY KEY, Name NVARCHAR(200), StartsAt DATETIME2, SaleOpensAt DATETIME2
);

CREATE TABLE Seats (
  EventId BIGINT NOT NULL,
  SeatId  INT    NOT NULL,          -- vd: khu A, hàng 5, ghế 12 mã hoá thành số
  Price   DECIMAL(12,2) NOT NULL,
  Status  TINYINT NOT NULL,         -- 0=Available, 1=Held, 2=Sold
  HoldId  UNIQUEIDENTIFIER NULL,
  HoldExpiresAt DATETIME2 NULL,
  Version ROWVERSION,
  CONSTRAINT PK_Seats PRIMARY KEY (EventId, SeatId)
);

CREATE TABLE Holds (
  Id UNIQUEIDENTIFIER PRIMARY KEY, EventId BIGINT, UserId NVARCHAR(64),
  ExpiresAt DATETIME2, Status TINYINT,              -- Active/Paid/Expired
  IdempotencyKey NVARCHAR(64) NOT NULL UNIQUE
);

CREATE TABLE Orders (
  Id UNIQUEIDENTIFIER PRIMARY KEY, HoldId UNIQUEIDENTIFIER UNIQUE,  -- 1 hold → tối đa 1 đơn
  UserId NVARCHAR(64), Amount DECIMAL(12,2), Status TINYINT, PaymentRef NVARCHAR(100) UNIQUE
);
```

### 3.5. Thiết kế tổng thể

```
                         ┌────────── CDN (trang sự kiện, ảnh, sơ đồ tĩnh) ──────────┐
 Client ──> API Gateway / WAF (rate limit, chống bot) ──┬──> Queue Service ──> Redis (sorted set hàng đợi)
                                                       │
                                                       ├──> Catalog Service ──> Redis cache ──> SQL (read replica)
                                                       │
                                                       ├──> Booking Service ──> SQL primary (Seats, Holds, Orders)
                                                       │         │  outbox
                                                       │         v
                                                       │      RabbitMQ ──> Notification (email/QR)
                                                       │               └─> Hold Expiry Worker
                                                       └──> Payment Service <──webhook── Cổng thanh toán
```

- Các service **stateless**, chạy nhiều pod sau load balancer, scale theo HPA.
- Đọc (catalog, trạng thái ghế) đi qua Redis/CDN; ghi (hold, đơn) đi vào SQL primary.

### 3.6. Đi sâu 1: chống bán trùng ghế

Ba phương án:

| Phương án | Cách làm | Đánh đổi |
|---|---|---|
| Update có điều kiện (chọn) | `UPDATE ... WHERE Status = Available` | Đơn giản, đúng, DB là nguồn sự thật |
| Khoá phân tán Redis | `SET seat:x NX PX` rồi ghi DB | Nhanh nhưng hai nguồn sự thật, rủi ro lệch |
| Pessimistic lock | `SELECT ... WITH (UPDLOCK)` | Giữ khoá lâu, dễ deadlock |

Giữ chỗ nhiều ghế **nguyên tử** bằng một câu update có điều kiện trong transaction: chỉ thành công nếu **tất cả** ghế còn trống.

```sql
-- Giữ chỗ nhiều ghế nguyên tử; @SeatIds là table-valued parameter
BEGIN TRAN;

UPDATE s
SET    Status = 1, HoldId = @HoldId, HoldExpiresAt = DATEADD(MINUTE, 10, SYSUTCDATETIME())
FROM   Seats s
JOIN   @SeatIds x ON x.SeatId = s.SeatId
WHERE  s.EventId = @EventId
  AND (s.Status = 0 OR (s.Status = 1 AND s.HoldExpiresAt < SYSUTCDATETIME()));  -- hold cũ hết hạn coi như trống

IF @@ROWCOUNT <> (SELECT COUNT(*) FROM @SeatIds)
BEGIN
    ROLLBACK;            -- có ghế đã bị người khác giữ → huỷ toàn bộ
    THROW 50001, 'SeatTaken', 1;
END

INSERT INTO Holds (Id, EventId, UserId, ExpiresAt, Status, IdempotencyKey)
VALUES (@HoldId, @EventId, @UserId, DATEADD(MINUTE, 10, SYSUTCDATETIME()), 0, @IdemKey);

COMMIT;
```

Gọi từ .NET (Dapper) và xử lý idempotency (client retry cùng `Idempotency-Key` nhận lại cùng hold):

```csharp
public async Task<HoldResult> HoldAsync(long eventId, int[] seatIds, string userId,
                                        string idemKey, CancellationToken ct)
{
    await using var conn = new SqlConnection(_cs);

    // 1) Đã xử lý key này rồi → trả lại kết quả cũ (retry an toàn)
    var existing = await conn.QuerySingleOrDefaultAsync<Guid?>(
        "SELECT Id FROM Holds WHERE IdempotencyKey = @idemKey", new { idemKey });
    if (existing is { } id) return HoldResult.Ok(id);

    var holdId = Guid.NewGuid();
    try
    {
        await conn.ExecuteAsync(new CommandDefinition("dbo.HoldSeats",
            new { EventId = eventId, HoldId = holdId, UserId = userId, IdemKey = idemKey,
                  SeatIds = ToTvp(seatIds) },
            commandType: CommandType.StoredProcedure, cancellationToken: ct));
        return HoldResult.Ok(holdId);
    }
    catch (SqlException ex) when (ex.Number == 50001)
    {
        return HoldResult.SeatTaken();      // 409 cho client, gợi ý ghế khác
    }
    catch (SqlException ex) when (ex.Number is 2601 or 2627)
    {
        // Unique IdempotencyKey: request trùng chạy song song đã thắng → trả lại hold đó
        var winner = await conn.QuerySingleAsync<Guid>(
            "SELECT Id FROM Holds WHERE IdempotencyKey = @idemKey", new { idemKey });
        return HoldResult.Ok(winner);
    }
}
```

Với **vé theo hạng** (không chọn ghế, 10.000 vé "GA"), dòng tồn kho là điểm nóng. Giải pháp: chia tồn kho thành **N bucket** (vd: 20 dòng × 500 vé), request chọn ngẫu nhiên một bucket còn vé → giảm tranh chấp khoá 20 lần; hoặc trừ trước bằng Redis `DECR` nguyên tử rồi ghi DB bất đồng bộ (đánh đổi: phải đối soát).

### 3.7. Đi sâu 2: hàng đợi ảo (waiting room)

Không thể cho 500.000 người cùng gọi API giữ chỗ. Waiting room biến **đỉnh tải** thành **dòng chảy đều**:

```
 1. 19:55 người dùng vào trang → POST /queue/join
    Redis: ZADD queue:{event} <thời điểm + jitter> <userId>   → vị trí = ZRANK
 2. Client poll /queue/status mỗi 5–10s (hoặc SSE/WebSocket), hiện "Bạn đứng thứ 12.345"
 3. Admission worker mỗi giây lấy K người đầu (ZPOPMIN K), cấp accessToken (JWT ký, 15 phút, gắn eventId+userId)
 4. Booking Service chỉ nhận request có accessToken hợp lệ
 5. K điều chỉnh theo sức chịu tải thật (số hold/giây, latency DB) – điều khiển kiểu "van"
```

- Người vào trước giờ mở bán được xếp ngẫu nhiên (công bằng, chống bot spam sớm).
- Trang chờ là trang tĩnh trên CDN → gần như không tốn tài nguyên.
- Chống bot: WAF, CAPTCHA khi vào hàng, giới hạn 1 hàng đợi/tài khoản đã xác minh số điện thoại, rate limit theo IP/thiết bị.

### 3.8. Đi sâu 3: hết hạn giữ chỗ và thanh toán

- **Hết hạn**: hai lớp. (1) Truy vấn hold coi `HoldExpiresAt < now` là trống (đã có trong câu UPDATE) → đúng ngay cả khi worker chậm. (2) **Hold Expiry Worker** định kỳ trả ghế hết hạn về `Available` theo lô và cập nhật cache — có thể dùng delayed message (RabbitMQ delayed exchange) hoặc job quét mỗi 30 giây.
- **Thanh toán**:
  1. `POST /holds/{id}/payment` tạo phiên ở cổng với `orderId` làm idempotency key; kéo dài hold thêm vài phút nếu người dùng đang ở trang thanh toán.
  2. Webhook từ cổng: kiểm chữ ký → transaction: `Seats.Status = Sold WHERE HoldId = @id AND Status = Held`, `Orders.Status = Paid` → outbox phát `TicketsIssued`.
  3. **Trường hợp khó**: tiền đã trừ nhưng hold vừa hết hạn và ghế đã bán cho người khác → không được bán trùng; tự động **hoàn tiền** và xin lỗi/đề xuất ghế khác. Đây là lý do nên giữ hold thêm "thời gian ân hạn" trong lúc thanh toán.
  4. Webhook có thể đến trùng hoặc không đến → xử lý idempotent theo `PaymentRef` (unique), và **job đối soát** gọi API cổng cho các đơn treo > 15 phút.

### 3.9. Cache, giám sát, scale

- **Sơ đồ ghế**: Redis lưu bitmap/hash trạng thái theo sự kiện, cập nhật sau mỗi hold/sold (qua event), TTL ngắn; client chấp nhận trễ 1–2 giây, nếu chọn ghế đã bị giữ thì nhận 409 và sơ đồ làm mới. Nguồn sự thật luôn là DB.
- **DB**: một primary cho ghi (tải ghi đã được waiting room điều tiết), read replica cho catalog/báo cáo; phân vùng bảng `Seats` theo `EventId`; khi quy mô rất lớn có thể shard theo `EventId` (mỗi sự kiện nằm gọn một shard → transaction vẫn cục bộ).
- **Giám sát**: số hold/giây, tỉ lệ 409 (tranh chấp), độ dài hàng đợi và thời gian chờ, latency p99 của hold, tỉ lệ thanh toán thành công, số đơn treo; alert khi tỉ lệ lỗi > 1% hoặc p99 > 500 ms. Trace xuyên suốt queue → booking → payment.
- **Chuẩn bị trước sự kiện**: load test kịch bản mở bán, pre-scale pod, warm cache, đóng băng deploy.

### 3.10. Đánh đổi đã chọn

| Quyết định | Được | Mất |
|---|---|---|
| DB là nguồn sự thật, update có điều kiện | Đúng tuyệt đối, đơn giản | Giới hạn throughput ghi → cần waiting room |
| Waiting room | Bảo vệ hệ thống, công bằng | Người dùng phải chờ, thêm thành phần |
| Cache sơ đồ ghế trễ 1–2s | Chịu 100k QPS đọc | Người dùng đôi khi chọn ghế vừa bị giữ |
| Hold 10 phút | Đủ thời gian thanh toán | Ghế bị "khoá" bởi người bỏ dở |

Hướng mở rộng: bán lại vé chính chủ (resale), dynamic pricing, nhiều region (đặt cụm booking theo region của sự kiện).

## Tự kiểm tra

<details class="qa"><summary>Vì sao không dùng khoá Redis làm cơ chế chính chống bán trùng?</summary>

Khoá Redis và DB là hai nguồn sự thật: khoá hết hạn trong lúc xử lý chậm (GC pause, mạng), failover Redis mất khoá → hai người cùng "giữ" ghế. Có thể dùng Redis để lọc sớm giảm tải, nhưng quyết định cuối cùng phải là thao tác nguyên tử trong DB (update có điều kiện, unique constraint).

</details>

<details class="qa"><summary>Waiting room giải quyết vấn đề gì và hoạt động thế nào?</summary>

Biến đỉnh tải đột ngột thành dòng chảy có kiểm soát: người dùng vào hàng (Redis sorted set), worker cấp quyền vào theo tốc độ hệ thống chịu được, Booking Service chỉ nhận request có access token hợp lệ. Bảo vệ DB khỏi tranh chấp nóng, tạo trải nghiệm công bằng, trang chờ phục vụ từ CDN.

</details>

<details class="qa"><summary>Khách đã bị trừ tiền nhưng hold đã hết hạn và ghế bán cho người khác. Xử lý thế nào?</summary>

Không bán trùng: tự động hoàn tiền, thông báo, đề xuất ghế tương đương nếu còn. Giảm khả năng xảy ra bằng thời gian ân hạn khi người dùng đang thanh toán và kéo dài hold khi phiên thanh toán được tạo. Ghi metric cho trường hợp này để theo dõi.

</details>

<details class="qa"><summary>Ước lượng giúp gì cho thiết kế ở đề này?</summary>

Con số 100.000 QPS đọc chứng minh cần CDN/cache; con số ghi tranh chấp trên 50.000 dòng cho thấy cần waiting room; 20 GB/năm cho thấy chưa cần shard ngay. Ước lượng biến lựa chọn thành lập luận có căn cứ thay vì cảm tính.

</details>

<details class="qa"><summary>Webhook thanh toán có thể đến trùng hoặc không đến. Bạn xử lý ra sao?</summary>

Trùng: xử lý idempotent theo mã giao dịch (unique `PaymentRef`, chuyển trạng thái có điều kiện). Không đến: job đối soát định kỳ gọi API cổng kiểm trạng thái các đơn treo; client cũng có thể kích hoạt kiểm tra khi quay về trang kết quả. Luôn kiểm chữ ký webhook.

</details>

## Nhớ nhanh

- 45 phút: làm rõ 5 → ước lượng 5 → API/data 5 → tổng thể 10 → đi sâu 15 → tổng kết 5.
- Chấm bằng 8 mục checklist + tiêu chí riêng của đề; ≥ 7 là mức Senior.
- Chống bán trùng: update có điều kiện nguyên tử trong DB; Redis chỉ để giảm tải.
- Đỉnh tải: waiting room (Redis sorted set + access token + điều tiết tốc độ vào).
- Hold hết hạn: kiểm `ExpiresAt` ngay trong câu update + worker dọn dẹp.
- Thanh toán: idempotency key, webhook có chữ ký, đối soát đơn treo, hoàn tiền khi xung đột.
- Đọc qua CDN/Redis chấp nhận trễ; DB là nguồn sự thật; luôn nói đánh đổi.

[← Về Tuần 8](/weeks/week-8)
