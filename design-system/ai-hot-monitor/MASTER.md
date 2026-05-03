# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** AI Hot Monitor
**Generated:** 2026-05-03 13:34:59
**Category:** AI Intelligence Radar / Editorial Command Center

---

## Global Rules

### Concept Direction

AI Hot Monitor 的界面不是普通后台管理系统，而是一个“Signal Deck 情报雷达”：像编辑部值班台、开源情报雷达和开发者命令中心的混合体。用户打开页面应立刻感到它在追踪真实世界里的 AI 信号，而不是在填一张 CRUD 表。

核心视觉记忆点：

- 首页是“热点雷达信息流”，每条事件像一条被捕获的信号，带可信度、热度、假冒风险和证据链。
- 使用低眩光暗色基底，但用粉、青、绿、琥珀作为状态信号，不做单一深蓝/紫色后台。
- 背景可以使用 CSS 雷达网格、细扫描线、坐标刻度和证据链连接线；禁止使用渐变球、光斑、bokeh blob。
- 布局强调“情报桌面”：信息流是主视线，右侧状态栏像值班台，设置页像控制台。
- 文案短促、扫描感强，但不在页面内解释功能教程。

### Color Palette

| Role | Hex | CSS Variable |
|------|-----|--------------|
| Primary | `#0B0D10` | `--color-primary` |
| On Primary | `#F7FAFC` | `--color-on-primary` |
| Secondary | `#20242B` | `--color-secondary` |
| Accent/CTA | `#FF4FA3` | `--color-accent` |
| Background | `#080A0E` | `--color-background` |
| Foreground | `#F2F5F8` | `--color-foreground` |
| Muted | `#9AA7B4` | `--color-muted` |
| Border | `#2E3540` | `--color-border` |
| Destructive | `#FF5A5F` | `--color-destructive` |
| Ring | `#39D5FF` | `--color-ring` |
| Verified | `#54E39A` | `--color-verified` |
| Watching | `#FFD166` | `--color-watching` |
| Surface | `#11151B` | `--color-surface` |

**Color Notes:** Editorial black + signal pink + radar cyan + verification green + warning amber. Keep the UI dark and precise, but avoid a one-note dark blue/slate palette.

### Typography

