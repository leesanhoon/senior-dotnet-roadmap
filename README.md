# .NET Knowledge Base – Tài liệu kiến thức .NET

Tài liệu kiến thức .NET (C#, ASP.NET Core, EF Core, SQL Server, kiến trúc, system design): **https://senior.tanninh.id.vn**

Dựng bằng [VitePress](https://vitepress.dev/), deploy tự động lên GitHub Pages mỗi khi push `main`.

## Chạy local

```bash
npm ci
npm run dev      # http://localhost:5173
npm run build    # build ra docs/.vitepress/dist
```

## Cấu trúc

- `docs/weeks/week-N.md` – nội dung từng tuần (checklist `<Task id="wN-k">`, câu hỏi, bài thực hành)
- `docs/.vitepress/data/flashcards.ts` – ngân hàng flashcard
- `docs/.vitepress/data/tasks.ts` – số việc mỗi tuần (dùng tính % tiến độ)
- `docs/interview/` – system design, behavioral, capstone
- `docs/journal/` – nhật ký học

Tiến độ checklist và flashcard lưu trong localStorage của trình duyệt; có nút xuất/nhập JSON ở trang Tiến độ.
