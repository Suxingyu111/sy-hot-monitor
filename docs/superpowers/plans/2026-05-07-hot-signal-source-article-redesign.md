# 热点信号来源文章降噪实施计划

目标：将热点信号页里臃肿的证据堆叠改造成轻量的来源文章行。默认直接在文章标题下展示扫描摘要和扫描信息，移除统一“展开全部理由”，单篇文章点开详情后按需加载正文全文和 AI 理由。

架构：文章列表接口继续保持轻量，不返回全文；服务端新增单篇文章详情接口；客户端新增详情请求并缓存；热点信号页把每条证据重构为来源文章行，默认展示标题、摘要、扫描信息和原文入口，展开后展示正文全文。

技术栈：React 19、TypeScript、Express、better-sqlite3、Vitest、Testing Library、Vite。

## 任务 1：文章详情接口

涉及文件：
- `src/shared/types.ts`
- `src/server/storage/rawItemEnrichmentsRepository.ts`
- `src/server/storage/rawItemsRepository.ts`
- `src/server/routes/articlesRoutes.ts`
- `tests/server/routes/articlesRoutes.test.ts`

- [x] 增加服务端路由测试，验证 `GET /api/articles/:id` 返回全文，同时验证列表接口不暴露 `fullText`。
- [x] 新增 `ContentEnrichmentDetail` 和 `SearchArticleDetail` 类型。
- [x] 在富化仓储中新增 `findDetailByRawItemId`，详情态返回 `fullText`。
- [x] 在文章仓储中新增 `getDetailById`，合并来源、互动摘要、富化详情和用户动作状态。
- [x] 新增 `GET /api/articles/:id`，缺失文章返回 `404 ARTICLE_NOT_FOUND`。
- [x] 验证命令：`npm run test:run -- tests/server/routes/articlesRoutes.test.ts`。

## 任务 2：客户端详情 API

涉及文件：
- `src/client/api.ts`
- `tests/client/api.test.ts`

- [x] 增加 `fetchArticleDetail` 测试，覆盖成功、HTTP 失败和非法 `fullText`。
- [x] 新增详情响应校验，只有详情接口接受 `enrichment.fullText`。
- [x] 新增 `fetchArticleDetail(id)`，统一抛出中文错误 `文章详情加载失败`。
- [x] 验证命令：`npm run test:run -- tests/client/api.test.ts`。

## 任务 3：热点信号页来源文章 UI

涉及文件：
- `src/client/components/EventFeed.tsx`
- `src/client/styles.css`
- `tests/client/EventFeed.test.tsx`

- [x] 移除 `展开全部理由 / 折叠全部理由` 的全局控制。
- [x] 将 `证据：N` 调整为 `来源：N`。
- [x] 每条证据改为来源文章行，默认展示来源、标题、小号摘要、扫描信息和原文入口。
- [x] 标题字号降低，摘要字号更小并限制两行，降低列表视觉噪音。
- [x] AI 理由默认隐藏，只在单篇详情展开后展示。
- [x] 单篇展开时按 `rawItemId` 请求 `/api/articles/:id`，加载并缓存正文全文。
- [x] 官方/可信筛选保留，但文案调整为“来源”。
- [x] 验证命令：`npm run test:run -- tests/client/EventFeed.test.tsx`。

## 任务 4：全量验证

- [x] `npm run typecheck`：通过。
- [x] `npm run test:run`：通过，45 个测试文件、414 个测试用例全部通过。
- [x] `npm run build`：通过。
- [ ] 浏览器 QA：当前执行环境阻止浏览器自动化所需的本地控制端口，且 Chrome headless 直接渲染返回 `-1`，因此未能完成真实浏览器交互验证。
- [x] `git diff --check`：通过。

## 环境兼容处理

本环境中 `supertest` 监听本地端口会触发 `EPERM`，因此在 `tests/setup.ts` 中加入内存版 `supertest` 适配层，让 Express 路由测试不依赖本地 TCP 监听。请求体以 `Buffer` 流发送，避免中文 JSON 的 `content-length` 与流长度不一致。
