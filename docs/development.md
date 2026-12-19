# 开发与发布

## 运行和构建

使用 Node.js 22.12 或更新版本，在解压后的项目目录执行以下命令。

```sh
npm ci
npm run dev
```

浏览器打开 http://localhost:3000 。如需创建生产版本，先停止开发服务器，然后执行以下命令。

```sh
npm run build
npm start
```

生产服务器默认使用 3000 端口，可用环境变量 PORT 指定其他端口。构建产物位于 dist，其中 index.html 可独立打开。部署到静态站点时一并放置 SM-Board-source.zip 即可使用源码下载功能。

## Cloudflare 部署

[线上应用](https://sm-board.xaviergu-cn.workers.dev/) · [发布记录](https://github.com/XavierGuCN/SM-Board/actions/workflows/pages.yml) · [线上提交号](https://sm-board.xaviergu-cn.workers.dev/version.json)

推送到 `main` 后，GitHub Actions 中的 **Publish SM Board** 会安装锁定的依赖、运行发布验证测试并执行 `npm run build:cloudflare`。工作流把构建后的 HTML 和源码 ZIP 一起发布到 Cloudflare，然后检查线上提交号。打开网站或刷新页面可加载新版本。Cloudflare 的不同节点可能需要约一分钟同步。

线上应用由 Cloudflare Worker `sm-board` 提供。`cloudflare/site.mjs` 定义站点地址，发布脚本和 Worker 使用同一个地址校验发布目标。Worker 验证 GitHub Actions 签发的短期 OIDC 令牌，核对仓库、分支、工作流、提交及构建内容后，将 HTML、源码 ZIP 和提交号一起写入 Workers KV 的 `RELEASES` 绑定。KV 仅存放应用发布包。读取失败时，Worker 通过 `ASSETS` 提供上一次随入口部署的静态备用版本。

日常更新只需推送应用代码。工作流保留原路径 `.github/workflows/pages.yml`，以延续发布身份和运行序号。修改 `cloudflare/` 下的入口代码后，需要单独更新 Worker。先执行以下命令。

```sh
node --test scripts/verify-pages.test.mjs
GITHUB_SHA="$(git rev-parse HEAD)" npm run build:cloudflare
node scripts/build-edge.mjs
```

将 `.edge/worker.js` 作为 Worker 模块入口，与 `dist/` 中的静态文件一起部署到 `sm-board`。绑定原有的 `RELEASES` KV 命名空间和静态资源 `ASSETS`，设置 `run_worker_first = true`，确保请求优先读取最新发布包。保持 `workers.dev` 路由启用。自建部署时同步调整站点地址、工作流身份和验证测试。

### 从原站迁移项目

[原 Pages 站点](https://sm-board.pages.dev/) 保留供导出旧项目。
画布和版本历史与浏览器及站点地址关联。迁移到新地址前，在原站点的「版本历史」中选择「备份历史」，在新站点的项目菜单中导入备份。没有保存过版本时，直接导出项目 JSON 后再导入即可。

## 验证

先运行开发或生产服务器，再在另一个终端执行 npm test。测试默认连接本地 3000 端口，可通过 TEST_URL 指定其他地址。若没有系统 Chromium，先运行 npx playwright install chromium。
