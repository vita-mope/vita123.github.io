# 星芒圣诞树 · 留言灯

在原版粒子圣诞树上，每条公开留言对应一盏可点击的灯。访客无需登录，可以匿名或填写昵称。留言限 500 个 Unicode 码点，昵称限 24 个。树上按每页 18 盏灯展示，点击「读留言」可以翻看更早的留言。

## 运行

使用 Node.js 22.13 或更新版本。在 `starlit-fir` 目录执行 `npm run dev`，然后访问 `http://localhost:3000`。本地 SQLite 数据默认存于内存，重启会清空。设置 `FIR_DEV_DB` 可使用 SQLite 文件。

## 部署

GitHub Pages 提供静态页面，留言由公开的 Sites Worker 和 D1 数据库共享。公开页面和独立的 Sites 页面使用同一套留言数据。修改前端时，请同步更新 GitHub 与 Sites 的源码。迁移位于 `server/drizzle/`，运行 `npm run build` 会生成 Sites 所需的 `dist/`。如果迁移到不同域名，需要同步调整 `guestbook.js` 里的 API 域名，以及 `server/index.mjs` 的 GitHub 来源设置。