- **Heading Font:** Fira Code
- **Body Font:** Fira Sans
- **Mood:** dashboard, data, analytics, code, technical, precise
- **Google Fonts:** [Fira Code + Fira Sans](https://fonts.google.com/share?selection.family=Fira+Code:wght@400;500;600;700|Fira+Sans:wght@300;400;500;600;700)

**CSS Import:**
```css
@import url('https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Fira+Sans:wght@300;400;500;600;700&display=swap');
```

### Spacing Variables

| Token | Value | Usage |
|-------|-------|-------|
| `--space-xs` | `4px` / `0.25rem` | Tight gaps |
| `--space-sm` | `8px` / `0.5rem` | Icon gaps, inline spacing |
| `--space-md` | `16px` / `1rem` | Standard padding |
| `--space-lg` | `24px` / `1.5rem` | Section padding |
| `--space-xl` | `32px` / `2rem` | Large gaps |
| `--space-2xl` | `48px` / `3rem` | Section margins |
| `--space-3xl` | `64px` / `4rem` | Hero padding |

### Shadow Depths

| Level | Value | Usage |
|-------|-------|-------|
| `--shadow-sm` | `0 1px 2px rgba(0,0,0,0.05)` | Subtle lift |
| `--shadow-md` | `0 4px 6px rgba(0,0,0,0.1)` | Cards, buttons |
| `--shadow-lg` | `0 10px 15px rgba(0,0,0,0.1)` | Modals, dropdowns |
| `--shadow-xl` | `0 20px 25px rgba(0,0,0,0.15)` | Hero images, featured cards |

---

## Component Specs

### Buttons

```css
/* Primary Button */
.btn-primary {
  background: #FF4FA3;
  color: #080A0E;
  min-height: 44px;
  padding: 12px 18px;
  border-radius: 8px;
  font-weight: 700;
  transition: background 180ms ease, color 180ms ease, border-color 180ms ease;
  cursor: pointer;
}

.btn-primary:hover {
  background: #39D5FF;
}

/* Secondary Button */
.btn-secondary {
  background: transparent;
  color: #F2F5F8;
  border: 1px solid #2E3540;
  min-height: 44px;
  padding: 12px 18px;
  border-radius: 8px;
  font-weight: 600;
  transition: background 180ms ease, color 180ms ease, border-color 180ms ease;
  cursor: pointer;
}
```

### Cards

```css
.card {
  background: #11151B;
  border: 1px solid #2E3540;
  border-radius: 8px;
  padding: 20px;
  box-shadow: none;
  transition: border-color 180ms ease, background 180ms ease;
  cursor: pointer;
}

.card:hover {
  border-color: #39D5FF;
  background: #151B22;
}
```

### Inputs

```css
.input {
  padding: 12px 16px;
  border: 1px solid #2E3540;
  border-radius: 8px;
  font-size: 16px;
  background: #0B0D10;
  color: #F2F5F8;
  transition: border-color 200ms ease;
}

.input:focus {
  border-color: #39D5FF;
  outline: none;
  box-shadow: 0 0 0 3px rgba(57, 213, 255, 0.22);
}
```

### Modals

```css
.modal-overlay {
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(4px);
}

.modal {
  background: white;
  border-radius: 16px;
  padding: 32px;
  box-shadow: var(--shadow-xl);
  max-width: 500px;
  width: 90%;
}
```

---

## Style Guidelines

**Style:** Dark Mode (OLED) + Data-Dense Intelligence Desk

**Keywords:** Dark theme, low light, high contrast, deep black, midnight blue, eye-friendly, OLED, night mode, power efficient

**Best For:** Night-mode apps, coding platforms, entertainment, eye-strain prevention, OLED devices, low-light

**Key Effects:** Fine radar grid, source-link rails, compact signal badges, minimal glow on active states only, low white emission, high readability, visible focus.

### Page Pattern

**Pattern Name:** Real-Time / Operations Landing

- **Conversion Strategy:** For ops/security/iot products. Demo or sandbox link. Trust signals.
- **CTA Placement:** Primary CTA in nav + After metrics
- **Section Order:** 1. Hero (product + live preview or status), 2. Key metrics/indicators, 3. How it works, 4. CTA (Start trial / Contact)

---

## Anti-Patterns (Do NOT Use)

- ❌ Slow updates
- ❌ No automation

### Additional Forbidden Patterns

- ❌ **Emojis as icons** — Use SVG icons (Heroicons, Lucide, Simple Icons)
- ❌ **Missing cursor:pointer** — All clickable elements must have cursor:pointer
- ❌ **Layout-shifting hovers** — Avoid scale transforms that shift layout
- ❌ **Low contrast text** — Maintain 4.5:1 minimum contrast ratio
- ❌ **Instant state changes** — Always use transitions (150-300ms)
- ❌ **Invisible focus states** — Focus states must be visible for a11y
- ❌ **Generic admin cards** — Do not ship a plain white/gray CRUD dashboard
- ❌ **Gradient orbs / bokeh blobs** — Use grids, rails, ticks, and signal lines instead
- ❌ **Cards inside cards** — Panels may group content, but avoid nested card chrome

---

## Pre-Delivery Checklist

Before delivering any UI code, verify:

- [ ] No emojis used as icons (use SVG instead)
- [ ] All icons from consistent icon set (Heroicons/Lucide)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Hover states with smooth transitions (150-300ms)
- [ ] Light mode: text contrast 4.5:1 minimum
- [ ] Focus states visible for keyboard navigation
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive: 375px, 768px, 1024px, 1440px
- [ ] No content hidden behind fixed navbars
- [ ] No horizontal scroll on mobile
- [ ] Every icon comes from `lucide-react` and icon-only controls have labels on the button
- [ ] Design works at 375px, 768px, 1024px, and 1440px without text overlap
- [ ] The page reads as an AI intelligence radar, not a generic SaaS admin panel
