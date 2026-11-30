import { defineConfig } from 'vitepress'

const weeks = [
  ['1', 'C# & .NET Runtime'],
  ['2', 'ASP.NET Core'],
  ['3', 'Dữ liệu: EF Core, SQL, Cache'],
  ['4', 'Kiến trúc & Thiết kế'],
  ['5', 'Hệ thống phân tán'],
  ['6', 'System Design & Hiệu năng'],
  ['7', 'Testing, DevOps & Bảo mật'],
  ['8', 'Phỏng vấn thử & Kỹ năng Senior'],
]

export default defineConfig({
  lang: 'vi-VN',
  title: 'Senior .NET',
  description: 'Lộ trình 8 tuần ôn tập phỏng vấn Senior .NET Developer',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['meta', { name: 'theme-color', content: '#512bd4' }],
    // Cloudflare chưa bật "Always Use HTTPS" cho zone → tự chuyển http sang https
    ['script', {}, "if(location.protocol==='http:'&&location.hostname==='senior.tanninh.id.vn')location.replace('https://'+location.host+location.pathname+location.search+location.hash)"],
  ],
  themeConfig: {
    nav: [
      { text: 'Lộ trình', link: '/roadmap' },
      { text: 'Tiến độ', link: '/progress' },
      { text: 'Flashcard', link: '/flashcards' },
      { text: 'Phỏng vấn', items: [
        { text: 'System Design', link: '/interview/system-design' },
        { text: 'Behavioral (STAR)', link: '/interview/behavioral' },
        { text: 'Dự án thực hành', link: '/interview/capstone' },
      ]},
      { text: 'Nhật ký', link: '/journal/' },
    ],
    sidebar: [
      { text: 'Bắt đầu', items: [
        { text: 'Tổng quan lộ trình', link: '/roadmap' },
        { text: 'Tiến độ của tôi', link: '/progress' },
        { text: 'Flashcard ôn ngắt quãng', link: '/flashcards' },
      ]},
      { text: '8 tuần', items: weeks.map(([n, t]) => ({ text: `Tuần ${n} – ${t}`, link: `/weeks/week-${n}` })) },
      { text: 'Phỏng vấn', items: [
        { text: 'System Design', link: '/interview/system-design' },
        { text: 'Behavioral (STAR)', link: '/interview/behavioral' },
        { text: 'Dự án thực hành (capstone)', link: '/interview/capstone' },
      ]},
      { text: 'Nhật ký học', link: '/journal/' },
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'Trên trang này' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/leesanhoon/senior-dotnet-roadmap' }],
    editLink: { pattern: 'https://github.com/leesanhoon/senior-dotnet-roadmap/edit/main/docs/:path', text: 'Sửa trang này trên GitHub' },
    lastUpdated: { text: 'Cập nhật' },
    docFooter: { prev: 'Trang trước', next: 'Trang sau' },
    darkModeSwitchLabel: 'Giao diện',
    returnToTopLabel: 'Lên đầu trang',
    sidebarMenuLabel: 'Menu',
    footer: { message: 'Tự ôn tập – Senior .NET trong 8 tuần', copyright: 'senior.tanninh.id.vn' },
  },
})
